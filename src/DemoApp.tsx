import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import {
  SERVICES,
  advanceQueue,
  cancelTicket,
  createTicket,
  estimatedMinutes,
  finishService,
  getService,
  loadTicket,
  peopleWaitingAhead,
  queueProgress,
  remainingTurns,
  returnToQueue,
  saveTicket,
  startService,
  type Service,
  type ServiceId,
  type TicketState,
} from "./queue"

function Icon({
  name,
  size = 20,
}: {
  name:
    | Service["icon"]
    | "location"
    | "clock"
    | "shield"
    | "info"
    | "check"
    | "bell"
    | "users"
    | "counter"
    | "close"
    | "arrow"
    | "guide"
  size?: number
}) {
  const paths: Record<string, ReactNode> = {
    medication: (
      <>
        <rect x="4" y="8" width="16" height="8" rx="4" />
        <path d="m8 9 8 6" />
      </>
    ),
    consultation: (
      <>
        <path d="M12 21a9 9 0 1 0-8-4l-1 4 4-1a9 9 0 0 0 5 1Z" />
        <path d="M9 9h6M12 6v6" />
      </>
    ),
    orders: (
      <>
        <path d="M5 8v12h14V8M4 8l2-4h12l2 4" />
        <path d="M9 12h6" />
      </>
    ),
    location: (
      <>
        <path d="M20 10c0 5.5-8 11-8 11s-8-5.5-8-11a8 8 0 1 1 16 0Z" />
        <circle cx="12" cy="10" r="2.5" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    shield: (
      <>
        <path d="M12 3 20 6v5.5c0 5-3.3 8.2-8 10.5-4.7-2.3-8-5.5-8-10.5V6l8-3Z" />
        <path d="m8.5 12 2.3 2.3 4.8-4.8" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6M12 7.5v.1" />
      </>
    ),
    check: <path d="m5 12 4.5 4.5L19 7" />,
    bell: (
      <>
        <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 8.5h18C21 16 18 16 18 9Z" />
        <path d="M10 21h4" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 19c0-4 2.5-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M17 13c2.5.5 4 2.5 4 5" />
      </>
    ),
    counter: (
      <>
        <path d="M4 8h16v11H4zM2 19h20" />
        <path d="M8 8V5h8v3M8 13h8" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
    arrow: <path d="M5 12h14M14 7l5 5-5 5" />,
    guide: (
      <>
        <path d="M4 5.5A3.5 3.5 0 0 1 7.5 2H11v18H7.5A3.5 3.5 0 0 0 4 23V5.5ZM20 5.5A3.5 3.5 0 0 0 16.5 2H13v18h3.5a3.5 3.5 0 0 1 3.5 3V5.5Z" />
      </>
    ),
  }

  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}

function AppHeader({
  onGuide,
  showGuideLink = false,
}: {
  onGuide: () => void
  showGuideLink?: boolean
}) {
  return (
    <>
      <header className="app-header">
        <div className="brand-row">
          <div className="brand">
            <span>TY</span>
            <strong>TurnoYa</strong>
          </div>
          <span className="prototype-badge">Mode demo</span>
        </div>
        <div className="venue-row">
          <span className="venue-icon">
            <Icon name="location" size={17} />
          </span>
          <div>
            <strong>Farmàcia Central</strong>
            <span>Carrer Major, 12 · Establiment fictici</span>
          </div>
          {showGuideLink && (
            <button className="header-link" type="button" onClick={onGuide}>
              Com funciona
            </button>
          )}
        </div>
      </header>
    </>
  )
}

function ScreenHeading({
  eyebrow,
  title,
  children,
  headingRef,
}: {
  eyebrow: string
  title: string
  children?: ReactNode
  headingRef: RefObject<HTMLHeadingElement | null>
}) {
  return (
    <div className="screen-heading">
      <p>{eyebrow}</p>
      <h1 ref={headingRef} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </div>
  )
}

function DemoControls({
  ticket,
  onAdvance,
  onFinish,
  onReset,
}: {
  ticket: TicketState | null
  onAdvance: () => void
  onFinish: () => void
  onReset: () => void
}) {
  const canAdvance = ticket?.phase === "waiting" || ticket?.phase === "prealert"
  const canFinish = ticket?.phase === "serving"

  return (
    <details className="demo-controls">
      <summary>Controls de demostració</summary>
      <div>
        {canAdvance && (
          <button type="button" onClick={onAdvance}>
            Avançar cua
          </button>
        )}
        {canFinish && (
          <button type="button" onClick={onFinish}>
            Finalitzar atenció
          </button>
        )}
        <button className="demo-reset" type="button" onClick={onReset}>
          Reiniciar demo
        </button>
      </div>
      <p>Aquests controls simulen les accions de l’operador.</p>
    </details>
  )
}

function SelectionScreen({
  selected,
  alias,
  headingRef,
  onSelect,
  onAlias,
  onStart,
  onGuide,
  onReset,
}: {
  selected: ServiceId
  alias: string
  headingRef: RefObject<HTMLHeadingElement | null>
  onSelect: (service: ServiceId) => void
  onAlias: (alias: string) => void
  onStart: () => void
  onGuide: () => void
  onReset: () => void
}) {
  function handleRadioKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(event.key)) return
    event.preventDefault()
    const direction = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1
    const nextIndex = (index + direction + SERVICES.length) % SERVICES.length
    onSelect(SERVICES[nextIndex].id)
    document.getElementById(`service-${SERVICES[nextIndex].id}`)?.focus()
  }

  return (
    <section className="screen">
      <AppHeader onGuide={onGuide} showGuideLink />
      <main className="screen-content selection-content">
        <ScreenHeading
          eyebrow="SELECCIONA UN SERVEI"
          title="Què necessites avui?"
          headingRef={headingRef}
        >
          <span>Tria una opció per obtenir un torn de demostració.</span>
        </ScreenHeading>

        <div className="service-list" role="radiogroup" aria-label="Serveis de la farmàcia">
          {SERVICES.map((service, index) => {
            const isSelected = selected === service.id
            return (
              <button
                id={`service-${service.id}`}
                type="button"
                role="radio"
                aria-checked={isSelected}
                tabIndex={isSelected ? 0 : -1}
                className={`service-card ${isSelected ? "service-card--selected" : ""}`}
                key={service.id}
                onClick={() => onSelect(service.id)}
                onKeyDown={(event) => handleRadioKey(event, index)}
              >
                <span className="service-icon">
                  <Icon name={service.icon} size={22} />
                </span>
                <span className="service-copy">
                  <strong>{service.title}</strong>
                  <span>{service.description}</span>
                  <small className={service.immediate ? "wait-now" : ""}>
                    <Icon name="clock" size={13} />
                    {service.immediate ? "Sense espera" : `Espera orientativa ~${service.estimate} min`}
                  </small>
                </span>
                <span className="radio-mark" aria-hidden="true">
                  <i />
                </span>
              </button>
            )
          })}
        </div>

        <div className="alias-field">
          <div>
            <label htmlFor="alias">Nom o àlies (opcional)</label>
            <span>{alias.length}/30</span>
          </div>
          <input
            id="alias"
            value={alias}
            maxLength={30}
            onChange={(event) => onAlias(event.target.value)}
            placeholder="Per exemple, Laia"
            autoComplete="off"
            aria-describedby="alias-help"
          />
          <small id="alias-help">No hi escriguis dades mèdiques ni informació sensible.</small>
        </div>

        <DemoControls ticket={null} onAdvance={() => {}} onFinish={() => {}} onReset={onReset} />
      </main>
      <footer className="screen-footer">
        <button className="primary-button" type="button" onClick={onStart}>
          Agafar torn <Icon name="arrow" size={19} />
        </button>
        <p>
          <Icon name="shield" size={14} />
          Demo local, sense registres ni notificacions reals.
        </p>
      </footer>
    </section>
  )
}

