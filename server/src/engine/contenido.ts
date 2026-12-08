/**
 * Contenido de la página: sale del brief, en español, y **todo lo inventado va marcado**
 * (`data-demo="true"`), como manda la política del proyecto (LINEAMIENTO § 7).
 *
 * Cada oficio tiene su repertorio de secciones, con la clave con la que `theme.mjs draw` las
 * nombra (`native`): el motor no inventa un orden nuevo, toma las que el sorteo pidió y las
 * pone en el orden sorteado. Si una sección pedida no tiene repertorio, entra la siguiente del
 * mismo oficio y se anota en el reporte del build (nunca se falla por eso).
 */
import type { Brief } from '../brief.ts';
import type { Oficio } from './catalogo.ts';

export type Comp = 'rows' | 'cards' | 'table' | 'split' | 'statement' | 'steps' | 'schedule' | 'index';

export type Item = { t: string; d?: string; meta?: string };

export type Seccion = {
  comp: Comp;
  /** Clave interna y nombre del bloque (`data-block`). */
  rol: string;
  titulo: string;
  entrada?: string;
  items?: Item[];
  cols?: string[];
  filas?: string[][];
  texto?: string;
  by?: string;
  /** Nombre del campo editable de la lista (`data-field`). */
  slot: string;
};

const cap = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

/**
 * Un titular de siete palabras o menos (regla 58 de Hallmark) y de 50 caracteres o menos:
 * la oferta, cortada por el sentido —primero el conector, después la coma— y luego por palabra.
 */
export function titular(b: Brief, max = 50): string {
  let base = cap(b.oferta.replace(/\.$/, ''));
  if (base.length > max) {
    const corte = base.search(/\s(con|para|sin|que|desde|cuando|y)\s/i);
    if (corte > 18) base = base.slice(0, corte);
  }
  if (base.length > max && base.includes(', ')) base = base.split(', ')[0] ?? base;
  const palabras = base.split(/\s+/).filter(Boolean);
  if (palabras.length > 7) base = palabras.slice(0, 7).join(' ');
  if (base.length <= max) return base;
  const recorte = base.slice(0, max - 1).trimEnd();
  return `${recorte.slice(0, recorte.lastIndexOf(' ') > 12 ? recorte.lastIndexOf(' ') : recorte.length)}…`;
}

/** La frase del hero: una sola, de doce palabras o menos (regla 58). */
export function fraseHeroe(b: Brief, max = 72): string {
  const palabras = cap(b.oferta.replace(/\.$/, ''))
    .split(',')[0]
    ?.trim()
    .split(/\s+/)
    .filter(Boolean) ?? [];
  const recorte = palabras.slice(0, 12).join(' ');
  const conPunto = /[.!?…]$/.test(recorte) ? recorte : `${recorte}.`;
  return conPunto.length <= max ? conPunto : `${conPunto.slice(0, max - 1).trimEnd()}…`;
}

/** Una frase de una línea, sin adjetivos de relleno. */
export function frase(b: Brief, max = 88): string {
  const t = cap(b.oferta.replace(/\.$/, ''));
  if (t.length <= max) return `${t}.`;
  const c = t.split(', ')[0] ?? t;
  return c.length <= max ? `${c}.` : `${c.slice(0, max - 1).trimEnd()}…`;
}

/**
 * La frase del hero, sin repetir el titular: si la oferta no da para dos frases distintas,
 * entra el sector con la ciudad, que es un dato y no un eco.
 */
export function lineaHeroe(b: Brief, titularTexto: string): string {
  const fraseOferta = fraseHeroe(b, 72);
  const normal = (t: string) => t.toLowerCase().replace(/[^a-z0-9áéíóúñ ]/gi, '').trim();
  if (normal(fraseOferta) !== normal(titularTexto)) return fraseOferta;
  return `${cap(b.sector)} en ${b.ciudad || 'la ciudad'}.`;
}

/** La línea del aviso de la barra: un dato de servicio, corto. */
export function lineaAviso(b: Brief): string {
  if (b.ciudad) return `Se atiende en ${b.ciudad}`;
  return cap(b.sector);
}

