import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Puck } from "@measured/puck";
import "@measured/puck/puck.css";
import "./brand.css";
import "./builder.css";
import { buildEditorConfig } from "@webdesign/editor/config";
import { documentToPuck, puckToDocument, mergeEditedPage } from "@webdesign/puck-adapter";
import { StyleStart } from "./StyleStart";
import { DesignChat } from "./DesignChat";
import { OrigenDelSitio } from "./OrigenDelSitio";
import { ownerPrompt } from "./design-chat-flow";
import {
  buildContactoDoc, buildContentDoc, contactoActual, findSection, sampleLabels, sampleNotice,
  type HoursRow, type Metric, type Plan, type PricingItem, type TeamPerson, type Testimonial,
} from "./content-edit";
import { BuilderHome } from "./BuilderHome";
import { themeCss } from "@webdesign/renderer";

type Site = { id: string; name: string; status: string };
type Draft = { rev: number; doc: unknown };
type EditorAsset = { id: string; kind: string; bytes: number; mime?: string; path?: string; publicUrl?: string };
const api = (path: string, init?: RequestInit) => fetch(path, { credentials: "same-origin", ...init });
const go = (path: string) => { history.pushState({}, "", path); window.dispatchEvent(new PopStateEvent("popstate")); };

function Brand() { return <div className="brand"><span className="brand-mark">Z</span><span>Zottaweb</span></div>; }

function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function submit(e: React.FormEvent) { e.preventDefault(); setBusy(true); setError(""); const r = await api("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) }); setBusy(false); if (!r.ok) { setError("El correo o la contraseña no son correctos."); return; } onDone(); }
  return <main className="auth-shell"><div className="auth-card"><Brand/><p className="eyebrow">TU PRESENCIA DIGITAL</p><h1>Haz que tu idea se vea increíble.</h1><p className="muted">Entra a tu espacio de trabajo y crea sitios que conectan con tus clientes.</p><form onSubmit={submit}><label>Correo electrónico<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoFocus placeholder="tu@empresa.com"/></label><label>Contraseña<input type="password" value={password} onChange={e => setPassword(e.target.value)} required placeholder="••••••••"/></label>{error && <div className="alert">{error}</div>}<button className="primary full" disabled={busy}>{busy ? "Entrando…" : "Entrar a mi cuenta"}</button></form><p className="fine">¿Aún no tienes cuenta? <span className="link">Solicita acceso</span></p></div><div className="auth-art"><div className="orb orb-one"/><div className="orb orb-two"/><p>Diseña. Publica.<br/><strong>Crece.</strong></p></div></main>;
}
function Dashboard({ sites, refresh }: { sites: Site[]; refresh: () => void }) {
  const [creating, setCreating] = useState(false); const [error, setError] = useState("");
  // Solo se prueba una vez: si no es operador, el boton no aparece y no se
  // vuelve a preguntar.
  const [isOp, setIsOp] = useState(false); const [showOp, setShowOp] = useState(false);
  useEffect(() => { api("/api/operator/sites").then(r => setIsOp(r.ok)).catch(() => {}); }, []);

  /**
   * Crea el sitio y abre su editor con el prompt que escribio el dueno.
   *
   * El texto se guarda en el servidor (doc.design.idea al crear, hasta 500
   * caracteres) en vez de en sessionStorage: asi sobrevive a una recarga o a
   * volver mas tarde. El editor lo lee con `ownerPrompt`, que prefiere
   * `design.brief` porque el agente reescribe `design.idea` con el resumen del
   * preset al diseñar.
   */
  async function start(prompt: string): Promise<void> {
    setError("");
    const r = await api("/api/sites", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Nombre provisional: recortar aquí el prompt a 80 caracteres rompía el
      // esquema (meta.name<=80 y seo.title<=70 se validan sobre el recorte
      // crudo, sin límite de palabra) y dejaba el sitio creado sin borrador.
      // El servidor recorta con seguridad (cutWords, api.ts); el agente pone
      // el nombre real en meta.name a partir de brief.name una vez conversa
      // con el dueño (agents/design/src/brief.ts:125-127).
      body: JSON.stringify({ name: "Mi sitio", prompt }),
    });
    if (!r.ok) { setError("No se pudo crear el sitio."); throw new Error("create_failed"); }
    const d = await r.json() as { id: string };
    go(`/app?site=${d.id}`);
  }

  async function remove(id: string) {
    if (!confirm("¿Eliminar este sitio? Esta acción no se puede deshacer.")) return;
    const r = await api(`/api/sites/${id}`, { method: "DELETE" });
    if (r.ok) refresh(); else setError("No se pudo eliminar el sitio.");
  }

  // Sin sitios (o al pedir uno nuevo) construir es conversar: se pregunta por
  // el proyecto en una frase, no se pide un nombre en un campo.
  if (sites.length === 0) {
    return <>
      <BuilderHome
        onStart={start}
        {...(isOp ? { back: { label: "Operador", onClick: () => setShowOp(true) } } : {})}
      />
      {showOp && <Operator onClose={() => setShowOp(false)}/>}
    </>;
  }
  return <div className="app-shell">
    <header className="topbar">
      <Brand/>
      <div className="user-pill">
        {isOp && <button className="ghost op-link" onClick={() => setShowOp(true)}>Operador</button>}
        <span className="avatar">A</span><span>Mi espacio</span>
      </div>
    </header>
    <main className="dashboard">
      <div className="hero">
        <div>
          <p className="eyebrow">PANEL DE CONTROL</p>
          <h1>Tu próxima gran web empieza aquí.</h1>
          <p className="muted">Gestiona tus sitios y convierte tus ideas en experiencias memorables.</p>
        </div>
        <span className="spark">✦</span>
      </div>
      <section className="section-head">
        <div><h2>Mis sitios</h2><p className="muted">Tus proyectos, siempre a mano.</p></div>
        <button className="primary" onClick={() => setCreating(true)}>Crear sitio</button>
      </section>
      {error && <div className="alert">{error}</div>}
      {showOp && <Operator onClose={() => setShowOp(false)}/>}
      {creating && <div className="modal-veil" onClick={() => setCreating(false)}>
        <div className="builder-new-card" onClick={e => e.stopPropagation()}>
          <BuilderHome onStart={start} back={{ label: "Cancelar", onClick: () => setCreating(false) }}/>
        </div>
      </div>}
      <div className="site-grid">{sites.map(site => <article className="site-card" key={site.id}>
        <div className="site-preview"><span>ZW</span></div>
        <div className="site-info">
          <div><h3>{site.name}</h3><p className="muted">{site.status === "active" ? "Publicado" : "Borrador"}</p></div>
          <div className="site-actions">
            <button className="secondary" onClick={() => go(`/app?site=${site.id}`)}>Editar sitio <span>→</span></button>
            <button className="text-danger" onClick={() => remove(site.id)}>Eliminar</button>
          </div>
        </div>
      </article>)}</div>
    </main>
  </div>;
}

