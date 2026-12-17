// Local acceptance-test fixture. It binds ONLY to loopback, uses ephemeral PGlite
// and fake Auth accounts. Never deploy this file as an authentication service.
import { createServer } from "node:http"
import { readFile, readdir } from "node:fs/promises"
import { spawn } from "node:child_process"
import { PGlite } from "@electric-sql/pglite"
const db = new PGlite(),
  owner = "a0000000-0000-4000-8000-000000000001",
  other = "a0000000-0000-4000-8000-000000000002"
const base = "http://127.0.0.1:5181"
const users = [
  { id: owner, email: "owner@example.test" },
  { id: other, email: "other@example.test" },
].map((u) => ({
  ...u,
  aud: "authenticated",
  role: "authenticated",
  email_confirmed_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  app_metadata: { provider: "email" },
  user_metadata: {},
}))
const tokenFor = (id) => {
  const h = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    ),
    p = Buffer.from(
      JSON.stringify({
        iss: `${base}/auth/v1`,
        sub: id,
        aud: "authenticated",
        role: "authenticated",
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString("base64url")
  return `${h}.${p}.local-test-only`
}
const tokens = new Map(users.map((u) => [tokenFor(u.id), u]))
await db.exec(
  `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`,
)
for (const u of users)
  await db.query("insert into auth.users values($1,$2,now())", [u.id, u.email])
for (const migration of (await readdir(new URL("../supabase/migrations/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort()) {
  await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"))
}
async function rpc(name, args, role, user) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`)
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      user || "",
    ])
    const entries = Object.entries(args)
    const result = await tx.query(
      `select public.${name}(${entries.map(([key], i) => `${key}=>$${i + 1}`).join(",")}) as value`,
      entries.map(([, v]) =>
        v && typeof v === "object" ? JSON.stringify(v) : v,
      ),
    )
    return result.rows[0].value
  })
}
for (const [id, slug, name] of [
  [owner, "farmacia-central", "Farmàcia Central"],
  [other, "segon-negoci", "Segon negoci"],
]) {
  const v = await rpc(
    "ty_create_venue",
    {
      p_name: name,
      p_slug: slug,
      p_address: "Carrer Major, 12",
      p_contact: "contact@example.test",
      p_timezone: "Europe/Madrid",
    },
    "authenticated",
    id,
  )
  await rpc(
    "ty_admin_action",
    {
      p_venue: v,
      p_action: "settings",
      p_payload: {
        name,
        address: "Carrer Major, 12",
        contactEmail: "contact@example.test",
        isOpen: true,
      },
    },
    "authenticated",
    id,
  )
}
const server = createServer(async (req, res) => {
  const url = new URL(req.url, base),
    bearer = String(req.headers.authorization || "").replace(/^Bearer /, ""),
    user = tokens.get(bearer)
  res.setHeader("Access-Control-Allow-Origin", "http://127.0.0.1:5174")
  res.setHeader(
    "Access-Control-Allow-Headers",
    "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
  )
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
  res.setHeader("Content-Type", "application/json")
  if (req.method === "OPTIONS") {
    res.writeHead(204)
    return res.end()
  }
  let raw = ""
  for await (const chunk of req) raw += chunk
  let body
  try {
    body = raw ? JSON.parse(raw) : {}
  } catch {
    res.writeHead(400)
    return res.end("{}")
  }
  try {
    if (url.pathname === "/auth/v1/token") {
      const u =
        users.find((u) => u.email === body.email) ||
        (body.refresh_token ? users[0] : null)
      if (
        !u ||
        (!body.refresh_token && body.password !== "LocalTestOnly123!")
      ) {
        res.writeHead(400)
        return res.end(JSON.stringify({ msg: "Invalid credentials" }))
      }
      const token = [...tokens].find(([, v]) => v.id === u.id)[0]
      return res.end(
        JSON.stringify({
          access_token: token,
          token_type: "bearer",
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          refresh_token: `local-refresh-${u.id}`,
          user: u,
        }),
      )
    }
    if (url.pathname === "/auth/v1/user") {
      if (!user) {
        res.writeHead(401)
        return res.end("{}")
      }
      return res.end(JSON.stringify(user))
    }
    if (url.pathname === "/auth/v1/logout") {
      res.writeHead(204)
      return res.end()
    }
    if (url.pathname === "/rest/v1/ty_venues") {
      if (req.headers.apikey !== "test-server-secret") {
        res.writeHead(403)
        return res.end("{}")
      }
      return res.end("[]")
    }
    const name = url.pathname.match(/^\/rest\/v1\/rpc\/(ty_[a-z_]+)$/)?.[1]
    if (!name || Object.keys(body).some((k) => !/^p_[a-z_]+$/.test(k))) {
      res.writeHead(404)
      return res.end("{}")
    }
    const role =
      req.headers.apikey === "test-server-secret"
        ? "service_role"
        : user
          ? "authenticated"
          : "anon"
    const data = await rpc(name, body, role, user?.id)
    res.end(JSON.stringify(data))
  } catch (e) {
    res.writeHead(400)
    res.end(JSON.stringify({ code: e.code || "P0001", message: e.message }))
  }
})
server.listen(5181, "127.0.0.1", () =>
  console.log("Local test database/Auth fixture: 127.0.0.1:5181"),
)
const vite = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5174"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      SUPABASE_URL: base,
      SUPABASE_PUBLISHABLE_KEY: "test-public-key",
      SUPABASE_SECRET_KEY: "test-server-secret",
      RATE_LIMIT_SALT: "local-test-salt-not-for-production-12345",
      CRON_SECRET: "local-cron-not-for-production-12345678",
    },
  },
)
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    vite.kill(signal)
    server.close()
    void db.close().finally(() => process.exit())
  })
