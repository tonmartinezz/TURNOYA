export type ServiceId = "medication" | "consultation" | "orders"
export type TicketPhase =
  | "waiting"
  | "prealert"
  | "called"
  | "serving"
  | "completed"
  | "cancelled"

export type Service = {
  id: ServiceId
  title: string
  description: string
  estimate: number
  immediate: boolean
  icon: "medication" | "consultation" | "orders"
}

export type TicketState = {
  version: 1
  phase: TicketPhase
  serviceId: ServiceId
  alias: string
  ticketNumber: 24
  currentNumber: number
  initialNumber: 20
  prealertShown: boolean
}

export const SERVICES: Service[] = [
  {
    id: "medication",
    title: "Recollida de medicació",
    description: "Recull la medicació preparada o amb recepta.",
    estimate: 8,
    immediate: false,
    icon: "medication",
  },
  {
    id: "consultation",
    title: "Consulta farmacèutica",
    description: "Resol dubtes amb l’equip de la farmàcia.",
    estimate: 12,
    immediate: false,
    icon: "consultation",
  },
  {
    id: "orders",
    title: "Recollida de comandes",
    description: "Comandes preparades per recollir al taulell.",
    estimate: 0,
    immediate: true,
    icon: "orders",
  },
]

export const STORAGE_KEY = "turnoya.demo.ticket.v1"

export function getService(serviceId: ServiceId): Service {
  return SERVICES.find((service) => service.id === serviceId) ?? SERVICES[0]
}

export function createTicket(serviceId: ServiceId, alias: string): TicketState {
  const service = getService(serviceId)

  return {
    version: 1,
    phase: service.immediate ? "called" : "waiting",
    serviceId,
    alias: alias.trim().slice(0, 30),
    ticketNumber: 24,
    currentNumber: service.immediate ? 24 : 20,
    initialNumber: 20,
    prealertShown: service.immediate,
  }
}

export function peopleWaitingAhead(ticket: TicketState): number {
  return Math.max(0, ticket.ticketNumber - ticket.currentNumber - 1)
}

export function remainingTurns(ticket: TicketState): number {
  return Math.max(0, ticket.ticketNumber - ticket.currentNumber)
}

export function estimatedMinutes(ticket: TicketState): number {
  const service = getService(ticket.serviceId)
  if (service.immediate || remainingTurns(ticket) === 0) return 0
  return Math.max(1, Math.ceil((service.estimate * remainingTurns(ticket)) / 4))
}

export function queueProgress(ticket: TicketState): number {
  const total = ticket.ticketNumber - ticket.initialNumber
  const advanced = ticket.currentNumber - ticket.initialNumber
  return Math.min(100, Math.max(0, Math.round((advanced / total) * 100)))
}

export function advanceQueue(ticket: TicketState): TicketState {
  if (ticket.phase !== "waiting" && ticket.phase !== "prealert") return ticket

  const currentNumber = Math.min(ticket.ticketNumber, ticket.currentNumber + 1)
  if (currentNumber === ticket.ticketNumber) {
    return { ...ticket, currentNumber, phase: "called" }
  }

  const peopleAhead = Math.max(0, ticket.ticketNumber - currentNumber - 1)
  const shouldPrealert = !ticket.prealertShown && peopleAhead === 2

  return {
    ...ticket,
    currentNumber,
    phase: shouldPrealert ? "prealert" : "waiting",
    prealertShown: ticket.prealertShown || shouldPrealert,
  }
}

export function returnToQueue(ticket: TicketState): TicketState {
  return ticket.phase === "prealert" ? { ...ticket, phase: "waiting" } : ticket
}

export function startService(ticket: TicketState): TicketState {
  return ticket.phase === "called" ? { ...ticket, phase: "serving" } : ticket
}

export function finishService(ticket: TicketState): TicketState {
  return ticket.phase === "serving" ? { ...ticket, phase: "completed" } : ticket
}

export function cancelTicket(ticket: TicketState): TicketState {
  return ticket.phase === "waiting" || ticket.phase === "prealert"
    ? { ...ticket, phase: "cancelled" }
    : ticket
}

function isServiceId(value: unknown): value is ServiceId {
  return SERVICES.some((service) => service.id === value)
}

function isTicketPhase(value: unknown): value is TicketPhase {
  return ["waiting", "prealert", "called", "serving", "completed", "cancelled"].includes(
    String(value),
  )
}

export function validateTicket(value: unknown): TicketState | null {
  if (!value || typeof value !== "object") return null
  const ticket = value as Partial<TicketState>

  if (
    ticket.version !== 1 ||
    !isTicketPhase(ticket.phase) ||
    !isServiceId(ticket.serviceId) ||
    typeof ticket.alias !== "string" ||
    ticket.alias.length > 30 ||
    ticket.ticketNumber !== 24 ||
    ticket.initialNumber !== 20 ||
    !Number.isInteger(ticket.currentNumber) ||
    Number(ticket.currentNumber) < 20 ||
    Number(ticket.currentNumber) > 24 ||
    typeof ticket.prealertShown !== "boolean"
  ) {
    return null
  }

  const service = getService(ticket.serviceId)
  const currentNumber = Number(ticket.currentNumber)
  const phaseAtEnd = ["called", "serving", "completed"].includes(ticket.phase)

  if (
    (service.immediate && currentNumber !== 24) ||
    (phaseAtEnd && currentNumber !== 24) ||
    (ticket.phase === "prealert" && (currentNumber !== 21 || !ticket.prealertShown)) ||
    (ticket.phase === "waiting" && currentNumber >= 24)
  ) {
    return null
  }

  return ticket as TicketState
}

export function loadTicket(): TicketState | null {
  if (typeof window === "undefined") return null

  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const ticket = validateTicket(JSON.parse(raw))
    if (!ticket) window.sessionStorage.removeItem(STORAGE_KEY)
    return ticket
  } catch {
    return null
  }
}

export function saveTicket(ticket: TicketState | null): void {
  if (typeof window === "undefined") return

  try {
    if (ticket) {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(ticket))
    } else {
      window.sessionStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // The prototype remains usable if session storage is unavailable.
  }
}
