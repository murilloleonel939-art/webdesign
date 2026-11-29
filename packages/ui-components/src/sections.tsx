import type { Section } from "@webdesign/site-schema";

// Componentes puros de seccion (spec 6.2 y 6.3). No usan estado, efectos ni
// eventos: el editor los envuelve y el renderer los convierte a HTML estatico.
// Todo el texto entra como hijos de React, que escapa por si mismo.

export interface SectionProps {
  section: Section;
  // El editor no debe enlazar de verdad: dentro del editor se anula el href.
  editing?: boolean;
}

function safeHref(href: string, editing?: boolean): string | undefined {
  return editing ? undefined : href;
}

function Cta(props: { cta?: { label?: unknown; href?: unknown } | undefined; editing?: boolean | undefined }) {
  const label = typeof props.cta?.label === "string" ? props.cta.label : undefined;
  const href = typeof props.cta?.href === "string" ? props.cta.href : undefined;
  if (!label || !href) return null;
  const external = /^https?:/i.test(href);
  return (
    <a className="cta" href={safeHref(href, props.editing)} rel={external ? "noopener noreferrer" : undefined}>
      {label}
    </a>
  );
}

/**
 * Variantes de portada que COMPONEN de verdad.
 *
 * POR QUÉ ES UNA LISTA CERRADA: antes el hero recibía la variante del preset y,
 * además, `hero--image` cuando había foto, así que el HTML salía
 * `class="hero hero--graphic hero--image"`: dos composiciones a la vez, círculo
 * decorativo cortado por el borde y foto diminuta al lado del titular. Ahora la
 * variante es UNA, y decide dónde va la foto (dentro o fuera del hero):
 *
 *   default → texto; si hay foto, dos columnas (texto + foto)
 *   image   → dos columnas, la foto pesa más que el texto
 *   band    → titular arriba y la foto a sangre 16:9 debajo (nueva)
 *   offset  → foto primero y bloque de texto desplazado (nueva)
 *   full    → foto a sangre de fondo, texto sobre panel sólido (contraste)
 *   graphic → sin foto: titular grande y retícula deliberada
 *   center  → sin foto: titular centrado
 */
const HERO_VARIANTS = new Set(["default", "image", "band", "offset", "full", "graphic", "center"]);

/** ¿Esta variante pinta la foto dentro del hero? */
function heroEmbedsPhoto(variant: string): boolean {
  return variant === "default" || variant === "image" || variant === "band" || variant === "offset" || variant === "full";
}

export function HeroSection({ section, editing, resolveAsset }: SectionProps & { resolveAsset?: (id: string) => { src: string; alt: string } | undefined }) {
  const p = section.props as { headline?: unknown; subline?: unknown; cta?: { label?: string; href?: string }; image?: unknown };
  const headline = typeof p.headline === "string" ? p.headline : "";
  const subline = typeof p.subline === "string" ? p.subline : undefined;
  // `image` guarda un id de asset, igual que `ImageSection`: sin resolver no hay
  // URL que inventar, y un id huérfano cuenta como hero sin foto.
  const assetId = typeof p.image === "string" ? p.image : undefined;
  const resolved = assetId ? resolveAsset?.(assetId) : undefined;
  const pedida = section.variant ?? "default";
  const variant = HERO_VARIANTS.has(pedida) ? pedida : "default";
  // UNA sola variante en la clase. `hero--photo` no es otra composición: solo
  // dice si hay foto dentro, para que el CSS no dependa de la variante.
  const conFoto = resolved !== undefined && heroEmbedsPhoto(variant);
  const className = `hero hero--${variant}${conFoto ? " hero--photo" : ""}`;
  return (
    <section className={className} data-section-id={section.id}>
      <div>
        <h1>{headline}</h1>
        {subline ? <p>{subline}</p> : null}
        <Cta cta={p.cta} editing={editing} />
      </div>
      {conFoto ? <img src={resolved.src} alt={resolved.alt} loading="lazy" decoding="async" /> : null}
    </section>
  );
}