/** La línea del pie: qué es el negocio, sin volver a decir la oferta. */
export function lineaPie(b: Brief): string {
  return `${cap(b.sector)}${b.ciudad ? ` en ${b.ciudad}` : ''}.`;
}

/** El verbo de la acción, en imperativo y con mayúscula inicial. */
export function accion(b: Brief): string {
  return cap(b.cta.trim());
}

type Repertorio = Record<string, Seccion>;

/**
 * El repertorio de cada oficio. La clave es el texto que `draw` devuelve en `native` (en
 * inglés: así lo nombra el skill). Cada sección se escribe con los datos del brief.
 */
function repertorio(oficio: Oficio, b: Brief): Repertorio {
  const ciudad = b.ciudad || 'la ciudad';
  const oferta = frase(b, 80);

  switch (oficio) {
    case 'hire':
      return {
        'the work as an Index': {
          comp: 'index',
          rol: 'encargos',
          slot: 'work_item',
          titulo: 'Encargos recientes',
          entrada: 'Tres trabajos terminados, con su año al lado.',
          items: [
            { t: `${b.sector.split(' ')[0] ?? 'Proyecto'} en ${ciudad}`, meta: '2025', d: 'Entrega en marzo' },
            { t: 'Reforma de una casa vieja', meta: '2024', d: 'Sin mover la fachada' },
            { t: 'Local a pie de calle', meta: '2024', d: 'Obra seca en once semanas' },
          ],
        },
        'one project opened as a case': {
          comp: 'table',
          rol: 'encargo-abierto',
          slot: 'case_item',
          titulo: 'Un encargo, abierto',
          entrada: 'Las decisiones que se tomaron, en orden.',
          cols: ['Pieza', 'Decisión', 'Plazo'],
          filas: [
            ['Estructura', 'Se dejó la viga vista', 'Semanas 1 a 4'],
            ['Cocina', 'Una sola pieza de piedra', 'Semana 6'],
            ['Patio', 'Sin cubrir, con drenaje', 'Semana 9'],
          ],
        },
        'what the studio does': {
          comp: 'rows',
          rol: 'oficio',
          slot: 'service_item',
          titulo: `Lo que hace ${b.negocio}`,
          items: [
            { t: 'Proyecto y medida', d: 'Se mide el sitio y se entrega un plano firmado.' },
            { t: 'Obra y dirección', d: 'Un solo responsable desde el primer día hasta la entrega.' },
            { t: 'Entrega y papeles', d: 'Licencias, garantías y manual de la casa.' },
          ],
        },
        'where it is': {
          comp: 'schedule',
          rol: 'donde',
          slot: 'place_item',
          titulo: 'Dónde está el estudio',
          entrada: `${ciudad}. Con cita, de lunes a viernes.`,
          items: [
            { t: 'Lunes a jueves', d: 'Nueve de la mañana a seis de la tarde' },
            { t: 'Viernes', d: 'Nueve a dos' },
            { t: 'Sábado', d: 'Solo visitas de obra' },
          ],
        },
      };

    case 'try':
      return {
        'features as named moments': {
          comp: 'steps',
          rol: 'momentos',
          slot: 'feature_item',
          titulo: `Lo que hace ${b.negocio}`,
          items: [
            { t: 'Abres y ya está', d: 'No hay instalación ni cuenta que configurar.' },
            { t: 'Trabajas donde estabas', d: 'Se abre sobre lo que ya tienes delante.' },
            { t: 'Cierras y queda guardado', d: 'Cada cambio queda con su hora y su nombre.' },
          ],
        },
        'a before and after': {
          comp: 'split',
          rol: 'antes-despues',
          slot: 'compare_item',
          titulo: 'La misma tarea, antes y después',
          entrada: 'Lo que cambia el primer día.',
          items: [
            { t: 'Antes', d: 'Tres sitios abiertos y una nota que nadie encuentra.' },
            { t: 'Después', d: 'Un solo sitio, con lo de la semana pasada al lado.' },
          ],
        },
        'the platforms and what it needs': {
          comp: 'rows',
          rol: 'plataformas',
          slot: 'platform_item',
          titulo: 'Dónde corre',
          items: [
            { t: 'En el navegador', d: 'Sin instalar nada, en cualquier equipo.' },
            { t: 'En el móvil', d: 'La misma cuenta, sin una app aparte.' },
            { t: 'Sin conexión', d: 'Sigue trabajando y se sincroniza después.' },
          ],
        },
      };

    case 'sign up':
      return {
        'the product at work as a Pinned run': {
          comp: 'steps',
          rol: 'producto',
          slot: 'step_item',
          titulo: 'Cómo funciona, en tres pasos',
          items: [
            { t: 'Conectas tu cuenta', d: 'Un permiso de lectura y nada más.' },
            { t: 'Importas lo que ya tienes', d: 'El histórico entra con sus fechas.' },
            { t: 'Trabajas como siempre', d: 'El resto ocurre sin que lo mires.' },
          ],
        },
        'a code sample or the integration': {
          comp: 'rows',
          rol: 'integracion',
          slot: 'integration_item',
          titulo: 'Con qué se integra',
          items: [
            { t: 'Con tu sistema de facturas', d: 'Un archivo al día, sin copiar y pegar.' },
            { t: 'Con tu banco', d: 'Extractos en CSV o por conexión directa.' },
            { t: 'Con tu equipo', d: 'Avisos donde ya se habla, no un panel aparte.' },
          ],
        },
        'pricing as a table': {
          comp: 'table',
          rol: 'precios',
          slot: 'plan_item',
          titulo: 'Se paga por uso',
          entrada: 'Sin contrato mínimo y sin cobro por asiento.',
          cols: ['Plan', 'Al mes', 'Para quién'],
          filas: [
            ['Solo', '$ 90.000', 'Una persona'],
            ['Equipo', '$ 320.000', 'Hasta cinco'],
            ['Firma', '$ 780.000', 'Sin tope'],
          ],
        },
        'questions as rows': {
          comp: 'rows',
          rol: 'preguntas',
          slot: 'faq_item',
          titulo: 'Lo que preguntan antes',
          items: [
            { t: '¿Se puede cancelar?', d: 'Sí, desde la cuenta y en cualquier momento.' },
            { t: '¿Dónde queda la información?', d: 'Cifrada y exportable cuando la pidas.' },
            { t: '¿Hace falta instalar algo?', d: 'No: se trabaja en el navegador.' },
          ],
        },
      };

    case 'subscribe':
      return {
        'an example issue': {
          comp: 'rows',
          rol: 'numero',
          slot: 'issue_item',
          titulo: 'Un número, por dentro',
          entrada: 'Tres piezas y una despedida.',
          items: [
            { t: 'Una casa que se cae', d: 'Lo que se ve cuando se quita el yeso.' },
            { t: 'El oficio de medir', d: 'Una conversación con quien mide.' },
            { t: 'Tres cosas cortas', d: 'Lo que se leyó esta semana.' },
          ],
        },
        'the archive as an Index': {
          comp: 'index',
          rol: 'archivo',
          slot: 'issue_archive',
          titulo: 'El archivo',
          items: [
            { t: 'Número 12: la obra', meta: 'Noviembre', d: 'Con planos y una entrevista.' },
            { t: 'Número 11: el barrio', meta: 'Octubre', d: 'Seis calles y una plaza.' },
            { t: 'Número 10: la piedra', meta: 'Septiembre', d: 'De la cantera al muro.' },
          ],
        },
        'who writes it': {
          comp: 'split',
          rol: 'quien-escribe',
          slot: 'author_item',
          titulo: 'Quién lo escribe',
          items: [
            { t: b.negocio, d: `${b.sector} en ${ciudad}.` },
            { t: 'Una vez al mes', d: 'Sin publicidad y sin patrocinio.' },
          ],
        },
        'the contents of one issue': {
          comp: 'rows',
          rol: 'contenido',
          slot: 'content_item',
          titulo: 'Lo que trae cada número',
          items: [
            { t: 'Una pieza larga', d: 'Un tema, visto desde dentro.' },
            { t: 'Una conversación', d: 'Con quien hace el trabajo.' },
            { t: 'Un cierre corto', d: 'Tres cosas para leer o visitar.' },
          ],
        },
      };

    case 'listen':
      return {
        'the record with its tracks': {
          comp: 'index',
          rol: 'disco',
          slot: 'track_item',
          titulo: 'El disco, canción por canción',
          items: [
            { t: 'Primera luz', meta: '4:12', d: 'Grabada en una sola toma.' },
            { t: 'El desvío', meta: '3:40', d: 'Con la banda del pueblo.' },
            { t: 'Vuelta a casa', meta: '5:02', d: 'La que cierra el disco.' },
          ],
        },
        'dates as rows': {
          comp: 'schedule',
          rol: 'fechas',
          slot: 'date_item',
          titulo: 'Dónde se toca',
          entrada: 'Entradas en la puerta, sin reserva.',
          items: [
            { t: '12 de marzo', d: 'Sala del puerto' },
            { t: '26 de marzo', d: 'Plaza vieja, al aire libre' },
            { t: '9 de abril', d: 'Casa de la música' },
          ],
        },
        'earlier work as covers': {
          comp: 'cards',
          rol: 'anterior',
          slot: 'release_item',
          titulo: 'Lo anterior',
          items: [
            { t: 'Cuaderno de campo', d: 'Cinco canciones, 2023' },
            { t: 'La espera', d: 'Sencillo, 2022' },
            { t: 'Ruido de fondo', d: 'Primer disco, 2021' },
          ],
        },
        'a live photograph or the video': {
          comp: 'statement',
          rol: 'directo',
          slot: 'statement_item',
          titulo: 'En directo',
          texto: 'La banda toca sin pistas y sin telón: lo que se oye es lo que hay.',
        },
      };

    case 'attend':
      return {
        'the days as a Schedule': {
          comp: 'schedule',
          rol: 'dias',
          slot: 'day_item',
          titulo: 'Los días',
          items: [
            { t: 'Jueves', d: 'Apertura y primera mesa' },
            { t: 'Viernes', d: 'Programa completo, desde el mediodía' },
            { t: 'Sábado', d: 'Cierre y despedida' },
          ],
        },
        'the lineup as an Index': {
          comp: 'index',
          rol: 'programa',
          slot: 'lineup_item',
          titulo: 'Quién está',
          items: [
            { t: `${b.negocio} abre`, meta: 'Jueves', d: 'Mesa redonda' },
            { t: 'Taller de oficio', meta: 'Viernes', d: 'Con inscripción' },
            { t: 'Cierre abierto', meta: 'Sábado', d: 'Entrada libre' },
          ],
        },
        'ticket tiers as rows': {
          comp: 'rows',
          rol: 'entradas',
          slot: 'ticket_item',
          titulo: 'Entradas',
          items: [
            { t: 'Un día', d: 'Comprada en la puerta o por adelantado.' },
            { t: 'Los tres días', d: 'Con acceso a los talleres.' },
            { t: 'Estudiantes', d: 'Con carné, en taquilla.' },
          ],
        },
        'the place and how to get there': {
          comp: 'rows',
          rol: 'lugar',
          slot: 'place_item',
          titulo: 'Cómo llegar',
          items: [
            { t: 'En metro', d: `La parada más cerca de ${ciudad} queda a dos calles.` },
            { t: 'En coche', d: 'Aparcadero del mercado, con dos horas incluidas.' },
            { t: 'A pie', d: 'Desde la plaza, cinco minutos cuesta arriba.' },
          ],
        },
        'questions as rows': {
          comp: 'rows',
          rol: 'preguntas',
          slot: 'faq_item',
          titulo: 'Lo que preguntan',
          items: [
            { t: '¿Hay comida?', d: 'Sí, en el patio y durante todo el día.' },
            { t: '¿Se puede entrar con niños?', d: 'Sí, con entrada reducida.' },
            { t: '¿Hay sitio cubierto?', d: 'El patio tiene toldo.' },
          ],
        },
      };

    case 'book':
      return {
        'the menu as a Switcher': {
          comp: 'split',
          rol: 'carta',
          slot: 'dish_item',
          titulo: 'La carta',
          entrada: 'Cambia cada semana con lo que llega.',
          items: [
            { t: 'De la mañana', d: 'Tostada, huevo y fruta del puesto.' },
            { t: 'Del mediodía', d: 'Un guiso, verdura y pan de la casa.' },
            { t: 'De la tarde', d: 'Bizcocho del día y café de origen.' },
          ],
        },
        'the room as a full-bleed photograph': {
          comp: 'statement',
          rol: 'sala',
          slot: 'room_item',
          titulo: 'La sala',
          texto: 'Doce mesas, una barra larga y la cocina a la vista. Sin música de fondo.',
        },
        'hours and the address': {
          comp: 'schedule',
          rol: 'horario',
          slot: 'hours_item',
          titulo: 'Horario y dirección',
          items: [
            { t: 'Martes a viernes', d: 'Ocho de la mañana a once de la noche' },
            { t: 'Sábado', d: 'Diez a once' },
            { t: 'Domingo', d: 'Diez a cuatro' },
          ],
        },
        'the next free times': {
          comp: 'rows',
          rol: 'reservas',
          slot: 'slot_item',
          titulo: 'Mesas de esta semana',
          items: [
            { t: 'Hoy', d: 'Dos mesas para cuatro, a las ocho.' },
            { t: 'Mañana', d: 'Barra completa a partir de las siete.' },
            { t: 'El sábado', d: 'La mesa larga, para seis.' },
          ],
        },
      };

    case 'visit':
      return {
        'what is on now': {
          comp: 'cards',
          rol: 'ahora',
          slot: 'show_item',
          titulo: 'Lo que hay ahora',
          entrada: 'Abierto hasta el domingo.',
          items: [
            { t: 'Piezas de la casa', d: 'Lo que se hizo este invierno.' },
            { t: 'Pared de pruebas', d: 'Tres intentos y su resultado.' },
            { t: 'El banco de trabajo', d: 'Se puede tocar.' },
          ],
        },
        'what is coming as dated rows': {
          comp: 'schedule',
          rol: 'viene',
          slot: 'next_item',
          titulo: 'Lo que viene',
          items: [
            { t: '12 de marzo', d: 'Apertura de la temporada' },
            { t: '2 de abril', d: 'Taller de una tarde' },
            { t: '9 de mayo', d: 'Puertas abiertas' },
          ],
        },
        'the shelves or the rooms as a Rail': {
          comp: 'cards',
          rol: 'estanterias',
          slot: 'shelf_item',
          titulo: 'Las estanterías',
          items: [
            { t: 'Estante de barro', d: 'Piezas de uso diario.' },
            { t: 'Estante de papel', d: 'Ediciones cortas.' },
            { t: 'Estante de hierro', d: 'Herramienta que dura.' },
          ],
        },
        'getting there, with the hours': {
          comp: 'rows',
          rol: 'llegar',
          slot: 'visit_item',
          titulo: 'Cómo llegar y cuándo',
          items: [
            { t: 'Dirección', d: `Calle del centro, ${ciudad}.` },
            { t: 'Horario', d: 'Martes a domingo, once a siete.', },
            { t: 'Entrada', d: 'Libre, y los talleres se apuntan aquí.' },
          ],
        },
      };

    case 'buy':
      return {
        'the range as an Offer': {
          comp: 'cards',
          rol: 'gama',
          slot: 'product_item',
          titulo: 'La gama',
          entrada: 'Tres piezas, hechas en el taller.',
          items: [
            { t: 'Pieza pequeña', d: 'La que se usa a diario.' },
            { t: 'Pieza media', d: 'Para la mesa de la casa.' },
            { t: 'Pieza grande', d: 'La que se encarga con medida.' },
          ],
        },
        'the thing in use': {
          comp: 'statement',
          rol: 'en-uso',
          slot: 'use_item',
          titulo: 'En uso',
          texto: 'Se gasta despacio y se puede reparar: por eso se hace así.',
        },
        'how it is made': {
          comp: 'steps',
          rol: 'como-se-hace',
          slot: 'step_item',
          titulo: 'Cómo se hace',
          items: [
            { t: 'Se elige el material', d: 'A mano, pieza por pieza.' },
            { t: 'Se arma en el taller', d: 'Sin prisa, por tandas cortas.' },
            { t: 'Se revisa y se firma', d: 'Con la fecha y el nombre de quien la hizo.' },
          ],
        },
        'delivery and care': {
          comp: 'rows',
          rol: 'entrega',
          slot: 'delivery_item',
          titulo: 'Entrega y cuidado',
          items: [
            { t: 'Envío', d: 'A todo el país, en tres o cuatro días.' },
            { t: 'Cambio', d: 'Sin preguntas, dentro del mes.' },
            { t: 'Cuidado', d: 'Agua tibia y nada más.' },
          ],
        },
      };

    case 'join':
      return {
        'what a session is like': {
          comp: 'steps',
          rol: 'sesion',
          slot: 'session_item',
          titulo: 'Cómo es una sesión',
          items: [
            { t: 'Se entra y se calienta', d: 'Diez minutos, sin prisa.' },
            { t: 'Se trabaja por tandas', d: 'Cortas, con descanso.' },
            { t: 'Se cierra con estiramiento', d: 'En el suelo, todos juntos.' },
          ],
        },
        'when and where as a Schedule': {
          comp: 'schedule',
          rol: 'horario',
          slot: 'class_item',
          titulo: 'Cuándo y dónde',
          items: [
            { t: 'Mañanas', d: 'Siete y nueve, de lunes a viernes' },
            { t: 'Tardes', d: 'Seis y ocho, de lunes a jueves' },
            { t: 'Sábado', d: 'Una sola sesión, a las diez' },
          ],
        },
        'membership options': {
          comp: 'table',
          rol: 'membresias',
          slot: 'plan_item',
          titulo: 'Membresías',
          cols: ['Plan', 'Al mes', 'Incluye'],
          filas: [
            ['Suelta', '$ 45.000', 'Una sesión'],
            ['Ocho', '$ 220.000', 'Ocho sesiones'],
            ['Libre', '$ 320.000', 'Todas las sesiones'],
          ],
        },
        'first-visit guidance': {
          comp: 'rows',
          rol: 'primera-visita',
          slot: 'first_item',
          titulo: 'La primera vez',
          items: [
            { t: 'Llega diez minutos antes', d: 'Hay que apuntarse en la mesa.' },
            { t: 'Trae ropa cómoda', d: 'Hay taquilla y agua.' },
            { t: 'Dilo si algo duele', d: 'Se cambia el ejercicio y ya está.' },
          ],
        },
      };
  }
}

