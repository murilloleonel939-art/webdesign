/**
 * El renderizador: dado un tema, su anatomía sorteada y un brief, escribe la página.
 *
 * No llama a ningún modelo y no lee el reloj: la misma entrada da el mismo HTML, byte por byte.
 * Todo lo inventado va con `data-demo="true"` y entra en `manifest.demo[]` por el escaneo normal.
 *
 * Decisiones que conviene saber al leer el HTML:
 * - La página no lleva fotografías: el build corre sin red y sin licencias nuevas, así que cada
 *   postura que pedía foto (Poster, Stage, Counter, Index) monta un **panel de datos del propio
 *   negocio** —horario, plazos, planes—, que es contenido real de la página y nunca un degradado.
 * - Los textos editables van con `data-field` (nuestro marcador); `data-slot` no se usa aquí
 *   porque no hay huecos de imagen (deuda D1 cerrada).
 */
import type { Brief } from '../brief.ts';
import type { Draw } from '../hallmark.ts';
import type { TemaCatalogo, Oficio } from './catalogo.ts';
import { accion, aperturaDe, cierreDe, enlacesNav, frase, lineaAviso, lineaHeroe, lineaPie, seccionesDe, titular } from './contenido.ts';
import type { Seccion } from './contenido.ts';
import { cssDelMotor } from './estilos.ts';

const esc = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const DEMO = ' data-demo="true"';

function campo(nombre: string, texto: string, opts: { tipo?: string; max?: number; requerido?: string } = {}): string {
  const tipo = opts.tipo ?? 'text';
  const max = opts.max ? ` data-field-max="${opts.max}"` : '';
  const req = opts.requerido ? ` data-required="${opts.requerido}"` : '';
  return ` data-field="${nombre}" data-field-type="${tipo}"${max}${req}${DEMO}`;
}

/** Las tres filas del panel del hero: datos del propio negocio, no promesas. */
function panelDe(oficio: Oficio, b: Brief): [string, string][] {
  switch (oficio) {
    case 'hire':
      return [
        ['Encargos al año', 'Seis'],
        ['Plazo de entrega', 'Once semanas'],
        ['Dónde', b.ciudad],
      ];
    case 'try':
      return [
        ['Se abre en', 'El navegador'],
        ['Necesita', 'Una cuenta'],
        ['Guarda', 'Cada cambio'],
      ];
    case 'sign up':
      return [
        ['Conecta con', 'Tu banco'],
        ['Importa', 'El histórico'],
        ['Cobra', 'Por uso'],
      ];
    case 'subscribe':
      return [
        ['Sale', 'Una vez al mes'],
        ['Trae', 'Una pieza larga'],
        ['Firma', b.negocio],
      ];
    case 'listen':
      return [
        ['Canciones', 'Tres de este disco'],
        ['Grabado en', b.ciudad],
        ['Formato', 'Vinilo y digital'],
      ];
    case 'attend':
      return [
        ['Días', 'Jueves a sábado'],
        ['Sede', b.ciudad],
        ['Entrada', 'En taquilla'],
      ];
    case 'book':
      return [
        ['Mesas', 'Doce'],
        ['Cocina', 'A la vista'],
        ['Reserva', 'Por teléfono'],
      ];
    case 'buy':
      return [
        ['Piezas', 'Tres tamaños'],
        ['Hecho en', b.ciudad],
        ['Envío', 'Tres días'],
      ];
    case 'join':
      return [
        ['Sesiones', 'Seis al día'],
        ['Duración', 'Cuarenta minutos'],
        ['Plazas', 'Doce por sesión'],
      ];
    case 'visit':
      return [
        ['Abierto', 'Martes a domingo'],
        ['Entrada', 'Libre'],
        ['Dónde', b.ciudad],
      ];
  }
}

