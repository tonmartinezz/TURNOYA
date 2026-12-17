import type { IncomingMessage, ServerResponse } from "node:http"
import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

type Request = IncomingMessage & { body?: unknown }
const uuid = z.string().uuid()
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{2,59}$/)
const credential = z.string().regex(/^[a-f0-9]{64}$/)
const alias = z.string().trim().max(30)
export const config = { maxDuration: 20 }
class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code)
  }
}
const messages: Record<string, string> = {
  NOT_FOUND: "No s’ha trobat aquest torn o establiment.",
  FORBIDDEN: "No tens permís per fer aquesta acció.",
  UNAUTHORIZED: "Inicia sessió de nou.",
  EMAIL_UNCONFIRMED: "Confirma el correu abans de continuar.",
  QUEUE_CLOSED: "L’establiment no accepta torns nous ara mateix.",
  QUEUE_FULL: "La cua és plena. Consulta el personal.",
  RATE_LIMITED: "S’han demanat massa torns. Torna-ho a provar més tard.",
  COUNTER_BUSY:
    "Finalitza l’atenció d’aquest taulell abans de cridar un altre torn.",
  QUEUE_EMPTY: "No hi ha torns esperant.",
  INVALID_TRANSITION: "El torn ha canviat. Actualitza la pantalla.",
  CONFLICT: "Aquesta petició ja s’ha utilitzat.",
  INVALID_SERVICE: "Aquest servei no està disponible.",
  INVALID_INPUT: "Revisa els camps del formulari.",
  CONFIGURATION_REQUIRED:
    "Falta configurar el servidor. Contacta amb l’administrador.",
  UNAVAILABLE: "No hem pogut connectar amb el servei. Torna-ho a provar.",
}
function send(res: ServerResponse, status: number, value: unknown) {
  res.statusCode = status
  res.setHeader("Content-Type", "application/json; charset=utf-8")
  res.end(JSON.stringify(value))
}
export function hashCredential(value: string) {
  return createHash("sha256").update(value).digest("hex")
}
export function requireSameOrigin(req: Request) {
  const origin = req.headers.origin
  if (origin && new URL(origin).host !== req.headers.host)
    throw new HttpError(403, "FORBIDDEN")
}
async function body(req: Request): Promise<Record<string, unknown>> {
  if (!String(req.headers["content-type"] || "").startsWith("application/json"))
    throw new HttpError(415, "INVALID_INPUT")
  let value = req.body
  if (value === undefined) {
    let raw = ""
    for await (const chunk of req) {
      raw += chunk
      if (Buffer.byteLength(raw) > 16384)
        throw new HttpError(413, "INVALID_INPUT")
    }
    try {
      value = JSON.parse(raw)
    } catch {
      throw new HttpError(400, "INVALID_INPUT")
    }
  }
  if (typeof value === "string") {
    try {
      value = JSON.parse(value)
    } catch {
      throw new HttpError(400, "INVALID_INPUT")
    }
  }
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Buffer.byteLength(JSON.stringify(value)) > 16384
  )
    throw new HttpError(400, "INVALID_INPUT")
  return value as Record<string, unknown>
}
function env() {
  const url = process.env.SUPABASE_URL,
    publishable = process.env.SUPABASE_PUBLISHABLE_KEY,
    secret = process.env.SUPABASE_SECRET_KEY,
    salt = process.env.RATE_LIMIT_SALT
  if (!url || !publishable || !secret || !salt || salt.length < 32)
    throw new HttpError(503, "CONFIGURATION_REQUIRED")
  return { url, publishable, secret, salt }
}
function client(url: string, key: string, token?: string) {
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(12000) }),
    },
  })
}
async function rpc(
  db: SupabaseClient,
  name: string,
  args: Record<string, unknown> = {},
) {
  const { data, error } = await db.rpc(name, args)
  if (error) {
    const known = Object.keys(messages).find((c) => error.message === c)
    if (known)
      throw new HttpError(
        known === "NOT_FOUND"
          ? 404
          : known === "FORBIDDEN"
            ? 403
            : known === "RATE_LIMITED"
              ? 429
              : 409,
        known,
      )
    if (error.code === "23505") throw new HttpError(409, "CONFLICT")
    if (["23514", "23502", "22P02"].includes(error.code))
      throw new HttpError(400, "INVALID_INPUT")
    // Never log tokens, aliases, raw requests, or database error details.
    console.error("TurnoYa database operation failed", {
      operation: name,
      code: error.code,
    })
    throw new HttpError(503, "UNAVAILABLE")
  }
  if (data === null) throw new HttpError(404, "NOT_FOUND")
  return data
}
function secretMatches(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

async function requireVerifiedUser(url: string, publishable: string, token: string) {
  // Verify with Supabase Auth itself; never trust a client-supplied user object.
  const response = await fetch(`${url.replace(/\/$/, "")}/auth/v1/user`, {
    headers: { apikey: publishable, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12000),
  })
  if ([400, 401, 403].includes(response.status))
    throw new HttpError(401, "UNAUTHORIZED")
  if (!response.ok) throw new HttpError(503, "UNAVAILABLE")
  const result = z.object({
    id: uuid,
    email_confirmed_at: z.string().nullable().optional(),
  }).safeParse(await response.json())
  if (!result.success) throw new HttpError(503, "UNAVAILABLE")
  if (!result.data.email_confirmed_at)
    throw new HttpError(403, "EMAIL_UNCONFIRMED")
}

export default async function handler(req: Request, res: ServerResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Referrer-Policy", "no-referrer")
  try {
    const url = new URL(req.url || "/api", "http://localhost"),
      op = url.searchParams.get("op") || "health"
    if (!["GET", "POST"].includes(req.method || ""))
      throw new HttpError(405, "INVALID_INPUT")
    requireSameOrigin(req)
    const conf = env(),
      publicDb = client(conf.url, conf.publishable)
    if (op === "config" && req.method === "GET")
      return send(res, 200, { url: conf.url, publishableKey: conf.publishable })
    if (op === "health" && req.method === "GET") {
      const { error } = await client(conf.url, conf.secret)
        .rpc("ty_public_venue", { p_slug: "turnoya-health-check" })
      return send(res, error ? 503 : 200, { ready: !error })
    }
    if (op === "venue" && req.method === "GET")
      return send(
        res,
        200,
        await rpc(publicDb, "ty_public_venue", {
          p_slug: slug.parse(url.searchParams.get("slug")),
        }),
      )
    if (op === "display" && req.method === "GET")
      return send(
        res,
        200,
        await rpc(publicDb, "ty_display", {
          p_slug: slug.parse(url.searchParams.get("slug")),
        }),
      )
    if (op === "ticket" && req.method === "GET")
      return send(
        res,
        200,
        await rpc(client(conf.url, conf.secret), "ty_customer_ticket", {
          p_ticket: uuid.parse(url.searchParams.get("id")),
          p_hash: hashCredential(credential.parse(req.headers["x-ticket-key"])),
          p_action: "read",
        }),
      )
    if (op === "cleanup" && req.method === "GET") {
      const cron = process.env.CRON_SECRET
      if (
        !cron ||
        cron.length < 32 ||
        !secretMatches(
          String(req.headers.authorization || ""),
          `Bearer ${cron}`,
        )
      )
        throw new HttpError(401, "UNAUTHORIZED")
      const { error } = await client(conf.url, conf.secret).rpc("ty_cleanup")
      if (error) throw new HttpError(503, "UNAVAILABLE")
      return send(res, 200, { ok: true })
    }
    const payload = req.method === "POST" ? await body(req) : {}
    if (op === "create-ticket" && req.method === "POST") {
      const p = z
        .object({
          slug,
          serviceId: uuid,
          alias,
          requestId: uuid,
          key: credential,
        })
        .strict()
        .parse(payload)
      const ip = process.env.VERCEL
        ? String(
            req.headers["x-vercel-forwarded-for"] ||
              req.socket.remoteAddress ||
              "unknown",
          )
            .split(",")[0]
            .trim()
        : req.socket.remoteAddress || "local"
      const ipHash = createHmac("sha256", conf.salt).update(ip).digest("hex")
      return send(
        res,
        201,
        await rpc(client(conf.url, conf.secret), "ty_create_ticket", {
          p_slug: p.slug,
          p_service: p.serviceId,
          p_alias: p.alias,
          p_request: p.requestId,
          p_hash: hashCredential(p.key),
          p_ip_hash: ipHash,
        }),
      )
    }
    if (op === "ticket-action" && req.method === "POST") {
      const p = z
        .object({
          id: uuid,
          action: z.enum(["cancel", "arrive"]),
          callVersion: z.number().int().positive().optional(),
        })
        .strict()
        .parse(payload)
      if (p.action === "arrive" && p.callVersion !== undefined)
        return send(res, 200, await rpc(client(conf.url, conf.secret), "ty_confirm_arrival", {
          p_ticket: p.id,
          p_hash: hashCredential(credential.parse(req.headers["x-ticket-key"])),
          p_call_version: p.callVersion,
        }))
      return send(
        res,
        200,
        await rpc(client(conf.url, conf.secret), "ty_customer_ticket", {
          p_ticket: p.id,
          p_hash: hashCredential(credential.parse(req.headers["x-ticket-key"])),
          p_action: p.action,
        }),
      )
    }
    if (!op.startsWith("admin-")) throw new HttpError(404, "NOT_FOUND")
    const token = String(req.headers.authorization || "").match(
      /^Bearer (.+)$/,
    )?.[1]
    if (!token) throw new HttpError(401, "UNAUTHORIZED")
    await requireVerifiedUser(conf.url, conf.publishable, token)
    const db = client(conf.url, conf.publishable, token)
    if (op === "admin-venues" && req.method === "GET")
      return send(res, 200, await rpc(db, "ty_list_venues"))
    if (op === "admin-snapshot" && req.method === "GET")
      return send(
        res,
        200,
        await rpc(db, "ty_admin_snapshot", {
          p_venue: uuid.parse(url.searchParams.get("venue")),
        }),
      )
    if (op === "admin-create" && req.method === "POST") {
      const p = z
        .object({
          name: z.string().trim().min(2).max(100),
          slug,
          address: z.string().trim().max(200),
          contactEmail: z.email(),
          timezone: z.string().default("Europe/Madrid"),
        })
        .strict()
        .parse(payload)
      return send(res, 201, {
        id: await rpc(db, "ty_create_venue", {
          p_name: p.name,
          p_slug: p.slug,
          p_address: p.address,
          p_contact: p.contactEmail,
          p_timezone: p.timezone,
        }),
      })
    }
    if (op === "admin-action" && req.method === "POST") {
      const common = { venue: uuid }
      const p = z
        .discriminatedUnion("action", [
          z
            .object({
              ...common,
              action: z.literal("call_next"),
              counter: z.number().int().min(1).max(20),
            })
            .strict(),
          z
            .object({
              ...common,
              action: z.enum(["start", "complete", "no_show", "recall"]),
              ticket: uuid,
            })
            .strict(),
          z
            .object({
              ...common,
              action: z.literal("settings"),
              name: z.string().trim().min(2).max(100),
              address: z.string().trim().max(200),
              contactEmail: z.email(),
              isOpen: z.boolean(),
            })
            .strict(),
          z
            .object({
              ...common,
              action: z.literal("service"),
              id: uuid,
              name: z.string().trim().min(2).max(80),
              description: z.string().trim().max(200),
              minutes: z.number().int().min(1).max(60),
              isActive: z.boolean(),
            })
            .strict(),
          z
            .object({
              ...common,
              action: z.enum(["invite", "revoke_invite"]),
              email: z.email().max(254),
            })
            .strict(),
          z
            .object({
              ...common,
              action: z.literal("remove_staff"),
              userId: uuid,
            })
            .strict(),
        ])
        .parse(payload)
      const { venue, action, ...data } = p
      return send(
        res,
        200,
        await rpc(db, "ty_admin_action", {
          p_venue: venue,
          p_action: action,
          p_ticket: "ticket" in data ? data.ticket : null,
          p_payload: data,
        }),
      )
    }
    throw new HttpError(405, "INVALID_INPUT")
  } catch (error) {
    const e =
      error instanceof HttpError
        ? error
        : error instanceof z.ZodError
          ? new HttpError(400, "INVALID_INPUT")
          : new HttpError(503, "UNAVAILABLE")
    if (e.status === 429) res.setHeader("Retry-After", "600")
    send(res, e.status, {
      error: e.code,
      message: messages[e.code] || "No s’ha pogut completar l’acció.",
    })
  }
}