/** El orden en que `draw` pidió las secciones, respetando su `native`. */
export function seccionesDe(oficio: Oficio, b: Brief, native: string[]): { secciones: Seccion[]; faltantes: string[] } {
  const rep = repertorio(oficio, b);
  const claves = Object.keys(rep);
  const elegidas: Seccion[] = [];
  const faltantes: string[] = [];

  for (const pedida of native) {
    const clave = claves.find((c) => pedida.startsWith(c) || pedida.includes(c));
    if (!clave) {
      faltantes.push(pedida);
      continue;
    }
    const seccion = rep[clave];
    if (seccion && !elegidas.includes(seccion)) elegidas.push(seccion);
  }

  // el sorteo puede pedir menos de tres: se completa con el repertorio, sin repetir
  for (const clave of claves) {
    if (elegidas.length >= 3) break;
    const seccion = rep[clave];
    if (seccion && !elegidas.includes(seccion)) elegidas.push(seccion);
  }

  return { secciones: elegidas.slice(0, 3), faltantes };
}

/** La apertura: qué sección monta el sorteo justo después del hero (ocho familias). */
export function aperturaDe(
  oficio: Oficio,
  b: Brief,
  opener: string,
  /** Roles que ya ocupa el cuerpo: la apertura no puede repetir ninguno. */
  usadas: string[] = [],
): Seccion {
  const rep = repertorio(oficio, b);
  const claves = Object.keys(rep);
  const libre = claves.find((c) => {
    const seccion = rep[c];
    return seccion && !usadas.includes(seccion.rol);
  });
  const fuente = libre ? rep[libre] : undefined;
  // si el cuerpo se llevó todas las secciones del oficio, la apertura es propia: tres datos
  // del negocio, sin repetir ninguna otra sección de la página
  const base: Seccion = fuente ?? {
    comp: 'rows' as Comp,
    rol: 'apertura',
    slot: 'opening_item',
    titulo: `Así trabaja ${b.negocio}`,
    entrada: `${cap(b.sector)}${b.ciudad ? ` en ${b.ciudad}` : ''}.`,
    items: [
      { t: 'Qué se pide', d: `${cap(b.cta)} por teléfono o por correo.` },
      { t: 'Cómo se responde', d: 'Con una propuesta escrita y un plazo.' },
      { t: 'Dónde se atiende', d: `${b.ciudad || 'En el local'}, con cita previa.` },
    ],
  };

  const como: Record<string, Partial<Seccion>> = {
    Index: { comp: 'index' },
    Rail: { comp: 'cards' },
    Showcase: { comp: 'cards' },
    Grid: { comp: 'cards' },
    Bento: { comp: 'cards' },
    Schedule: { comp: 'schedule' },
    Rows: { comp: 'rows' },
    Steps: { comp: 'steps' },
    Table: { comp: 'table' },
    Offer: { comp: 'table' },
    Split: { comp: 'split' },
    Pinned: { comp: 'split' },
    Switcher: { comp: 'split' },
    Statement: { comp: 'statement' },
  };

  const forma = como[opener] ?? {};
  const salida: Seccion = { ...base, ...forma, rol: `apertura-${opener.toLowerCase().replace(/\s+/g, '-')}` };

  // cada familia necesita los datos de su forma; se rellenan aquí, no en el renderizador
  if (salida.comp === 'table' && !salida.filas) {
    salida.cols = ['Pieza', 'Detalle', 'Cuándo'];
    salida.filas = [
      ['Primera', 'Lo que se ve al entrar', 'Siempre'],
      ['Segunda', 'Lo que se hace aquí', 'Cada semana'],
      ['Tercera', 'Lo que se lleva', 'Al salir'],
    ];
    delete salida.items;
  }
  if (salida.comp === 'statement' && !salida.texto) {
    salida.texto = `${b.negocio}: ${frase(b, 80)}`;
    delete salida.items;
  }
  return salida;
}