function TicketSummary({ ticket }: { ticket: TicketState }) {
  const service = getService(ticket.serviceId)
  return (
    <div className="ticket-summary">
      <div>
        <span>Servei</span>
        <strong>{service.title}</strong>
      </div>
      <div>
        <span>Establiment</span>
        <strong>Farmàcia Central</strong>
      </div>
      {ticket.alias && (
        <div>
          <span>Àlies</span>
          <strong>{ticket.alias}</strong>
        </div>
      )}
    </div>
  )
}

function WaitingScreen({
  ticket,
  headingRef,
  announcement,
  onGuide,
  onCancel,
  onAdvance,
  onFinish,
  onReset,
}: {
  ticket: TicketState
  headingRef: RefObject<HTMLHeadingElement | null>
  announcement: string
  onGuide: () => void
  onCancel: () => void
  onAdvance: () => void
  onFinish: () => void
  onReset: () => void
}) {
  const ahead = peopleWaitingAhead(ticket)
  const estimate = estimatedMinutes(ticket)
  const progress = queueProgress(ticket)
  const waitingNumbers = Array.from({ length: ahead }, (_, index) => ticket.currentNumber + index + 1)

  return (
    <section className="screen">
      <AppHeader onGuide={onGuide} showGuideLink />
      <main className="screen-content">
        <ScreenHeading eyebrow="SEGUIMENT DEL TORN" title="El teu torn és A24" headingRef={headingRef}>
          <span>Consulta l’evolució simulada de la cua.</span>
        </ScreenHeading>

        <TicketSummary ticket={ticket} />

        <div className="queue-card">
          <div className="current-turn">
            <span>ARA S’ATÉN</span>
            <strong>A{ticket.currentNumber}</strong>
          </div>
          <div className="queue-stats">
            <div>
              <Icon name="users" size={19} />
              <span>Persones esperant davant</span>
              <strong>{ahead}</strong>
            </div>
            <div>
              <Icon name="clock" size={19} />
              <span>Temps orientatiu</span>
              <strong>{estimate > 0 ? `~${estimate} min` : "Molt aviat"}</strong>
            </div>
          </div>
          <div
            className="progress"
            role="progressbar"
            aria-label="Progrés de la cua"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <i style={{ width: `${progress}%` }} />
          </div>
          <p>
            {remainingTurns(ticket)} de {ticket.ticketNumber - ticket.initialNumber} torns pendents
            {waitingNumbers.length > 0 &&
              ` · Esperen A${waitingNumbers.join(", A")}`}
          </p>
        </div>

        <div className="honest-note">
          <Icon name="info" size={20} />
          <p>
            Mantén aquesta pàgina oberta per veure els avisos. En aquesta demo no s’envien
            notificacions al mòbil.
          </p>
        </div>

        <div className="screen-actions">
          <button className="secondary-button danger-text" type="button" onClick={onCancel}>
            Cancel·lar torn
          </button>
        </div>

        <DemoControls
          ticket={ticket}
          onAdvance={onAdvance}
          onFinish={onFinish}
          onReset={onReset}
        />
        <span className="sr-only" aria-live="polite">
          {announcement}
        </span>
      </main>
    </section>
  )
}

