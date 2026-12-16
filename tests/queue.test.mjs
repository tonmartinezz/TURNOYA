import test from "node:test"
import assert from "node:assert/strict"
import {
  createTicket,
  advanceQueue,
  returnToQueue,
  startService,
  finishService,
  cancelTicket,
  peopleWaitingAhead,
  estimatedMinutes,
  queueProgress,
  validateTicket,
  loadTicket,
  saveTicket,
  STORAGE_KEY,
} from "../src/queue.ts"

test("medication progresses once through prealert, call, service and completion", () => {
  let t = createTicket("medication", "  Ton  ")
  assert.equal(t.alias, "Ton")
  assert.equal(peopleWaitingAhead(t), 3)
  assert.equal(estimatedMinutes(t), 8)
  t = advanceQueue(t)
  assert.equal(t.phase, "prealert")
  assert.equal(peopleWaitingAhead(t), 2)
  const old = t.currentNumber
  t = returnToQueue(t)
  assert.equal(t.currentNumber, old)
  assert.equal(t.phase, "waiting")
  t = advanceQueue(t)
  assert.equal(t.phase, "waiting")
  t = advanceQueue(t)
  t = advanceQueue(t)
  assert.equal(t.phase, "called")
  assert.equal(peopleWaitingAhead(t), 0)
  assert.equal(queueProgress(t), 100)
  assert.equal(advanceQueue(t), t)
  t = startService(t)
  assert.equal(t.phase, "serving")
  t = finishService(t)
  assert.equal(t.phase, "completed")
  assert.equal(advanceQueue(t), t)
})
test("all services work and orders are immediate", () => {
  assert.equal(estimatedMinutes(createTicket("consultation", "")), 12)
  assert.equal(createTicket("orders", "").phase, "called")
})
test("cancel closes waiting and prealert, never an attended ticket", () => {
  const t = createTicket("medication", "")
  assert.equal(cancelTicket(t).phase, "cancelled")
  assert.equal(cancelTicket(advanceQueue(t)).phase, "cancelled")
  const o = createTicket("orders", "")
  assert.equal(cancelTicket(o), o)
})
test("storage survives refresh, rejects corrupt states and resets cleanly", () => {
  const values = new Map()
  globalThis.window = {
    sessionStorage: {
      getItem: (k) => values.get(k) || null,
      setItem: (k, v) => values.set(k, v),
      removeItem: (k) => values.delete(k),
    },
  }
  const t = advanceQueue(createTicket("consultation", "Laia"))
  saveTicket(t)
  assert.deepEqual(loadTicket(), t)
  values.set(STORAGE_KEY, "{bad")
  assert.equal(loadTicket(), null)
  assert.equal(validateTicket({ ...t, currentNumber: -1 }), null)
  saveTicket(null)
  assert.equal(loadTicket(), null)
  delete globalThis.window
})
test("blocked browser storage does not crash the app", () => {
  globalThis.window = {
    sessionStorage: {
      getItem: () => {
        throw Error("blocked")
      },
      removeItem: () => {
        throw Error("blocked")
      },
    },
  }
  assert.equal(loadTicket(), null)
  assert.doesNotThrow(() => saveTicket(null))
  delete globalThis.window
})
