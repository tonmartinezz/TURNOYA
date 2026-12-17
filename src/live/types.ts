export type Venue = {
  id: string
  slug: string
  name: string
  address: string
  contactEmail: string
  isOpen: boolean
  services: Service[]
}
export type Service = {
  id: string
  name: string
  description: string
  icon: "medication" | "consultation" | "orders"
  minutes: number
}
export type Ticket = {
  id: string
  code: string
  number: number
  status: "waiting" | "called" | "serving" | "completed" | "cancelled" | "no_show"
  alias: string
  serviceName: string
  venueName: string
  venueSlug: string
  counter: number | null
  arrivedAt: string | null
  callVersion?: number
  calledAt?: string | null
  ahead: number
  estimatedMinutes: number
  updatedAt: string
  isOpen: boolean
  current: { code: string; counter: number }[]
}
export type SavedTicket = {
  id?: string
  key: string
  requestId: string
  serviceId: string
  alias: string
  slug: string
}
export type AdminVenue = {
  id: string
  name: string
  slug: string
  address: string
  contact_email: string
  is_open: boolean
  timezone: string
  role: "owner" | "staff"
}
export type AdminService = {
  id: string
  name: string
  description: string
  minutes: number
  is_active: boolean
  icon: Service["icon"]
}
export type AdminTicket = {
  id: string
  code: string
  alias: string
  serviceName: string
  status: Ticket["status"]
  counter: number | null
  createdAt: string
  arrivedAt: string | null
  callVersion?: number
  calledAt?: string | null
}
export type Snapshot = {
  venue: AdminVenue
  role: "owner" | "staff"
  services: AdminService[]
  tickets: AdminTicket[]
  completed: number
  cancelled: number
  invites: { email: string; createdAt: string }[]
  members: { id: string; email: string; role: string }[]
}