function PrealertScreen({
  ticket,
  headingRef,
  onReturn,
  onCancel,
  onAdvance,
  onFinish,
  onReset,
}: {
  ticket: TicketState
  headingRef: RefObject<HTMLHeadingElement | null>
  onReturn: () => void
  onCancel: () => void
  onAdvance: () => void
  onFinish: () => void
  onReset: () => void
}) {
  return (
    <section className="screen screen--warm">
      <AppHeader onGuide={() => {}} />
      <main className="screen-content centered-content">
        <div className="alert-icon">
          <Icon name="bell" size={34} />
        </div>
        <ScreenHeading eyebrow="PREAVÍS DE LA DEMO" title="Prepara’t" headingRef={headingRef}>
          <span>
            Queden <strong>2 persones esperant davant</strong> del teu torn A24. Pots tornar a la
            Farmàcia Central.
          </span>
        </ScreenHeading>
        <TicketSummary ticket={ticket} />
        <div className="screen-actions">
          <button className="primary-button amber-button" type="button" onClick={onReturn}>
            Ja torno
          </button>
          <button className="secondary-button danger-text" type="button" onClick={onCancel}>
            Cancel·lar torn
          </button>
        </div>
        <p className="action-help">“Ja torno” no fa avançar la cua.</p>
        <DemoControls
          ticket={ticket}
          onAdvance={onAdvance}
          onFinish={onFinish}
          onReset={onReset}
        />
      </main>
    </section>
  )
}

