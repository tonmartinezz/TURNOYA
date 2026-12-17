-- Every initial call and recall is a distinct event. Recalls require a new arrival confirmation.
alter table public.ty_tickets add column call_version integer not null default 0 check(call_version>=0);
update public.ty_tickets set call_version=1 where called_at is not null;

create or replace function public.ty_ticket_payload(p_ticket uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('id',t.id,'code','A'||lpad(t.number::text,greatest(3,length(t.number::text)),'0'),'number',t.number,'status',t.status,
    'alias',t.alias,'serviceName',s.name,'venueName',v.name,'venueSlug',v.slug,'counter',t.counter,'arrivedAt',t.arrived_at,'callVersion',t.call_version,'calledAt',t.called_at,
    'ahead',case when t.status='waiting' then (select count(*) from public.ty_tickets a where a.venue_id=t.venue_id and a.day=t.day and a.number<t.number and a.status in ('waiting','called','serving')) else 0 end,
    'estimatedMinutes',case when t.status='waiting' then (select count(*)*s.minutes from public.ty_tickets a where a.venue_id=t.venue_id and a.day=t.day and a.number<t.number and a.status in ('waiting','called','serving')) else 0 end,
    'updatedAt',t.updated_at,'isOpen',v.is_open,
    'current',coalesce((select jsonb_agg(jsonb_build_object('code','A'||lpad(a.number::text,greatest(3,length(a.number::text)),'0'),'counter',a.counter) order by a.counter) from public.ty_tickets a where a.venue_id=t.venue_id and a.day=t.day and a.status in ('called','serving')),'[]'::jsonb))
  from public.ty_tickets t join public.ty_services s on s.id=t.service_id join public.ty_venues v on v.id=t.venue_id where t.id=p_ticket;
$$;

create or replace function public.ty_customer_ticket(p_ticket uuid,p_hash text,p_action text default 'read') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.ty_tickets; v public.ty_venues;
begin
  select * into t from public.ty_tickets where id=p_ticket and capability_hash=p_hash;
  if not found then raise exception 'NOT_FOUND'; end if;
  -- Same lock order as staff commands prevents cancellation/call races.
  select * into v from public.ty_venues where id=t.venue_id for update;
  select * into t from public.ty_tickets where id=p_ticket for update;
  if t.day<(now() at time zone v.timezone)::date and t.status in ('waiting','called','serving') then
    update public.ty_tickets set status='no_show',finished_at=now(),updated_at=clock_timestamp() where id=t.id returning * into t;
  end if;
  if p_action='cancel' then
    if t.status not in ('waiting','cancelled') then raise exception 'INVALID_TRANSITION'; end if;
    if t.status='waiting' then
      update public.ty_tickets set status='cancelled',finished_at=now(),updated_at=clock_timestamp() where id=t.id;
      insert into public.ty_events(venue_id,ticket_id,action) values(t.venue_id,t.id,'cancelled');
    end if;
  elsif p_action='arrive' then
    if t.status<>'called' or t.call_version>1 then raise exception 'INVALID_TRANSITION'; end if;
    update public.ty_tickets set arrived_at=coalesce(arrived_at,now()),updated_at=clock_timestamp() where id=t.id;
  elsif p_action<>'read' then raise exception 'INVALID_INPUT'; end if;
  return public.ty_ticket_payload(t.id);
end $$;

create or replace function public.ty_admin_action(p_venue uuid,p_action text,p_ticket uuid default null,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.ty_venues; t public.ty_tickets; d date; c integer; s jsonb; e text;
begin
  select * into v from public.ty_venues where id=p_venue for update;
  perform public.ty_require_member(p_venue,p_action in ('settings','service','invite','revoke_invite','remove_staff'));
  d:=(now() at time zone v.timezone)::date;
  update public.ty_tickets set status='no_show',finished_at=now(),updated_at=clock_timestamp() where venue_id=p_venue and day<d and status in ('waiting','called','serving');
  if p_action='call_next' then
    c:=(p_payload->>'counter')::integer;
    if c is null or c not between 1 and 20 then raise exception 'INVALID_COUNTER'; end if;
    if exists(select 1 from public.ty_tickets where venue_id=p_venue and counter=c and status in ('called','serving')) then raise exception 'COUNTER_BUSY'; end if;
    select * into t from public.ty_tickets where venue_id=p_venue and day=d and status='waiting' order by number limit 1 for update;
    if not found then raise exception 'QUEUE_EMPTY'; end if;
    update public.ty_tickets set status='called',counter=c,arrived_at=null,call_version=call_version+1,called_at=clock_timestamp(),updated_at=clock_timestamp() where id=t.id;
  elsif p_action in ('start','complete','no_show','recall') then
    select * into t from public.ty_tickets where id=p_ticket and venue_id=p_venue and day=d for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if (p_action='start' and t.status<>'called') or (p_action='complete' and t.status<>'serving') or (p_action in ('no_show','recall') and t.status<>'called') then raise exception 'INVALID_TRANSITION'; end if;
    update public.ty_tickets set
      status=case p_action when 'start' then 'serving' when 'complete' then 'completed' when 'no_show' then 'no_show' else status end,
      started_at=case when p_action='start' then now() else started_at end,
      finished_at=case when p_action in ('complete','no_show') then now() else finished_at end,
      arrived_at=case when p_action='recall' then null else arrived_at end,
      call_version=case when p_action='recall' then call_version+1 else call_version end,
      called_at=case when p_action='recall' then clock_timestamp() else called_at end,updated_at=clock_timestamp() where id=t.id;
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

create or replace function public.ty_admin_snapshot(p_venue uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d date;
begin
  perform public.ty_require_member(p_venue);
  select (now() at time zone timezone)::date into d from public.ty_venues where id=p_venue;
  return jsonb_build_object('venue',(select to_jsonb(v) from public.ty_venues v where id=p_venue),
    'role',(select role from public.ty_memberships where venue_id=p_venue and user_id=auth.uid()),
    'services',(select jsonb_agg(to_jsonb(s) order by position,id) from public.ty_services s where venue_id=p_venue),
    'tickets',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'code','A'||lpad(number::text,greatest(3,length(number::text)),'0'),'alias',alias,'serviceName',s.name,'status',status,'counter',counter,'createdAt',t.created_at,'arrivedAt',t.arrived_at,'callVersion',t.call_version,'calledAt',t.called_at) order by number) from public.ty_tickets t join public.ty_services s on s.id=t.service_id where t.venue_id=p_venue and day=d and status in ('waiting','called','serving')),'[]'::jsonb),
    'completed',(select count(*) from public.ty_tickets where venue_id=p_venue and day=d and status='completed'),
    'cancelled',(select count(*) from public.ty_tickets where venue_id=p_venue and day=d and status in ('cancelled','no_show')),
    'members',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'role',m.role)) from public.ty_memberships m join auth.users u on u.id=m.user_id where m.venue_id=p_venue and exists(select 1 from public.ty_memberships where venue_id=p_venue and user_id=auth.uid() and role='owner')),'[]'::jsonb),
    'invites',coalesce((select jsonb_agg(jsonb_build_object('email',email,'createdAt',created_at)) from public.ty_invites where venue_id=p_venue and exists(select 1 from public.ty_memberships where venue_id=p_venue and user_id=auth.uid() and role='owner')),'[]'::jsonb));
