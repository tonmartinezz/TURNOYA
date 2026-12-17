import test from "node:test"
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import handler, { hashCredential, requireSameOrigin } from "../api/index.ts"
function request(method = "GET", path = "/api?op=config", headers = {}) {
  return Object.assign(new EventEmitter(), {
    method,
    url: path,
    headers: { host: "turnoya.test", ...headers },
    socket: { remoteAddress: "127.0.0.1" },
  })
}
function response() {
  return {
    statusCode: 0,
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v
    },
    end(raw) {
      this.value = JSON.parse(raw)
    },
  }
}
test("missing configuration fails closed instead of returning a simulated queue", async () => {
  const r = response()
  await handler(request(), r)
  assert.equal(r.statusCode, 503)
  assert.equal(r.value.error, "CONFIGURATION_REQUIRED")
  assert.equal(r.headers["Cache-Control"], "no-store")
})
test("cross-origin state-changing requests are denied", () => {
  assert.throws(
    () =>
      requireSameOrigin(
        request("POST", "/api", { origin: "https://evil.example" }),
      ),
    /FORBIDDEN/,
  )
  assert.doesNotThrow(() =>
    requireSameOrigin(
      request("POST", "/api", { origin: "https://turnoya.test" }),
    ),
  )
})
test("capabilities are hashed before database operations", () => {
  assert.match(hashCredential("a".repeat(64)), /^[a-f0-9]{64}$/)
  assert.notEqual(hashCredential("a".repeat(64)), "a".repeat(64))
})

function configuredEnvironment(t) {
  const values = {
    SUPABASE_URL: "https://turnoya-test.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
    SUPABASE_SECRET_KEY: "test-server-secret",
    RATE_LIMIT_SALT: "test-rate-salt-which-is-at-least-32-characters",
  }
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]]),
  )
  Object.assign(process.env, values)
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  return values
}

test("health works with RPC-only database access and fails closed on outages", async (t) => {
  const values = configuredEnvironment(t)
  let unavailable = false
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(String(input))
    assert.equal(url.origin, values.SUPABASE_URL)
    assert.equal(new Headers(init.headers).get("apikey"), values.SUPABASE_SECRET_KEY)
    const isRpc = url.pathname === "/rest/v1/rpc/ty_public_venue"
    return new Response(
      isRpc && !unavailable ? "null" : JSON.stringify({ code: "42501", message: "permission denied" }),
      {
        status: isRpc && !unavailable ? 200 : 403,
        headers: { "Content-Type": "application/json" },
      },
    )
  })
  const ready = response()
  await handler(request("GET", "/api?op=health"), ready)
  assert.equal(ready.statusCode, 200)
  assert.deepEqual(ready.value, { ready: true })
  unavailable = true
  const failed = response()
  await handler(request("GET", "/api?op=health"), failed)
  assert.equal(failed.statusCode, 503)
  assert.deepEqual(failed.value, { ready: false })
})

test("staff API verifies tokens and email with Auth before accessing queue data", async (t) => {
  const values = configuredEnvironment(t)
  const token = "test-access-token"
  let authStatus = 200
  let user = {
    id: "9d8e8558-f9b1-42b9-9f22-60ed4d6d6c9e",
    email_confirmed_at: "2026-12-17T10:00:00Z",
  }
  let dataCalls = 0
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(String(input))
    const headers = new Headers(init.headers)
    assert.equal(url.origin, values.SUPABASE_URL)
    assert.equal(headers.get("apikey"), values.SUPABASE_PUBLISHABLE_KEY)
    assert.equal(headers.get("authorization"), `Bearer ${token}`)
    if (url.pathname === "/auth/v1/user")
      return Response.json(user, { status: authStatus })
    assert.equal(url.pathname, "/rest/v1/rpc/ty_list_venues")
    dataCalls++
    return Response.json([])
  })
  async function check(status, error) {
    const r = response()
    await handler(request("GET", "/api?op=admin-venues", {
      authorization: `Bearer ${token}`,
    }), r)
    assert.equal(r.statusCode, status)
    if (error) assert.equal(r.value.error, error)
    else assert.deepEqual(r.value, [])
  }
  authStatus = 401
  await check(401, "UNAUTHORIZED")
  authStatus = 503
  await check(503, "UNAVAILABLE")
  authStatus = 200
  user = { ...user, email_confirmed_at: null }
  await check(403, "EMAIL_UNCONFIRMED")
  user = { id: "invalid-user-shape" }
  await check(503, "UNAVAILABLE")
  assert.equal(dataCalls, 0)
  user = {
    id: "9d8e8558-f9b1-42b9-9f22-60ed4d6d6c9e",
    email_confirmed_at: "2026-12-17T10:00:00Z",
  }
  await check(200)
  assert.equal(dataCalls, 1)
})