function CalledScreen({
  ticket,
  headingRef,
  onArrive,
  onFinish,
  onReset,
}: {
  ticket: TicketState
  headingRef: RefObject<HTMLHeadingElement | null>
  onArrive: () => void
  onFinish: () => void
  onReset: () => void
}) {
  return (
    <section className="screen screen--called">
      <AppHeader onGuide={() => {}} />
      <main className="screen-content centered-content">
        <div className="called-check">
          <Icon name="check" size={38} />
        </div>
        <ScreenHeading eyebrow="CRIDA DE TORN" title="És el teu torn!" headingRef={headingRef}>
          {ticket.alias && <span>{ticket.alias}, ja pots passar.</span>}
        </ScreenHeading>
        <div className="called-ticket">A24</div>
        <div className="counter-card">
          <Icon name="counter" size={26} />
          <span>DIRIGEIX-TE A</span>
          <strong>Taulell 2</strong>
        </div>
        <div className="screen-actions">
          <button className="primary-button" type="button" onClick={onArrive}>
            Ja soc al taulell
          </button>
        </div>
        <p className="action-help">Aquest botó inicia l’atenció; no finalitza el servei.</p>
        <DemoControls
          ticket={ticket}
          onAdvance={() => {}}
          onFinish={onFinish}
          onReset={onReset}
        />
      </main>
    </section>
  )
}

function ServingScreen({
  ticket,
  headingRef,
  onFinish,
  onReset,
}: {
  ticket: TicketState
  headingRef: RefObject<HTMLHeadingElement | null>
  onFinish: () => void
  onReset: () => void
}) {
  return (
    <section className="screen">
      <AppHeader onGuide={() => {}} />
      <main className="screen-content centered-content">
        <div className="serving-visual">
          <span className="serving-dot" />
          <Icon name="counter" size={38} />
        </div>
        <ScreenHeading eyebrow="TAULELL 2" title="Atenció en curs" headingRef={headingRef}>
          <span>
            El torn A24 s’està atenent. La demo acabarà quan l’operador finalitzi el servei.
          </span>
        </ScreenHeading>
        <TicketSummary ticket={ticket} />
        <div className="honest-note green-note">
          <Icon name="info" size={20} />
          <p>No cal fer res ara. Utilitza el control de demostració per simular el final.</p>
        </div>
        <DemoControls
          ticket={ticket}
          onAdvance={() => {}}
          onFinish={onFinish}
          onReset={onReset}
        />
      </main>
    </section>
  )
}

function EndScreen({
  cancelled,
  headingRef,
  onHome,
  onReset,
}: {
  cancelled: boolean
  headingRef: RefObject<HTMLHeadingElement | null>
  onHome: () => void
  onReset: () => void
}) {
  return (
    <section className="screen">
      <AppHeader onGuide={() => {}} />
      <main className="screen-content centered-content end-content">
        <div className={`end-icon ${cancelled ? "end-icon--cancelled" : ""}`}>
          <Icon name={cancelled ? "close" : "check"} size={38} />
        </div>
        <ScreenHeading
          eyebrow={cancelled ? "TORN CANCEL·LAT" : "SERVEI FINALITZAT"}
          title={cancelled ? "Hem cancel·lat el torn" : "Atenció finalitzada"}
          headingRef={headingRef}
        >
          <span>
            {cancelled
              ? "El torn A24 ja no és actiu. Pots tornar a començar quan vulguis."
              : "La simulació del torn A24 ha acabat correctament."}
          </span>
        </ScreenHeading>
        <div className="screen-actions">
          <button className="primary-button" type="button" onClick={onHome}>
            Tornar a l’inici
          </button>
        </div>
        <DemoControls ticket={null} onAdvance={() => {}} onFinish={() => {}} onReset={onReset} />
      </main>
    </section>
  )
}