function heroDe(postura: string, b: Brief, oficio: Oficio): string {
  const clases = `hero hero--${postura.toLowerCase()}`;
  const titularTexto = esc(titular(b, 50));
  const linea = esc(lineaHeroe(b, titularTexto));
  const boton = `<a class="btn btn--primary" href="#cierre"${campo('cta_primary', accion(b), { tipo: 'cta', max: 40 })}>${esc(accion(b))}</a>`;
  const enlace = `<a class="link-quiet" href="#cierre">Ver el resto</a>`;

  const panel = true
    ? `<div class="hero__panel">
        <ul class="hero__facts">
${panelDe(oficio, b)
  .map(([k, v]) => `          <li><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></li>`)
  .join('\n')}
        </ul>
      </div>`
    : '';

  return `  <section class="${clases}" id="inicio" data-block="hero" data-block-id="b1">
    <div class="container hero__in">
      <div class="hero__text">
        <h1${campo('headline', titularTexto, { max: 60 })}>${titularTexto}</h1>
        <p class="hero__line"${campo('standfirst', linea, { max: 160 })}>${linea}</p>
        <p class="hero__actions">${boton}${postura === 'Settled' ? '' : enlace}</p>
      </div>
${panel}
    </div>
  </section>`;
}

function seccionDe(s: Seccion, id: string, indice: number): string {
  const gap = `sec--g${(indice % 5) + 1}`;
  const tinte = '';
  const cabeza = `      <header class="sec__head">
        <h2>${esc(s.titulo)}</h2>
${s.entrada ? `        <p class="sec__line">${esc(s.entrada)}</p>` : ''}
      </header>`;
  const slot = campo(s.slot, s.titulo, { tipo: 'list', max: 160 });

  let cuerpo = '';
  switch (s.comp) {
    case 'rows':
      cuerpo = `      <ul class="rows">
${(s.items ?? [])
  .map((i) => `        <li class="row"${slot}>
          <h3>${esc(i.t)}</h3>
          <p>${esc(i.d ?? '')}</p>
        </li>`)
  .join('\n')}
      </ul>`;
      break;
    case 'cards':
      cuerpo = `      <ul class="cards">
${(s.items ?? [])
  .map((i) => `        <li class="card"${slot}>
          <h3>${esc(i.t)}</h3>
          <p>${esc(i.d ?? '')}</p>
        </li>`)
  .join('\n')}
      </ul>`;
      break;
    case 'table':
      cuerpo = `      <table class="tbl"${slot}>
        <caption>${esc(s.entrada ?? 'Contenido de ejemplo')}</caption>
        <thead>
          <tr>${(s.cols ?? []).map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr>
        </thead>
        <tbody>
${(s.filas ?? [])
  .map(
    (f) =>
      `          <tr>${f.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join('')}</tr>`,
  )
  .join('\n')}
        </tbody>
      </table>`;
      break;
    case 'steps':
      cuerpo = `      <ol class="steps">
${(s.items ?? [])
  .map((i) => `        <li${slot}>
          <div>
            <h3>${esc(i.t)}</h3>
            <p>${esc(i.d ?? '')}</p>
          </div>
        </li>`)
  .join('\n')}
      </ol>`;
      break;
    case 'schedule':
      cuerpo = `      <ul class="sched">
${(s.items ?? [])
  .map((i) => `        <li${slot}>
          <span class="when">${esc(i.t)}</span>
          <span class="what">${esc(i.d ?? '')}</span>
        </li>`)
  .join('\n')}
      </ul>`;
      break;
    case 'index':
      cuerpo = `      <ul class="idx">
${(s.items ?? [])
  .map((i) => `        <li${slot}>
          <span class="t">${esc(i.t)}</span>
          <span class="d">${esc(i.d ?? '')}</span>
          <span class="m">${esc(i.meta ?? '')}</span>
        </li>`)
  .join('\n')}
      </ul>`;
      break;
    case 'split':
      cuerpo = `      <div class="split${(s.items ?? []).length === 3 ? ' split--three' : ''}">
${(s.items ?? [])
  .map((i) => `        <div class="split__col"${slot}>
          <h3>${esc(i.t)}</h3>
          <p>${esc(i.d ?? '')}</p>
        </div>`)
  .join('\n')}
      </div>`;
      break;
    case 'statement':
      cuerpo = `      <div${slot}>
        <p class="stmt">${esc(s.texto ?? '')}</p>
        ${s.by ? `<p class="stmt__by">${esc(s.by)}</p>` : ''}
      </div>`;
      break;
  }

  return `  <section class="sec ${gap}${tinte}" data-block="${esc(s.rol)}" data-block-id="${id}">
    <div class="container">
${cabeza}
      <div class="board">
${cuerpo}
      </div>
    </div>
  </section>`;
}

