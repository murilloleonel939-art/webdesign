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

/**
 * UN BOTÓN, DOS DESTINOS (fase 2a).
 *
 * El hero y el cierre llevan el botón principal (`cta`: `tel:` cuando hay
 * teléfono) y, si el documento lo trae, un SEGUNDO botón de WhatsApp
 * (`whatsapp`: `https://wa.me/<dígitos>`). No es otro componente: es la misma
 * `Cta` con una prop más, porque los dos son lo mismo —un enlace con etiqueta y
 * destino, pintado igual— y separarlos daría dos sitios donde arreglar un estilo.
 *
 * LA CLASE ES LA MISMA (`cta`) a propósito: la hoja no tiene reglas para otra, y
 * una clase sin regla detrás es un HTML que promete un aspecto que nadie pinta.
 * Lo que distingue al segundo botón es su destino (`wa.me`), que es un dato, no
 * una clase.
 *
 * `editing` anula los dos `href` igual que en el botón principal: dentro del
 * editor no se llama a nadie por accidente.
 */
function Cta(props: {
  cta?: { label?: unknown; href?: unknown } | undefined;
  whatsapp?: { label?: unknown; href?: unknown } | undefined;
  editing?: boolean | undefined;
}) {
  const label = typeof props.cta?.label === "string" ? props.cta.label : undefined;
  const href = typeof props.cta?.href === "string" ? props.cta.href : undefined;
  const waLabel = typeof props.whatsapp?.label === "string" ? props.whatsapp.label : undefined;
  const waHref = typeof props.whatsapp?.href === "string" ? props.whatsapp.href : undefined;
  return (
    <>
      {label && href ? <Boton etiqueta={label} destino={href} editing={props.editing} /> : null}
      {waLabel && waHref ? <Boton etiqueta={waLabel} destino={waHref} editing={props.editing} /> : null}
    </>
  );
}

