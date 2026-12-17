import type { Ticket } from "./types"

export function callEventKey(ticket: Ticket | null) {
  return ticket?.status === "called"
    ? `${ticket.id}:${ticket.callVersion ?? 1}`
    : null
}

export function acceptTicketUpdate(current: Ticket | null, incoming: Ticket) {
  if (!current || current.id !== incoming.id) return true
  const previousCall = current.callVersion ?? 0
  const nextCall = incoming.callVersion ?? 0
  if (nextCall !== previousCall) return nextCall > previousCall
  return Date.parse(incoming.updatedAt) >= Date.parse(current.updatedAt)
}
