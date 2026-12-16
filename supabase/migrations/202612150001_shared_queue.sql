-- TurnoYa: persistent, tenant-isolated queues. Run in a dedicated Supabase project.
create table public.ty_venues (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,59}$'),
  name text not null check (length(name) between 2 and 100),
  address text not null default '' check (length(address) <= 200),
  contact_email text not null check (length(contact_email) between 3 and 254 and position('@' in contact_email)>1),
  timezone text not null default 'Europe/Madrid',
  is_open boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.ty_memberships (
  venue_id uuid not null references public.ty_venues on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('owner','staff')),
  primary key (venue_id,user_id)
);
create table public.ty_services (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.ty_venues on delete cascade,
  name text not null check (length(name) between 2 and 80),
  description text not null default '' check (length(description)<=200),
  icon text not null default 'consultation' check (icon in ('medication','consultation','orders')),
  minutes integer not null default 4 check (minutes between 1 and 60),
  is_active boolean not null default true,
  position integer not null default 0
);
create index on public.ty_services(venue_id);
create table public.ty_counters (
  venue_id uuid not null references public.ty_venues on delete cascade,
  day date not null,
  last_number integer not null default 0,
  primary key(venue_id,day)
);
create table public.ty_tickets (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.ty_venues on delete cascade,
  service_id uuid not null references public.ty_services,
  request_id uuid not null unique,
  capability_hash text not null unique check (capability_hash ~ '^[a-f0-9]{64}$'),
  day date not null,
  number integer not null check (number>0),
  alias text not null default '' check (length(alias)<=30),
  status text not null default 'waiting' check (status in ('waiting','called','serving','completed','cancelled','no_show')),
  counter integer check (counter between 1 and 20),
  arrived_at timestamptz,
  called_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(venue_id,day,number)
);
create index on public.ty_tickets(venue_id,day,status,number);
create unique index ty_one_active_ticket_per_counter on public.ty_tickets(venue_id,counter) where status in ('called','serving');
create table public.ty_events (
  id bigint generated always as identity primary key,
  venue_id uuid not null references public.ty_venues on delete cascade,
  ticket_id uuid references public.ty_tickets on delete set null,
  actor_id uuid references auth.users on delete set null,
  action text not null,
  created_at timestamptz not null default now()
);
create index on public.ty_events(venue_id,created_at desc);
create table public.ty_invites (
  venue_id uuid not null references public.ty_venues on delete cascade,
  email text not null check (length(email)<=254 and position('@' in email)>1),
  created_at timestamptz not null default now(),
  primary key(venue_id,email)
);
create table public.ty_rate_limits (
  key text not null,
  bucket timestamptz not null,
  count integer not null default 0,
  primary key(key,bucket)
);

-- Deny direct table access. Only the narrowly granted RPCs below expose data.
do $$ declare t text; begin
  foreach t in array array['ty_venues','ty_memberships','ty_services','ty_counters','ty_tickets','ty_events','ty_invites','ty_rate_limits'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on table public.%I from anon, authenticated',t);
  end loop;
end $$;

create function public.ty_require_member(p_venue uuid, p_owner boolean default false) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not exists(select 1 from public.ty_memberships where venue_id=p_venue and user_id=auth.uid() and (not p_owner or role='owner')) then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
end $$;

create function public.ty_public_venue(p_slug text) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('id',v.id,'slug',v.slug,'name',v.name,'address',v.address,'contactEmail',v.contact_email,'isOpen',v.is_open,
    'services',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'description',s.description,'icon',s.icon,'minutes',s.minutes) order by position,id) from public.ty_services s where s.venue_id=v.id and s.is_active),'[]'::jsonb))
  from public.ty_venues v where v.slug=p_slug;
$$;