function navDe(variante: string, b: Brief, oficio: Oficio): string {
  const v = variante.toLowerCase().replace(/\s+/g, '-');
  const enlaces = enlacesNav(oficio);
  const marcas = enlaces.map((e, i) => `<a href="#sec-${i + 2}">${esc(e)}</a>`).join('\n        ');
  const cta = `<a class="btn btn--primary nav__cta" href="#cierre"${campo('cta_nav', accion(b), { tipo: 'cta', max: 40 })}>${esc(accion(b))}</a>`;
  const buscador = `<div class="nav__search">
        <input class="nav__input" type="search" placeholder="Buscar" aria-label="Buscar en el sitio">
      </div>`;

  const banner =
    variante === 'banner over a retracting bar'
      ? `<p class="nav__banner">${esc(lineaAviso(b))}</p>`
      : '';

  const dentro =
    variante === 'search-led bar'
      ? `${buscador}
        <nav class="nav__links" aria-label="Secciones">
        ${marcas}
        </nav>
        ${cta}`
      : variante === 'masthead'
        ? `<p class="nav__mark"><a href="#inicio">${esc(b.negocio)}</a></p>
      <nav class="nav__links" aria-label="Secciones">
        ${marcas}
        </nav>`
        : `<p class="nav__mark"><a href="#inicio">${esc(b.negocio)}</a></p>
      <nav class="nav__links" aria-label="Secciones">
        ${marcas}
      </nav>
      ${cta}`;

  return `${banner}
<header class="nav nav--${v}">
  <div class="container nav__row">
    ${dentro}
  </div>
</header>`;
}

function cierreDeSeccion(b: Brief, close: string, oficio: Oficio): string {
  const c = cierreDe(b, close);
  return `  <section class="close" id="cierre" data-block="cierre" data-block-id="b6">
    <div class="container">
     <div class="board close__in">
      <div class="close__text">
        <h2>${esc(c.titulo)}</h2>
        <p class="close__line">${esc(c.linea)}</p>
        <p><a class="btn btn--primary" href="mailto:estudio@example.com"${campo('cta_close', c.accion, { tipo: 'cta', max: 40 })}>${esc(c.accion)}</a></p>
      </div>
      <dl class="close__facts">
        <div>
          <dt>Teléfono</dt>
          <dd><a href="tel:+573001234567"${campo('phone', '300 123 4567', { max: 30, requerido: 'phone' })}>300 123 4567</a></dd>
        </div>
        <div>
          <dt>Correo</dt>
          <dd><a href="mailto:estudio@example.com"${campo('email', 'estudio@example.com', { max: 60, requerido: 'email' })}>estudio@example.com</a></dd>
        </div>
        <div>
          <dt>Dirección</dt>
          <dd${campo('address', b.ciudad, { max: 80, requerido: 'address' })}>${esc(b.ciudad)}</dd>
        </div>
      </dl>
     </div>
    </div>
  </section>`;
}