export function TextSection({ section }: SectionProps) {
  const p = section.props as { heading?: unknown; body?: unknown };
  const heading = typeof p.heading === "string" && p.heading.trim() ? p.heading : undefined;
  const body = typeof p.body === "string" ? p.body : "";
  // T-033: el párrafo también compone. `text--wide` lo lleva a ancho completo
  // con tipografía grande; `text--narrow` lo encierra en una columna estrecha.
  // Sin variante se queda como estaba (ancho de lectura del tema).
  const variante = section.variant;
  const clase = variante === undefined ? "text" : `text text--${variante}`;
  return (
    <section className={clase} data-section-id={section.id}>
      {heading ? <h2>{heading}</h2> : null}
      {body.split(/\n{2,}/).map((para, i) => (
        <p key={i}>{para}</p>
      ))}
    </section>
  );
}

export function ImageSection({ section, resolveAsset }: SectionProps & { resolveAsset?: (id: string) => { src: string; alt: string } | undefined }) {
  const p = section.props as { assetId?: unknown; alt?: unknown };
  const assetId = typeof p.assetId === "string" ? p.assetId : "";
  const resolved = resolveAsset?.(assetId);
  if (!resolved) return <section className="image" data-section-id={section.id} />;
  const alt = typeof p.alt === "string" ? p.alt : resolved.alt;
  return (
    <section className="image" data-section-id={section.id}>
      <img src={resolved.src} alt={alt} loading="lazy" decoding="async" />
    </section>
  );
}

export function GallerySection({ section, resolveAsset }: SectionProps & { resolveAsset?: (id: string) => { src: string; alt: string } | undefined }) {
  const ids = Array.isArray((section.props as { assetIds?: unknown }).assetIds)
    ? ((section.props as { assetIds: string[] }).assetIds)
    : [];
  // Sin resolver de assets la galeria queda vacia: nunca se inventan rutas.
  const images = ids.map((id) => resolveAsset?.(id)).filter((a): a is { src: string; alt: string } => a !== undefined);
  // T-036: con `motion` alto la galería se convierte en carrusel con
  // `overflow-x:auto`, y las fotos que quedan fuera del encuadre no se alcanzan
  // con el teclado (con el ratón se arrastra; con Tab no hay nada que enfocar).
  // El contenedor es una región desplazable enfocable: `tabindex="0"` la mete en
  // el orden de tabulación, `role="region"` + `aria-label` le dan nombre, y las
  // flechas del teclado desplazan el contenido de un elemento con scroll. Sin
  // esto, WCAG 2.1.1 (teclado) queda incumplido en cualquier navegador que no
  // soporte `::scroll-button()`.
  //
  // NO lleva `role="region"` explícito: `<section>` con nombre accesible YA es
  // una región (ARIA in HTML), así que el atributo era redundante —
  // html-validate lo marcaba (`no-redundant-role`) en todas las plantillas que
  // pintan galería. El nombre lo pone `aria-label`.
  return (
    <section
      className={`gallery gallery--${section.variant ?? "grid"}`}
      data-section-id={section.id}
      tabIndex={0}
      aria-label="Galería de fotos"
    >
      {images.map((a, i) => (
        <img key={i} src={a.src} alt={a.alt} loading="lazy" decoding="async" />
      ))}
    </section>
  );
}