// Los hallazgos del linter son codigos. Un dueno no sabe que es
// MISSING_TITLE, asi que se le dice lo que tiene que cambiar.
function findingLabel(code: string): string {
  const map: Record<string, string> = {
    MISSING_TITLE: "Falta el título de la página",
    MISSING_META_DESCRIPTION: "Falta la descripción de la página",
    UNSAFE_URL: "Un enlace no es seguro: usa #sección o una dirección completa",
    EMPTY_PAGE: "La página no tiene ninguna sección",
    TESTIMONIAL_UNVERIFIED: "Un testimonio no está verificado",
    IMAGE_LICENSE_MISSING: "Una imagen no tiene licencia registrada",
    MISSING_ASSET: "El bloque Imagen apunta a una imagen que ya no existe: elige otra",
    THEME_CONTRAST: "El contraste del tema es bajo",
    FONT_NOT_HOSTED: "La tipografía no está alojada en el sitio",
    SCHEMA_INVALID: "El contenido no tiene el formato esperado",
    RAW_HTML: "Hay HTML crudo en el contenido",
    MISSING_ALT: "Una imagen no tiene texto alternativo",
    CTA_MISSING: "La página no invita a hacer nada",
    BROKEN_INTERNAL_LINK: "Un enlace apunta a una página que no existe",
    LONG_TEXT: "Un texto es demasiado largo",
    DUPLICATE_SLUG: "Dos páginas usan la misma ruta",
    PAGE_TOO_HEAVY: "La página pesa demasiado",
    TOO_MANY_IMAGES: "Hay demasiadas imágenes en una sección",
    // Linter visual (6.5). Se nombra el efecto que ve el visitante, nunca la
    // regla: el dueno no tiene por que saber que es un "slop" ni un a11y.
    SLOP_FONT_MONOCULTURE: "Todo el sitio usa la misma tipografía: los títulos deberían verse distintos",
    SLOP_GENERIC_GRADIENT: "Los degradados son de plantilla: usa los colores de tu marca",
    SLOP_NESTED_CARDS: "Hay tarjetas dentro de otras tarjetas: sobra un recuadro",
    SLOP_ICON_TILE_ABOVE_EVERY_HEADING: "Cada título lleva el mismo icono encima: no hace falta repetirlo",
    SLOP_LOW_CONTRAST_TEXT_ON_COLOR: "Un texto se lee mal sobre su color de fondo",
    SLOP_HEADING_SKIP: "Los títulos se saltan un nivel: no bajes de h1 a h3",
    SLOP_PADDING_CRAMPED: "Los bloques están demasiado apretados: falta aire entre ellos",
    SLOP_CENTERED_EVERYTHING: "Todo está centrado: alineado a la izquierda se lee mejor",
    SLOP_SAME_CARD_RADIUS: "Todas las tarjetas tienen el mismo redondeo: varía unas y otras",
    SLOP_SHADOW_ON_EVERYTHING: "Todo lleva sombra: déjala solo en lo que debe destacar",
    SLOP_NO_VISUAL_HIERARCHY: "Nada destaca sobre lo demás: el título debería ser lo más grande",
    SLOP_UNRESPONSIVE_GRID: "Una rejilla no se adapta al móvil",
    SLOP_FIXED_WIDTH_OVERFLOW: "Algo es más ancho que la pantalla: se sale por el lado",
    SLOP_TOUCH_TARGET_SMALL: "Algún botón es demasiado pequeño para el dedo",
    SLOP_PLACEHOLDER_TEXT: "Queda texto de relleno en la página",
    A11Y_NO_VISIBLE_FOCUS: "Al navegar con el teclado no se ve dónde estás",
    MOTION_LAYOUT_ANIMATION: "Una animación mueve el contenido y descoloca la página",
    MOTION_NO_REDUCED_MOTION: "Las animaciones no se apagan si el visitante lo pide",
    MOTION_DURATION_OUT_OF_RANGE: "Una animación es tan lenta o tan rápida que molesta",
    A11Y_CONTROL_NO_ACCESSIBLE_NAME: "Un botón no dice qué hace si no se ve la pantalla",
    A11Y_FIELD_UNLABELED: "Un campo del formulario no tiene etiqueta",
    A11Y_LINK_VAGUE_TEXT: "Un enlace dice solo «aquí»: mejor el nombre del destino",
    A11Y_LIST_NOT_SEMANTIC: "Una lista está hecha a mano: el lector de pantalla no la anuncia",
    SLOP_Z_INDEX_ARBITRARY: "Hay capas colocadas a ojo: algo puede quedar tapado",
    SLOP_MULTIPLE_ACCENTS: "Hay varios colores de acento: deja uno solo",
  };
  // Ningun codigo nuevo llega crudo al dueno: lo que no este en el mapa se dice
  // como lo que es, algo a revisar, sin gritarle un SLOP_ALGO en ingles.
  return map[code] ?? "Hay algo que revisar en esta página: revisa los bloques antes de publicar";
}

// Puck monta el lienzo en un iframe (iframe.enabled por defecto es true:
// @measured/puck/dist/walk-tree-JdJYB16L.d.ts:508-511), asi que hereda el CSS
// del panel pero no el del tema: el editor ensenaba el sitio sin diseno.
// El override `iframe` llega como RenderFunc<{ children: ReactNode; document?: Document }>
// (mismo archivo, lineas 466-469): `document` puede llegar undefined en el
// primer render (el iframe aun no tiene `contentDocument`), asi que el
// useEffect de abajo no bastaba por si solo: si `frame` nunca cambia tras ese
// primer render, nunca se repite. Se reintenta con un intervalo corto hasta
// que `frame.head` exista, y ademas se pinta la hoja en linea como PRIMER hijo
// de `children`: Puck renderiza `children` dentro del iframe via portal, asi
// que ese <style> se monta de verdad en el documento del iframe aunque el
// efecto por `document` llegue tarde o nunca.
function FrameTheme({ frame, css, children }: { frame?: Document | undefined; css: string; children: any }) {
  useEffect(() => {
    if (!css) return;
    function apply(doc: Document): boolean {
      if (!doc.head) return false;
      const id = "sitio-theme";
      let el = doc.getElementById(id) as HTMLStyleElement | null;
      if (!el) {
        el = doc.createElement("style");
        el.id = id;
        doc.head.appendChild(el);
      }
      el.textContent = css;
      return true;
    }
    if (frame && apply(frame)) return;
    // `frame` undefined en el primer render: se reintenta hasta que Puck
    // entregue el documento del iframe (o hasta que el efecto se limpie).
    const t = setInterval(() => { if (frame && apply(frame)) clearInterval(t); }, 150);
    return () => clearInterval(t);
  }, [frame, css]);
  return <>
    {/* Respaldo: si el <head> del iframe nunca recibe la hoja, esta etiqueta
        viaja dentro de `children` y se monta en el documento del iframe de
        todos modos, porque Puck pinta `children` ahi mismo via portal. */}
    <style id="sitio-theme-inline">{css}</style>
    {children}
  </>;
}

// Panel de operador (Fase 2): clientes y estado de los sitios. Solo aparece si
// la cuenta tiene el rol; el servidor lo comprueba igualmente.
interface OpSite { id: string; name: string; ownerEmail: string; status: string; hostname: string|null; updatedAt: string; pages: number; }
interface OpSummary { accounts: number; sites: number; published: number; }

function Operator({ onClose }: { onClose: () => void }) {
  const [sites, setSites] = useState<OpSite[]|null>(null); const [totals, setTotals] = useState<OpSummary|null>(null); const [error, setError] = useState("");
  useEffect(() => { api("/api/operator/sites").then(async r => { if (!r.ok) { setError("No se pudo cargar."); return; } const d = await r.json() as { sites: OpSite[]; summary: OpSummary }; setSites(d.sites); setTotals(d.summary); }).catch(() => setError("No se pudo cargar.")); }, []);
  const estado = (s: string) => s === "active" ? "Publicado" : s === "dark" ? "Apagado" : s === "suspended" ? "Suspendido" : "Borrador";
  return <div className="modal-veil" onClick={onClose}>
    <div className="modal-card op-card" onClick={e => e.stopPropagation()} role="dialog" aria-label="Panel de operador">
      <div className="modal-head"><div><h2>Operador</h2><p className="muted">Clientes y estado de los sitios.</p></div><button className="ghost" onClick={onClose} aria-label="Cerrar">×</button></div>
      {error && <div className="alert">{error}</div>}
      {totals && <div className="op-totals"><div><strong>{totals.accounts}</strong><span className="muted small">cuentas</span></div><div><strong>{totals.sites}</strong><span className="muted small">sitios</span></div><div><strong>{totals.published}</strong><span className="muted small">publicados</span></div></div>}
      {sites === null && !error && <p className="muted">Cargando…</p>}
      {sites?.length === 0 && <p className="muted">Todavía no hay sitios.</p>}
      {sites && sites.length > 0 && <div className="op-scroll"><table className="op-table"><thead><tr><th>Sitio</th><th>Cliente</th><th>Estado</th><th>Dominio</th></tr></thead><tbody>
        {sites.map(s => <tr key={s.id}><td>{s.name}</td><td className="muted small">{s.ownerEmail}</td><td><span className={`badge ${s.status}`}>{estado(s.status)}</span></td><td className="muted small">{s.hostname ?? "—"}</td></tr>)}
      </tbody></table></div>}
      <BankSection/>
    </div>
  </div>;
}

// Biblioteca de fotos (T-034). El trabajo lo hace el servidor: el panel solo
// lanza la construcción y lee el progreso. Sin barra de porcentaje inventada:
// lo que se enseña es lo que el servidor ha contado de verdad (añadidas,
// faltantes y peticiones gastadas).
interface BankRunSector { sector: string; planned: { hero: number; gallery: number }; added: { hero: number; gallery: number }; skipped: Record<string, number>; fromCache?: { hero: number; gallery: number }; missing: { hero: number; gallery: number }; error?: string }
interface BankRun { id: string; startedAt: string; finishedAt: string|null; status: string; reason: string|null; requestsUsed: number; budget: number; cap: number; sectors: BankRunSector[] }
interface BankInventory { total: number; sectors: Array<{ sector: string; hero: number; gallery: number }> }

const BANK_SECTOR_NAMES: Record<string, string> = { despacho: "Despacho", hosteleria: "Hostelería", comercio: "Comercio", salud: "Salud", taller: "Taller", belleza: "Belleza", neutro: "Neutro" };

