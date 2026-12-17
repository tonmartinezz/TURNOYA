import { useCallback, useEffect, useRef, useState } from "react"
import {
  api,
  forgetTicket,
  keepTicket,
  message,
  newCredential,
  readTicket,
} from "./api"
import type { SavedTicket, Ticket, Venue } from "./types"
import CallAlert from "./CallAlert"
import { acceptTicketUpdate } from "./calls"
import {
  Brand,
  ErrorBox,
  Notice,
  Page,
  useAnnouncement,
  usePoll,
} from "./shared"

export default function Customer({ slug }: { slug: string }) {
  const [saved, setSaved] = useState<SavedTicket | null>(() =>
      readTicket(slug),
    ),
    [ticket, setTicket] = useState<Ticket | null>(null),
    [selected, setSelected] = useState(""),
    [alias, setAlias] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [storageWarning, setStorageWarning] = useState(false),
    [cancel, setCancel] = useState(false),
    [guide, setGuide] = useState(false)
  const loadVenue = useCallback(() => api<Venue>("venue", { slug }), [slug]),
    venueQuery = usePoll(loadVenue, true, 15000)
  const venue = venueQuery.data
  const inFlight = useRef(false),
    dialogRef = useRef<HTMLDialogElement>(null)
  const fetchTicket = useCallback(
    () =>
      api<Ticket>("ticket", { id: saved?.id || "" }, undefined, {
        key: saved?.key,
      }),
    [saved?.id, saved?.key],
  )
  const ticketQuery = usePoll(fetchTicket, !!saved?.id && !!venue)
  useEffect(() => {
    const t = ticketQuery.data
    if (t)
      setTicket((current) =>
        acceptTicketUpdate(current, t)
          ? t
          : current,
      )
  }, [ticketQuery.data])
  useEffect(() => {
    if (ticket?.status !== "waiting") setCancel(false)
  }, [ticket?.status])
  useEffect(() => {
    if (cancel) dialogRef.current?.showModal()
    else dialogRef.current?.close()
  }, [cancel])
  useEffect(() => {
    if (venue && !selected) setSelected(venue.services[0]?.id || "")
  }, [venue, selected])
  const announce = useAnnouncement(
    ticket
      ? `${ticket.code}: ${ticket.status}. ${ticket.ahead} persones davant. Crida ${ticket.callVersion ?? 0}.`
      : "",
  )
  async function create() {
    if (inFlight.current || !venue) return
    inFlight.current = true
    setBusy(true)
    setError("")
    const request =
      saved && !saved.id
        ? saved
        : {
            slug,
            serviceId: selected,
            alias,
            requestId: crypto.randomUUID(),
            key: newCredential(),
          }
    setSaved(request)
    if (!keepTicket(request)) setStorageWarning(true)
    try {
      const t = await api<Ticket>("create-ticket", {}, request)
      const state = { ...request, id: t.id }
      setSaved(state)
      setTicket(t)
      if (!keepTicket(state)) setStorageWarning(true)
    } catch (e) {
      setError(message(e))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  async function action(action: "cancel" | "arrive") {
    if (!ticket || !saved || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError("")
    try {
      setTicket(
        await api<Ticket>("ticket-action", {}, {
          id: ticket.id,
          action,
          ...(action === "arrive" && ticket.callVersion ? { callVersion: ticket.callVersion } : {}),
        }, {
          key: saved.key,
        }),
      )
      setCancel(false)
      ticketQuery.refresh()
    } catch (e) {
      setError(message(e))
      ticketQuery.refresh()
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  function home() {
    forgetTicket(slug)
    setSaved(null)
    setTicket(null)
    setError("")
  }
  const terminal =
    ticket && ["completed", "cancelled", "no_show"].includes(ticket.status)
  if (!venue) {
    const notFound = venueQuery.errorStatus === 404
    return (
      <Page>
        <div className="phone-frame">
          <section className="screen">
            <Brand />
            <main className="screen-content live-content">
              {venueQuery.loading ? (
                <Notice>Connectant amb l’establiment…</Notice>
              ) : (
                <>
                  <h1>
                    {notFound
                      ? "No hem trobat aquest establiment"
                      : "No podem obrir aquesta cua"}
                  </h1>
                  <ErrorBox text={venueQuery.error} />
                  <p>
                    {notFound
                      ? "Comprova l’identificador del comerç o torna a escanejar el QR."
                      : "Espera uns instants i torna-ho a provar."}
                  </p>
                  <a className="primary-button" href="/">
                    Tornar a posar l’identificador
                  </a>
                  <button
                    className="secondary-button"
                    onClick={venueQuery.refresh}
                  >
                    Tornar a provar
                  </button>
                </>
              )}
            </main>
          </section>
        </div>
      </Page>
    )
  }
  return (
    <Page>
      <div className="phone-frame">
        <section className="screen">
          <Brand name={venue?.name} address={venue?.address}>
            <button className="header-link" onClick={() => setGuide((g) => !g)}>
              {guide ? "Tornar" : "Com funciona"}
            </button>
          </Brand>
          <main className="screen-content live-content">
            <ErrorBox text={error || ticketQuery.error || venueQuery.error} />
            {storageWarning && (
              <Notice>
                El navegador no permet guardar el torn. Mantén aquesta pàgina
                oberta per no perdre l’accés.
              </Notice>
            )}
            {guide ? (
              <>
                <h1>Com funciona</h1>
                <ol className="live-guide">
                  <li>Selecciona el servei i demana un torn.</li>
                  <li>
                    Consulta les persones que tens davant. El temps és una
                    estimació.
                  </li>
                  <li>
                    Quan el personal cridi el teu número, ves al taulell
                    indicat.
                  </li>
                  <li>Pots cancel·lar mentre esperes.</li>
                </ol>
                <Notice>
                  Els avisos apareixen en aquesta pàgina. Mantén-la oberta; no
                  s’envien SMS ni avisos amb l’app tancada.
                </Notice>
                <button
                  className="secondary-button"
                  onClick={() => setGuide(false)}
                >
                  Tornar al torn
                </button>
              </>
            ) : !ticket ? (
              <>
                <div className="screen-heading">
                  <p>SELECCIONA UN SERVEI</p>
                  <h1>Què necessites avui?</h1>
                  <span>Tria una opció per obtenir el teu torn.</span>
                </div>
                {venue && !venue.isOpen && (
                  <Notice>
                    Ara no s’accepten torns nous. Consulta el personal de
                    l’establiment.
                  </Notice>
                )}
                <div
                  className="service-list"
                  role="group"
                  aria-label="Serveis disponibles"
                >
                  {venue?.services.map((s) => (
                    <button
                      type="button"
                      className={`service-card ${
                        selected === s.id ? "service-card--selected" : ""
                      }`}
                      aria-pressed={selected === s.id}
                      key={s.id}
                      onClick={() => setSelected(s.id)}
                      disabled={!!saved || busy}
                    >
                      <span className="service-icon" aria-hidden="true">
                        {s.icon === "medication"
                          ? "✚"
                          : s.icon === "orders"
                            ? "▣"
                            : "◇"}
                      </span>
                      <span className="service-copy">
                        <strong>{s.name}</strong>
                        <span>{s.description}</span>
                      </span>
                      <span className="radio-mark" aria-hidden="true">
                        {selected === s.id && <i />}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="alias-field">
                  <label htmlFor="live-alias">Nom o àlies (opcional)</label>
                  <input
                    id="live-alias"
                    value={saved?.alias ?? alias}
                    disabled={!!saved || busy}
                    onChange={(e) => setAlias(e.target.value)}
                    maxLength={30}
                    autoComplete="off"
                    placeholder="Per exemple, Laia"
                  />
                  <small>
                    No hi escriguis dades mèdiques ni informació sensible.
                  </small>
                </div>
                {saved && !saved.id && (
                  <Notice>
                    Hi ha una petició pendent. El botó la recupera sense demanar
                    un altre número.
                  </Notice>
                )}
                <button
                  className="primary-button"
                  onClick={create}
                  disabled={
                    busy || !venue || !selected || (!venue.isOpen && !saved)
                  }
                >
                  {busy
                    ? "Confirmant el torn…"
                    : saved
                      ? "Recuperar la petició"
                      : "Agafar torn →"}
                </button>
              </>
            ) : (
              <>
                <div className="screen-heading">
                  <p>
                    {ticket.status === "waiting"
                      ? "SEGUIMENT DEL TORN"
                      : ticket.status === "called"
                        ? (ticket.callVersion ?? 1) > 1 ? "T’HAN TORNAT A CRIDAR" : "ÉS EL TEU TORN"
                        : ticket.status === "serving"
                          ? "ATENCIÓ EN CURS"
                          : "TORN TANCAT"}
                  </p>
                  <h1>{ticket.code}</h1>
                  <span>{ticket.serviceName}</span>
                </div>
                <div className="ticket-summary">
                  <div>
                    <span>Establiment</span>
                    <strong>{ticket.venueName}</strong>
                  </div>
                  {ticket.alias && (
                    <div>
                      <span>Àlies</span>
                      <strong>{ticket.alias}</strong>
                    </div>
                  )}
                </div>
                <CallAlert ticket={ticket} />
                {ticket.status === "waiting" && (
                  <>
                    <div className="queue-card">
                      <div className="live-number">{ticket.ahead}</div>
                      <h2>
                        {ticket.ahead === 1
                          ? "persona davant"
                          : "persones davant"}
                      </h2>
                      <p>
                        {ticket.estimatedMinutes
                          ? `Espera orientativa: ~${ticket.estimatedMinutes} min`
                          : "El personal et cridarà aviat."}
                      </p>
                      {ticket.current.length > 0 && (
                        <p>
                          Ara s’atén:{" "}
                          {ticket.current
                            .map((t) => `${t.code} · Taulell ${t.counter}`)
                            .join(" / ")}
                        </p>
                      )}
                    </div>
                    {ticket.ahead <= 2 && (
                      <Notice>
                        {ticket.ahead === 0
                          ? "Ja ets el següent."
                          : "Ja falta poc."}{" "}
                        Prepara’t per anar al taulell.
                      </Notice>
                    )}
                    <button
                      className="secondary-button danger-text"
                      disabled={busy}
                      onClick={() => setCancel(true)}
                    >
                      Cancel·lar torn
                    </button>
                  </>
                )}
                {ticket.status === "called" && (
                  <div className="counter-card">
                    <span>DIRIGEIX-TE A</span>
                    <strong>Taulell {ticket.counter}</strong>
                    <button
                      className="primary-button"
                      onClick={() => action("arrive")}
                      disabled={busy || !!ticket.arrivedAt}
                    >
                      {ticket.arrivedAt
                        ? "Arribada confirmada"
                        : "Ja soc al taulell"}
                    </button>
                    <p>El personal iniciarà l’atenció.</p>
                  </div>
                )}
                {ticket.status === "serving" && (
                  <div className="counter-card">
                    <strong>Taulell {ticket.counter}</strong>
                    <p>T’estem atenent. No cal fer res més.</p>
                  </div>
                )}
                {terminal && (
                  <>
                    <Notice>
                      {ticket.status === "completed"
                        ? "L’atenció ha finalitzat. Gràcies!"
                        : ticket.status === "cancelled"
                          ? "Has cancel·lat el torn."
                          : "Aquest torn ja no està actiu. Consulta el personal si necessites ajuda."}
                    </Notice>
                    <button className="primary-button" onClick={home}>
                      Tornar a l’inici
                    </button>
                  </>
                )}
                {!terminal && (
                  <Notice>
                    Mantén la pàgina oberta per veure els canvis. Si perds la
                    connexió, conservem l’última informació i tornem a
                    connectar.
                  </Notice>
                )}
              </>
            )}
            {venue && (
              <p className="live-privacy">
                El responsable de les dades és {venue.name}. Contacte:{" "}
                <a href={`mailto:${venue.contactEmail}`}>
                  {venue.contactEmail}
                </a>
                . Utilitzem l’àlies només per gestionar l’atenció; s’esborra al
                cap de 7 dies de tancar el torn.{" "}
                <a href="/privacy">Privacitat</a>
              </p>
            )}
            {announce}
          </main>
        </section>
      </div>
      <dialog
        ref={dialogRef}
        className="cancel-dialog live-dialog"
        onCancel={(e) => {
          e.preventDefault()
          if (!busy) setCancel(false)
        }}
        aria-labelledby="cancel-live"
      >
        <h2 id="cancel-live">Vols cancel·lar el torn?</h2>
        <p>Perdràs el lloc a la cua.</p>
        <div>
          <button
            autoFocus
            className="primary-button"
            onClick={() => setCancel(false)}
            disabled={busy}
          >
            Continuar esperant
          </button>
          <button
            className="secondary-button danger-text"
            onClick={() => action("cancel")}
            disabled={busy}
          >
            Sí, cancel·lar
          </button>
        </div>
      </dialog>
    </Page>
  )
}