function GuideScreen({
  headingRef,
  onBack,
}: {
  headingRef: RefObject<HTMLHeadingElement | null>
  onBack: () => void
}) {
  return (
    <section className="screen">
      <AppHeader onGuide={() => {}} />
      <main className="screen-content guide-content">
        <button className="back-button" type="button" onClick={onBack}>
          <span aria-hidden="true">←</span> Tornar
        </button>
        <ScreenHeading eyebrow="GUIA BREU" title="Com funciona" headingRef={headingRef}>
          <span>Aquest és un prototip local amb dades simulades.</span>
        </ScreenHeading>
        <ol className="guide-steps">
          <li>
            <span>1</span>
            <div>
              <strong>Tria un servei</strong>
              <p>Selecciona el motiu de la visita i, si vols, un àlies de màxim 30 caràcters.</p>
            </div>
          </li>
          <li>
            <span>2</span>
            <div>
              <strong>Consulta el torn</strong>
              <p>La pàgina mostra números, persones davant i temps orientatius simulats.</p>
            </div>
          </li>
          <li>
            <span>3</span>
            <div>
              <strong>Segueix els avisos</strong>
              <p>Mantén la pàgina oberta. Aquesta demo no envia notificacions al mòbil.</p>
            </div>
          </li>
          <li>
            <span>4</span>
            <div>
              <strong>Ves al taulell</strong>
              <p>Quan es cridi l’A24, dirigeix-te al Taulell 2 i inicia l’atenció.</p>
            </div>
          </li>
        </ol>
        <div className="honest-note">
          <Icon name="shield" size={20} />
          <p>Les dades només es conserven durant aquesta sessió del navegador.</p>
        </div>
      </main>
    </section>
  )
}