/** Un enlace-botón de la portada. Los dos botones se pintan con esta misma. */
function Boton(props: { etiqueta: string; destino: string; editing?: boolean | undefined }) {
  // `noopener noreferrer` solo en destinos externos: `tel:` y `mailto:` no abren
  // ventana y el atributo ahí no pinta nada.
  const external = /^https?:/i.test(props.destino);
  return (
    <a className="cta" href={safeHref(props.destino, props.editing)} rel={external ? "noopener noreferrer" : undefined}>
      {props.etiqueta}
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
 *   center  → titular centrado; con foto, la foto va a sangre de fondo (fase 2b)
 */
const HERO_VARIANTS = new Set(["default", "image", "band", "offset", "full", "graphic", "center"]);

/**
 * ¿Esta variante pinta la foto dentro del hero?
 *
 * FASE 2b: `center` entra en la lista. Una portada centrada sin foto se leía
 * como un manifiesto sin sustancia y dejaba 28 de las 168 combinaciones con el
 * hero vacío de imagen; ahora el titular grande y centrado va SOBRE la foto a
 * sangre. `graphic` sigue FUERA a propósito: es la composición sin imagen de las
 * páginas interiores y su contrato (`components.test.mjs`) es que no embeba nada.
 */
function heroEmbedsPhoto(variant: string): boolean {
  return (
    variant === "default" ||
    variant === "image" ||
    variant === "band" ||
    variant === "offset" ||
    variant === "full" ||
    variant === "center"
  );
}

/**
 * Variantes de la foto suelta (`type: "image"`). Lista cerrada, igual que la del
 * hero: la variante decide la composición y una que no esté aquí no inventa
 * clase, porque una clase sin regla detrás no pinta nada y el HTML mentiría.
 *
 *   (sin variante) → foto centrada y acotada al ancho de lectura
 *   sangre         → a sangre: ancho completo, 3/2, sin radio ni sombra
 *   mascara        → máscara inferior que la disuelve en el fondo, sin borde
 */
const IMAGE_VARIANTS = new Set(["sangre", "mascara"]);

/**
 * VARIANTES DEL BLOQUE DE TEXTO (T-043a, fase 5). Lista cerrada, igual que las
 * del hero, la foto suelta y la galería.
 *
 * POR QUÉ SE CIERRA AQUÍ: `text` era la última sección que escribía el valor del
 * documento LITERAL dentro del `class` (`text text--${variant}`). Un `variant`
 * con comillas o espacios escribía atributos que nadie había autorizado, y una
 * variante sin regla detrás dejaba un HTML que prometía una composición que la
 * hoja no pinta. Ahora una variante que no esté en esta lista no inventa clase:
 * cae al texto sin variante, que es el ancho de lectura del tema de siempre.
 *
 * LOS DOS VALORES SON LOS QUE LA HOJA PINTA (`.text--wide` y `.text--narrow` en
 * `theme-css.ts`) y los que ya declaran el catálogo y la política de anchos. No
 * hay un tercero, y por eso no se inventa.
 */
const TEXT_VARIANTS = new Set(["wide", "narrow"]);

/**
 * VARIANTES DE LA GALERÍA (T-043a, fase 3). Lista cerrada, igual que la del hero
 * y la de la foto suelta.
 *
 * POR QUÉ SE CIERRA AQUÍ: antes la clase se escribía
 * `gallery gallery--${variant ?? "grid"}`, es decir, la variante del documento
 * entraba literal en el `class`. Un `variant` con comillas o espacios escribía
 * atributos que nadie había autorizado, y una variante sin regla detrás dejaba
 * un HTML que prometía una composición que la hoja no pinta. Ahora una variante
 * que no esté en esta lista no inventa clase: cae a `grid`, que es la rejilla
 * uniforme de siempre.
 */
const GALLERY_VARIANTS = new Set(["grid", "mosaic", "masonry", "wide"]);

/**
 * EL MODO DE REJILLA, traducido a la variante que ya tiene CSS.
 *
 * `regular` y `mosaico` son la misma decisión que `grid` y `mosaic`, dicha como
 * dato en vez de como variante. No se inventan clases nuevas: dos nombres para
 * una sola regla acaban separándose, y el mosaico ya tiene sus reglas en
 * `theme-css.ts` (pieza grande, huecos y tamaños de fila).
 *
 * Lista cerrada y `undefined` para lo que no esté en ella: el valor del
 * documento NO se concatena nunca con el prefijo de la clase.
 */
function varianteDelModo(modo: unknown): string | undefined {
  if (modo === "regular") return "grid";
  if (modo === "mosaico") return "mosaic";
  return undefined;
}

/**
 * LA PROPORCIÓN DE UNA FOTO, como clase cerrada (T-043a, fase 3).
 *
 * Misma regla que las variantes: solo tres valores y solo tres clases escritas
 * aquí. Un valor suelto del documento —o ninguno— devuelve `undefined`, y un
 * `<img>` sin clase se queda con la proporción que pida la variante de la
 * galería, que es lo que se pintaba antes de esta fase.
 */
export function claseDeProporcion(valor: unknown): string | undefined {
  if (valor === "apaisada") return "gallery__img--apaisada";
  if (valor === "cuadrada") return "gallery__img--cuadrada";
  if (valor === "retrato") return "gallery__img--retrato";
  return undefined;
}

/** Lo mínimo que hace falta para saber qué clase pinta una sección. */
export interface SeccionConClase {
  type: string;
  variant?: string | undefined;
  id?: string | undefined;
  props?: Record<string, unknown> | undefined;
}

/** Un texto que la sección puede pintar: cadena con contenido, ya recortada. */
function textoPintable(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Lo que la primera columna del contacto lleva de verdad. */
export interface DatosDeContacto {
  email?: string;
  phone?: string;
}

/**
 * LOS DATOS QUE EL CONTACTO PINTA, y los únicos que cuentan para partir la
 * sección en dos columnas.
 *
 * POR QUÉ ES UNA FUNCIÓN Y NO UN `typeof` SUELTO: la decisión de si hay dos
 * columnas estaba escrita dos veces y con criterios distintos. `claseDeSeccion`
 * miraba `typeof p.email === "string"`; la hoja miraba
 * `:has(>a,>address,>figure,>img,>iframe,>p)`. Con un correo vacío (`""`) la
 * clase decía «dos columnas» y el componente no pintaba ni el enlace, así que la
 * primera columna se quedaba vacía otra vez; y con una dirección, la hoja partía
 * en dos mientras la clase decía una. Ahora hay UNA pregunta y la responden los
 * dos: ¿esta sección tiene algo que pintar en su primera columna?
 *
 * CUENTAN SOLO CORREO Y TELÉFONO porque es lo único que `ContactSection` pinta
 * ahí. `address`, `figure`, `img`, `iframe` y `p` —lo que contaba el `:has`— no
 * salen de este componente: contarlos pediría una rejilla para una columna que
 * sigue vacía. Si algún día se pintan, se añaden AQUÍ y la tabla de
 * `contacto-datos.test.mjs` lo comprueba en el mismo sitio.
 */
export function datosDeContacto(props: Record<string, unknown> | undefined): DatosDeContacto {
  const email = textoPintable(props?.["email"]);
  const phone = textoPintable(props?.["phone"]);
  return { ...(email === undefined ? {} : { email }), ...(phone === undefined ? {} : { phone }) };
}

/** ¿La primera columna del contacto tiene algo que enseñar? */
export function tieneDatosDeContacto(props: Record<string, unknown> | undefined): boolean {
  const d = datosDeContacto(props);
  return d.email !== undefined || d.phone !== undefined;
}

/**
 * LA CLASE VISUAL DE UNA SECCIÓN. Una sola definición para todos.
 *
 * POR QUÉ ES UN EXPORT Y NO UN `className` SUELTO EN CADA COMPONENTE: el
 * planificador tiene que saber si dos secciones seguidas se pintan igual para no
 * repetir la variante, y adivinarlo a mano ya falló una vez —`process` sale como
 * `features--steps` porque su `id` es `s_process`, no porque lo diga su
 * variante—. Si el plan y los componentes usaran dos reglas distintas, el plan
 * creería haber arreglado la racha y la página seguiría saliendo repetida.
 *
 * El hero devuelve aquí su composición SIN `hero--photo`: si lleva foto dentro
 * lo decide el componente, que es el único que ve los assets.
 */
export function claseDeSeccion(section: SeccionConClase): string {
  const { type, variant } = section;
  switch (type) {
    case "hero": {
      const v = variant !== undefined && HERO_VARIANTS.has(variant) ? variant : "default";
      return `hero hero--${v}`;
    }
    // `process` no existe como tipo del documento: se escribe como `features`
    // con el id `s_process`. Los dos comparten clase, y por eso comparten regla.
    case "features":
    case "process": {
      const esProceso = type === "process" || section.id?.startsWith("s_process") === true;
      const steps = variant === "steps" || (variant === undefined && esProceso);
      if (steps) return "features features--steps";
      return variant === "cards" ? "features features--cards" : "features";
    }
    // El MODO manda sobre la variante: si el documento declara `modo`, es porque
    // está decidiendo la rejilla a propósito y no se le suma otra composición
    // encima. Sin `modo` se responde por la variante, y lo que no esté en la
    // lista cae a `grid`.
    case "gallery": {
      const v = varianteDelModo(section.props?.["modo"]) ?? (variant !== undefined && GALLERY_VARIANTS.has(variant) ? variant : "grid");
      return `gallery gallery--${v}`;
    }
    // La foto suelta responde por su variante en el mismo sitio que el hero, con
    // lista cerrada: el planificador y el componente tienen que decidir igual.
    case "image": {
      const v = variant !== undefined && IMAGE_VARIANTS.has(variant) ? variant : undefined;
      return v === undefined ? "image" : `image image--${v}`;
    }
    case "text": {
      const v = variant !== undefined && TEXT_VARIANTS.has(variant) ? variant : undefined;
      return v === undefined ? "text" : `text text--${v}`;
    }
    case "contact": {
      // `contact--split` es una rejilla de datos + formulario. Sin datos, la
      // primera columna se quedaba vacía (media sección en negro): la sección se
      // cierra a una columna.
      //
      // LA CLASE DECIDE, EL CSS SOLO PINTA (T-035, 2.ª vuelta). Antes decidían
      // dos: esta función miraba email/teléfono y la hoja miraba con `:has`
      // además address, figure, img, iframe y p. Con una dirección, una parte
      // decía una columna y la otra seguía partiendo en dos. Ahora la hoja no
      // tiene ninguna opinión sobre el layout del contacto: si la clase no dice
      // `contact--split`, no hay rejilla. Ver `tieneDatosDeContacto`.
      //
      // SIN PROPS no se inventa una decisión: el planificador solo conoce el tipo
      // y la variante, así que ahí se responde por la variante y el componente
      // —que sí ve los props— vuelve a decidir al pintar.
      const p = section.props;
      if (p !== undefined && !tieneDatosDeContacto(p)) return "contact";
      return variant === "split" || variant === "split-invertido"
        ? `contact contact--split${variant === "split-invertido" ? " contact--invertido" : ""}`
        : "contact";
    }
    case "cta":
      return variant === "block" ? "cta-block cta--block" : "cta-block";
    // `pricing` no tiene variante: la carta de filas frente a la rejilla de
    // planes la decide el DATO (¿hay `items`?), no la variante, y por eso
    // `pricing--carta` la añade el componente. Aquí se responde por el tipo: el
    // planificador solo necesita saber que las dos son «pricing».
    case "pricing":
      return "pricing";
    default:
      return type;
  }
}

export function HeroSection({ section, editing, resolveAsset }: SectionProps & { resolveAsset?: (id: string) => { src: string; alt: string } | undefined }) {
  const p = section.props as {
    headline?: unknown;
    subline?: unknown;
    cta?: { label?: string; href?: string };
    // Fase 2a: el segundo botón (WhatsApp). Ver `Cta`.
    whatsapp?: { label?: string; href?: string };
    image?: unknown;
  };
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
  const className = `${claseDeSeccion(section)}${conFoto ? " hero--photo" : ""}`;
  return (
    <section className={className} data-section-id={section.id}>
      <div>
        <h1>{headline}</h1>
        {subline ? <p>{subline}</p> : null}
        <Cta cta={p.cta} whatsapp={p.whatsapp} editing={editing} />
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
  return (
    <section className={claseDeSeccion(section)} data-section-id={section.id}>
      {heading ? <h2>{heading}</h2> : null}
      {body.split(/\n{2,}/).map((para, i) => (
        <p key={i}>{para}</p>
      ))}
    </section>
  );
}

/** Un id de asset pintable: cadena con contenido, ya recortada. */
function idDeAsset(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

export function ImageSection({ section, resolveAsset }: SectionProps & { resolveAsset?: (id: string) => { src: string; alt: string } | undefined }) {
  const p = section.props as { assetId?: unknown; alt?: unknown; video?: unknown; poster?: unknown };
  const assetId = typeof p.assetId === "string" ? p.assetId : "";
  const resolved = resolveAsset?.(assetId);
  // T-043a: la clase la declara `claseDeSeccion` (la misma que lee el
  // planificador); aquí solo se pinta. También sin foto, para que el hueco de la
  // sección conserve la composición que pidió el preset. NO se le añade nada a
  // mano: ni `image--video` ni nada por el estilo, porque una clase que la hoja
  // no conozca es una clase que miente.
  const className = claseDeSeccion(section);
  const altDeLaSeccion = typeof p.alt === "string" ? p.alt : undefined;

  // T-043a FASE 2 — VÍDEO. `video` y `poster` son ids de asset, como `assetId`:
  // una ruta sin resolver no se inventa, y un id huérfano cuenta como «sin
  // vídeo», así que la sección cae al `<img>` de siempre. Que ese id huérfano
  // además se denuncie es cosa del lint (`MISSING_ASSET` en @webdesign/publish y
  // `declareAssets` en platform): aquí no se inventa ninguna ruta.
  //
  // QUÉ ES ESTE VÍDEO Y POR QUÉ LLEVA LO QUE LLEVA: el Arquitecto lo decidió
  // como FONDO DECORATIVO, no como reproductor. Un `<video>` sin `autoplay` y
  // sin `controls` no se reproduce nunca —es peso muerto—, así que lleva
  // `autoPlay` + `muted` + `loop` + `playsinline`: se mueve solo, no suena, no
  // para y no se abre a pantalla completa en iOS. Sin `controls`, el vídeo no
  // es un reproductor: no se enfoca (`tabIndex={-1}`) y se esconde del árbol
  // accesible (`aria-hidden`), porque lo que se anuncia es la sección, no el
  // adorno. `preload="metadata"` trae la duración y el primer fotograma sin
  // descargar el fichero entero.
  //
  // PÓSTER HEREDADO: si la sección trae vídeo pero no un póster que resuelva, el
  // póster es la foto de la sección —es la imagen que ya se veía ahí—, para que
  // el primer fotograma no sea un rectángulo negro. Si tampoco hay foto, no se
  // emite `poster` y el navegador pinta el suyo.
  const videoId = idDeAsset(p.video);
  const video = videoId === undefined ? undefined : resolveAsset?.(videoId);
  const posterId = idDeAsset(p.poster);
  const poster = (posterId === undefined ? undefined : resolveAsset?.(posterId)) ?? resolved;

  if (video !== undefined) {
    // RESPALDO de «reducir movimiento»: el póster si lo hay y, si no, la foto de
    // siempre. Va en el marcado y la hoja lo esconde; con movimiento reducido la
    // hoja esconde el vídeo y destapa esto. Sin respaldo no se pinta (el CSS no
    // esconde nada, porque dejaría la sección en blanco).
    const respaldo = poster;
    return (
      <section className={className} data-section-id={section.id}>
        <video
          src={video.src}
          {...(poster === undefined ? {} : { poster: poster.src })}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          tabIndex={-1}
          aria-hidden="true"
        />
        {respaldo === undefined ? null : (
          <img className="image__respaldo" src={respaldo.src} alt={altDeLaSeccion ?? respaldo.alt} loading="lazy" decoding="async" />
        )}
      </section>
    );
  }

  if (!resolved) return <section className={className} data-section-id={section.id} />;
  return (
    <section className={className} data-section-id={section.id}>
      <img src={resolved.src} alt={altDeLaSeccion ?? resolved.alt} loading="lazy" decoding="async" />
    </section>
  );
}

export function GallerySection({ section, resolveAsset }: SectionProps & { resolveAsset?: (id: string) => { src: string; alt: string } | undefined }) {
  const p = section.props as { assetIds?: unknown; proporciones?: unknown };
  const ids = Array.isArray(p.assetIds) ? (p.assetIds as string[]) : [];
  // T-043a fase 3: `proporciones` va ALINEADO POR ÍNDICE con `assetIds`, así que
  // se lee por el índice de la FOTO, no por el de las que resolvieron: si un id
  // huérfano se cae, las siguientes no se desplazan de proporción. Un hueco o un
  // valor fuera de la lista no pone clase y la foto se queda con la proporción
  // de la variante.
  const proporciones = Array.isArray(p.proporciones) ? (p.proporciones as unknown[]) : [];
  // Sin resolver de assets la galeria queda vacia: nunca se inventan rutas.
  const images: { src: string; alt: string; clase: string | undefined }[] = [];
  ids.forEach((id, i) => {
    const a = resolveAsset?.(id);
    if (a !== undefined) images.push({ src: a.src, alt: a.alt, clase: claseDeProporcion(proporciones[i]) });
  });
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
      className={claseDeSeccion(section)}
      data-section-id={section.id}
      tabIndex={0}
      aria-label="Galería de fotos"
    >
      {images.map((a, i) => (
        <img key={i} className={a.clase} src={a.src} alt={a.alt} loading="lazy" decoding="async" />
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
  //
  // Una variante EXPLÍCITA manda sobre el id: es lo que permite que un proceso
  // que va detrás de unos pasos salga en tarjetas en vez de repetir la misma
  // composición dos veces seguidas. Sin variante, el id sigue decidiendo, que es
  // el comportamiento de siempre. La regla vive en `claseDeSeccion` porque el
  // planificador necesita exactamente la misma para no repetir variantes.
  return (
    <section className={claseDeSeccion(section)} data-section-id={section.id}>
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
    // La carta lleva `pricing--carta` porque lo pide el DATO (hay filas), no una
    // variante del catálogo: por eso el modificador se añade aquí y no dentro de
    // `claseDeSeccion`, que responde por tipo y variante.
    return (
      <section className={`${claseDeSeccion(section)} pricing--carta`} data-section-id={section.id}>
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
    <section className={claseDeSeccion(section)} data-section-id={section.id}>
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
  // Los MISMOS datos que decidieron la clase: lo que no se pinta no cuenta, y lo
  // que cuenta se pinta. `datosDeContacto` recorta, así que un correo con solo
  // espacios no deja un `<a href="mailto:">` vacío.
  const { email, phone } = datosDeContacto(section.props);
  // T-033: `contact--split` pone los datos a un lado y el formulario al otro;
  // sin variante, van apilados como hasta ahora.
  // `split-invertido` es la MISMA rejilla con el orden cambiado: la produce la
  // política de adaptación (sin foto de portada, el formulario va primero). La
  // clase que la hoja pinta es `contact--invertido`, hermana de `contact--split`,
  // no una variante nueva del catálogo: no hay composición distinta, solo orden.
  //
  // SIN DATOS NO HAY DOS COLUMNAS: `contact--split` es una rejilla de datos +
  // formulario, y cuando el dueño no dejó correo ni teléfono la primera columna
  // se quedaba vacía —media sección en negro—. La sección se cierra a una
  // columna y el formulario ocupa el ancho de lectura. La decisión vive SOLO en
  // `claseDeSeccion` (T-035, 2.ª vuelta): la hoja ya no la repite con `:has`.
  const claseContacto = claseDeSeccion(section);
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
  const p = section.props as {
    headline?: unknown;
    cta?: { label?: string; href?: string };
    // El cierre lleva los mismos dos botones que la portada (fase 2a).
    whatsapp?: { label?: string; href?: string };
  };
  const headline = typeof p.headline === "string" ? p.headline : "";
  // T-033: `cta--block` es la banda a sangre con el color de acento. El nombre
  // `cta-block` se conserva porque es la clase que ya llevaba el cierre (y las
  // pruebas y la hoja la usan); la variante va al lado.
  return (
    <section className={claseDeSeccion(section)} data-section-id={section.id}>
      <h2>{headline}</h2>
      <Cta cta={p.cta} whatsapp={p.whatsapp} editing={editing} />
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