-- Internal projection: never returns another customer's identity or credential.
create function public.ty_ticket_payload(p_ticket uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('id',t.id,'code','A'||lpad(t.number::text,greatest(3,length(t.number::text)),'0'),'number',t.number,'status',t.status,
    'alias',t.alias,'serviceName',s.name,'venueName',v.name,'venueSlug',v.slug,'counter',t.counter,'arrivedAt',t.arrived_at,
    'ahead',case when t.status='waiting' then (select count(*) from public.ty_tickets a where a.venue_id=t.venue_id and a.day=t.day and a.number<t.number and a.status in ('waiting','called','serving')) else 0 end,
    'estimatedMinutes',case when t.status='waiting' then (select count(*)*s.minutes from public.ty_tickets a where a.venue_id=t.venue_id and a.day=t.day and a.number<t.number and a.status in ('waiting','called','serving')) else 0 end,
    'updatedAt',t.updated_at,'isOpen',v.is_open,
    'current',coalesce((select jsonb_agg(jsonb_build_object('code','A'||lpad(a.number::text,greatest(3,length(a.number::text)),'0'),'counter',a.counter) order by a.counter) from public.ty_tickets a where a.venue_id=t.venue_id and a.day=t.day and a.status in ('called','serving')),'[]'::jsonb))
  from public.ty_tickets t join public.ty_services s on s.id=t.service_id join public.ty_venues v on v.id=t.venue_id where t.id=p_ticket;
$$;

-- Number allocation and retry handling share a venue row lock and one transaction.
create function public.ty_create_ticket(p_slug text,p_service uuid,p_alias text,p_request uuid,p_hash text,p_ip_hash text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.ty_venues; t public.ty_tickets; d date; n integer; hits integer; b timestamptz;
begin
  select * into v from public.ty_venues where slug=p_slug for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into t from public.ty_tickets where request_id=p_request;
  if found then
    if t.venue_id<>v.id or t.capability_hash<>p_hash then raise exception 'CONFLICT'; end if;
    return public.ty_ticket_payload(t.id);
  end if;
  if not v.is_open then raise exception 'QUEUE_CLOSED'; end if;
  if length(p_alias)>30 or p_hash !~ '^[a-f0-9]{64}$' or p_ip_hash !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_INPUT'; end if;
  if not exists(select 1 from public.ty_services where id=p_service and venue_id=v.id and is_active) then raise exception 'INVALID_SERVICE'; end if;
  d:=(now() at time zone v.timezone)::date;
  -- Expire yesterday's unfinished tickets; numbers restart per local calendar day.
  update public.ty_tickets set status='no_show',finished_at=now(),updated_at=now() where venue_id=v.id and day<d and status in ('waiting','called','serving');
  if (select count(*) from public.ty_tickets where venue_id=v.id and day=d and status in ('waiting','called','serving'))>=300 then raise exception 'QUEUE_FULL'; end if;
  b:=to_timestamp(floor(extract(epoch from now())/600)*600);
  insert into public.ty_rate_limits(key,bucket,count) values(p_ip_hash,b,1)
    on conflict(key,bucket) do update set count=ty_rate_limits.count+1 returning count into hits;
  if hits>60 then raise exception 'RATE_LIMITED'; end if;
  insert into public.ty_counters(venue_id,day,last_number) values(v.id,d,1)
    on conflict(venue_id,day) do update set last_number=ty_counters.last_number+1 returning last_number into n;
  insert into public.ty_tickets(venue_id,service_id,day,number,alias,request_id,capability_hash)
    values(v.id,p_service,d,n,trim(p_alias),p_request,p_hash) returning * into t;
  insert into public.ty_events(venue_id,ticket_id,action) values(v.id,t.id,'created');
  return public.ty_ticket_payload(t.id);
end $$;

create function public.ty_customer_ticket(p_ticket uuid,p_hash text,p_action text default 'read') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.ty_tickets; v public.ty_venues;
begin
  select * into t from public.ty_tickets where id=p_ticket and capability_hash=p_hash;
  if not found then raise exception 'NOT_FOUND'; end if;
  -- Same lock order as staff commands prevents cancellation/call races.
  select * into v from public.ty_venues where id=t.venue_id for update;
  select * into t from public.ty_tickets where id=p_ticket for update;
  if t.day<(now() at time zone v.timezone)::date and t.status in ('waiting','called','serving') then
    update public.ty_tickets set status='no_show',finished_at=now(),updated_at=now() where id=t.id returning * into t;
  end if;
  if p_action='cancel' then
    if t.status not in ('waiting','cancelled') then raise exception 'INVALID_TRANSITION'; end if;
    if t.status='waiting' then
      update public.ty_tickets set status='cancelled',finished_at=now(),updated_at=now() where id=t.id;
      insert into public.ty_events(venue_id,ticket_id,action) values(t.venue_id,t.id,'cancelled');
    end if;
  elsif p_action='arrive' then
    if t.status<>'called' then raise exception 'INVALID_TRANSITION'; end if;
    update public.ty_tickets set arrived_at=coalesce(arrived_at,now()),updated_at=now() where id=t.id;
  elsif p_action<>'read' then raise exception 'INVALID_INPUT'; end if;
  return public.ty_ticket_payload(t.id);
end $$;

create function public.ty_list_venues() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  -- An invitation can only be claimed by the matching confirmed Auth identity.
  insert into public.ty_memberships(venue_id,user_id,role)
    select i.venue_id,auth.uid(),'staff' from public.ty_invites i join auth.users u on lower(u.email)=i.email
    where u.id=auth.uid() and u.email_confirmed_at is not null and i.created_at>now()-interval '7 days'
    on conflict do nothing;
  delete from public.ty_invites i using auth.users u where u.id=auth.uid() and lower(u.email)=i.email and u.email_confirmed_at is not null;
  return coalesce((select jsonb_agg(to_jsonb(v)||jsonb_build_object('role',m.role) order by v.name) from public.ty_venues v join public.ty_memberships m on m.venue_id=v.id where m.user_id=auth.uid()),'[]'::jsonb);
end $$;

create function public.ty_create_venue(p_name text,p_slug text,p_address text,p_contact text,p_timezone text default 'Europe/Madrid') returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  perform 1 from auth.users where id=auth.uid() for update;
  if (select count(*) from public.ty_memberships where user_id=auth.uid() and role='owner')>=10 then raise exception 'VENUE_LIMIT'; end if;
  if not exists(select 1 from pg_timezone_names where name=p_timezone) then raise exception 'INVALID_TIMEZONE'; end if;
  insert into public.ty_venues(name,slug,address,contact_email,timezone) values(trim(p_name),p_slug,trim(p_address),lower(trim(p_contact)),p_timezone) returning id into v;
  insert into public.ty_memberships values(v,auth.uid(),'owner');
  insert into public.ty_services(venue_id,name,description,icon,minutes,position) values
    (v,'Recollida de medicació','Medicació preparada o amb recepta.','medication',4,0),
    (v,'Consulta farmacèutica','Consulta amb el personal de la farmàcia.','consultation',6,1),
    (v,'Recollida de comandes','Comandes preparades per recollir.','orders',2,2);
  return v;
end $$;

create function public.ty_admin_snapshot(p_venue uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d date;
begin
  perform public.ty_require_member(p_venue);
  select (now() at time zone timezone)::date into d from public.ty_venues where id=p_venue;
  return jsonb_build_object('venue',(select to_jsonb(v) from public.ty_venues v where id=p_venue),
    'role',(select role from public.ty_memberships where venue_id=p_venue and user_id=auth.uid()),
    'services',(select jsonb_agg(to_jsonb(s) order by position,id) from public.ty_services s where venue_id=p_venue),
    'tickets',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'code','A'||lpad(number::text,greatest(3,length(number::text)),'0'),'alias',alias,'serviceName',s.name,'status',status,'counter',counter,'createdAt',t.created_at,'arrivedAt',t.arrived_at) order by number) from public.ty_tickets t join public.ty_services s on s.id=t.service_id where t.venue_id=p_venue and day=d and status in ('waiting','called','serving')),'[]'::jsonb),
    'completed',(select count(*) from public.ty_tickets where venue_id=p_venue and day=d and status='completed'),
    'cancelled',(select count(*) from public.ty_tickets where venue_id=p_venue and day=d and status in ('cancelled','no_show')),
    'members',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'role',m.role)) from public.ty_memberships m join auth.users u on u.id=m.user_id where m.venue_id=p_venue and exists(select 1 from public.ty_memberships where venue_id=p_venue and user_id=auth.uid() and role='owner')),'[]'::jsonb),
    'invites',coalesce((select jsonb_agg(jsonb_build_object('email',email,'createdAt',created_at)) from public.ty_invites where venue_id=p_venue and exists(select 1 from public.ty_memberships where venue_id=p_venue and user_id=auth.uid() and role='owner')),'[]'::jsonb));