export function FeaturesSection({ section }: SectionProps) {
  const p = section.props as { heading?: unknown; items?: unknown };
  const heading = typeof p.heading === "string" && p.heading.trim() ? p.heading : undefined;
  const items = Array.isArray(p.items) ? (p.items as { title: string; body: string }[]) : [];
  // B5: un proceso ("como trabajamos") se distingue por el id de la seccion
  // (`s_process...`). T-031: además, el preset puede pedir la variante
  // declarándola en sus secciones (`{"type":"features","variant":"steps"}`).
  // Antes solo se miraba el id, así que `features--steps` no dependía del
  // preset y los ocho presets pintaban la misma rejilla.
  const isProcess = section.id.startsWith("s_process");
  const steps = isProcess || section.variant === "steps";
  // T-033: una tercera composición, la rejilla de tarjetas. El mosaico (sin
  // sufijo) deja la primera pieza 2×2; `--cards` reparte tarjetas iguales.
  const cards = !steps && section.variant === "cards";
  const className = steps ? "features features--steps" : cards ? "features features--cards" : "features";
  return (
    <section className={className} data-section-id={section.id}>
      {heading ? <h2>{heading}</h2> : null}
      <ul>
        {items.map((it, i) => (
          <li key={i}>
            <h3>{it.title}</h3>
            <p>{it.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Una fila de la carta de precios, ya validada en el componente. */
interface CartaItem {
  name: string;
  description?: string;
  price: string;
  duration?: string;
  highlighted?: boolean;
}

/** Lee un texto opcional: lo que no es cadena con contenido no se pinta. */
function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

export function PricingSection({ section }: SectionProps) {
  const p = section.props as { heading?: unknown; plans?: unknown; items?: unknown };
  const heading = typeof p.heading === "string" && p.heading.trim() ? p.heading : undefined;
  const items = Array.isArray(p.items) ? (p.items as CartaItem[]) : [];
  if (items.length > 0) {
    return (
      <section className="pricing pricing--carta" data-section-id={section.id}>
        {heading ? <h2>{heading}</h2> : null}
        <dl>
          {items.map((it, i) => (
            <div key={i} className={it.highlighted === true ? "pricing__row pricing__row--destacado" : "pricing__row"}>
              <dt className="pricing__name">{it.name}</dt>
              {optionalText(it.description) ? <dd className="pricing__desc">{it.description}</dd> : null}
              <dd className="pricing__amount">
                <span className="pricing__price">{it.price}</span>
                {optionalText(it.duration) ? <span className="pricing__duration">{it.duration}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    );
  }
  const plans = Array.isArray(p.plans) ? (p.plans as { name: string; price: string; features: string[]; highlighted?: boolean }[]) : [];
  return (
    <section className="pricing" data-section-id={section.id}>
      {heading ? <h2>{heading}</h2> : null}
      {plans.map((plan, i) => (
        // T-025: el plan destacado se marca con clase, no con estilo inline.
        <article key={i} className={plan.highlighted === true ? "pricing__plan pricing__plan--featured" : "pricing__plan"}>
          <h3>{plan.name}</h3>
          <p className="pricing__price">{plan.price}</p>
          <ul>{Array.isArray(plan.features) ? plan.features.map((f, j) => <li key={j}>{f}</li>) : null}</ul>
        </article>
      ))}
    </section>
  );
}

/**
 * Equipo (T-037): nombre, rol y descripcion corta, con foto opcional.
 *
 * La foto solo se pinta si el id resuelve a un asset del sitio: un retrato de
 * banco al lado de un nombre real seria mentir, y un hueco gris seria peor que
 * una ficha sin foto.
 */
export function TeamSection({ section, resolveAsset }: SectionProps & { resolveAsset?: (id: string) => { src: string; alt: string } | undefined }) {
  const p = section.props as { heading?: unknown; people?: unknown };
  const heading = typeof p.heading === "string" && p.heading.trim() ? p.heading : undefined;
  const people = Array.isArray(p.people)
    ? (p.people as { name?: unknown; role?: unknown; bio?: unknown; photo?: unknown }[])
    : [];
  return (
    <section className="team" data-section-id={section.id}>
      {heading ? <h2>{heading}</h2> : null}
      <ul>
        {people.map((person, i) => {
          const photo = typeof person.photo === "string" ? resolveAsset?.(person.photo) : undefined;
          const bio = optionalText(person.bio);
          return (
            <li key={i}>
              {photo ? <img src={photo.src} alt={photo.alt} loading="lazy" decoding="async" /> : null}
              <h3>{typeof person.name === "string" ? person.name : ""}</h3>
              <p className="team__role">{typeof person.role === "string" ? person.role : ""}</p>
              {bio ? <p className="team__bio">{bio}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Horario e informacion practica (T-037): pares etiqueta/valor con filetes.
 *
 * `label` (CUANDO, DONDE, QUE TRAER) es el `dt` y el dato es el `dd`: asi el
 * lector de pantalla anuncia la etiqueta antes del valor. No se usa `table`
 * porque no hay dos dimensiones que cruzar, solo una lista con nombre.
 */
export function HoursSection({ section }: SectionProps) {
  const p = section.props as { heading?: unknown; items?: unknown };
  const heading = typeof p.heading === "string" && p.heading.trim() ? p.heading : undefined;
  const items = Array.isArray(p.items) ? (p.items as { label?: unknown; value?: unknown }[]) : [];
  return (
    <section className="hours" data-section-id={section.id}>
      {heading ? <h2>{heading}</h2> : null}
      <dl>
        {items.map((it, i) => (
          <div key={i} className="hours__row">
            <dt>{typeof it.label === "string" ? it.label : ""}</dt>
            <dd>{typeof it.value === "string" ? it.value : ""}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function TestimonialSection({ section }: SectionProps) {
  const p = section.props as { quote?: unknown; author?: unknown; ownerProvided?: unknown };
  // Sin la confirmacion del dueno no se publica el testimonio (spec 6.2).
  if (p.ownerProvided !== true) return <section className="testimonial" data-section-id={section.id} />;
  const quote = typeof p.quote === "string" ? p.quote : "";
  const author = typeof p.author === "string" ? p.author : "";
  return (
    <section className="testimonial" data-section-id={section.id}>
      <blockquote>{quote}</blockquote>
      <cite>{author}</cite>
    </section>
  );
}

/**
 * Varios testimonios (T-025): cita, nombre y rol. Sin foto a proposito: no hay
 * retratos y un avatar de banco al lado de un nombre real seria mentir.
 * Igual que `TestimonialSection`, sin la confirmacion del dueno no se pinta.
 */
export function TestimonialsSection({ section }: SectionProps) {
  const p = section.props as { heading?: unknown; items?: unknown; ownerProvided?: unknown };
  if (p.ownerProvided !== true) return <section className="testimonials" data-section-id={section.id} />;
  const heading = typeof p.heading === "string" && p.heading.trim() ? p.heading : undefined;
  const items = Array.isArray(p.items) ? (p.items as { quote?: unknown; name?: unknown; role?: unknown }[]) : [];
  return (
    <section className="testimonials" data-section-id={section.id}>
      {heading ? <h2>{heading}</h2> : null}
      <ul>
        {items.map((it, i) => (
          <li key={i}>
            <figure>
              <blockquote>{typeof it.quote === "string" ? it.quote : ""}</blockquote>
              <figcaption>
                <span className="testimonials__name">{typeof it.name === "string" ? it.name : ""}</span>
                {typeof it.role === "string" && it.role.trim() ? <span className="testimonials__role">{it.role}</span> : null}
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Cifras con etiqueta (T-025). La cifra es texto: «4,9 de 5» no se formatea. */
export function MetricsSection({ section }: SectionProps) {
  const p = section.props as { heading?: unknown; items?: unknown };
  const heading = typeof p.heading === "string" && p.heading.trim() ? p.heading : undefined;
  const items = Array.isArray(p.items) ? (p.items as { value?: unknown; label?: unknown }[]) : [];
  return (
    <section className="metrics" data-section-id={section.id}>
      {heading ? <h2>{heading}</h2> : null}
      <dl>
        {items.map((it, i) => (
          <div key={i} className="metrics__item">
            <dt>{typeof it.label === "string" ? it.label : ""}</dt>
            <dd>{typeof it.value === "string" ? it.value : ""}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function FaqSection({ section }: SectionProps) {
  const items = Array.isArray((section.props as { items?: unknown }).items)
    ? ((section.props as { items: { q: string; a: string }[] }).items)
    : [];
  return (
    <section className="faq" data-section-id={section.id}>
      {items.map((it, i) => (
        <details key={i}>
          <summary>{it.q}</summary>
          <p>{it.a}</p>
        </details>
      ))}
    </section>
  );
}

export function ContactSection({ section, editing }: SectionProps) {
  const p = section.props as { email?: unknown; phone?: unknown; cta?: { label?: string; href?: string } };
  const email = typeof p.email === "string" ? p.email : undefined;
  const phone = typeof p.phone === "string" ? p.phone : undefined;
  // T-033: `contact--split` pone los datos a un lado y el formulario al otro;
  // sin variante, van apilados como hasta ahora.
  // `split-invertido` es la MISMA rejilla con el orden cambiado: la produce la
  // política de adaptación (sin foto de portada, el formulario va primero). La
  // clase que la hoja pinta es `contact--invertido`, hermana de `contact--split`,
  // no una variante nueva del catálogo: no hay composición distinta, solo orden.
  const claseContacto =
    section.variant === "split" || section.variant === "split-invertido"
      ? `contact contact--split${section.variant === "split-invertido" ? " contact--invertido" : ""}`
      : "contact";
  return (
    <section className={claseContacto} data-section-id={section.id}>
      {email ? <a href={`mailto:${encodeURIComponent(email)}`}>{email}</a> : null}
      {phone ? <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a> : null}
      {/* T-023: en la pagina publicada el formulario ES la accion de contacto.
          El CTA del documento se pintaba ademas del formulario y quedaban dos
          botones a 60 px uno de otro ("Enviar" y "Escribir"), ninguno alineado
          con los campos. En el editor no hay formulario, asi que ahi el CTA
          sigue haciendo de marcador. */}
      {editing ? <Cta cta={p.cta} editing={editing} /> : <LeadForm />}
    </section>
  );
}

// Formulario de contacto (Fase 2).
// Envia a `/_f/lead` en el MISMO origen del sitio: Caddy lo reenvia a la
// plataforma conservando el Host, que es como se resuelve el sitio. Sin
// JavaScript y sin CORS (spec linea 403), asi que `form-action 'self'` basta.
// El aviso de privacidad va en el propio formulario y el consentimiento es
// obligatorio: sin el, el envio no se guarda.
function LeadForm() {
  return (
    <form className="lead-form" action="/_f/lead" method="post">
      <div className="field">
        <label htmlFor="lead-name">Nombre</label>
        <input id="lead-name" name="name" type="text" maxLength={120} autoComplete="name" />
      </div>
      <div className="field">
        <label htmlFor="lead-email">Correo</label>
        <input id="lead-email" name="email" type="email" maxLength={254} autoComplete="email" required />
      </div>
      <div className="field">
        <label htmlFor="lead-phone">Teléfono</label>
        <input id="lead-phone" name="phone" type="tel" maxLength={40} autoComplete="tel" />
      </div>
      <div className="field">
        <label htmlFor="lead-message">Mensaje</label>
        <textarea id="lead-message" name="message" rows={4} maxLength={4000} required />
      </div>
      <label className="consent">
        <input type="checkbox" name="consent" required />
        <span>Acepto que se guarden mis datos para responder a esta consulta.</span>
      </label>
      <button type="submit">Enviar</button>
    </form>
  );
}

export function CtaSection({ section, editing }: SectionProps) {
  const p = section.props as { headline?: unknown; cta?: { label?: string; href?: string } };
  const headline = typeof p.headline === "string" ? p.headline : "";
  // T-033: `cta--block` es la banda a sangre con el color de acento. El nombre
  // `cta-block` se conserva porque es la clase que ya llevaba el cierre (y las
  // pruebas y la hoja la usan); la variante va al lado.
  const claseCierre = section.variant === "block" ? "cta-block cta--block" : "cta-block";
  return (
    <section className={claseCierre} data-section-id={section.id}>
      <h2>{headline}</h2>
      <Cta cta={p.cta} editing={editing} />
    </section>
  );
}

// Mapa cerrado tipo -> componente. Un tipo desconocido no tiene componente.
export const SECTION_COMPONENTS = {
  hero: HeroSection,
  text: TextSection,
  image: ImageSection,
  gallery: GallerySection,
  features: FeaturesSection,
  pricing: PricingSection,
  testimonial: TestimonialSection,
  testimonials: TestimonialsSection,
  metrics: MetricsSection,
  faq: FaqSection,
  contact: ContactSection,
  cta: CtaSection,
  team: TeamSection,
  hours: HoursSection,
} as const;

export function renderSection(section: Section, opts: { editing?: boolean; resolveAsset?: (id: string) => { src: string; alt: string } | undefined } = {}) {
  const Component = SECTION_COMPONENTS[section.type];
  if (!Component) throw new Error(`unknown section type: ${section.type}`);
  return (
    <Component
      section={section}
      {...(opts.editing === undefined ? {} : { editing: opts.editing })}
      {...(opts.resolveAsset ? { resolveAsset: opts.resolveAsset } : {})}
    />
  );
}
