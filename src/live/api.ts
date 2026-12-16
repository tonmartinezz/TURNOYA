import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { SavedTicket } from "./types"
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message)
  }
}
let authClient: Promise<SupabaseClient> | null = null
export async function api<T>(
  op: string,
  params: Record<string, string> = {},
  payload?: unknown,
  auth?: { token?: string; key?: string },
): Promise<T> {
  const query = new URLSearchParams({ op, ...params })
  const response = await fetch(`/api?${query}`, {
    method: payload === undefined ? "GET" : "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(18000),
    headers: {
      ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
      ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
      ...(auth?.key ? { "X-Ticket-Key": auth.key } : {}),
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  })
  let result
  try {
    result = await response.json()
  } catch {
    throw new ApiError(
      "UNAVAILABLE",
      "El servidor no està disponible. Torna-ho a provar.",
      response.status,
    )
  }
  if (!response.ok)
    throw new ApiError(
      result.error || "UNAVAILABLE",
      result.message || "No s’ha pogut completar l’acció.",
      response.status,
    )
  return result as T
}
export function getAuth() {
  return (authClient ??= (async () => {
    const c = await api<{ url: string; publishableKey: string }>("config")
    return createClient(c.url, c.publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
      },
    })
  })().catch((e) => {
    authClient = null
    throw e
  }))
}
export function newCredential() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("")
}
const storageKey = (slug: string) => `turnoya.live.${slug}`
export function readTicket(slug: string): SavedTicket | null {
  try {
    const t = JSON.parse(localStorage.getItem(storageKey(slug)) || "null")
    return t &&
      t.slug === slug &&
      /^[a-f0-9]{64}$/.test(t.key) &&
      typeof t.requestId === "string" &&
      typeof t.serviceId === "string"
      ? t
      : null
  } catch {
    return null
  }
}
export function keepTicket(t: SavedTicket) {
  try {
    localStorage.setItem(storageKey(t.slug), JSON.stringify(t))
    return true
  } catch {
    return false
  }
}
export function forgetTicket(slug: string) {
  try {
    localStorage.removeItem(storageKey(slug))
  } catch {
    /* In-memory operation remains possible. */
  }
}
export function message(e: unknown) {
  return e instanceof Error
    ? e.message
    : "No s’ha pogut connectar. Comprova la connexió."
}