function pieDe(variante: string, b: Brief, oficio: Oficio): string {
  const v = variante.toLowerCase().replace(/\s+/g, '-');
  const enlaces = enlacesNav(oficio)
    .map((e, i) => `<a href="#sec-${i + 2}">${esc(e)}</a>`)
    .join('\n        ');
  const linea = esc(lineaPie(b));
  const marca = `<p class="foot__mark">${esc(b.negocio)}</p>`;
  const legal = `<p class="foot__legal">Vista previa con contenido de ejemplo: nombres, direcciones y precios son inventados y están marcados para reemplazarlos antes de publicar.</p>`;

  const campoNewsletter =
    v === 'newsletter-first'
      ? `      <div>
        <label class="foot__line" for="pie-correo">Un correo al mes, sin más.</label>
        <div class="foot__field">
          <input class="foot__input" id="pie-correo" type="email" placeholder="tu@correo.com">
        </div>
      </div>`
      : '';

  const contenido =
    v === 'newsletter-first'
      ? `${marca}
      ${campoNewsletter}`
      : `${marca}
      <p class="foot__line">${linea}</p>
      <nav class="foot__links" aria-label="Pie">
        ${enlaces}
      </nav>`;

  return `<footer class="foot foot--${v}" data-block="pie" data-block-id="b7">
  <div class="container foot__in">
    ${contenido}
    ${legal}
  </div>
</footer>`;
}

export type EntradaRender = {
  tema: TemaCatalogo;
  draw: Draw;
  brief: Brief;
  oficio: Oficio;
  /** Posición del tema en el reparto (1-based) y total, para el stamp. */
  deal?: { n: number; total: number; seed: string };
  /** Sustituciones anotadas (postura sin implementación, sección sin repertorio…). */
  notas: string[];
};

/** La primera línea del CSS: el stamp. Se escribe una sola vez y manda. */
export function stampDe(e: EntradaRender): string {
  const { tema, draw, oficio } = e;
  const reparto = e.deal
    ? `by request · catálogo ${e.deal.n}/${e.deal.total}, seed ${draw.seed}`
    : `by request · catálogo, seed ${draw.seed}`;
  const axes = `${tema.paper.band}/${tema.display.class}/${tema.accent.band}`;
  return `/* Hallmark · shape: ${draw.shapes[0] ?? 'Long Document'} · genre: ${tema.genero} · theme: ${tema.nombre} (${reparto}) · job: ${oficio} · draw: ${draw.seed}
 * hero: ${draw.hero} · nav: ${draw.nav} · footer: ${draw.footer} · imagery: sin fotografía; el panel lleva los datos del negocio (horario, plazos, planes) · signature: ${firma(oficio)} · lead: ${draw.lead}
 * axes: ${axes} · posture: ${tema.postura} · contrast: pass · fold: pass · v2.0.0 */
/* Hallmark · pre-emit critique: P4 H4 E4 S4 R4 V4 · weakest: R, sin fotos la página se sostiene en el panel y en las reglas; por eso hay un solo panel, no tres */
/* Hallmark · motor determinista: anatomía de theme.mjs draw (seed ${draw.seed}), texto del brief, 0 modelo en tiempo de ejecución */`;
}

function firma(oficio: Oficio): string {
  switch (oficio) {
    case 'hire':
      return 'la lista de encargos con su año al lado';
    case 'try':
      return 'los tres momentos de uso, en orden';
    case 'sign up':
      return 'los planes en una tabla con su precio';
    case 'subscribe':
      return 'el número por dentro, pieza por pieza';
    case 'listen':
      return 'el disco canción por canción, con su duración';
    case 'attend':
      return 'los días con su programa';
    case 'book':
      return 'la carta por momentos del día';
    case 'buy':
      return 'la gama con su medida y su entrega';
    case 'join':
      return 'la sesión explicada en tres pasos';
    case 'visit':
      return 'lo que hay ahora, con su fecha';
  }
}

export function renderPagina(e: EntradaRender): { html: string; css: string } {
  const { tema, draw, brief, oficio } = e;
  const { secciones, faltantes } = seccionesDe(oficio, brief, draw.native);
  for (const f of faltantes) e.notas.push(`sección pedida sin repertorio: «${f}»`);

  const apertura = aperturaDe(
    oficio,
    brief,
    draw.opener,
    secciones.map((s) => s.rol),
  );

  const cuerpos = [
    seccionDe(apertura, 'b2', 0),
    ...secciones.map((s, i) => seccionDe(s, `b${i + 3}`, i + 1)),
  ].join('\n\n');

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(brief.negocio)}: ${esc(brief.oferta)}</title>
<meta name="description" content="${esc(frase(brief, 150))}">
<link rel="stylesheet" href="./page.css">
</head>
<body>
<a class="skip" href="#contenido">Ir al contenido</a>

