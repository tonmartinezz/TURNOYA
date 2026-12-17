import test from "node:test"
import assert from "node:assert/strict"
import { acceptTicketUpdate, callEventKey } from "../src/live/calls.ts"

const first = { id: "ticket-one", status: "called", callVersion: 1, updatedAt: "2026-12-17T10:00:00Z" }
test("every repeated call has a distinct alert identity", () => {
  assert.equal(callEventKey(null), null)
  assert.equal(callEventKey({ ...first, status: "waiting" }), null)
  assert.notEqual(callEventKey(first), callEventKey({ ...first, callVersion: 2 }))
  assert.equal(callEventKey(first), callEventKey({ ...first, arrivedAt: "2026-12-17T10:01:00Z" }))
})
test("late responses from a previous call cannot overwrite a recall", () => {
  const recalled = { ...first, callVersion: 2, updatedAt: "2026-12-17T10:00:00Z" }
  assert.equal(acceptTicketUpdate(first, recalled), true)
  assert.equal(acceptTicketUpdate(recalled, { ...first, updatedAt: "2026-12-17T10:02:00Z" }), false)
  assert.equal(acceptTicketUpdate(recalled, { ...recalled, updatedAt: "2026-12-17T09:00:00Z" }), false)
  assert.equal(acceptTicketUpdate(null, recalled), true)
})