end $$;

create or replace function public.ty_display(p_slug text) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('name',v.name,'isOpen',v.is_open,'waiting',(select count(*) from public.ty_tickets where venue_id=v.id and day=(now() at time zone v.timezone)::date and status='waiting'),
    'calls',coalesce((select jsonb_agg(jsonb_build_object('code','A'||lpad(number::text,greatest(3,length(number::text)),'0'),'counter',counter,'status',status,'callVersion',call_version,'calledAt',called_at) order by called_at desc) from public.ty_tickets where venue_id=v.id and day=(now() at time zone v.timezone)::date and status in ('called','serving')),'[]'::jsonb))
  from public.ty_venues v where slug=p_slug;
$$;

create function public.ty_confirm_arrival(p_ticket uuid,p_hash text,p_call_version integer) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.ty_tickets;
begin
  -- Authenticate the ticket, expire old turns, and acquire venue/ticket locks in the same order.
  perform public.ty_customer_ticket(p_ticket,p_hash,'read');
  select * into t from public.ty_tickets where id=p_ticket and capability_hash=p_hash for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if t.status<>'called' or p_call_version is null or t.call_version<>p_call_version then
    raise exception 'INVALID_TRANSITION';
  end if;
  update public.ty_tickets set arrived_at=coalesce(arrived_at,clock_timestamp()),updated_at=clock_timestamp() where id=t.id;
  return public.ty_ticket_payload(t.id);
end $$;
revoke all on function public.ty_confirm_arrival(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.ty_confirm_arrival(uuid,text,integer) to service_role;