function CancelDialog({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const continueRef = useRef<HTMLButtonElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    previousFocus.current = document.activeElement as HTMLElement
    continueRef.current?.focus()

    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== "Tab" || !dialogRef.current) return

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled])"),
      )
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener("keydown", handleKey)
    return () => {
      document.removeEventListener("keydown", handleKey)
      window.setTimeout(() => previousFocus.current?.focus(), 0)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className="cancel-dialog"
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cancel-title"
        aria-describedby="cancel-description"
      >
        <div className="dialog-icon">
          <Icon name="info" size={25} />
        </div>
        <h2 id="cancel-title">Vols cancel·lar el torn?</h2>
        <p id="cancel-description">
          Si el cancel·les, perdràs l’A24 i hauràs de començar de nou.
        </p>
        <div>
          <button ref={continueRef} className="primary-button" type="button" onClick={onClose}>
            Continuar esperant
          </button>
          <button className="secondary-button danger-text" type="button" onClick={onConfirm}>
            Sí, cancel·lar
          </button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [ticket, setTicket] = useState<TicketState | null>(() => loadTicket())
  const [selectedService, setSelectedService] = useState<ServiceId>("medication")
  const [alias, setAlias] = useState("")
  const [showGuide, setShowGuide] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [announcement, setAnnouncement] = useState("")
  const [automatic, setAutomatic] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const guideReturnFocus = useRef<HTMLElement | null>(null)
  const previousView = useRef("")
  const closeCancel = useCallback(() => setCancelOpen(false), [])

  const view = showGuide ? "guide" : (ticket?.phase ?? "selection")

  useEffect(() => {
    saveTicket(ticket)
  }, [ticket])

  useEffect(() => {
    if (!automatic || showGuide || cancelOpen || !ticket) return
    if (ticket.phase !== "waiting" && ticket.phase !== "serving") return
    const timer = window.setTimeout(() => {
      setTicket((current) => {
        if (!current) return current
        if (current.phase === "waiting") return advanceQueue(current)
        if (current.phase === "serving") return finishService(current)
        return current
      })
    }, 8000)
    return () => window.clearTimeout(timer)
  }, [automatic, showGuide, cancelOpen, ticket])

  useEffect(() => {
    if (previousView.current && previousView.current !== view && !cancelOpen) {
      headingRef.current?.focus()
    }
    previousView.current = view
  }, [view, cancelOpen])

  function openGuide() {
    guideReturnFocus.current = document.activeElement as HTMLElement
    setShowGuide(true)
  }

  function closeGuide() {
    setShowGuide(false)
    window.setTimeout(() => guideReturnFocus.current?.focus(), 0)
  }

  function resetDemo() {
    setAutomatic(false)
    setTicket(null)
    setSelectedService("medication")
    setAlias("")
    setShowGuide(false)
    setCancelOpen(false)
    setAnnouncement("La demostració s’ha reiniciat.")
  }

  function handleAdvance() {
    if (!ticket) return
    const next = advanceQueue(ticket)
    setTicket(next)
    if (next.phase === "prealert") {
      setAnnouncement("Preavís: queden dues persones esperant davant.")
    } else if (next.phase === "called") {
      setAnnouncement("S’ha cridat el teu torn A24.")
    } else if (next !== ticket) {
      setAnnouncement(
        `Ara s’atén l’A${next.currentNumber}. Queden ${peopleWaitingAhead(next)} persones esperant davant.`,
      )
    }
  }

  function handleConfirmCancel() {
    if (!ticket) return
    setTicket(cancelTicket(ticket))
    setCancelOpen(false)
    setAnnouncement("El torn A24 s’ha cancel·lat.")
  }

  let content: ReactNode
  if (showGuide) {
    content = <GuideScreen headingRef={headingRef} onBack={closeGuide} />
  } else if (!ticket) {
    content = (
      <SelectionScreen
        selected={selectedService}
        alias={alias}
        headingRef={headingRef}
        onSelect={setSelectedService}
        onAlias={setAlias}
        onStart={() => setTicket(createTicket(selectedService, alias))}
        onGuide={openGuide}
        onReset={resetDemo}
      />
    )
  } else if (ticket.phase === "waiting") {
    content = (
      <WaitingScreen
        ticket={ticket}
        headingRef={headingRef}
        announcement={announcement}
        onGuide={openGuide}
        onCancel={() => setCancelOpen(true)}
        onAdvance={handleAdvance}
        onFinish={() => setTicket(finishService(ticket))}
        onReset={resetDemo}
      />
    )
  } else if (ticket.phase === "prealert") {
    content = (
      <PrealertScreen
        ticket={ticket}
        headingRef={headingRef}
        onReturn={() => setTicket(returnToQueue(ticket))}
        onCancel={() => setCancelOpen(true)}
        onAdvance={handleAdvance}
        onFinish={() => setTicket(finishService(ticket))}
        onReset={resetDemo}
      />
    )
  } else if (ticket.phase === "called") {
    content = (
      <CalledScreen
        ticket={ticket}
        headingRef={headingRef}
        onArrive={() => setTicket(startService(ticket))}
        onFinish={() => setTicket(finishService(ticket))}
        onReset={resetDemo}
      />
    )
  } else if (ticket.phase === "serving") {
    content = (
      <ServingScreen
        ticket={ticket}
        headingRef={headingRef}
        onFinish={() => setTicket(finishService(ticket))}
        onReset={resetDemo}
      />
    )
  } else {
    content = (
      <EndScreen
        cancelled={ticket.phase === "cancelled"}
        headingRef={headingRef}
        onHome={resetDemo}
        onReset={resetDemo}
      />
    )
  }

  return (
    <div className="app-shell">
      <div className="phone-frame">
        {content}
        <CancelDialog
          open={cancelOpen}
          onClose={closeCancel}
          onConfirm={handleConfirmCancel}
        />
      </div>
      <aside className="classroom-controls" aria-label="Controls per a la demostració de classe">
        <div className="classroom-actions">
          <button type="button" aria-pressed={automatic} onClick={() => setAutomatic((value) => !value)}>
            {automatic ? "Pausar auto" : "Automàtic"}
          </button>
          {ticket && ["waiting", "prealert"].includes(ticket.phase) && (
            <button type="button" disabled={showGuide || cancelOpen} onClick={handleAdvance}>Avançar cua</button>
          )}
          {ticket?.phase === "serving" && (
            <button type="button" disabled={showGuide || cancelOpen} onClick={() => setTicket(finishService(ticket))}>Finalitzar atenció</button>
          )}
          <button type="button" onClick={resetDemo}>Reiniciar</button>
        </div>
        <p>{automatic ? "Cua automàtica cada 8 s. Prem «Ja torno» i «Ja soc al taulell» quan apareguin." : "Controls de classe · Cada mòbil té la seva pròpia simulació."}</p>
      </aside>
    </div>
  )
}