end $$;

create function public.ty_admin_action(p_venue uuid,p_action text,p_ticket uuid default null,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.ty_venues; t public.ty_tickets; d date; c integer; s jsonb; e text;
begin
  select * into v from public.ty_venues where id=p_venue for update;
  perform public.ty_require_member(p_venue,p_action in ('settings','service','invite','revoke_invite','remove_staff'));
  d:=(now() at time zone v.timezone)::date;
  update public.ty_tickets set status='no_show',finished_at=now(),updated_at=now() where venue_id=p_venue and day<d and status in ('waiting','called','serving');
  if p_action='call_next' then
    c:=(p_payload->>'counter')::integer;
    if c is null or c not between 1 and 20 then raise exception 'INVALID_COUNTER'; end if;
    if exists(select 1 from public.ty_tickets where venue_id=p_venue and counter=c and status in ('called','serving')) then raise exception 'COUNTER_BUSY'; end if;
    select * into t from public.ty_tickets where venue_id=p_venue and day=d and status='waiting' order by number limit 1 for update;
    if not found then raise exception 'QUEUE_EMPTY'; end if;
    update public.ty_tickets set status='called',counter=c,called_at=now(),updated_at=now() where id=t.id;
  elsif p_action in ('start','complete','no_show','recall') then
    select * into t from public.ty_tickets where id=p_ticket and venue_id=p_venue and day=d for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if (p_action='start' and t.status<>'called') or (p_action='complete' and t.status<>'serving') or (p_action in ('no_show','recall') and t.status<>'called') then raise exception 'INVALID_TRANSITION'; end if;
    update public.ty_tickets set
      status=case p_action when 'start' then 'serving' when 'complete' then 'completed' when 'no_show' then 'no_show' else status end,
      started_at=case when p_action='start' then now() else started_at end,
      finished_at=case when p_action in ('complete','no_show') then now() else finished_at end,
      called_at=case when p_action='recall' then now() else called_at end,updated_at=now() where id=t.id;
  elsif p_action='settings' then
    update public.ty_venues set name=trim(p_payload->>'name'),address=trim(p_payload->>'address'),contact_email=lower(trim(p_payload->>'contactEmail')),is_open=(p_payload->>'isOpen')::boolean where id=p_venue;
  elsif p_action='service' then
    update public.ty_services set name=trim(p_payload->>'name'),description=trim(p_payload->>'description'),minutes=(p_payload->>'minutes')::integer,is_active=(p_payload->>'isActive')::boolean where id=(p_payload->>'id')::uuid and venue_id=p_venue;
    if not found then raise exception 'NOT_FOUND'; end if;
  elsif p_action='invite' then
    e:=lower(trim(p_payload->>'email'));
    if (select count(*) from public.ty_invites where venue_id=p_venue)>=20 then raise exception 'INVITE_LIMIT'; end if;
    insert into public.ty_invites(venue_id,email) values(p_venue,e) on conflict(venue_id,email) do update set created_at=now();
  elsif p_action='revoke_invite' then
    delete from public.ty_invites where venue_id=p_venue and email=lower(trim(p_payload->>'email'));
  elsif p_action='remove_staff' then
    delete from public.ty_memberships where venue_id=p_venue and user_id=(p_payload->>'userId')::uuid and role='staff';
    if not found then raise exception 'NOT_FOUND'; end if;
  else raise exception 'INVALID_INPUT'; end if;
  insert into public.ty_events(venue_id,ticket_id,actor_id,action) values(p_venue,t.id,auth.uid(),p_action);
  return public.ty_admin_snapshot(p_venue);
end $$;

create function public.ty_display(p_slug text) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('name',v.name,'isOpen',v.is_open,'waiting',(select count(*) from public.ty_tickets where venue_id=v.id and day=(now() at time zone v.timezone)::date and status='waiting'),
    'calls',coalesce((select jsonb_agg(jsonb_build_object('code','A'||lpad(number::text,greatest(3,length(number::text)),'0'),'counter',counter,'status',status) order by called_at desc) from public.ty_tickets where venue_id=v.id and day=(now() at time zone v.timezone)::date and status in ('called','serving')),'[]'::jsonb))
  from public.ty_venues v where slug=p_slug;
$$;

create function public.ty_cleanup() returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update public.ty_tickets t set status='no_show',finished_at=now(),updated_at=now() from public.ty_venues v
    where t.venue_id=v.id and t.day<(now() at time zone v.timezone)::date and t.status in ('waiting','called','serving');
  update public.ty_tickets set alias='' where finished_at<now()-interval '7 days' and alias<>'';
  delete from public.ty_events where created_at<now()-interval '30 days';
  delete from public.ty_tickets where created_at<now()-interval '30 days' and status in ('completed','cancelled','no_show');
  delete from public.ty_invites where created_at<now()-interval '7 days';
  delete from public.ty_rate_limits where bucket<now()-interval '1 day';
end $$;

-- Functions default to PUBLIC execution in PostgreSQL: explicitly remove it.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'ty\_%' escape '\' loop
    execute format('revoke all on function %s from public, anon, authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end $$;
grant execute on function public.ty_public_venue(text),public.ty_display(text) to anon,authenticated;
grant execute on function public.ty_list_venues(),public.ty_create_venue(text,text,text,text,text),public.ty_admin_snapshot(uuid),public.ty_admin_action(uuid,text,uuid,jsonb) to authenticated;
