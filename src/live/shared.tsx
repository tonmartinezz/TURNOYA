import { useEffect, useRef, useState, type ReactNode } from "react"
import QRCode from "qrcode"
import { ApiError, message } from "./api"

export function Brand({
  name,
  address,
  children,
}: {
  name?: string
  address?: string
  children?: ReactNode
}) {
  return (
    <header className="app-header">
      <div className="brand-row">
        <a className="brand" href="/">
          <span>TY</span>
          <strong>TurnoYa</strong>
        </a>
        {children}
      </div>
      {name && (
        <div className="venue-row">
          <span className="venue-icon" aria-hidden="true">
            ✚
          </span>
          <div>
            <strong>{name}</strong>
            <span>{address}</span>
          </div>
        </div>
      )}
    </header>
  )
}
export function ErrorBox({ text }: { text: string }) {
  return text ? (
    <p className="live-error" role="alert">
      {text}
    </p>
  ) : null
}
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="live-notice" role="status">
      {children}
    </p>
  )
}
export function usePoll<T>(
  task: () => Promise<T>,
  enabled = true,
  delay = 3000,
) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState(""),
    [errorStatus, setErrorStatus] = useState<number | null>(null),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0)
  const refresh = () => setRevision((r) => r + 1)
  useEffect(() => {
    setData(null)
    setError("")
    setErrorStatus(null)
    setLoading(true)
    if (!enabled) {
      setLoading(false)
      return
    }
    let active = true,
      timer: ReturnType<typeof setTimeout>,
      running = false
    async function run() {
      if (!active || running) return
      running = true
      let failed = false
      try {
        const result = await task()
        if (active) {
          setData(result)
          setError("")
          setErrorStatus(null)
        }
      } catch (e) {
        failed = true
        if (active) {
          if (e instanceof ApiError && [401, 403, 404].includes(e.status))
            setData(null)
          setError(message(e))
          setErrorStatus(e instanceof ApiError ? e.status : null)
        }
      } finally {
        running = false
        if (active) {
          setLoading(false)
          timer = setTimeout(run, failed ? Math.max(delay, 8000) : delay)
        }
      }
    }
    function wake() {
      if (!document.hidden) {
        clearTimeout(timer)
        void run()
      }
    }
    void run()
    window.addEventListener("online", wake)
    window.addEventListener("focus", wake)
    return () => {
      active = false
      clearTimeout(timer)
      window.removeEventListener("online", wake)
      window.removeEventListener("focus", wake)
    }
  }, [task, enabled, delay, revision])
  return { data, error, errorStatus, loading, refresh }
}
export function QrPanel({
  url,
  title = "Escaneja per agafar torn",
}: {
  url: string
  title?: string
}) {
  const [image, setImage] = useState(""),
    [error, setError] = useState("")
  useEffect(() => {
    let active = true
    QRCode.toDataURL(url, {
      width: 800,
      margin: 4,
      errorCorrectionLevel: "M",
      color: { dark: "#211b37", light: "#ffffff" },
    })
      .then((s) => {
        if (active) setImage(s)
      })
      .catch(() => setError("No s’ha pogut generar el QR."))
    return () => {
      active = false
    }
  }, [url])
  return (
    <section className="qr-panel">
      <h2>{title}</h2>
      {image && (
        <img
          src={image}
          alt="Codi QR per accedir a la cua d’aquest establiment"
          width="320"
          height="320"
        />
      )}
      <ErrorBox text={error} />
      <a href={url}>{url}</a>
      {image && (
        <a className="secondary-button" href={image} download="TurnoYa-QR.png">
          Descarregar QR
        </a>
      )}
    </section>
  )
}
export function Page({
  children,
  wide = false,
}: {
  children: ReactNode
  wide?: boolean
}) {
  return <div className={`live-app ${wide ? "live-wide" : ""}`}>{children}</div>
}
export function useAnnouncement(value: string) {
  const previous = useRef("")
  const [text, setText] = useState("")
  useEffect(() => {
    if (previous.current && previous.current !== value) setText(value)
    previous.current = value
  }, [value])
  return (
    <span className="sr-only" role="status" aria-live="polite">
      {text}
    </span>
  )
}
