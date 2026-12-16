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
