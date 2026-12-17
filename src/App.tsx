import { lazy, Suspense, useCallback, useState, type FormEvent } from "react"
import { api, ApiError, message } from "./live/api"
import type { Venue } from "./live/types"
import { Brand, ErrorBox, Notice, Page, QrPanel, usePoll } from "./live/shared"
const Customer = lazy(() => import("./live/Customer")),
  Admin = lazy(() => import("./live/Admin")),
  Demo = lazy(() => import("./DemoApp"))
function Landing() {
  const [slug, setSlug] = useState(""),
    [checking, setChecking] = useState(false),
    [error, setError] = useState("")
  async function join(e: FormEvent) {
    e.preventDefault()
    if (checking) return
    const identifier = slug.trim().toLowerCase()
    setChecking(true)
    setError("")
    try {
      const venue = await api<Venue>("venue", { slug: identifier })
      if (!venue?.id || venue.slug !== identifier)
        throw new Error("No hem trobat cap comerç amb aquest identificador.")
      location.assign(`/v/${encodeURIComponent(identifier)}`)
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 404
          ? "No hem trobat cap comerç amb aquest identificador. Revisa’l i torna-ho a provar."
          : message(e),
      )
    } finally {
      setChecking(false)
    }
  }
  return (
    <Page wide>
      <Brand>
        <a className="header-link" href="/admin">
          Accés del negoci
        </a>
      </Brand>
      <main className="landing">
        <p className="eyebrow">TORNS DES DEL MÒBIL</p>
        <h1>La cua, amb més informació.</h1>
        <p>
          Demana torn amb el QR de l’establiment. Consulta les persones que tens
          davant i ves al taulell quan et cridin.
        </p>
        <div className="landing-options">
          <section className="admin-card">
            <h2>Vens com a client?</h2>
            <p>Escaneja el QR del comerç o escriu-ne l’identificador.</p>
            <form onSubmit={join}>
              <label>
                Identificador del comerç
                <input
                  value={slug}
                  onChange={(e) => {
                    setSlug(e.target.value.trim().toLowerCase())
                    setError("")
                  }}
                  disabled={checking}
                  placeholder="farmacia-central"
                  pattern="[a-z0-9][a-z0-9-]{2,59}"
                  required
                  maxLength={60}
                />
              </label>
              <ErrorBox text={error} />
              <button className="primary-button" disabled={checking}>
                {checking ? "Comprovant l’identificador…" : "Obrir la cua →"}
              </button>
            </form>
          </section>
          <section className="admin-card">
            <h2>Gestiona el teu negoci</h2>
            <p>
              Obre la cua, crida els torns des del teu panell i comparteix el QR
              amb els clients.
            </p>
            <a className="primary-button" href="/admin">
              Entrar o crear un compte →
            </a>
            <a className="demo-link" href="/demo">
              Provar la simulació sense compte
            </a>
          </section>
        </div>
        <a href="/privacy">Privacitat</a>
      </main>
    </Page>
  )
}
function Privacy() {
  return (
    <Page wide>
      <Brand />
      <main className="privacy-page">
        <h1>Informació de privacitat</h1>
        <p>
          El responsable de les dades del torn és l’establiment al qual
          accedeixes. El seu nom i correu de contacte apareixen a la pàgina de
          la cua. Contacta-hi per demanar accés, rectificació o supressió.
        </p>
        <h2>Dades del torn</h2>
        <p>
          El servei, el número, les hores d’atenció i un àlies opcional
          s’utilitzen per gestionar la cua. No escriguis diagnòstics, medicació
          ni dades mèdiques a l’àlies. No cal un compte per demanar torn.
        </p>
        <p>
          L’àlies s’elimina al cap de 7 dies de finalitzar el torn. Els torns
          tancats i els esdeveniments d’operació es retenen com a màxim 30 dies.
          Les peticions abusives es limiten amb un identificador de xarxa
          transformat criptogràficament, que s’elimina al cap d’un dia.
        </p>
        <h2>Emmagatzematge al dispositiu</h2>
        <p>
          Guardem una credencial aleatòria al navegador perquè puguis recuperar
          el teu torn en recarregar la pàgina. Qui tingui aquesta credencial pot
          consultar i cancel·lar aquest torn. La credencial s’elimina del
          dispositiu quan tanques el torn i tornes a l’inici.
        </p>
        <h2>Comptes del personal</h2>
        <p>
          El correu i les credencials d’accés es tracten amb el servei
          d’autenticació per identificar el personal i limitar-ne l’accés als
          establiments autoritzats. No es fan servir per enviar publicitat.
        </p>
        <h2>Avisos</h2>
        <p>
          Els avisos es mostren dins de la pàgina mentre és oberta. No s’envien
          SMS ni notificacions amb el navegador tancat. No s’utilitzen galetes
          de publicitat ni eines de seguiment comercial.
        </p>
        <p>
          L’establiment ha de facilitar la seva informació legal completa i la
          base jurídica del tractament abans de començar a utilitzar el servei
          amb clients.
        </p>
        <a className="secondary-button" href="/">
          Tornar a l’inici
        </a>
      </main>
    </Page>
  )
}
function Display({ slug }: { slug: string }) {
  const load = useCallback(
      () =>
        api<{
          name: string
          isOpen: boolean
          waiting: number
          calls: { code: string; counter: number; status: string; callVersion?: number }[]
        }>("display", { slug }),
      [slug],
    ),
    query = usePoll(load)
  return (
    <Page wide>
      <Brand name={query.data?.name} />
      <main className="display-main">
        <section>
          <p>TORNS CRIDATS</p>
          <h1>Ja pots passar</h1>
          <ErrorBox text={query.error} />
          {query.data?.calls.length ? (
            query.data.calls.map((c) => (
              <article className="display-call" key={`${c.code}:${c.callVersion ?? 0}`}>
                <strong>{c.code}</strong>
                <span>Taulell {c.counter}</span>
              </article>
            ))
          ) : (
            <Notice>
              {query.loading ? "Connectant…" : "Ara no hi ha cap torn cridat."}
            </Notice>
          )}
          <p>{query.data?.waiting ?? 0} persones esperant</p>
        </section>
        <QrPanel
          url={`${location.origin}/v/${slug}`}
          title="Agafa torn des del mòbil"
        />
      </main>
    </Page>
  )
}
export default function App() {
  const path = location.pathname.replace(/\/$/, "") || "/"
  const customer = path.match(/^\/v\/([a-z0-9][a-z0-9-]{2,59})$/),
    display = path.match(/^\/display\/([a-z0-9][a-z0-9-]{2,59})$/)
  return (
    <Suspense
      fallback={
        <Page>
          <Notice>Carregant…</Notice>
        </Page>
      }
    >
      {path === "/demo" ? (
        <Demo />
      ) : path === "/admin" ? (
        <Admin />
      ) : path === "/privacy" ? (
        <Privacy />
      ) : customer ? (
        <Customer key={customer[1]} slug={customer[1]} />
      ) : display ? (
        <Display slug={display[1]} />
      ) : path === "/" ? (
        <Landing />
      ) : (
        <Page>
          <Brand />
          <main className="privacy-page">
            <h1>No hem trobat aquesta pàgina</h1>
            <a href="/">Tornar a l’inici</a>
          </main>
        </Page>
      )}
    </Suspense>
  )
}
