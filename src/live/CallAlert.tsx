import { useEffect, useRef, useState } from "react"
import { callEventKey } from "./calls"
import type { Ticket } from "./types"

export default function CallAlert({ ticket }: { ticket: Ticket | null }) {
  const [open, setOpen] = useState(false)
  const [sound, setSound] = useState(false)
  const [soundError, setSoundError] = useState("")
  const dialog = useRef<HTMLDialogElement>(null)
  const previous = useRef<string | null>(null)
  const audio = useRef<AudioContext | null>(null)

  function ring() {
    const context = audio.current
    if (!context || context.state !== "running") return
    for (const [offset, frequency] of [[0, 880], [0.25, 660]]) {
      const tone = context.createOscillator()
      const volume = context.createGain()
      tone.frequency.value = frequency
      volume.gain.setValueAtTime(0.12, context.currentTime + offset)
      volume.gain.exponentialRampToValueAtTime(0.001, context.currentTime + offset + 0.2)
      tone.connect(volume).connect(context.destination)
      tone.start(context.currentTime + offset)
      tone.stop(context.currentTime + offset + 0.2)
    }
  }

  async function toggleSound() {
    if (sound) {
      setSound(false)
      return
    }
    try {
      audio.current ??= new AudioContext()
      await audio.current.resume()
      setSound(true)
      setSoundError("")
      ring()
    } catch {
      setSoundError("Aquest navegador no permet activar el so. Els avisos visuals continuen actius.")
    }
  }

  useEffect(() => {
    const key = callEventKey(ticket)
    if (!key || ticket?.arrivedAt) {
      setOpen(false)
      if (!ticket) previous.current = null
      else if (key) previous.current = key
      return
    }
    if (key !== previous.current) {
      previous.current = key
      setOpen(true)
      if (sound) ring()
    }
  }, [ticket, sound])

  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal()
    else if (!open) dialog.current?.close()
  }, [open])

  useEffect(() => () => { void audio.current?.close().catch(() => {}) }, [])

  if (!ticket || !["waiting", "called", "serving"].includes(ticket.status)) return null
  const repeated = (ticket.callVersion ?? 1) > 1
  return (
    <>
      {ticket.status === "called" && !ticket.arrivedAt && (
        <section className="call-alert-banner" role="alert" key={callEventKey(ticket)}>
          <strong>{repeated ? "T’han tornat a cridar" : "És el teu torn"}</strong>
          <p>{ticket.code} · Taulell {ticket.counter}. {repeated ? "Confirma de nou quan arribis al taulell." : "Dirigeix-te al taulell indicat."}</p>
        </section>
      )}
      <button className="secondary-button" onClick={toggleSound}>
        {sound ? "Desactivar el so dels avisos" : "Activar el so dels avisos"}
      </button>
      {soundError && <p role="status">{soundError}</p>}
      <dialog
        ref={dialog}
        className="live-dialog call-alert-dialog"
        aria-labelledby="live-call-title"
        onCancel={(event) => { event.preventDefault(); setOpen(false) }}
      >
        <p className="eyebrow">AVÍS DEL TEU TORN</p>
        <h2 id="live-call-title">{repeated ? "T’han tornat a cridar" : "És el teu torn"}</h2>
        <strong className="call-alert-code">{ticket.code}</strong>
        <p>Ves al taulell <strong>{ticket.counter}</strong>.</p>
        {repeated && <p>La crida anterior s’ha renovat. Confirma de nou l’arribada al taulell.</p>}
        <button autoFocus className="primary-button" onClick={() => setOpen(false)}>Entesos</button>
      </dialog>
    </>
  )
}