/** El cierre: una línea y la acción, con los datos que el cliente debe completar. */
export function cierreDe(b: Brief, close: string): { titulo: string; linea: string; accion: string } {
  const t = close.toLowerCase();
  if (/hours|address|visit information/.test(t)) {
    return { titulo: 'Antes de venir', linea: `Se atiende en ${b.ciudad} con cita previa.`, accion: accion(b) };
  }
  if (/tickets|booking|dates/.test(t)) {
    return { titulo: 'Reservar', linea: 'Se confirma por teléfono el mismo día.', accion: accion(b) };
  }
  if (/contact/.test(t)) {
    return { titulo: `Escribir a ${b.negocio}`, linea: 'Se contesta en el día, de lunes a viernes.', accion: accion(b) };
  }
  return { titulo: `Empezar con ${b.negocio}`, linea: 'La primera conversación no se cobra.', accion: accion(b) };
}

/** Los enlaces de la navegación: tres, cortos, en español. */
export function enlacesNav(oficio: Oficio): string[] {
  switch (oficio) {
    case 'book':
      return ['La carta', 'La sala', 'Reservar'];
    case 'buy':
      return ['La gama', 'El taller', 'Entrega'];
    case 'listen':
      return ['El disco', 'Fechas', 'En directo'];
    case 'attend':
      return ['Días', 'Programa', 'Entradas'];
    case 'subscribe':
      return ['Números', 'Archivo', 'Suscribir'];
    case 'hire':
      return ['Encargos', 'Estudio', 'Contacto'];
    case 'join':
      return ['Sesiones', 'Horario', 'Planes'];
    case 'visit':
      return ['Ahora', 'Lo que viene', 'Visitar'];
    case 'try':
      return ['Qué hace', 'El cambio', 'Probar'];
    case 'sign up':
      return ['Producto', 'Precios', 'Entrar'];
  }
}