// Los motivos de descarte, en palabras que se entiendan sin saber cómo funciona
// el filtro por dentro.
const BANK_SKIP_LABELS: Record<string, string> = { duplicate: "fotos repetidas", too_small: "fotos demasiado pequeñas", no_description: "fotos sin descripción", portrait_or_people: "fotos con personas", brand: "fotos con marcas", aspect_mismatch: "fotos con proporción no válida", off_topic: "fotos de otro tema", download_failed: "fotos que no se pudieron descargar", write_failed: "fotos que no se pudieron guardar" };

function bankTopSkip(run: BankRun): string {
  const totals = new Map<string, number>();
  for (const sector of run.sectors) for (const [reason, count] of Object.entries(sector.skipped)) if (count > 0) totals.set(reason, (totals.get(reason) ?? 0) + count);
  let best = ""; let max = 0;
  for (const [reason, count] of totals) if (count > max) { max = count; best = reason; }
  return best === "" ? "" : `${BANK_SKIP_LABELS[best] ?? best} (${max})`;
}

function BankSection() {
  const [inventory, setInventory] = useState<BankInventory|null>(null);
  const [run, setRun] = useState<BankRun|null>(null);
  const [last, setLast] = useState<BankRun|null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    try {
      const [ri, rb] = await Promise.all([api("/api/operator/bank"), api("/api/operator/bank/build")]);
      if (ri.ok) setInventory((await ri.json() as { inventory: BankInventory }).inventory);
      if (rb.ok) { const d = await rb.json() as { run: BankRun|null; last: BankRun|null }; setRun(d.run); setLast(d.last); }
    } catch { /* Esta sección no puede tumbar el panel: si falla, se queda sin datos. */ }
  }
  useEffect(() => { void load(); }, []);

  // Mientras la construcción corre se pregunta al servidor cada dos segundos: el
  // progreso lo lleva él, así que el panel no puede avanzarlo por su cuenta.
  const running = run?.status === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => { void load(); }, 2000);
    return () => clearInterval(timer);
  }, [running]);

  async function build() {
    setBusy(true); setError("");
    try {
      const r = await api("/api/operator/bank/build", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const data = await r.json().catch(() => ({})) as { run?: BankRun; error?: string };
      if (r.status === 202 && data.run) setRun(data.run);
      else if (r.status === 409) setError("Ya hay una construcción en marcha. Cuando termine, vuelve a intentarlo.");
      else if (data.error === "unsplash_not_configured") setError("Este servidor no tiene configurada la clave de Unsplash.");
      else if (r.status === 401 || r.status === 403) setError("Tu cuenta no puede construir el banco de fotos.");
      else setError("No se pudo empezar. Inténtalo de nuevo en un minuto.");
    } catch { setError("No se pudo empezar. Inténtalo de nuevo en un minuto."); }
    finally { setBusy(false); void load(); }
  }

  const shown = run ?? last;
  const failed = shown?.status === "failed";
  const top = shown ? bankTopSkip(shown) : "";
  // Total de la pasada: es lo que se compara con el tope de fotos por clic.
  const anadidas = shown ? shown.sectors.reduce((n, s) => n + s.added.hero + s.added.gallery, 0) : 0;
  return <section className="bank" aria-labelledby="bank-title">
    <div className="bank-head">
      <h3 id="bank-title">Biblioteca de fotos</h3>
      <p className="content-hint">Rellena las fotos que faltan en cada sector. Las que ya están no se tocan ni se borran.</p>
    </div>
    {inventory && <ul className="bank-list">
      {inventory.sectors.map(s => <li key={s.sector}><span>{BANK_SECTOR_NAMES[s.sector] ?? s.sector}</span><span className="muted">{s.hero} de portada · {s.gallery} de galería</span></li>)}
    </ul>}
    <div className="bank-actions">
      <button className="primary" onClick={build} disabled={running || busy}>{running ? "Construyendo…" : "Construir banco de fotos"}</button>
      {inventory && <span className="muted small">{inventory.total} fotos en el banco</span>}
    </div>
    {error && <div className="alert">{error}</div>}
    <div className="bank-status" aria-live="polite">
      {shown === null && <p className="muted">Todavía no se ha construido nada en esta sesión.</p>}
      {shown !== null && <>
        <p><strong>{running ? "En curso" : failed ? "No se pudo terminar" : "Terminado"}</strong>{shown.status !== "running" && ` · ${anadidas} de ${shown.cap} fotos de esta pasada · ${shown.requestsUsed} de ${shown.budget} peticiones usadas`}</p>
        {shown.reason === "photo_cap" && <p className="muted small">Se añadieron {anadidas}; pulsa otra vez para seguir.</p>}
        {shown.reason === "budget_exhausted" && <p className="muted small">Se agotaron las peticiones de esta pasada. Lo que falte se puede añadir en otra.</p>}
        {shown.reason === "timeout" && <p className="muted small">Se paró por tiempo. Lo que falte se puede añadir en otra pasada.</p>}
        <ul>
          {shown.sectors.map(s => {
            const deCache = (s.fromCache?.hero ?? 0) + (s.fromCache?.gallery ?? 0);
            return <li key={s.sector}>
              <span>{BANK_SECTOR_NAMES[s.sector] ?? s.sector}</span>
              <span className="muted small">{s.added.hero} de portada · {s.added.gallery} de galería añadidas{deCache > 0 ? ` (${deCache} de la caché)` : ""} · faltan {s.missing.hero + s.missing.gallery}</span>
            </li>;
          })}
        </ul>
        {top !== "" && <p className="muted small">Lo que más se descartó: {top}.</p>}
      </>}
    </div>
  </section>;
}

// Bandeja de mensajes (Fase 2). El formulario del sitio guardaba los mensajes
// en `leads` y no habia forma de leerlos: llegaban y se quedaban ahi.
interface Lead { id: string; name: string|null; email: string|null; phone: string|null; message: string|null; status: string; createdAt: string; }