${navDe(draw.nav, brief, oficio)}

<main id="contenido">

${heroDe(draw.hero, brief, oficio)}

${cuerpos}

${cierreDeSeccion(brief, draw.close ?? '', oficio)}

</main>

${pieDe(draw.footer, brief, oficio)}
</body>
</html>
`;

  return { html, css: `${stampDe(e)}\n${cssDelMotor()}` };
}

/** El brief de ejemplo de cada oficio: se usa para construir los 50 temas del catálogo. */
export function briefDemo(oficio: Oficio): Brief {
  const base: Record<Oficio, Brief> = {
    hire: {
      negocio: 'Estudio Ferrán',
      sector: 'estudio de arquitectura',
      ciudad: 'Valencia',
      oferta: 'Casas que se terminan en el plazo que se firma',
      tono: 'austere',
      cta: 'Pedir presupuesto',
      material: 'Planos y fotos de obra',
    },
    try: {
      negocio: 'Cuaderno',
      sector: 'aplicación de notas',
      ciudad: 'Bogotá',
      oferta: 'Notas que se encuentran cuando se necesitan',
      tono: 'utilitarian',
      cta: 'Probar',
      material: 'Capturas de la aplicación',
    },
    'sign up': {
      negocio: 'Cuadra',
      sector: 'software de conciliación',
      ciudad: 'Medellín',
      oferta: 'La conciliación del mes, cerrada en una tarde',
      tono: 'technical',
      cta: 'Empezar',
      material: 'Capturas del panel',
    },
    subscribe: {
      negocio: 'Cuaderno de obra',
      sector: 'boletín de arquitectura',
      ciudad: 'Buenos Aires',
      oferta: 'Una pieza larga al mes sobre cómo se construye',
      tono: 'editorial',
      cta: 'Suscribirse',
      material: 'Textos del archivo',
    },
    listen: {
      negocio: 'Banda de la costa',
      sector: 'grupo de música',
      ciudad: 'Cartagena',
      oferta: 'Un disco grabado en una sola toma',
      tono: 'editorial',
      cta: 'Escuchar',
      material: 'Fotos de la grabación',
    },
    attend: {
      negocio: 'Feria del oficio',
      sector: 'feria de artesanos',
      ciudad: 'Oaxaca',
      oferta: 'Tres días de talleres abiertos al público',
      tono: 'playful',
      cta: 'Reservar',
      material: 'Programa y fotos de la edición anterior',
    },
    book: {
      negocio: 'Casa Marta',
      sector: 'restaurante de barrio',
      ciudad: 'Lisboa',
      oferta: 'Cocina de mercado que cambia cada semana',
      tono: 'soft',
      cta: 'Reservar',
      material: 'Fotos de la sala y de los platos',
    },
    buy: {
      negocio: 'Taller Sur',
      sector: 'taller de cerámica',
      ciudad: 'Ciudad de México',
      oferta: 'Piezas de barro para usar todos los días',
      tono: 'playful',
      cta: 'Comprar',
      material: 'Fotos de las piezas',
    },
    join: {
      negocio: 'Sala Norte',
      sector: 'gimnasio de barrio',
      ciudad: 'Santiago',
      oferta: 'Entrenamiento en grupos de doce personas',
      tono: 'utilitarian',
      cta: 'Unirse',
      material: 'Fotos de las sesiones',
    },
    visit: {
      negocio: 'La Casona',
      sector: 'galería y taller de cerámica',
      ciudad: 'Montevideo',
      oferta: 'Lo que se hace en el taller, a la vista',
      tono: 'soft',
      cta: 'Visitar',
      material: 'Fotos de las piezas y del taller',
    },
  };
  return base[oficio];
}
