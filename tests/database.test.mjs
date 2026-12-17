import test, { before, after } from "node:test"
import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import { randomUUID, createHash } from "node:crypto"
import { PGlite } from "@electric-sql/pglite"

let db
const owner = randomUUID(),
  other = randomUUID(),
  staff = randomUUID()
const hash = (s) => createHash("sha256").update(s).digest("hex")
before(async () => {
  db = new PGlite()
  await db.exec(
    `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`,
  )
  await db.query(
    "insert into auth.users values($1,$2,now()),($3,$4,now()),($5,$6,now())",
    [
      owner,
      "owner@example.test",
      other,
      "other@example.test",
      staff,
      "staff@example.test",
    ],
  )
  for (const migration of (await readdir(new URL("../supabase/migrations/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"))
  }
})
after(async () => {
  await db?.close()
})
async function as(role, user, sql, args = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`)
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      user || "",
    ])
    return tx.query(sql, args)
  })
}
async function rpc(name, args = [], user = owner) {
  return (
    await as(
      "authenticated",
      user,
      `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) as value`,
      args,
    )
  ).rows[0].value
}
async function admin(venue, action, ticket = null, payload = {}, user = owner) {
  return rpc(
    "ty_admin_action",
    [venue, action, ticket, JSON.stringify(payload)],
    user,
  )
}
async function venue(user = owner) {
  const slug = `shop-${randomUUID().slice(0, 8)}`
  const id = await rpc(
    "ty_create_venue",
    ["Test Shop", slug, "Address", "shop@example.test", "Europe/Madrid"],
    user,
  )
  await admin(
    id,
    "settings",
    null,
    {
      name: "Test Shop",
      address: "Address",
      contactEmail: "shop@example.test",
      isOpen: true,
    },
    user,
  )
  const services = (await rpc("ty_admin_snapshot", [id], user)).services
  return { id, slug, service: services[0].id }
}
async function issue(v, options = {}) {
  const request = options.request || randomUUID(),
    key = options.key || hash(request),
    ip = hash(options.ip || randomUUID())
  const ticket = (
    await as(
      "service_role",
      null,
      "select public.ty_create_ticket($1,$2,$3,$4,$5,$6) as value",
      [
        v.slug,
        options.service || v.service,
        options.alias || "Laia",
        request,
        key,
        ip,
      ],
    )
  ).rows[0].value
  return { ticket, key, request }
}
async function customer(t, action = "read", key = t.key) {
  return (
    await as(
      "service_role",
      null,
      "select public.ty_customer_ticket($1,$2,$3) as value",
      [t.ticket.id, key, action],
    )
  ).rows[0].value
}

test("migration enables RLS and restricts all API roles to granted RPCs", async () => {
  for (const table of [
    "ty_venues",
    "ty_tickets",
    "ty_memberships",
    "ty_events",
    "ty_invites",
    "ty_rate_limits",
  ]) {
    assert.equal(
      (
        await db.query("select relrowsecurity from pg_class where relname=$1", [
          table,
        ])
      ).rows[0].relrowsecurity,
      true,
    )
    for (const role of ["anon", "authenticated", "service_role"])
      await assert.rejects(
        as(role, owner, `select * from public.${table}`),
        /permission denied/,
      )
  }
  await assert.rejects(
    as("anon", null, "select public.ty_create_venue($1,$2,$3,$4,$5)", [
      "No",
      "bad-shop",
      "",
      "x@y.test",
      "Europe/Madrid",
    ]),
    /permission denied/,
  )
  await assert.rejects(
    as("anon", null, "select public.ty_ticket_payload($1)", [randomUUID()]),
    /permission denied/,
  )
})
test("separate customers share one queue; numbering and retries are atomic", async () => {
  const v = await venue()
  const tickets = await Promise.all(Array.from({ length: 8 }, () => issue(v)))
  assert.deepEqual(
    tickets.map((t) => t.ticket.number).sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7, 8],
  )
  const last = tickets.find((t) => t.ticket.number === 8)
  assert.equal((await customer(last)).ahead, 7)
  const retry = await issue(v, { request: last.request, key: last.key })
  assert.equal(retry.ticket.id, last.ticket.id)
  assert.equal((await rpc("ty_admin_snapshot", [v.id])).tickets.length, 8)
  await assert.rejects(
    issue(v, { request: last.request, key: hash("wrong") }),
    /CONFLICT/,
  )
  await db.query(
    "update public.ty_counters set last_number=999 where venue_id=$1",
    [v.id],
  )
  assert.equal((await issue(v)).ticket.code, "A1000")
})
test("tenant isolation covers snapshot, actions, service IDs and public data", async () => {
  const a = await venue(),
    b = await venue(other),
    t = await issue(a, { alias: "PRIVATE ALIAS" })
  await assert.rejects(rpc("ty_admin_snapshot", [a.id], other), /FORBIDDEN/)
  await assert.rejects(
    admin(a.id, "call_next", null, { counter: 1 }, other),
    /FORBIDDEN/,
  )
  await assert.rejects(issue(a, { service: b.service }), /INVALID_SERVICE/)
  await assert.rejects(
    admin(b.id, "start", t.ticket.id, {}, other),
    /NOT_FOUND/,
  )
  await assert.rejects(customer(t, "read", hash("wrong")), /NOT_FOUND/)
  const publicData = (
    await as("anon", null, "select public.ty_display($1) as value", [a.slug])
  ).rows[0].value
  assert.ok(!JSON.stringify(publicData).includes("PRIVATE ALIAS"))
  assert.ok(!JSON.stringify(publicData).includes(t.key))
})
test("staff controls call/start/finish; arrival does not grant operator powers", async () => {
  const v = await venue(),
    one = await issue(v),
    two = await issue(v)
  await admin(v.id, "call_next", null, { counter: 1 })
  assert.equal((await customer(one)).status, "called")
  await assert.rejects(
    admin(v.id, "call_next", null, { counter: 1 }),
    /COUNTER_BUSY/,
  )
  await customer(one, "arrive")
  assert.equal((await customer(one)).status, "called")
  await assert.rejects(
    admin(v.id, "complete", one.ticket.id),
    /INVALID_TRANSITION/,
  )
  await assert.rejects(customer(one, "cancel"), /INVALID_TRANSITION/)
  await admin(v.id, "start", one.ticket.id)
  assert.equal((await customer(one)).status, "serving")
  await admin(v.id, "complete", one.ticket.id)
  assert.equal((await customer(one)).status, "completed")
  await admin(v.id, "call_next", null, { counter: 1 })
  assert.equal((await customer(two)).status, "called")
  await admin(v.id, "no_show", two.ticket.id)
  assert.equal((await customer(two)).status, "no_show")
})
test("cancellation is persistent, idempotent and removes the customer from the queue", async () => {
  const v = await venue(),
    one = await issue(v),
    two = await issue(v)
  assert.equal((await customer(two)).ahead, 1)
  assert.equal((await customer(one, "cancel")).status, "cancelled")
  assert.equal((await customer(one, "cancel")).status, "cancelled")
  assert.equal((await customer(two)).ahead, 0)
  await admin(v.id, "call_next", null, { counter: 2 })
  assert.equal((await customer(two)).status, "called")
})
test("recalling an arrived customer resets arrival and rejects old confirmations", async () => {
  const v = await venue(), one = await issue(v)
  await admin(v.id, "call_next", null, { counter: 1 })
  let t = await customer(one)
  assert.equal(t.callVersion, 1)
  async function arrive(version, key = one.key) {
    return (await as("service_role", null,
      "select public.ty_confirm_arrival($1,$2,$3) as value",
      [one.ticket.id, key, version])).rows[0].value
  }
  assert.ok((await arrive(1)).arrivedAt)
  await admin(v.id, "recall", one.ticket.id)
  t = await customer(one)
  assert.equal(t.callVersion, 2)
  assert.equal(t.arrivedAt, null)
  assert.equal(t.status, "called")
  assert.ok(t.calledAt)
  assert.equal((await rpc("ty_admin_snapshot", [v.id])).tickets[0].arrivedAt, null)
  assert.equal((await as("anon", null, "select public.ty_display($1) as value", [v.slug])).rows[0].value.calls[0].callVersion, 2)
  await assert.rejects(arrive(1), /INVALID_TRANSITION/)
  await assert.rejects(customer(one, "arrive"), /INVALID_TRANSITION/)
  await assert.rejects(arrive(2, hash("wrong-key")), /NOT_FOUND/)
  assert.equal((await customer(one)).arrivedAt, null)
  const confirmed = await arrive(2)
  assert.ok(confirmed.arrivedAt)
  assert.equal((await arrive(2)).arrivedAt, confirmed.arrivedAt)
  await admin(v.id, "recall", one.ticket.id)
  assert.equal((await customer(one)).callVersion, 3)
  assert.equal((await customer(one)).arrivedAt, null)
  await admin(v.id, "start", one.ticket.id)
  await assert.rejects(admin(v.id, "recall", one.ticket.id), /INVALID_TRANSITION/)
})
test("closed queues reject new requests and invalid counters cannot call a turn", async () => {
  const v = await venue()
  await admin(v.id, "settings", null, {
    name: "Closed",
    address: "",
    contactEmail: "x@y.test",
    isOpen: false,
  })
  await assert.rejects(issue(v), /QUEUE_CLOSED/)
  await assert.rejects(
    admin(v.id, "call_next", null, { counter: 0 }),
    /INVALID_COUNTER/,
  )
})
test("confirmed staff invitations grant only queue rights; revocation removes access", async () => {
  const v = await venue()
  await admin(v.id, "invite", null, { email: "staff@example.test" })
  assert.ok((await rpc("ty_list_venues", [], staff)).some((x) => x.id === v.id))
  assert.equal((await rpc("ty_admin_snapshot", [v.id], staff)).role, "staff")
  await assert.rejects(
    admin(
      v.id,
      "settings",
      null,
      { name: "Hacked", address: "", contactEmail: "x@y.test", isOpen: true },
      staff,
    ),
    /FORBIDDEN/,
  )
  await admin(v.id, "remove_staff", null, { userId: staff })
  await assert.rejects(rpc("ty_admin_snapshot", [v.id], staff), /FORBIDDEN/)
})
test("retention redacts aliases, prunes closed records and expires unfinished older tickets", async () => {
  const v = await venue(),
    t = await issue(v)
  await db.query(
    "update public.ty_tickets set status='completed',finished_at=now()-interval '8 days' where id=$1",
    [t.ticket.id],
  )
  await db.query("select public.ty_cleanup()")
  assert.equal((await customer(t)).alias, "")
  await db.query(
    "update public.ty_tickets set created_at=now()-interval '31 days' where id=$1",
    [t.ticket.id],
  )
  await db.query("select public.ty_cleanup()")
  await assert.rejects(customer(t), /NOT_FOUND/)
  const old = await issue(v)
  await db.query(
    "update public.ty_tickets set day=current_date-1 where id=$1",
    [old.ticket.id],
  )
  await db.query("select public.ty_cleanup()")
  assert.equal((await customer(old)).status, "no_show")
})
test("creation rate limits are persistent and do not consume queue numbers on rejection", async () => {
  const v = await venue()
  const ip = randomUUID()
  for (let i = 0; i < 60; i++) await issue(v, { ip })
  await assert.rejects(issue(v, { ip }), /RATE_LIMITED/)
  assert.equal((await rpc("ty_admin_snapshot", [v.id])).tickets.length, 60)
  assert.equal((await issue(v)).ticket.number, 61)
})
