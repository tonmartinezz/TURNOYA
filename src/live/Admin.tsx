import { useCallback, useEffect, useState, type FormEvent } from "react"
import type { Session, SupabaseClient } from "@supabase/supabase-js"
import { api, getAuth, message } from "./api"
import type { AdminService, AdminVenue, Snapshot } from "./types"
import { Brand, ErrorBox, Notice, Page, QrPanel, usePoll } from "./shared"

function AuthForm({
  client,
  onReady,
  recovery,
}: {
  client: SupabaseClient
  onReady: () => void
  recovery: boolean
}) {
  const [mode, setMode] = useState<"login" | "signup" | "reset" | "password">(
      recovery ? "password" : "login",
    ),
    [error, setError] = useState(""),
    [info, setInfo] = useState(""),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    if (recovery) setMode("password")
  }, [recovery])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError("")
    setInfo("")
    setBusy(true)
    const f = new FormData(e.currentTarget),
      email = String(f.get("email") || ""),
      password = String(f.get("password") || "")
    try {
      if (mode === "login") {
        const { error } = await client.auth.signInWithPassword({
          email,
          password,
        })
        if (error) throw error
        onReady()
      }
      if (mode === "signup") {
        const { error } = await client.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${location.origin}/admin` },
        })
        if (error) throw error
        setInfo(
          "Revisa el correu per confirmar el compte. Després ja podràs iniciar sessió.",
        )
        setMode("login")
      }
      if (mode === "reset") {
        const { error } = await client.auth.resetPasswordForEmail(email, {
          redirectTo: `${location.origin}/admin`,
        })
        if (error) throw error
        setInfo("Si el compte existeix, rebràs les instruccions al correu.")
      }
      if (mode === "password") {
        const { error } = await client.auth.updateUser({ password })
        if (error) throw error
        setInfo("Contrasenya actualitzada.")
        onReady()
        setMode("login")
      }
    } catch (e) {
      setError(
        mode === "login"
          ? "No s’ha pogut iniciar sessió. Revisa el correu, la contrasenya i la confirmació del compte."
          : message(e),
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="auth-box">
      <h1>
        {mode === "signup"
          ? "Crea el compte del negoci"
          : mode === "reset"
            ? "Recupera l’accés"
            : mode === "password"
              ? "Nova contrasenya"
              : "Accés per a empreses"}
      </h1>
      <p>Gestiona els torns del teu establiment.</p>
      <ErrorBox text={error} />
      {info && <Notice>{info}</Notice>}
      <form onSubmit={submit}>
        {mode !== "password" && (
          <label>
            Correu electrònic
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
            />
          </label>
        )}
        {mode !== "reset" && (
          <label>
            Contrasenya
            <input
              name="password"
              type="password"
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              minLength={mode === "login" ? 1 : 12}
              required
              maxLength={128}
            />
            {mode !== "login" && <small>Com a mínim 12 caràcters.</small>}
          </label>
        )}
        <button className="primary-button" disabled={busy}>
          {busy
            ? "Un moment…"
            : mode === "login"
              ? "Entrar"
              : mode === "signup"
                ? "Crear compte"
                : mode === "reset"
                  ? "Enviar instruccions"
                  : "Desar contrasenya"}
        </button>
      </form>
      <div className="auth-links">
        <button
          onClick={() => {
            setMode(mode === "signup" ? "login" : "signup")
            setError("")
          }}
        >
          {mode === "signup" ? "Ja tinc un compte" : "Crear un compte"}
        </button>
        <button
          onClick={() => {
            setMode(mode === "reset" ? "login" : "reset")
            setError("")
          }}
        >
          {mode === "reset" ? "Tornar a entrar" : "He oblidat la contrasenya"}
        </button>
      </div>
      <p className="live-privacy">
        Registra’t només amb un correu del qual tens accés.{" "}
        <a href="/privacy">Privacitat</a>
      </p>
    </section>
  )
}
function NewVenue({
  token,
  onCreated,
}: {
  token: string
  onCreated: (id: string) => void
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("")
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    setError("")
    try {
      const r = await api<{ id: string }>(
        "admin-create",
        {},
        {
          name: f.get("name"),
          slug: f.get("slug"),
          address: f.get("address"),
          contactEmail: f.get("email"),
        },
        { token },
      )
      onCreated(r.id)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="admin-card">
      <h2>Activa un establiment</h2>
      <p>
        Començarà amb la cua tancada. Configura’l i obre-la quan estiguis
        preparat.
      </p>
      <ErrorBox text={error} />
      <form onSubmit={submit}>
        <label>
          Nom de l’establiment
          <input name="name" minLength={2} maxLength={100} required />
        </label>
        <label>
          Identificador de l’enllaç
          <input
            name="slug"
            pattern="[a-z0-9][a-z0-9-]{2,59}"
            placeholder="farmacia-central"
            minLength={3}
            maxLength={60}
            required
          />
          <small>
            Lletres minúscules, números i guions. No es pot canviar després.
          </small>
        </label>
        <label>
          Adreça
          <input name="address" maxLength={200} />
        </label>
        <label>
          Correu de contacte i privacitat
          <input type="email" name="email" required maxLength={254} />
        </label>
        <button className="primary-button" disabled={busy}>
          {busy ? "Creant…" : "Crear establiment"}
        </button>
      </form>
    </section>
  )
}
function ServiceForm({
  service,
  onSave,
  busy,
}: {
  service: AdminService
  onSave: (data: Record<string, unknown>) => void
  busy: boolean
}) {
  return (
    <form
      className="service-edit"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        onSave({
          action: "service",
          id: service.id,
          name: f.get("name"),
          description: f.get("description"),
          minutes: Number(f.get("minutes")),
          isActive: f.has("active"),
        })
      }}
    >
      <label>
        Servei
        <input
          name="name"
          defaultValue={service.name}
          minLength={2}
          maxLength={80}
          required
        />
      </label>
      <label>
        Descripció
        <input
          name="description"
          defaultValue={service.description}
          maxLength={200}
        />
      </label>
      <label>
        Minuts orientatius per atenció
        <input
          name="minutes"
          type="number"
          min="1"
          max="60"
          defaultValue={service.minutes}
          required
        />
      </label>
      <label className="check-label">
        <input
          type="checkbox"
          name="active"
          defaultChecked={service.is_active}
        />
        Disponible
      </label>
      <button className="secondary-button" disabled={busy}>
        Desar servei
      </button>
    </form>
  )
}
function Dashboard({ token, venueId }: { token: string; venueId: string }) {
  const task = useCallback(
      () =>
        api<Snapshot>("admin-snapshot", { venue: venueId }, undefined, {
          token,
        }),
      [token, venueId],
    ),
    query = usePoll(task),
    s = query.data
  const [tab, setTab] = useState("queue"),
    [counter, setCounter] = useState(1),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [info, setInfo] = useState("")
  async function action(data: Record<string, unknown>) {
    if (busy) return
    setBusy(true)
    setError("")
    setInfo("")
    try {
      await api<Snapshot>("admin-action", {}, { venue: venueId, ...data }, {
        token,
      })
      setInfo(data.action === "recall"
        ? "Torn tornat a cridar. El client veurà un avís nou i haurà de confirmar de nou l’arribada."
        : "Acció completada.")
      query.refresh()
    } catch (e) {
      setError(message(e))
      query.refresh()
    } finally {
      setBusy(false)
    }
  }
  if (!s)
    return (
      <>
        <ErrorBox text={query.error} />
        <Notice>
          {query.loading
            ? "Carregant la cua…"
            : "No s’ha pogut carregar la cua."}
        </Notice>
        <button className="secondary-button" onClick={query.refresh}>
          Tornar a provar
        </button>
      </>
    )
  const active = s.tickets.filter(
      (t) => t.status === "called" || t.status === "serving",
    ),
    waiting = s.tickets.filter((t) => t.status === "waiting"),
    queueUrl = `${location.origin}/v/${s.venue.slug}`
  return (
    <>
      <nav className="admin-tabs" aria-label="Seccions">
        <button
          aria-current={tab === "queue" ? "page" : undefined}
          onClick={() => setTab("queue")}
        >
          Cua en directe
        </button>
        <button
          aria-current={tab === "qr" ? "page" : undefined}
          onClick={() => setTab("qr")}
        >
          QR i pantalla
        </button>
        {s.role === "owner" && (
          <>
            <button
              aria-current={tab === "settings" ? "page" : undefined}
              onClick={() => setTab("settings")}
            >
              Configuració
            </button>
            <button
              aria-current={tab === "team" ? "page" : undefined}
              onClick={() => setTab("team")}
            >
              Equip
            </button>
          </>
        )}
      </nav>
      <ErrorBox text={error || query.error} />
      {info && <Notice>{info}</Notice>}
      {tab === "queue" && (
        <>
          <div className="admin-stats">
            <div>
              <strong>{waiting.length}</strong>
              <span>esperant</span>
            </div>
            <div>
              <strong>{active.length}</strong>
              <span>en atenció o cridats</span>
            </div>
            <div>
              <strong>{s.completed}</strong>
              <span>completats avui</span>
            </div>
            <div>
              <strong>{s.cancelled}</strong>
              <span>cancel·lats o absents</span>
            </div>
          </div>
          <div className="queue-toolbar">
            <span className={`queue-badge ${s.venue.is_open ? "open" : ""}`}>
              {s.venue.is_open
                ? "S’accepten torns"
                : "Entrada de torns pausada"}
            </span>
            <label>
              Taulell
              <select
                value={counter}
                onChange={(e) => setCounter(Number(e.target.value))}
              >
                {Array.from({ length: 20 }, (_, i) => (
                  <option key={i + 1}>{i + 1}</option>
                ))}
              </select>
            </label>
            <button
              className="primary-button"
              disabled={
                busy ||
                waiting.length === 0 ||
                active.some((t) => t.counter === counter)
              }
              onClick={() => action({ action: "call_next", counter })}
            >
              Cridar el següent →
            </button>
          </div>
          <div className="admin-columns">
            <section className="admin-card">
              <h2>Atenció als taulells</h2>
              {active.length === 0 && <p>No hi ha cap torn cridat.</p>}
              {active.map((t) => (
                <article className="staff-ticket" key={t.id}>
                  <div>
                    <strong>{t.code}</strong>
                    <span>
                      Taulell {t.counter} · {t.serviceName}
                    </span>
                  </div>
                  {t.alias && <p>{t.alias}</p>}
                  {(t.callVersion ?? 0) > 1 && <p>Crida repetida · Avís {(t.callVersion ?? 1)}</p>}
                  <p>
                    {t.status === "serving"
                      ? "Atenció en curs"
                      : t.arrivedAt
                        ? "El client ha confirmat l’arribada"
                        : "Esperant que arribi el client"}
                  </p>
                  <div className="staff-actions">
                    {t.status === "called" ? (
                      <>
                        <button
                          disabled={busy}
                          onClick={() =>
                            action({ action: "start", ticket: t.id })
                          }
                        >
                          Iniciar atenció
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            action({ action: "recall", ticket: t.id })
                          }
                        >
                          Tornar a cridar
                        </button>
                        <button
                          disabled={busy}
                          className="danger-text"
                          onClick={() => {
                            if (confirm(`Marcar ${t.code} com a absent?`))
                              void action({ action: "no_show", ticket: t.id })
                          }}
                        >
                          No s’ha presentat
                        </button>
                      </>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() =>
                          action({ action: "complete", ticket: t.id })
                        }
                      >
                        Finalitzar atenció
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </section>
            <section className="admin-card">
              <h2>Propers torns</h2>
              {waiting.length === 0 ? (
                <p>No hi ha persones esperant.</p>
              ) : (
                <ol className="waiting-list">
                  {waiting.map((t) => (
                    <li key={t.id}>
                      <strong>{t.code}</strong>
                      <div>
                        <span>{t.serviceName}</span>
                        {t.alias && <small>{t.alias}</small>}
                      </div>
                      <time>
                        {new Date(t.createdAt).toLocaleTimeString("ca", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
          <p className="live-privacy">
            La cua s’actualitza automàticament. Si apareix un error, conserva
            l’últim estat conegut fins a recuperar la connexió.
          </p>
        </>
      )}
      {tab === "qr" && (
        <section className="admin-card">
          <QrPanel url={queueUrl} />
          <p>
            Imprimeix el QR o mostra’l a l’entrada. És exclusiu d’aquest
            establiment.
          </p>
          <a
            className="secondary-button"
            href={`/display/${s.venue.slug}`}
            target="_blank"
            rel="noreferrer"
          >
            Obrir pantalla pública de torns ↗
          </a>
        </section>
      )}
      {tab === "settings" && s.role === "owner" && (
        <section className="admin-card">
          <h2>Dades de l’establiment</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              void action({
                action: "settings",
                name: f.get("name"),
                address: f.get("address"),
                contactEmail: f.get("email"),
                isOpen: f.has("open"),
              })
            }}
          >
            <label>
              Nom
              <input
                name="name"
                defaultValue={s.venue.name}
                minLength={2}
                maxLength={100}
                required
              />
            </label>
            <label>
              Adreça
              <input
                name="address"
                defaultValue={s.venue.address}
                maxLength={200}
              />
            </label>
            <label>
              Correu de contacte
              <input
                type="email"
                name="email"
                defaultValue={s.venue.contact_email}
                required
                maxLength={254}
              />
            </label>
            <label className="check-label">
              <input
                name="open"
                type="checkbox"
                defaultChecked={s.venue.is_open}
              />
              Acceptar torns nous
            </label>
            <button disabled={busy} className="primary-button">
              Desar configuració
            </button>
          </form>
          <h2>Serveis</h2>
          {s.services.map((service) => (
            <ServiceForm
              key={service.id}
              service={service}
              onSave={action}
              busy={busy}
            />
          ))}
        </section>
      )}
      {tab === "team" && s.role === "owner" && (
        <section className="admin-card">
          <h2>Accés del personal</h2>
          <p>
            Autoritza el correu d’un treballador. Haurà de crear un compte i
            confirmar aquest mateix correu per entrar a la cua. L’autorització
            caduca al cap de 7 dies.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              void action({ action: "invite", email: f.get("email") })
            }}
          >
            <label>
              Correu del treballador
              <input name="email" type="email" required maxLength={254} />
            </label>
            <button disabled={busy} className="primary-button">
              Autoritzar accés
            </button>
          </form>
          <h3>Personal autoritzat</h3>
          {s.members.map((m) => (
            <p key={m.id}>
              {m.email} · {m.role === "owner" ? "Propietari" : "Personal"}{" "}
              {m.role === "staff" && (
                <button
                  className="danger-text"
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Revocar l’accés d’aquest treballador?"))
                      void action({ action: "remove_staff", userId: m.id })
                  }}
                >
                  Revocar accés
                </button>
              )}
            </p>
          ))}
          <h3>Autoritzacions pendents</h3>
          {s.invites.map((i) => (
            <p key={i.email}>
              {i.email}{" "}
              <button
                className="danger-text"
                disabled={busy}
                onClick={() =>
                  action({ action: "revoke_invite", email: i.email })
                }
              >
                Revocar
              </button>
            </p>
          ))}
        </section>
      )}
    </>
  )
}
export default function Admin() {
  const [client, setClient] = useState<SupabaseClient | null>(null),
    [session, setSession] = useState<Session | null>(null),
    [error, setError] = useState(""),
    [ready, setReady] = useState(false),
    [recovery, setRecovery] = useState(false),
    [venue, setVenue] = useState(""),
    [creating, setCreating] = useState(false)
  useEffect(() => {
    let active = true,
      unsubscribe = () => {}
    getAuth()
      .then(async (c) => {
        if (!active) return
        setClient(c)
        const { data } = c.auth.onAuthStateChange((event, s) => {
          if (active) {
            setSession(s)
            if (event === "PASSWORD_RECOVERY") setRecovery(true)
          }
        })
        unsubscribe = () => data.subscription.unsubscribe()
        const {
          data: { session },
        } = await c.auth.getSession()
        if (active) {
          setSession(session)
          setReady(true)
        }
      })
      .catch((e) => {
        if (active) {
          setError(message(e))
          setReady(true)
        }
      })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])
  const loadVenues = useCallback(
      () =>
        api<AdminVenue[]>("admin-venues", {}, undefined, {
          token: session?.access_token,
        }),
      [session?.access_token],
    ),
    venues = usePoll(loadVenues, !!session && !recovery, 20000)
  useEffect(() => {
    setVenue("")
    setCreating(false)
  }, [session?.user.id])
  useEffect(() => {
    if (venues.data?.length && !venue) setVenue(venues.data[0].id)
  }, [venues.data, venue])
  return (
    <Page wide>
      <Brand>
        <a className="header-link" href="/">
          Inici
        </a>
      </Brand>
      <main className="admin-main">
        <ErrorBox text={error} />
        {!ready ? (
          <Notice>Connectant…</Notice>
        ) : !client ? (
          <>
            <h1>Servei pendent d’activació</h1>
            <p>No s’ha pogut iniciar el servei de gestió.</p>
            <button
              className="secondary-button"
              onClick={() => location.reload()}
            >
              Tornar a provar
            </button>
          </>
        ) : !session || recovery ? (
          <AuthForm
            client={client}
            recovery={recovery}
            onReady={() => {
              setRecovery(false)
              venues.refresh()
            }}
          />
        ) : (
          <>
            <div className="admin-top">
              <div>
                <p>PANELL DEL NEGOCI</p>
                <h1>
                  {venues.data?.find((v) => v.id === venue)?.name ||
                    "Els teus establiments"}
                </h1>
                <small>{session.user.email}</small>
              </div>
              <button
                className="secondary-button"
                onClick={() => {
                  void client.auth.signOut()
                  setVenue("")
                  setCreating(false)
                }}
              >
                Tancar sessió
              </button>
            </div>
            <ErrorBox text={venues.error} />
            {venues.loading && !venues.data && (
              <Notice>Carregant els establiments…</Notice>
            )}
            {venues.data && (
              <>
                <div className="venue-picker">
                  {venues.data.length > 0 && (
                    <label>
                      Establiment
                      <select
                        value={venue}
                        onChange={(e) => {
                          setVenue(e.target.value)
                          setCreating(false)
                        }}
                      >
                        {venues.data.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    className="secondary-button"
                    onClick={() => setCreating((c) => !c)}
                  >
                    {creating ? "Tornar a la cua" : "Nou establiment"}
                  </button>
                </div>
                {creating || venues.data.length === 0 ? (
                  <NewVenue
                    token={session.access_token}
                    onCreated={(id) => {
                      setVenue(id)
                      setCreating(false)
                      venues.refresh()
                    }}
                  />
                ) : (
                  venue && (
                    <Dashboard
                      key={venue}
                      token={session.access_token}
                      venueId={venue}
                    />
                  )
                )}
              </>
            )}
          </>
        )}
      </main>
    </Page>
  )
}