function Inbox({ siteId, onClose }: { siteId: string; onClose: () => void }) {
  const [leads, setLeads] = useState<Lead[]|null>(null); const [error, setError] = useState("");
  async function load() { try { const r = await api(`/api/sites/${siteId}/leads`); if (!r.ok) throw new Error(); const d = await r.json() as { leads: Lead[] }; setLeads(d.leads); } catch { setError("No se pudieron cargar los mensajes."); } }
  useEffect(() => { void load(); }, [siteId]);
  async function mark(id: string, status: string) { const r = await api(`/api/sites/${siteId}/leads/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) }); if (r.ok) await load(); else setError("No se pudo actualizar el mensaje."); }
  const stamp = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });
  return <div className="modal-veil" onClick={onClose}>
    <div className="modal-card inbox-card" onClick={e => e.stopPropagation()} role="dialog" aria-label="Mensajes recibidos">
      <div className="modal-head"><div><h2>Mensajes</h2><p className="muted">Lo que te escriben desde el formulario de tu web.</p></div><button className="ghost" onClick={onClose} aria-label="Cerrar">×</button></div>
      {error && <div className="alert">{error}</div>}
      {leads === null && <p className="muted">Cargando…</p>}
      {leads?.length === 0 && <div className="empty-inbox"><p className="muted">Todavía no has recibido mensajes.</p><p className="muted small">Cuando alguien rellene el formulario de tu sitio aparecerá aquí.</p></div>}
      <ul className="lead-list">{leads?.map(l => <li key={l.id} className={l.status === "new" ? "lead new" : "lead"}>
        <div className="lead-head"><strong>{l.name || "Sin nombre"}</strong><time className="muted small">{stamp(l.createdAt)}</time></div>
        {l.email && <a className="lead-contact" href={`mailto:${l.email}`}>{l.email}</a>}
        {l.phone && <a className="lead-contact" href={`tel:${l.phone}`}>{l.phone}</a>}
        {l.message && <p className="lead-msg">{l.message}</p>}
        <div className="lead-actions">
          {l.status !== "read" && l.status !== "replied" && <button className="ghost" onClick={() => mark(l.id, "read")}>Marcar leído</button>}
          {l.status !== "replied" && <button className="ghost" onClick={() => mark(l.id, "replied")}>Respondido</button>}
          {l.status !== "archived" && <button className="ghost" onClick={() => mark(l.id, "archived")}>Archivar</button>}
        </div>
      </li>)}</ul>
    </div>
  </div>;
}

// T-015: overlay de entrega — muestra la web a pantalla completa tras diseñar.
// Reutiliza el iframe de /api/sites/:id/preview y el publish() del panel.
interface DeliveryOverlayProps {
  siteId: string;
  PAGE: string;
  publishedUrl: string | null;
  onPublish: (confirmVisual?: boolean) => Promise<void>;
  onClose: () => void;
  visualNotice: string[];
  blockers: string[];
  activeElsewhere: { id: string; name: string } | null;
  onUnpublishAndRetry: (id: string) => Promise<void>;
}
function DeliveryOverlay({ siteId, PAGE, publishedUrl, onPublish, onClose, visualNotice, blockers, activeElsewhere, onUnpublishAndRetry }: DeliveryOverlayProps) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);

  // Foco al abrir para que Escape funcione y el lector de pantalla anuncie el diálogo.
  useEffect(() => { overlayRef.current?.focus(); }, []);

  // Escape cierra.
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") onClose(); }
    document.addEventListener("keydown", onKey);
    // El fondo no debe hacer scroll mientras el overlay está abierto.
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);

  async function handlePublish() {
    setBusy(true);
    await onPublish();
    setBusy(false);
    // Si ya hay URL publicada (publish() la dejó en el estado del padre) cerramos
    // el overlay y marcamos como hecho para mostrar el enlace.
    setDone(true);
  }

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label="Así queda tu web"
      className="delivery-overlay"
      tabIndex={-1}
    >
      <header className="delivery-header">
        <div className="delivery-title">
          <span className="delivery-heading">Así queda tu web</span>
          <span className="delivery-sub">Revísala antes de publicar</span>
        </div>
        <button className="delivery-close ghost" onClick={onClose} aria-label="Cerrar vista previa">✕</button>
      </header>

      <div className="delivery-frame">
        <iframe
          title="Vista previa de entrega"
          sandbox="allow-scripts"
          src={`/api/sites/${siteId}/preview?page=${PAGE}`}
          className="delivery-iframe"
        />
      </div>

      <footer className="delivery-footer">
        {/* Avisos de bloqueo o conflicto, compactos */}
        {blockers.length > 0 && (
          <div className="delivery-alert" role="alert">
            <strong>Para publicar falta:</strong> {blockers[0]}{blockers.length > 1 ? ` (+${blockers.length - 1} más)` : ""}
          </div>
        )}
        {activeElsewhere && (
          <div className="delivery-alert" role="status">
            <strong>«{activeElsewhere.name}»</strong> ya está publicado.{" "}
            {activeElsewhere.id && (
              <button className="delivery-inline-action" onClick={() => { setBusy(true); void onUnpublishAndRetry(activeElsewhere.id).finally(() => setBusy(false)); }}>
                Despublicar ese y publicar este
              </button>
            )}
          </div>
        )}
        {visualNotice.length > 0 && !done && (
          <div className="delivery-alert delivery-alert--warn" role="status">
            <strong>Aviso de estilo</strong> (no impide publicar): {visualNotice[0]}
          </div>
        )}
        {done && publishedUrl && (
          <div className="delivery-published" role="status">
            <span>✓ Publicado en <strong>{publishedUrl.replace("https://", "")}</strong></span>
            <a className="delivery-open-link" href={publishedUrl} target="_blank" rel="noreferrer">Abrir sitio →</a>
          </div>
        )}
        <div className="delivery-actions">
          {!done && (
            <button
              className="primary delivery-btn-publish"
              disabled={busy || blockers.length > 0}
              onClick={() => void handlePublish()}
            >{busy ? "Publicando…" : visualNotice.length > 0 ? "Publicar igual" : "Publicar"}</button>
          )}
          <button className="ghost delivery-btn-change" onClick={onClose}>
            {done ? "Cerrar" : "Cambiar algo"}
          </button>
        </div>
      </footer>
    </div>
  );
}

// Pestaña «Contenido» (T-026): cifras, testimonios, carta de precios, equipo y
// horario del dueño. Se editan directamente las secciones `metrics`,
// `testimonials`, `pricing`, `team` y `hours` de la página, por el mismo camino
// que ya usa el editor (`PUT /draft` con `expectedRev`), sin endpoint nuevo.
//
// Qué se guarda y cuándo una sección deja de ser de ejemplo lo decide
// `content-edit.ts`: aquí solo hay formularios. Así el flujo se prueba sin
// navegador (`test/content-edit.test.mjs`).

/** Contador de caracteres: solo se pinta cuando quedan menos de 10. */
function Counter({ value, max }: { value: string; max: number }) {
  const left = max - value.length;
  if (left >= 10) return null;
  return <small className="content-counter">{left}</small>;
}

function ContentTab({ siteId, PAGE, doc, rev, onSaved, onConflict }: {
  siteId: string; PAGE: string; doc: any; rev: number;
  onSaved: (doc: any, rev: number) => void; onConflict: () => void | Promise<void>;
}) {
  const metricsSection = findSection(doc, PAGE, "metrics");
  const testimonialsSection = findSection(doc, PAGE, "testimonials");
  const pricingSection = findSection(doc, PAGE, "pricing");
  const teamSection = findSection(doc, PAGE, "team");
  const hoursSection = findSection(doc, PAGE, "hours");
  const [metrics, setMetrics] = useState<Metric[]>(metricsSection?.props?.items ?? []);
  const [testimonials, setTestimonials] = useState<Testimonial[]>(testimonialsSection?.props?.items ?? []);
  // `items` es la carta de servicios (lo que se publica si hay filas) y `plans`
  // las tarjetas de suscripción: las dos formas de `pricing`, las dos editables.
  const [items, setItems] = useState<PricingItem[]>(pricingSection?.props?.items ?? []);
  const [plans, setPlans] = useState<Plan[]>(pricingSection?.props?.plans ?? []);
  const [people, setPeople] = useState<TeamPerson[]>(teamSection?.props?.people ?? []);
  const [hours, setHours] = useState<HoursRow[]>(hoursSection?.props?.items ?? []);
  // Contacto del negocio (fase de datos propuestos): los dos campos y la lista de
  // los que rellenó el sistema, que es lo que enciende la marca «propuesto».
  const contactoGuardado = contactoActual(doc);
  const [phone, setPhone] = useState(contactoGuardado.phone);
  const [whatsapp, setWhatsapp] = useState(contactoGuardado.whatsapp);
  const [propuestos, setPropuestos] = useState<string[]>(contactoGuardado.propuestos);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Un cambio por fila: se reemplaza la fila y se deja el resto como estaba.
  const setItemAt = (i: number, patch: Partial<PricingItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const setPlanAt = (i: number, patch: Partial<Plan>) => setPlans(plans.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const setPersonAt = (i: number, patch: Partial<TeamPerson>) => setPeople(people.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const setHourAt = (i: number, patch: Partial<HoursRow>) => setHours(hours.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function saveAll() {
    setSaving(true); setError(null);
    // La limpieza de cada lista y el `sample: false` de lo que el dueño tocó
    // están en `buildContentDoc`; aquí no se decide nada de eso.
    const conContenido = buildContentDoc(doc, PAGE, { metrics, testimonials, plans, items, people, hours });
    // El contacto va después: `buildContactoDoc` decide qué sigue siendo
    // propuesto y copia a la sección el teléfono que el dueño confirmó.
    const next = buildContactoDoc(conContenido, PAGE, { phone, whatsapp });

    const r = await api(`/api/sites/${siteId}/draft`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ doc: next, expectedRev: rev }) });
    setSaving(false);
    if (r.status === 409) { setError("Otro cambio fue guardado. Recargando…"); await onConflict(); return; }
    if (!r.ok) { setError("No se pudo guardar"); return; }
    const d = await r.json() as { rev: number };
    setPropuestos(contactoActual(next).propuestos);
    onSaved(next, d.rev);
  }

  // Aviso de secciones que hoy se publican con filas de ejemplo (criterio del
  // 28-nov): desaparece solo en cuanto el dueño guarda sus datos, porque la
  // sección queda marcada `sample: false`.
  const aviso = sampleNotice(sampleLabels(doc, PAGE));

  return <div className="content-tab">
    <h2>Tu contenido</h2>
    <p className="muted">Lo que escribas aquí aparece tal cual en tu web. Nada se publica inventado.</p>
    {aviso ? <p className="content-sample" role="status">{aviso}</p> : null}

    <section className="content-block">
      <h3>Contacto</h3>
      <p className="content-hint">El teléfono y el WhatsApp con los que te encuentran. Lo marcado como <strong>propuesto</strong> lo ha rellenado el sistema para que tu web no salga sin contacto: cámbialo por el tuyo y la marca desaparece.</p>
      <div className="content-row">
        <span className="content-field"><input maxLength={30} aria-label="Teléfono" placeholder="+57 300 000 0000" value={phone} onChange={e => setPhone(e.target.value)}/><Counter value={phone} max={30}/></span>
        {propuestos.includes("phone") ? <span className="content-propuesto" role="status">Propuesto, revísalo</span> : null}
      </div>
      <div className="content-row">
        <span className="content-field"><input maxLength={30} aria-label="WhatsApp" placeholder="+57 300 000 0000" value={whatsapp} onChange={e => setWhatsapp(e.target.value)}/><Counter value={whatsapp} max={30}/></span>
        {propuestos.includes("whatsapp") ? <span className="content-propuesto" role="status">Propuesto, revísalo</span> : null}
      </div>
    </section>

    <section className="content-block">
      <h3>Cifras</h3>
      <p className="content-hint">Sin cifras, esta sección no aparece en tu web. Necesitas al menos 3.</p>
      {metrics.length === 0
        ? <button className="ghost" onClick={() => setMetrics([{ value: "", label: "" }])}>Añadir cifra</button>
        : <>
          {metrics.map((m, i) => <div className="content-row" key={i}>
            <span className="content-field"><input maxLength={20} placeholder="+120" value={m.value} onChange={e => setMetrics(metrics.map((x, j) => j === i ? { ...x, value: e.target.value } : x))}/><Counter value={m.value} max={20}/></span>
            <span className="content-field"><input maxLength={80} placeholder="pacientes al año" value={m.label} onChange={e => setMetrics(metrics.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}/><Counter value={m.label} max={80}/></span>
            <button className="ghost content-remove" aria-label="Quitar cifra" onClick={() => setMetrics(metrics.filter((_, j) => j !== i))}>✕</button>
          </div>)}
          <button className="ghost" disabled={metrics.length >= 6} onClick={() => setMetrics([...metrics, { value: "", label: "" }])}>Añadir otra cifra</button>
        </>}
    </section>

    <section className="content-block">
      <h3>Testimonios</h3>
      <p className="content-hint">Sin testimonios, esta sección no aparece en tu web. Necesitas al menos 1.</p>
      {testimonials.length === 0
        ? <button className="ghost" onClick={() => setTestimonials([{ quote: "", name: "", role: "" }])}>Añadir testimonio</button>
        : <>
          {testimonials.map((t, i) => <div className="content-row content-row--stack" key={i}>
            <span className="content-field content-field--block"><textarea maxLength={600} placeholder="Lo que dijo tu cliente" value={t.quote} onChange={e => setTestimonials(testimonials.map((x, j) => j === i ? { ...x, quote: e.target.value } : x))}/><Counter value={t.quote} max={600}/></span>
            <div className="content-row">
              <span className="content-field"><input maxLength={80} placeholder="Nombre" value={t.name} onChange={e => setTestimonials(testimonials.map((x, j) => j === i ? { ...x, name: e.target.value } : x))}/><Counter value={t.name} max={80}/></span>
              <span className="content-field"><input maxLength={80} placeholder="Rol (opcional)" value={t.role ?? ""} onChange={e => setTestimonials(testimonials.map((x, j) => j === i ? { ...x, role: e.target.value } : x))}/><Counter value={t.role ?? ""} max={80}/></span>
              <button className="ghost content-remove" aria-label="Quitar testimonio" onClick={() => setTestimonials(testimonials.filter((_, j) => j !== i))}>✕</button>
            </div>
          </div>)}
          <button className="ghost" disabled={testimonials.length >= 6} onClick={() => setTestimonials([...testimonials, { quote: "", name: "", role: "" }])}>Añadir otro testimonio</button>
        </>}
    </section>

    <section className="content-block">
      <h3>Precios</h3>
      <p className="content-hint">La carta es lo que se publica: un servicio y su precio por fila. Con al menos una fila (o una tarjeta) la sección aparece; sin ninguna, no.</p>
      {items.length === 0
        ? <button className="ghost" onClick={() => setItems([{ name: "", price: "", duration: "" }])}>Añadir servicio a la carta</button>
        : <>
          {items.map((it, i) => <div className="content-row content-row--stack" key={i}>
            <div className="content-row">
              <span className="content-field"><input maxLength={60} placeholder="Servicio" value={it.name} onChange={e => setItemAt(i, { name: e.target.value })}/><Counter value={it.name} max={60}/></span>
              <span className="content-field"><input maxLength={20} placeholder="60 €" value={it.price} onChange={e => setItemAt(i, { price: e.target.value })}/><Counter value={it.price} max={20}/></span>
              <button className="ghost content-remove" aria-label="Quitar servicio" onClick={() => setItems(items.filter((_, j) => j !== i))}>✕</button>
            </div>
            <div className="content-row">
              <span className="content-field"><input maxLength={40} placeholder="45 min" value={it.duration ?? ""} onChange={e => setItemAt(i, { duration: e.target.value })}/><Counter value={it.duration ?? ""} max={40}/></span>
            </div>
          </div>)}
          <button className="ghost" disabled={items.length >= 12} onClick={() => setItems([...items, { name: "", price: "", duration: "" }])}>Añadir otro servicio</button>
        </>}
      {plans.length > 0 && <>
        <p className="content-hint">Tarjetas de suscripción: solo se usan si la carta no tiene filas.</p>
        {plans.map((p, i) => <div className="content-row content-row--stack" key={i}>
          <div className="content-row">
            <span className="content-field"><input maxLength={40} placeholder="Nombre del plan" value={p.name} onChange={e => setPlanAt(i, { name: e.target.value })}/><Counter value={p.name} max={40}/></span>
            <span className="content-field"><input maxLength={20} placeholder="$299" value={p.price} onChange={e => setPlanAt(i, { price: e.target.value })}/><Counter value={p.price} max={20}/></span>
            <label className="content-highlight"><input type="checkbox" checked={!!p.highlighted} onChange={e => setPlanAt(i, { highlighted: e.target.checked })}/> Destacado</label>
            <button className="ghost content-remove" aria-label="Quitar plan" onClick={() => setPlans(plans.filter((_, j) => j !== i))}>✕</button>
          </div>
          {p.features.map((f, k) => <div className="content-row" key={k}>
            <span className="content-field"><input maxLength={120} placeholder="Qué incluye" value={f} onChange={e => setPlanAt(i, { features: p.features.map((y, l) => l === k ? e.target.value : y) })}/><Counter value={f} max={120}/></span>
            <button className="ghost content-remove" aria-label="Quitar línea" onClick={() => setPlanAt(i, { features: p.features.filter((_, l) => l !== k) })}>✕</button>
          </div>)}
          <button className="ghost" disabled={p.features.length >= 12} onClick={() => setPlanAt(i, { features: [...p.features, ""] })}>Añadir línea</button>
        </div>)}
        <button className="ghost" disabled={plans.length >= 6} onClick={() => setPlans([...plans, { name: "", price: "", features: [""], highlighted: false }])}>Añadir otra tarjeta</button>
      </>}
    </section>

    <section className="content-block">
      <h3>Equipo</h3>
      <p className="content-hint">Quién atiende. Sin al menos una ficha, esta sección no aparece en tu web.</p>
      {people.length === 0
        ? <button className="ghost" onClick={() => setPeople([{ name: "", role: "", bio: "" }])}>Añadir persona</button>
        : <>
          {people.map((p, i) => <div className="content-row content-row--stack" key={i}>
            <div className="content-row">
              <span className="content-field"><input maxLength={80} placeholder="Nombre" value={p.name} onChange={e => setPersonAt(i, { name: e.target.value })}/><Counter value={p.name} max={80}/></span>
              <span className="content-field"><input maxLength={80} placeholder="Rol" value={p.role} onChange={e => setPersonAt(i, { role: e.target.value })}/><Counter value={p.role} max={80}/></span>
              <button className="ghost content-remove" aria-label="Quitar persona" onClick={() => setPeople(people.filter((_, j) => j !== i))}>✕</button>
            </div>
            <span className="content-field content-field--block"><textarea maxLength={200} placeholder="Descripción corta" value={p.bio ?? ""} onChange={e => setPersonAt(i, { bio: e.target.value })}/><Counter value={p.bio ?? ""} max={200}/></span>
          </div>)}
          <button className="ghost" disabled={people.length >= 8} onClick={() => setPeople([...people, { name: "", role: "", bio: "" }])}>Añadir otra persona</button>
        </>}
    </section>

    <section className="content-block">
      <h3>Horario</h3>
      <p className="content-hint">Horario e información práctica, en pares de etiqueta y valor. Sin filas, no aparece.</p>
      {hours.length === 0
        ? <button className="ghost" onClick={() => setHours([{ label: "", value: "" }])}>Añadir fila de horario</button>
        : <>
          {hours.map((h, i) => <div className="content-row" key={i}>
            <span className="content-field"><input maxLength={40} placeholder="Cuándo" value={h.label} onChange={e => setHourAt(i, { label: e.target.value })}/><Counter value={h.label} max={40}/></span>
            <span className="content-field"><input maxLength={120} placeholder="Lunes a viernes, 9:00–18:00" value={h.value} onChange={e => setHourAt(i, { value: e.target.value })}/><Counter value={h.value} max={120}/></span>
            <button className="ghost content-remove" aria-label="Quitar fila" onClick={() => setHours(hours.filter((_, j) => j !== i))}>✕</button>
          </div>)}
          <button className="ghost" disabled={hours.length >= 8} onClick={() => setHours([...hours, { label: "", value: "" }])}>Añadir otra fila</button>
        </>}
    </section>

    {error && <div className="alert">{error}</div>}
    <button className="primary" disabled={saving} onClick={() => void saveAll()}>{saving ? "Guardando…" : "Guardar contenido"}</button>
  </div>;
}

function Editor({ siteId }: { siteId: string }) {
  const PAGE = new URLSearchParams(location.search).get("page") ?? "p_home"; const [doc, setDoc] = useState<any>(null); const [rev, setRev] = useState(0); const [status, setStatus] = useState("Cargando tu editor…"); const [assets, setAssets] = useState<EditorAsset[]>([]); const [uploading, setUploading] = useState(false); const lastData = useRef<any>(null); const [blockers, setBlockers] = useState<string[]>([]);
  // Avisos de estilo (6.5): informan, no bloquean. El dueno decide publicar.
  const [visualNotice, setVisualNotice] = useState<string[]>([]); const [publishedUrl, setPublishedUrl] = useState<string|null>(null);
  // Otro sitio de la misma cuenta ya esta publicado (spec 1.15: solo uno). Se
  // guarda id y nombre para ofrecer despublicarlo desde el mismo aviso, sin
  // `confirm()` del navegador.
  const [activeElsewhere, setActiveElsewhere] = useState<{ id: string; name: string }|null>(null);
  // Diseño del constructor (etapa C): pestaña activa, si el chat esta
  // colapsado (mas sitio para el lienzo), que ve el movil y si el agente
  // esta disenando ahora mismo (para el esqueleto animado del lienzo).
  const [pageTab, setPageTab] = useState<"site" | "domain" | "content">("site");
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [mobileView, setMobileView] = useState<"chat" | "site">("chat");
  const [designing, setDesigning] = useState(false);
  // El chat avisa de que el run termino antes de que el documento nuevo este
  // aqui: `onDraftChanged` no trae el `doc`, hay que pedirlo. Ese hueco es el
  // parpadeo: el lienzo pintaba el documento anterior (Outline: No items,
  // lienzo gris) y el sitio aparecia unos segundos despues. Mientras
  // `pendingDoc` este puesto, el lienzo se queda en el esqueleto que ya existe.
  const [pendingDoc, setPendingDoc] = useState(false);
  // Si el run ha estado en marcha en esta sesion de pagina. Al reabrir un sitio
  // ya disenado el chat tambien avisa de la ejecucion anterior, pero ahi el
  // documento ya esta cargado: no hay hueco que tapar.
  const runWasActive = useRef(false);
  // El prompt con el que el dueno creo el sitio desde BuilderHome viaja en el
  // documento, no en sessionStorage: sobrevive a una recarga o a volver mas
  // tarde al mismo sitio. Se lee con `ownerPrompt`, que prefiere
  // `design.ownerPrompt`: el agente guarda ahi la frase literal, porque
  // `design.brief` es el compuesto y `design.idea` el resumen del preset.
  const initialPrompt = ownerPrompt(doc as { design?: { ownerPrompt?: string; brief?: string; idea?: string } } | null);
  async function refreshAssets() { try { const r = await api(`/api/sites/${siteId}/assets`); if (!r.ok) return; const body = await r.json() as { assets?: EditorAsset[] }; setAssets(Array.isArray(body.assets) ? body.assets : []); } catch { setAssets([]); } }
  async function removeAsset(id: string) { if (!confirm("¿Eliminar esta imagen?")) return; const r = await api(`/api/sites/${siteId}/assets?id=${encodeURIComponent(id)}`, { method: "DELETE" }); if (r.ok) { await refreshAssets(); setStatus("Imagen eliminada"); } }
  async function upload(file: File) { setUploading(true); const r = await api(`/api/sites/${siteId}/assets?kind=image`, { method: "POST", headers: { "content-type": file.type }, body: file }); setUploading(false); if (r.ok) { await refreshAssets(); setStatus("Imagen subida. Copia su ID en el bloque Imagen."); } else {
    // Decir "no se pudo" ante una cuota llena deja al dueno subiendo la misma
    // imagen una y otra vez sin entender por que.
    const d = await r.json().catch(() => ({})) as { error?: string };
    setStatus(d.error === "site_asset_count_exceeded" ? "Has llegado al límite de imágenes de este sitio. Borra alguna para subir otra."
      : d.error === "site_quota_exceeded" ? "Tu sitio ha alcanzado el espacio total disponible. Borra archivos para liberar espacio."
      : d.error === "too_large" ? "La imagen pesa demasiado. El máximo es 5 MB."
      : "No se pudo subir la imagen. Comprueba que es JPG, PNG o WebP.");
  } }
  useEffect(() => { void refreshAssets(); }, [siteId]);
  const saving = useRef(false); const pending = useRef<any>(null); const docRef = useRef<any>(null); const revRef = useRef(0); const [showPreview, setShowPreview] = useState(false); const [showAssets, setShowAssets] = useState(true); const [showStyles, setShowStyles] = useState(false); const [showInbox, setShowInbox] = useState(false); const [newLeads, setNewLeads] = useState(0);
  // T-015: overlay de entrega — se abre tras un run de diseño exitoso, una vez
  // por sesión. `deliveryDismissed` recuerda si el dueño ya lo cerró para no
  // volver a abrirlo. `showDelivery` controla si está visible ahora mismo.
  const [showDelivery, setShowDelivery] = useState(false);
  const deliveryDismissed = useRef(false);
  // Ref al botón que abrió el overlay: se devuelve el foco al cerrar.
  const deliveryTriggerRef = useRef<HTMLElement | null>(null);
  function openDelivery() {
    if (deliveryDismissed.current) return;
    deliveryTriggerRef.current = document.activeElement as HTMLElement | null;
    setShowDelivery(true);
  }
  function closeDelivery() {
    deliveryDismissed.current = true;
    setShowDelivery(false);
    deliveryTriggerRef.current?.focus();
  }
  // Contador de mensajes sin leer: se refresca al entrar y al volver de la bandeja.
  // Va despues de las declaraciones: el array de dependencias se evalua al
  // renderizar, asi que leerlo antes de existir deja el editor en blanco.
  useEffect(() => { api(`/api/sites/${siteId}/leads`).then(async r => { if (!r.ok) return; const d = await r.json() as { newCount?: number }; setNewLeads(Number(d.newCount ?? 0)); }).catch(() => {}); }, [siteId, showInbox]);
  useEffect(() => { api(`/api/sites/${siteId}/draft`).then(async r => { if (r.status === 401) return go("/app"); if (!r.ok) throw new Error("No se pudo cargar"); const d = await r.json() as Draft; docRef.current = d.doc; revRef.current = d.rev; setDoc(d.doc); setRev(d.rev); setStatus("Listo para crear"); }).catch(() => setStatus("No se pudo cargar el editor")); }, [siteId]);
  if (!doc) return <div className="loading"><Brand/><p>{status}</p></div>;
  async function reloadDraft(): Promise<boolean> {
    const r = await api(`/api/sites/${siteId}/draft`);
    if (!r.ok) return false;
    const d = await r.json() as Draft;
    docRef.current = d.doc; revRef.current = d.rev; setDoc(d.doc); setRev(d.rev);
    return true;
  }
  /**
   * Se llama cuando el chat dice que la ejecucion termino (o cuando se
   * deshace): a partir de ahi hay un documento nuevo en el servidor, pero el
   * panel todavia no lo tiene. En ese hueco no se puede pintar el editor con el
   * documento viejo, asi que se mantiene el esqueleto hasta que la revision del
   * borrador avanza de verdad.
   *
   * La revision solo sube al guardar (saveDraft y el deshacer), asi que "rev
   * mayor que antes" es la unica prueba fiable de que llego lo nuevo. Si el
   * borrador no cambia -- un run que no guardo nada o un fetch que falla -- se
   * suelta el esqueleto en vez de dejarlo pegado para siempre.
   */
  async function afterDocChange() {
    const before = revRef.current;
    const justFinished = runWasActive.current;
    runWasActive.current = false;
    // Solo tapa el lienzo el aviso de un run que acaba de terminar aqui.
    if (justFinished) setPendingDoc(true);
    for (let attempt = 0; attempt < (justFinished ? 5 : 1); attempt++) {
      const ok = await reloadDraft();
      if (!ok || revRef.current > before) break;
      // El agente escribe el borrador al cerrar el run: la primera lectura puede
      // adelantársele. Se reintenta con una espera corta, sin sondeo infinito.
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    setPendingDoc(false);
    // T-015: solo tras un run que acaba de terminar (justFinished) se abre el
    // overlay de entrega. Al reabrir un sitio ya diseñado no se abre nunca.
    if (justFinished) openDelivery();
  } const save = async (data: any) => { lastData.current = data; pending.current = data; if (saving.current) return; saving.current = true; while (pending.current) { const current = pending.current; pending.current = null; const next = mergeEditedPage(docRef.current ?? doc, puckToDocument({ content: current.content, root: current.root }, PAGE)); setStatus("Guardando…"); const r = await api(`/api/sites/${siteId}/draft`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ doc: next, expectedRev: revRef.current }) }); if (r.status === 409) { setStatus("Otro cambio fue guardado. Recargando…"); const d = await (await api(`/api/sites/${siteId}/draft`)).json() as Draft; docRef.current = d.doc; revRef.current = d.rev; setDoc(d.doc); setRev(d.rev); continue; } if (!r.ok) { setStatus("No se pudo guardar"); continue; } const d = await r.json() as { rev: number }; docRef.current = next; revRef.current = d.rev; setDoc(next); setRev(d.rev); setStatus("Guardado"); } saving.current = false; };
  // Publicar devuelve el hostname asignado. Sin el, el dueno no sabe donde
  // esta su sitio: se le muestra en un aviso y queda en el estado.
  // Un unico boton: guarda y publica. Antes habia dos ("Publish" dentro del
  // editor y "Publicar sitio" arriba) y cada uno hacia algo distinto.
  //
  // Cuando la publicacion se bloquea se dice QUE falta. El aviso generico
  // "revisa el contenido" no daba al dueno forma de saber que corregir.
  async function publish(confirmVisual = false) {
    setStatus(confirmVisual ? "Publicando igual…" : "Publicando…");
    if (pending.current) await save(pending.current);
    const r = await api(`/api/sites/${siteId}/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(confirmVisual ? { confirmVisual: true } : {}),
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({})) as {
        error?: string;
        findings?: { code: string; severity?: string }[];
        activeSiteId?: string;
        activeSiteName?: string;
      };
      // Spec 1.15: solo un sitio publicado por cuenta. Ya hay otro `active`, y
      // la base lo impide con un indice parcial. Antes esto reventaba el
      // proceso y el panel recibia un 502 sin explicacion; ahora se nombra el
      // sitio que ocupa el turno y se ofrece despublicarlo y reintentar.
      if (d.error === "another_site_active") {
        const name = (d.activeSiteName ?? "").trim() || "tu otro sitio";
        setActiveElsewhere({ id: String(d.activeSiteId ?? ""), name });
        setStatus("Ya tienes un sitio publicado");
        return;
      }
      // Spec 6.5: un aviso visual no impide publicar; solo se ensena y se pide
      // confirmacion. Un bloqueo de contenido (6.4) si obliga a corregir.
      if (d.error === "visual_confirm") {
        const visual = (d.findings ?? []).filter((f) => f.severity === "error").map((f) => f.code);
        setVisualNotice([...new Set(visual)].length ? [...new Set(visual)].map(findingLabel) : ["Hay avisos de estilo"]);
        setStatus("Puedes publicar igual");
        return;
      }
      // Solo los `error` bloquean la publicacion. Antes se listaban tambien
      // avisos e informativos (MISSING_ALT, CTA_MISSING), asi que el dueno veia
      // una lista de fallos que en realidad no le impedian publicar.
      const codes = [...new Set((d.findings ?? []).filter((f) => f.severity === "error").map((f) => f.code))];
      setBlockers(codes.length ? codes.map(findingLabel) : ["No se pudo publicar"]);
      setStatus("Falta algo para publicar");
      return;
    }
    setVisualNotice([]);
    const d = await r.json() as { version: number; hostname?: string };
    if (d.hostname) { setPublishedUrl(`https://${d.hostname}`); setStatus("Publicado correctamente"); }
    else setStatus("Publicado, pero sin dirección: no queda sitio en el pool de dominios");
  }
  // Despublica el sitio que ocupaba el turno y reintenta publicar este. Dos
  // pasos en un boton: el dueno ya ha dicho que quiere publicar este sitio.
  async function unpublishAndRetry(id: string) {
    setStatus("Despublicando el otro sitio…");
    const r = await api(`/api/sites/${id}/unpublish`, { method: "POST" });
    if (!r.ok) { setStatus("No se pudo despublicar el otro sitio"); return; }
    setActiveElsewhere(null);
    await publish();
  }
  if (showStyles) {
    return <StyleStart
      siteId={siteId}
      expectedRev={rev}
      // Aqui se llega desde el editor con un sitio ya escrito: cambiar de
      // estilo debe preguntar si conserva el contenido o empieza de cero.
      hasContent
      onApplied={() => { setShowStyles(false); void reloadDraft(); }}
      onSkip={() => setShowStyles(false)}
    />;
  }
  // El lienzo del sitio: el editor de Puck tal cual, con la biblioteca de
  // imagenes. Se saca a una variable para poder pintarlo dentro del marco
  // redondeado del constructor y, en el movil, en su propia pestaña.
  const canvas = <>
    <Puck
      // `publicUrl` es opcional en la respuesta: con exactOptionalPropertyTypes
      // no se puede pasar `path: undefined`, y un asset sin URL en el selector
      // solo daria una imagen rota. Se filtra.
      config={buildEditorConfig({ assets: assets.filter(a => a.publicUrl).map(a => ({ id: a.id, path: a.publicUrl as string })) })}
      data={documentToPuck(doc, PAGE)}
      onChange={save}
      overrides={{
        // El lienzo es un iframe: el CSS del panel no llega dentro, asi que
        // el editor mostraba las secciones desnudas. Se inyecta el tema del
        // documento para ver el sitio como quedara publicado.
        iframe: ({ children, document: frame }) => (
          <FrameTheme frame={frame} css={doc ? themeCss(doc.theme) : ""}>{children}</FrameTheme>
        ),
        // Sin acciones propias en la cabecera de Puck. Devolver `null` no es un
        // elemento valido para su tipo de render, aunque en pantalla no se note.
        "headerActions": () => <></>,
      }}
    />
    {showAssets && <aside className="asset-popover" aria-label="Biblioteca de imágenes">
      <header>
        <div><h3>Biblioteca de imágenes</h3><p>Arrastra una miniatura al campo Imagen.</p></div>
        <button className="close" onClick={() => setShowAssets(false)} aria-label="Cerrar biblioteca">✕</button>
      </header>
      <label className="upload-button">{uploading ? "Subiendo…" : "Subir imagen"}<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={uploading} onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); e.currentTarget.value = ""; }}/></label>
      <div className="asset-list">
        {assets.length ? assets.map(a => <button className="asset-item" key={a.id} draggable onDragStart={e => e.dataTransfer.setData("text/asset-id", a.id)} title="Arrastra al campo Imagen o haz clic para copiar el ID" onClick={() => { void navigator.clipboard?.writeText(a.id); setStatus("ID copiado al portapapeles"); }}>
          {a.publicUrl ? <img className="asset-thumb" src={a.publicUrl} alt="" onError={e => { e.currentTarget.style.visibility = "hidden"; }}/> : <span className="asset-thumb asset-thumb--empty">—</span>}
          <span className="asset-meta"><span>{a.id.slice(0, 8)}</span><small>{a.bytes ? `${Math.round(a.bytes / 1024)} KB` : "imagen"}</small></span>
          <b className="asset-remove" role="button" tabIndex={0} aria-label="Eliminar imagen" onClick={e => { e.stopPropagation(); void removeAsset(a.id); }}>✕</b>
        </button>) : <p className="asset-empty">Aún no has subido imágenes.</p>}
      </div>
    </aside>}
  </>;

  return <div className="builder-shell">
    {/* Capa, no pantalla: cerrarla no debe desmontar el editor ni perder lo
        que el dueno tenia sin guardar. */}
    {showInbox && <Inbox siteId={siteId} onClose={() => setShowInbox(false)}/>}

    <header className="builder-top">
      <button className="back" onClick={() => go("/app")} aria-label="Volver al panel">←</button>
      <Brand/>
      <span className="builder-status">{status}</span>
      {/* Pestañas: el sitio es lo activo; el dominio, lo que viene despues. */}
      <div className="builder-tabs" role="tablist" aria-label="Secciones del sitio">
        <button role="tab" className="builder-tab" aria-selected={pageTab === "site"} onClick={() => setPageTab("site")}>Sitio</button>
        <button role="tab" className="builder-tab" aria-selected={pageTab === "content"} onClick={() => setPageTab("content")}>Contenido</button>
        <button role="tab" className="builder-tab" aria-selected={pageTab === "domain"} onClick={() => setPageTab("domain")}>Dominio</button>
      </div>
      <div className="builder-top-actions">
        {publishedUrl && <a className="published-url" href={publishedUrl} target="_blank" rel="noreferrer">{publishedUrl.replace("https://", "")}</a>}
        <button className="ghost builder-secondary-action" onClick={() => setShowInbox(true)}>Mensajes {newLeads > 0 && <span className="asset-count">{newLeads}</span>}</button>
        <button className="ghost builder-secondary-action" onClick={() => setShowPreview(true)}>Vista previa</button>
        <button className="primary" onClick={() => void publish()}>Publicar</button>
      </div>
    </header>

    {/* Avisos: un solo contenedor en columna bajo la barra. Primero lo que
        bloquea, luego lo que exige decision, al final el aviso de estilo
        (spec 6.5: ese nunca impide publicar). */}
    {(blockers.length > 0 || activeElsewhere || visualNotice.length > 0) && <div className="publish-alerts">
      {blockers.length > 0 && <div className="publish-blockers" role="alert">
        <strong>Para publicar falta:</strong>
        <ul>{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        <button className="ghost" onClick={() => setBlockers([])} aria-label="Cerrar">×</button>
      </div>}
      {activeElsewhere && <div className="publish-notice" role="status">
        <strong>Ya tienes un sitio publicado:</strong>
        <ul><li>«{activeElsewhere.name}» está publicado ahora mismo. Tu cuenta solo puede tener uno publicado a la vez.</li></ul>
        {activeElsewhere.id
          ? <button className="primary" onClick={() => void unpublishAndRetry(activeElsewhere.id)}>Despublicar «{activeElsewhere.name}» y publicar este</button>
          : <span className="muted small">Abre el otro sitio y despublícalo desde ahí.</span>}
        <button className="ghost" onClick={() => setActiveElsewhere(null)} aria-label="Descartar aviso">×</button>
      </div>}
      {visualNotice.length > 0 && <div className="publish-notice" role="status">
        <strong>Aviso de estilo (no impide publicar):</strong>
        <ul>{visualNotice.map((n) => <li key={n}>{n}</li>)}</ul>
        <button className="primary" onClick={() => void publish(true)}>Publicar igual</button>
        <button className="ghost" onClick={() => setVisualNotice([])} aria-label="Descartar aviso">×</button>
      </div>}
    </div>}

    {/* Pestañas del movil (<720px): en escritorio no se pintan. */}
    <div className="builder-mobile-tabs" role="tablist" aria-label="Vista del constructor">
      <button role="tab" aria-selected={mobileView === "chat"} onClick={() => setMobileView("chat")}>Chat</button>
      <button role="tab" aria-selected={mobileView === "site"} onClick={() => setMobileView("site")}>Vista</button>
    </div>

    <div className="builder-body" data-mobile-view={mobileView}>
      <div className="builder-chat-col" data-collapsed={chatCollapsed ? "" : undefined}>
        <DesignChat
          siteId={siteId}
          {...(initialPrompt ? { initialPrompt } : {})}
          collapsed={chatCollapsed}
          onDraftChanged={() => { void afterDocChange(); }}
          onRunningChange={(running) => {
            if (running) runWasActive.current = true;
            setDesigning(running);
          }}
          onShowResult={openDelivery}
          onAskLogo={() => setShowAssets(true)}
        />
        {/* De donde salio el sitio. Va dentro de la columna del chat para no
            mover el lienzo; con el chat plegado se oculta con el. `docRef` es
            la misma fuente que pinta el editor, no una peticion nueva. */}
        {!chatCollapsed && <OrigenDelSitio templateId={(docRef.current ?? doc)?.design?.templateId} />}
      </div>

      <section className="builder-canvas" aria-label="Tu sitio">
        <div className="builder-canvas-bar">
          <span className="builder-canvas-tag">{pageTab === "domain" ? "Dominio" : pageTab === "content" ? "Tu contenido" : "Tu sitio"}</span>
          {/* Plegar el chat da el ancho entero al lienzo para editar a mano. */}
          <div className="builder-canvas-actions">
            <button className="ghost" onClick={() => setChatCollapsed(v => !v)} aria-pressed={chatCollapsed}>
              {chatCollapsed ? "Mostrar chat" : "Ocultar chat"}
            </button>
            <button className="asset-trigger" aria-expanded={showAssets} onClick={() => setShowAssets(v => !v)}>
              Imágenes {assets.length > 0 && <span className="asset-count">{assets.length}</span>}
            </button>
            <button className="ghost" onClick={() => setShowStyles(true)}>Estilos</button>
          </div>
        </div>

        <div className="builder-canvas-stage">
          {pageTab === "domain"
            // La pestaña de dominio solo informa de lo que hay: la asignacion la
            // hace el servidor al publicar. No se inventa un gestor que no existe.
            ? <div className="builder-empty"><div className="builder-empty-inner">
                <h2>El dominio se asigna al publicar</h2>
                <p>{publishedUrl
                  ? <>Tu sitio está en <strong>{publishedUrl.replace("https://", "")}</strong>. Cada cuenta puede tener un sitio publicado a la vez.</>
                  : "Publica el sitio y te damos una dirección. Mientras tanto, el borrador no se sirve en ningún dominio."}</p>
              </div></div>
            : pageTab === "content"
              ? <ContentTab siteId={siteId} PAGE={PAGE} doc={docRef.current ?? doc} rev={revRef.current ?? rev}
                  onSaved={(nextDoc, nextRev) => { docRef.current = nextDoc; revRef.current = nextRev; setDoc(nextDoc); setRev(nextRev); setStatus("Guardado"); }}
                  onConflict={async () => { await reloadDraft(); }}/>
            : designing || pendingDoc
              ? <div className="builder-skeleton" role="status" aria-label={designing ? "Diseñando tu sitio" : "Cargando tu sitio"}>
                  <div className="builder-skel builder-skel--hero"/>
                  <div className="builder-skel builder-skel--line w70"/>
                  <div className="builder-skel builder-skel--line w45"/>
                  <div className="builder-skel builder-skel--row"><div className="builder-skel"/><div className="builder-skel"/></div>
                </div>
              : canvas}
        </div>
      </section>
    </div>

    {showDelivery && <DeliveryOverlay
      siteId={siteId}
      PAGE={PAGE}
      publishedUrl={publishedUrl}
      onPublish={async (confirmVisual) => { await publish(confirmVisual); }}
      onClose={closeDelivery}
      visualNotice={visualNotice}
      blockers={blockers}
      activeElsewhere={activeElsewhere}
      onUnpublishAndRetry={unpublishAndRetry}
    />}

    {showPreview && <div role="dialog" aria-modal="true" aria-label="Vista previa del sitio" className="preview-overlay" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "#0b1020", display: "flex", flexDirection: "column" }}>
      <header style={{ flex: "none", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "12px 20px", background: "#0b1020", borderBottom: "1px solid #1d2740" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#fff" }}>
          <span style={{ fontWeight: 700, fontSize: 14 }}>Vista previa</span>
          <span style={{ fontSize: 12, color: "#8b97b3" }}>Así verán tu sitio los visitantes</span>
        </div>
        <button onClick={() => setShowPreview(false)} style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 16px", borderRadius: 10, border: "1px solid #2b3757", background: "#131c33", color: "#fff", fontWeight: 650, fontSize: 13 }}>✕ Cerrar</button>
      </header>
      <iframe title="Vista previa" sandbox="allow-scripts" src={`/api/sites/${siteId}/preview?page=${PAGE}`} style={{ flex: 1, width: "100%", border: 0, background: "#fff" }}/>
    </div>}
  </div>;
}

function App() {
  const [route, setRoute] = useState(location.href); const [sites, setSites] = useState<Site[]>([]);
  const [state, setState] = useState("loading");
  useEffect(() => { const f = () => setRoute(location.href); addEventListener("popstate", f); return () => removeEventListener("popstate", f); }, []);
  async function refresh() { setState("loading"); try { const r = await api("/api/sites"); if (r.status === 401) { setState("login"); return; } if (!r.ok) throw new Error(); setSites((await r.json() as { sites: Site[] }).sites); setState("ready"); } catch { setState("error"); } }
  useEffect(() => { void refresh(); }, [route]);
  if (state === "loading") return <div className="loading"><Brand/><p>Cargando tu espacio…</p></div>;
  if (state === "login") return <Login onDone={() => { void refresh(); }}/>;
  if (state === "error") return <div className="loading"><Brand/><p>No pudimos conectar con tu espacio.</p><button className="primary" onClick={refresh}>Reintentar</button></div>;
  const siteId = new URL(route).searchParams.get("site");
  return siteId ? <Editor key={siteId} siteId={siteId}/> : <Dashboard sites={sites} refresh={refresh}/>;
}
createRoot(document.getElementById("root")!).render(<App/>);
