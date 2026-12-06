// Validación de la salida del Director: las reglas 1–14 de docs/DIRECTOR.md.
// Funciones puras, sin DOM y sin red. El contraste WCAG y el matiz HSL se calculan a mano:
// una página ilegible o morada no es una decisión, es un error que el motor no ejecuta.
import { TITULOS_OFERTA } from "./copy.ts";
import { DIRECCIONES, direccionPara } from "./direcciones.ts";
import { archivoDe, candidatasPorUso, tieneBanco } from "./fotos.ts";
import { TODAS_LAS_SECCIONES } from "./plan.ts";
import { esCiudadGenerica, normalizar } from "./sectores.ts";
import type {
  Arquetipo,
  ColumnasCarta,
  DireccionId,
  FotosDirector,
  GestoPortada,
  Objecion,
  OfertaPlan,
  Paleta,
  Prohibicion,
  SalidaDirector,
  SeccionId,
  SectorId,
  UsoFoto,
} from "./tipos.ts";

/** Tolerancia para los umbrales flotantes (7.0 y 3.2 se comparan «tal cual»). */
const EPS = 1e-6;

const DIRECCIONES_VALIDAS: DireccionId[] = ["tostado", "acero", "sala"];
const GESTOS: GestoPortada[] = ["foto-completa", "partida", "tipografica"];
const USOS: UsoFoto[] = ["portada", "local", "detalle"];

/** Seis platos caben justo en tres columnas de dos: con menos, la retícula no se sostiene. */
const PLATOS_PARA_TRES_COLUMNAS = 6;

/** Palabras prohibidas (reglas 6–8 y 12), ya normalizadas como el texto que se compara. */
const PROHIBIDAS: string[] = [
  "moderno",
  "moderna",
  "innovador",
  "innovadora",
  "soluciones integrales",
  "de confianza",
  "pasion",
  "excelencia",
  "lider",
  "tu mejor opcion",
  "descubre",
  "sumergete",
  "revolucionario",
  "unico en su clase",
  "calidad garantizada",
  "impactante",
];

/** La defensa es una línea de argumento: además de lo anterior, no puede ser un folleto. */
const PROHIBIDAS_DEFENSA: string[] = [...PROHIBIDAS, "profesional"];

/** Marcadores de relleno (regla 13). `{{` y `[` se buscan literales en el texto crudo. */
const MARCADORES: string[] = ["lorem", "tu texto", "texto aqui", "xxx", "{{", "["];

/**
 * Las monedas que se reconocen en la cifra (regla 16): el símbolo, el código ISO
 * o la palabra, que es como se escribe en un presupuesto de verdad.
 */
const MONEDAS: [string, RegExp][] = [
  ["$", /\$/],
  ["€", /€/],
  ["£", /£/],
  ["¥", /¥/],
  ["COP", /\bCOP\b/i],
  ["USD", /\bUSD\b/i],
  ["EUR", /\bEUR\b/i],
  ["MXN", /\bMXN\b/i],
  ["ARS", /\bARS\b/i],
  ["CLP", /\bCLP\b/i],
  ["PEN", /\bPEN\b/i],
  ["BRL", /\bBRL\b/i],
  ["pesos", /\bpesos?\b/i],
  ["dólares", /\bd[óo]lares?\b/i],
  ["euros", /\beuros?\b/i],
];

/** Los símbolos de moneda: se caen cuando la cifra trae además su código. */
const SIMBOLOS = ["$", "€", "£", "¥"];

/**
 * Las unidades de moneda que lleva un texto. Una cifra escrita con dos —«$1.200.000
 * COP», que es lo que salió en producción— dice dos precios para el mismo número:
 * la regla 16 pide una sola, o el símbolo o la cantidad con su código.
 */
function monedasDe(texto: string): string[] {
  return MONEDAS.filter(([, patron]) => patron.test(texto)).map(([nombre]) => nombre);
}

/**
 * La cifra con una sola moneda. Símbolo y código juntos —«$1.200.000 COP»— es como
 * se teclea un presupuesto, así que no se rechaza: se queda el código, que es el
 * que dice de qué moneda es la cantidad, y se cae el símbolo. Con una sola unidad,
 * o sin ninguna, el texto sale tal cual: lo que no trae moneda lo rechaza la regla
 * («Según presupuesto» no es un precio), y dos códigos distintos siguen siendo dos
 * precios que el motor no puede elegir por su cuenta.
 */
function unaSolaMoneda(cifra: string): { cifra: string } | { motivo: string } {
  const monedas = monedasDe(cifra);
  if (monedas.length <= 1) return { cifra };
  const doble = `«${cifra}» lleva dos monedas («${monedas.join("» y «")}»)`;
  const codigos = monedas.filter((moneda) => !SIMBOLOS.includes(moneda));
  const haySimbolo = codigos.length < monedas.length;
  if (!haySimbolo || codigos.length === 0) {
    return { motivo: `${doble}: una sola, el símbolo con su cantidad o la cantidad con su código` };
  }
  if (codigos.length > 1) {
    return { motivo: `${doble}: una sola, el símbolo con su cantidad o la cantidad con su código` };
  }
  const limpia = sinSimbolos(cifra);
  if (monedasDe(limpia).length !== 1) {
    return { motivo: `${doble}: una sola, el símbolo con su cantidad o la cantidad con su código` };
  }
  return { cifra: limpia };
}

/** «$1.200.000 COP» → «1.200.000 COP»: fuera símbolos y espacios de sobra. */
function sinSimbolos(texto: string): string {
  let limpio = texto;
  for (const simbolo of SIMBOLOS) limpio = limpio.split(simbolo).join("");
  return limpio.replace(/\s+/g, " ").trim();
}

/** Topes de los dos títulos del bloque `oferta`: los de un título de sección. */
const TOPE_TITULO_OFERTA = 80;

/** Rótulo del precio: la etiqueta pequeña que va encima de la cifra. */
const TOPE_ROTULO = 40;

/** Rangos del bloque `oferta` (`docs/DIRECTOR.md`, regla 16). */
const OFERTA_RANGOS = {
  incluye: { min: 3, max: 6, fraseMin: 20, fraseMax: 90 },
  cifra: { min: 2, max: 24 },
  condicion: { min: 20, max: 140 },
  objeciones: { min: 2, max: 4, preguntaMin: 10, preguntaMax: 60, respuestaMin: 40, respuestaMax: 160 },
} as const;

/**
 * De cuántas frases o parejas se acepta una lista del bloque `oferta` antes de
 * recortarla al tope del doc. Pasarse de una no puede tirar la página entera: el
 * motor se queda con las que caben.
 */
const OFERTA_TOLERANCIA = {
  incluye: { aceptaMin: 2, aceptaMax: 8 },
  objeciones: { aceptaMin: 1, aceptaMax: 5 },
} as const;

/**
 * Margen sobre el tope de un texto: se acepta hasta un 15 % de más y se recorta.
 * Medido: un titular de 69 con tope 68 y una defensa de 150 con tope 140 caían
 * enteros por un carácter de más. Por debajo del mínimo no se tolera nada:
 * acortar no arregla un texto que ya viene corto.
 */
const TOLERANCIA_TOPE = 0.15;

export type ContextoValidacion = {
  sector: SectorId;
  /** Platos de la carta: decide si caben tres columnas (regla 14). */
  platos: number;
  /**
   * Qué es la página. El bloque `oferta` solo se juzga en una oferta: un negocio
   * con puerta no tiene precio cerrado ni objeciones que mirar, y lo que llegue
   * en ese campo no se lee.
   */
  arquetipo?: Arquetipo;
  /**
   * Los términos que este hueco tiene prohibidos en el titular (regla 15), ya
   * normalizados: el ángulo dice de qué habla la propuesta y esto dice de qué no.
   * Sin esta lista no se prohíbe nada, que es lo que hace la página sin hueco.
   */
  prohibido?: string[];
  /**
   * El nombre propio del negocio, tal como lo escribió el cliente. En el titular
   * queda exento de la regla 15: «Barbería El Cóndor» es cómo se llama el sitio,
   * no una mención del oficio. Sin nombre no se exime nada.
   */
  nombre?: string;
  /**
   * El hueco de una propuesta: la dirección no la decide el modelo, la impone la
   * tanda. Entonces la regla 1 no se negocia ni pide excepción escrita, porque la
   * dirección de la salida se sobrescribe después y no llega a la página.
   */
  direccionImpuesta?: DireccionId;
  /**
   * El gesto del hueco, por el mismo motivo: `tipografica` sin foto de portada no
   * es una contradicción del modelo, es una decisión de la tanda. Con gesto
   * impuesto no se lee el del modelo ni se comprueba la contradicción entre gesto
   * y portada — la portada se descarta después.
   */
  gestoImpuesto?: GestoPortada;
};

export type Incumplimiento = {
  /** 1–14 son las reglas del doc; 0 es «la respuesta no es un objeto JSON». */
  regla: number;
  campo: string;
  motivo: string;
};

export type ResultadoValidacion = {
  valido: boolean;
  incumplimientos: Incumplimiento[];
  /** La salida normalizada (colores en mayúsculas, secciones en orden de anatomía). */
  salida: SalidaDirector | null;
};

/**
 * El primer incumplimiento, con su número de regla y su campo.
 *
 * `validarSalida` devuelve la lista entera porque el reintento se pide con todos
 * los fallos de una vez. El log del Director solo tiene sitio para uno —una línea
 * por intento—, y lo saca de aquí en vez de recorrer la lista por su cuenta.
 */
export function primerIncumplimiento(incumplimientos: Incumplimiento[]): Incumplimiento | null {
  return incumplimientos[0] ?? null;
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

/** `#RRGGBB` → [r, g, b] en 0..255. Cualquier otra cosa, null. */
export function rgbDe(color: string): [number, number, number] | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return null;
  const valor = Number.parseInt(color.slice(1), 16);
  return [(valor >> 16) & 255, (valor >> 8) & 255, valor & 255];
}

/** Luminancia relativa WCAG 2.x de un `#RRGGBB`. */
export function luminancia(color: string): number {
  const rgb = rgbDe(color);
  if (rgb === null) return 0;
  const lineal = (canal: number): number => {
    const s = canal / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb;
  return 0.2126 * lineal(r) + 0.7152 * lineal(g) + 0.0722 * lineal(b);
}

/** Razón de contraste WCAG entre dos colores: (L claro + 0.05) / (L oscuro + 0.05). */
export function contraste(a: string, b: string): number {
  const la = luminancia(a);
  const lb = luminancia(b);
  const claro = Math.max(la, lb);
  const oscuro = Math.min(la, lb);
  return (claro + 0.05) / (oscuro + 0.05);
}

/** Matiz, saturación y luminosidad HSL de un `#RRGGBB`, calculados a mano. */
export function matizHsl(color: string): { h: number; s: number; l: number } {
  const rgb = rgbDe(color);
  if (rgb === null) return { h: 0, s: 0, l: 0 };
  const [r0, g0, b0] = rgb;
  const r = r0 / 255;
  const g = g0 / 255;
  const b = b0 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const delta = max - min;
  if (delta === 0 || l === 0 || l === 1) return { h: 0, s: 0, l };
  const s = delta / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) {
    h = 60 * (((g - b) / delta) % 6);
  } else if (max === g) {
    h = 60 * ((b - r) / delta + 2);
  } else {
    h = 60 * ((r - g) / delta + 4);
  }
  if (h < 0) h += 360;
  return { h, s, l };
}

/** Distancia RGB euclídea: dos colores a menos de 24 no se distinguen. */
export function distanciaRgb(a: string, b: string): number {
  const uno = rgbDe(a);
  const otro = rgbDe(b);
  if (uno === null || otro === null) return 0;
  const [r1, g1, b1] = uno;
  const [r2, g2, b2] = otro;
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

function contieneProhibida(texto: string, lista: string[]): string | null {
  const limpio = normalizar(texto);
  for (const palabra of lista) {
    const termino = palabra.trim();
    if (termino === "") continue;
    if (new RegExp(`(^|[^a-z0-9])${escaparRegex(termino)}([^a-z0-9]|$)`, "u").test(limpio)) {
      return termino;
    }
  }
  return null;
}

/** Los términos llegan del oficio y de la ciudad: se escapan por si traen símbolos. */
function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * El titular sin las apariciones del nombre propio del negocio, normalizado.
 *
 * El nombre se quita entero y por palabra completa: buscar el oficio dentro de
 * «Barbería El Cóndor» no puede eximir a una «barbería» suelta, y al revés, el
 * nombre largo no se confunde con la palabra sola. Lo que no sea el nombre sigue
 * en el texto y se mira como siempre, así que un oficio mencionado por su cuenta
 * fuera del nombre se sigue rechazando.
 */
function sinNombrePropio(texto: string, nombre: string | undefined): string {
  const limpio = normalizar(texto);
  const propio = normalizar(nombre ?? "");
  if (propio === "") return limpio;
  // Se sustituye por un hueco para que las palabras de los extremos no se peguen.
  return limpio.replace(new RegExp(`(?<![a-z0-9])${escaparRegex(propio)}(?![a-z0-9])`, "gu"), " ");
}

/**
 * Lo que un hueco prohíbe nombrar en su titular, ya normalizado para comparar
 * (minúsculas y sin acentos, igual que el texto que se mira).
 *
 * El oficio y la ciudad salen de la entrada: son palabras completas y se pueden
 * buscar. El horario se prohíbe en el material del hueco y no se compara por
 * palabra: una hora se escribe de mil maneras y la comparación daría misses.
 *
 * La ciudad solo se prohíbe cuando la frase nombró una de verdad: sin ciudad, la
 * entrada trae el relleno «Colombia» y vetarlo rechaza el titular por algo que el
 * cliente no dijo nunca.
 */
export function terminosProhibidos(
  prohibe: Prohibicion,
  oficio: string,
  ciudad: string,
): string[] {
  const terminos: string[] = [];
  if (prohibe.oficio === true) terminos.push(normalizar(oficio));
  if (prohibe.ciudad === true && !esCiudadGenerica(ciudad)) terminos.push(normalizar(ciudad));
  return terminos.filter((termino) => termino !== "");
}

function contieneMarcador(texto: string): string | null {
  const limpio = normalizar(texto);
  for (const marca of MARCADORES) {
    if (limpio.includes(marca)) return marca;
  }
  return null;
}

/** Nombre de archivo de una foto del plan («/fotos/hero-01.jpg» → «hero-01.jpg»). */
export const nombreDeArchivo = archivoDe;

/** Cuenta caracteres como los cuenta un lector, no bytes. */
function largo(texto: string): number {
  return [...texto].length;
}

/** Signos que cierran una frase: el recorte deja el texto terminado en uno de ellos. */
const CIERRES = [".", "!", "?"] as const;

/**
 * Recorta al tope cortando en el último cierre de frase —`.`, `!` o `?`— que
 * quede por encima del mínimo y dentro del tope. Nunca a mitad de frase: medido
 * en producción, el corte por el último espacio dejaba el texto colgando («…sin
 * promesas que no se puedan», «…una página que no»), que es peor que no pintarlo.
 *
 * Un punto seguido de dígito no cierra frase: es el separador de miles de la
 * cifra («$1.200.000»), y cortar ahí diría otro precio. Sin un cierre donde
 * cortar devuelve null: el texto no sirve y el modelo lo reescribe.
 */
function recortarAlTope(texto: string, minimo: number, tope: number): string | null {
  const letras = [...texto];
  if (letras.length <= tope) return texto;
  const corte = cierreAntesDe(letras, tope);
  if (corte < 0) return null;
  const recortado = letras.slice(0, corte + 1).join("");
  return largo(recortado) >= minimo ? recortado : null;
}

/** La posición del último cierre de frase que cabe en el tope, o -1 si no hay. */
function cierreAntesDe(letras: string[], tope: number): number {
  let corte = -1;
  for (const signo of CIERRES) {
    for (
      let indice = letras.lastIndexOf(signo, tope - 1);
      indice > corte;
      indice = letras.lastIndexOf(signo, indice - 1)
    ) {
      const siguiente = letras[indice + 1];
      if (siguiente !== undefined && /[0-9]/.test(siguiente)) continue;
      corte = indice;
      break;
    }
  }
  return corte;
}

/**
 * Un texto que sirve dentro de su rango: por debajo del mínimo, null; dentro del
 * rango, tal cual; hasta un 15 % por encima del tope, recortado en el último
 * cierre de frase. Sin cierre donde cortar no se recorta a mitad de palabra: el
 * texto se rechaza entero y el reintento lo reescribe más corto.
 */
function acotar(texto: string, minimo: number, tope: number): string | null {
  const cuantos = largo(texto);
  if (cuantos < minimo) return null;
  if (cuantos <= tope) return texto;
  if (cuantos > Math.floor(tope * (1 + TOLERANCIA_TOPE))) return null;
  return recortarAlTope(texto, minimo, tope);
}

/** Tope de la defensa: el mismo que aplica el motor al publicar (`publicable.ts`). */
const DEFENSA_TOPE = 140;

/**
 * Hasta dónde se acepta una defensa antes de recortarla. El Director apunta más
 * largo de lo que cabe en la línea y medido en producción una de 173 caracteres
 * tumbaba la página entera por lo que el motor podía arreglar solo: se acepta
 * hasta 220 y se recorta en el punto con `recortarAlTope`. Sin un punto dentro del
 * tope no hay dónde cortar sin dejar el texto a medias, y entonces sí se rechaza.
 */
const DEFENSA_ACEPTA = 220;

/**
 * La defensa dentro del tope del contrato: corta, tal cual o recortada en el
 * punto. Por encima de lo que se acepta no se intenta nada — el modelo la
 * reescribe, que para eso está el reintento.
 */
function acotarDefensa(texto: string, minimo: number): string | null {
  const cuantos = largo(texto);
  if (cuantos < minimo) return null;
  if (cuantos <= DEFENSA_TOPE) return texto;
  if (cuantos > DEFENSA_ACEPTA) return null;
  return recortarAlTope(texto, minimo, DEFENSA_TOPE);
}

/**
 * Valida una salida del Director contra las reglas del doc. Devuelve todos los
 * incumplimientos, no el primero: el reintento se pide con la lista entera.
 */
export function validarSalida(crudo: unknown, contexto: ContextoValidacion): ResultadoValidacion {
  const incumplimientos: Incumplimiento[] = [];
  const malo = (regla: number, campo: string, motivo: string): void => {
    incumplimientos.push({ regla, campo, motivo });
  };

  if (!esObjeto(crudo)) {
    malo(0, "salida", "la respuesta no es un objeto JSON");
    return { valido: false, incumplimientos, salida: null };
  }

  // 1. La dirección la impone el oficio; cambiarla exige excepción escrita.
  const impuesta = contexto.direccionImpuesta ?? direccionPara(contexto.sector).id;
  const direccionCruda = crudo.direccion;
  let direccion: DireccionId | null = null;
  if (contexto.direccionImpuesta !== undefined) {
    // La del hueco: lo que diga el modelo de dirección no se lee.
    direccion = contexto.direccionImpuesta;
  } else if (DIRECCIONES_VALIDAS.includes(direccionCruda as DireccionId)) {
    direccion = direccionCruda as DireccionId;
  } else {
    malo(1, "direccion", `«${String(direccionCruda)}» no es una dirección: tostado, acero o sala`);
  }
  const excepcionCruda = crudo.excepcion;
  let excepcion: string | null =
    typeof excepcionCruda === "string" && excepcionCruda.trim() !== "" ? excepcionCruda.trim() : null;
  if (contexto.direccionImpuesta !== undefined) {
    // El hueco manda: no hay excepción que valga ni nada que negociar.
    excepcion = null;
  } else if (direccion !== null && direccion !== impuesta) {
    if (excepcion === null) {
      malo(1, "excepcion", `el oficio impone «${impuesta}»: cambia la dirección solo con excepcion escrita`);
    } else if (largo(excepcion) < 20 || largo(excepcion) > 120) {
      malo(1, "excepcion", `excepcion debe tener 20–120 caracteres (tiene ${largo(excepcion)})`);
    } else if (contexto.sector !== "negocio-local") {
      malo(1, "excepcion", "solo el oficio negocio-local puede cambiar la dirección de la tabla");
    }
  }

  // 2. Los tres colores, `#RRGGBB`, normalizados a mayúsculas.
  const paletaCruda = crudo.paleta;
  let papel: string | null = null;
  let tinta: string | null = null;
  let acento: string | null = null;
  if (!esObjeto(paletaCruda)) {
    malo(2, "paleta", "falta la paleta con papel, tinta y acento");
  } else {
    for (const clave of ["papel", "tinta", "acento"] as const) {
      const valor = paletaCruda[clave];
      if (typeof valor !== "string" || rgbDe(valor) === null) {
        malo(2, `paleta.${clave}`, `«${String(valor)}» no es un color #RRGGBB`);
        continue;
      }
      const color = valor.toUpperCase();
      if (clave === "papel") papel = color;
      if (clave === "tinta") tinta = color;
      if (clave === "acento") acento = color;
    }
  }

  // 3. Papel y tinta se leen: AAA, contraste ≥ 7.0.
  //    Con hueco asignado los colores que llegan al plan son los de la dirección
  //    impuesta (`imponerAsignacion` pisa la paleta entera), así que se comprueba
  //    la paleta que se pinta y no la que dijo el modelo: validar la del modelo
  //    aprueba colores que no salen en la página y tira colores que sí salen.
  const coloresImpuestos = contexto.direccionImpuesta === undefined ? null : paletaDe(contexto.direccionImpuesta);
  const papelFinal = coloresImpuestos === null ? papel : coloresImpuestos.papel;
  const tintaFinal = coloresImpuestos === null ? tinta : coloresImpuestos.tinta;
  const acentoFinal = coloresImpuestos === null ? acento : coloresImpuestos.acento;

  if (papelFinal !== null && tintaFinal !== null) {
    const razon = contraste(papelFinal, tintaFinal);
    if (razon < 7 - EPS) {
      malo(3, "paleta", `papel↔tinta da ${razon.toFixed(2)}:1 y hacen falta 7.0:1`);
    }
  }

  // 4. El acento se ve sobre el papel y no se confunde con ninguno de los dos.
  if (papelFinal !== null && tintaFinal !== null && acentoFinal !== null) {
    const razon = contraste(acentoFinal, papelFinal);
    if (razon < 3.2 - EPS) {
      malo(4, "paleta.acento", `acento↔papel da ${razon.toFixed(2)}:1 y hacen falta 3.2:1`);
    }
    if (distanciaRgb(acentoFinal, papelFinal) <= 24) {
      malo(4, "paleta.acento", "el acento es indistinguible del papel");
    }
    if (distanciaRgb(acentoFinal, tintaFinal) <= 24) {
      malo(4, "paleta.acento", "el acento es indistinguible de la tinta");
    }
  }

  // 5. Nada de morado: se prohíbe por rango de color, no por palabra.
  if (acentoFinal !== null) {
    const { h, s } = matizHsl(acentoFinal);
    if (s >= 0.35 && h >= 250 && h <= 320) {
      malo(5, "paleta.acento", `acento con matiz ${h.toFixed(1)}° en 250–320° y saturación ${s.toFixed(2)}: es el morado prohibido`);
    }
  }

  // 6. Titular.
  const titularCrudo = crudo.titular;
  let titular: string | null = null;
  if (typeof titularCrudo !== "string" || titularCrudo.trim() === "") {
    malo(6, "titular", "falta el titular");
  } else {
    const texto = acotar(titularCrudo.trim(), 24, 68);
    if (texto === null) {
      malo(6, "titular", `titular de ${largo(titularCrudo.trim())} caracteres: hacen falta 24–68`);
    } else {
      if (texto.endsWith(".")) malo(6, "titular", "el titular no termina en punto");
      const prohibida = contieneProhibida(texto, PROHIBIDAS);
      if (prohibida !== null) malo(6, "titular", `titular con «${prohibida}»`);
      titular = texto;
    }
  }

  // 7. Entradilla.
  const entradillaCruda = crudo.entradilla;
  let entradilla: string | null = null;
  if (typeof entradillaCruda !== "string" || entradillaCruda.trim() === "") {
    malo(7, "entradilla", "falta la entradilla");
  } else {
    const texto = acotar(entradillaCruda.trim(), 40, 140);
    if (texto === null) {
      malo(
        7,
        "entradilla",
        `entradilla de ${largo(entradillaCruda.trim())} caracteres: hacen falta 40–140`,
      );
    } else {
      const prohibida = contieneProhibida(texto, PROHIBIDAS);
      if (prohibida !== null) malo(7, "entradilla", `entradilla con «${prohibida}»`);
      entradilla = texto;
    }
  }

  // 8. Párrafos: de uno a tres, cada uno 80–260.
  const parrafosCrudos = crudo.parrafos;
  let parrafos: string[] | null = null;
  if (!Array.isArray(parrafosCrudos) || parrafosCrudos.length < 1 || parrafosCrudos.length > 3) {
    const cuantos = Array.isArray(parrafosCrudos) ? parrafosCrudos.length : "ninguno";
    malo(8, "parrafos", `parrafos debe traer 1–3 párrafos (trae ${cuantos})`);
  } else {
    const validos: string[] = [];
    for (const [indice, parrafoCrudo] of parrafosCrudos.entries()) {
      if (typeof parrafoCrudo !== "string") {
        malo(8, `parrafos[${indice}]`, "el párrafo no es texto");
        continue;
      }
      const texto = acotar(parrafoCrudo.trim(), 80, 260);
      if (texto === null) {
        malo(
          8,
          `parrafos[${indice}]`,
          `párrafo de ${largo(parrafoCrudo.trim())} caracteres: hacen falta 80–260`,
        );
        continue;
      }
      const prohibida = contieneProhibida(texto, PROHIBIDAS);
      if (prohibida !== null) malo(8, `parrafos[${indice}]`, `párrafo con «${prohibida}»`);
      validos.push(texto);
    }
    parrafos = validos;
  }

  // 9. Gesto de portada.
  const gestoCrudo = crudo.gesto;
  let gesto: GestoPortada | null = null;
  if (contexto.gestoImpuesto !== undefined) {
    // El del hueco: lo que diga el modelo de gesto no se lee, igual que la dirección.
    gesto = contexto.gestoImpuesto;
  } else if (GESTOS.includes(gestoCrudo as GestoPortada)) {
    gesto = gestoCrudo as GestoPortada;
  } else {
    malo(9, "gesto", `«${String(gestoCrudo)}» no es un gesto: foto-completa, partida o tipografica`);
  }

  // 10. Las tres fotos salen de las candidatas de su uso, nunca de la nada: el Director
  //     elige viendo el banco. Sin banco, las tres van vacías y `foto-completa` no existe:
  //     un oficio sin foto no puede producir una salida inválida por algo que no depende de él.
  //     Una oferta no lleva fotos: el material le pide las tres vacías y el motor pinta la
  //     portada en tipos, así que aquí no hay banco que mirar ni elección que juzgar.
  const fotosCrudas = crudo.fotos;
  const candidatas = candidatasPorUso(contexto.sector);
  const conBanco = tieneBanco(contexto.sector);
  const esOferta = contexto.arquetipo === "oferta";
  let fotos: FotosDirector | null = null;
  if (esOferta) {
    // Lo que diga el modelo no llega a la página: la oferta va sin ninguna foto.
    fotos = { portada: "", local: "", detalle: "" };
  } else if (!esObjeto(fotosCrudas)) {
    malo(10, "fotos", "falta «fotos» con portada, local y detalle");
  } else {
    const elegidas: Partial<FotosDirector> = {};
    for (const uso of USOS) {
      const valor = fotosCrudas[uso];
      // Portada de un hueco tipográfico: no se pinta, así que no se juzga. El
      // modelo puede elegirla (el banco la ofrece) y aun así la página no la lleva.
      if (uso === "portada" && contexto.gestoImpuesto === "tipografica") {
        elegidas.portada = "";
        continue;
      }
      const disponibles = candidatas[uso].map((candidata) => archivoDe(candidata.src));
      if (!conBanco || disponibles.length === 0) {
        if (typeof valor === "string" && valor.trim() !== "") {
          malo(10, `fotos.${uso}`, `«${valor}»: este oficio no tiene fotos de ${uso} en el banco`);
          continue;
        }
        elegidas[uso] = "";
        continue;
      }
      if (typeof valor !== "string" || !disponibles.includes(valor)) {
        malo(
          10,
          `fotos.${uso}`,
          `«${String(valor)}» no está entre las candidatas de ${uso}: ${disponibles.join(", ")}`,
        );
        continue;
      }
      elegidas[uso] = valor;
    }
    if (USOS.every((uso) => elegidas[uso] !== undefined)) fotos = elegidas as FotosDirector;
  }

  // El gesto y la foto de portada se contradicen entre ellos, no con el banco.
  // Con gesto impuesto la contradicción no es del modelo y no se le reprocha, y en
  // una oferta el gesto lo pone el motor: tampoco hay nada que reprochar.
  if (!esOferta && contexto.gestoImpuesto === undefined && gesto === "foto-completa" && fotos !== null && fotos.portada === "") {
    malo(
      10,
      "gesto",
      "foto-completa pide una foto de portada real y este oficio no tiene banco: quedan partida y tipografica",
    );
  }
  if (!esOferta && contexto.gestoImpuesto === undefined && gesto === "tipografica" && fotos !== null && fotos.portada !== "") {
    malo(
      10,
      "fotos.portada",
      "tipografica pinta la portada sin foto: deja fotos.portada vacía o elige partida o foto-completa",
    );
  }

  // 11. Secciones: subconjunto de la anatomía, sin duplicados, 4–8; el orden lo pone el motor.
  const seccionesCrudas = crudo.secciones;
  let secciones: SeccionId[] | null = null;
  if (!Array.isArray(seccionesCrudas)) {
    malo(11, "secciones", "secciones debe ser una lista");
  } else {
    const pedidas = seccionesCrudas.filter((id): id is SeccionId =>
      typeof id === "string" && TODAS_LAS_SECCIONES.includes(id as SeccionId),
    );
    for (const id of seccionesCrudas) {
      if (typeof id !== "string" || !TODAS_LAS_SECCIONES.includes(id as SeccionId)) {
        malo(11, "secciones", `«${String(id)}» no está en la anatomía: ${TODAS_LAS_SECCIONES.join(", ")}`);
      }
    }
    if (new Set(pedidas).size !== pedidas.length) {
      malo(11, "secciones", "secciones repite alguna sección");
    }
    if (pedidas.length < 4 || pedidas.length > 8) {
      malo(11, "secciones", `secciones trae ${pedidas.length}: hacen falta entre 4 y 8`);
    }
    secciones = TODAS_LAS_SECCIONES.filter((id) => pedidas.includes(id));
  }

  // 12. Defensa: una línea de argumento, no un folleto.
  const defensaCruda = crudo.defensa;
  let defensa: string | null = null;
  if (typeof defensaCruda !== "string" || defensaCruda.trim() === "") {
    malo(12, "defensa", "falta la defensa");
  } else {
    const texto = acotarDefensa(defensaCruda.trim(), 20);
    if (texto === null) {
      malo(
        12,
        "defensa",
        `defensa de ${largo(defensaCruda.trim())} caracteres: hacen falta 20–140, o hasta 220 con un punto donde recortar`,
      );
    } else {
      const prohibida = contieneProhibida(texto, PROHIBIDAS_DEFENSA);
      if (prohibida !== null) malo(12, "defensa", `defensa con «${prohibida}»`);
      defensa = texto;
    }
  }

  // 13. Nada de marcadores de relleno, en ningún texto.
  const textos: [string, string][] = [];
  if (titular !== null) textos.push(["titular", titular]);
  if (entradilla !== null) textos.push(["entradilla", entradilla]);
  for (const [indice, parrafo] of (parrafos ?? []).entries()) textos.push([`parrafos[${indice}]`, parrafo]);
  if (defensa !== null) textos.push(["defensa", defensa]);
  for (const [campo, texto] of textos) {
    const marca = contieneMarcador(texto);
    if (marca !== null) malo(13, campo, `«${campo}» lleva el marcador de relleno «${marca}»`);
  }

  // 14. Columnas: dos, o tres solo si la carta tiene seis platos o más. Tres columnas
  //     con dos platos dejan una tarjeta huérfana, que es lo que la retícula evita.
  const columnasCrudas = crudo.columnas;
  let columnas: ColumnasCarta | null = null;
  if (columnasCrudas !== 2 && columnasCrudas !== 3) {
    malo(14, "columnas", `«${String(columnasCrudas)}» no es una retícula: 2 o 3`);
  } else if (columnasCrudas === 3 && contexto.platos < PLATOS_PARA_TRES_COLUMNAS) {
    malo(
      14,
      "columnas",
      `tres columnas piden seis platos o más y la carta tiene ${contexto.platos}`,
    );
  } else {
    columnas = columnasCrudas;
  }

  // 15. El titular no nombra lo que su hueco tiene prohibido. El ángulo dice de qué
  //     habla la propuesta y esta lista dice de qué no: con el ángulo solo, dos
  //     huecos escriben el mismo dato con las comas cambiadas. Se compara por
  //     palabra completa, nunca por subcadena («sal» no está dentro de «salón»).
  const prohibido = contexto.prohibido ?? [];
  if (titular !== null && prohibido.length > 0) {
    // El nombre propio se descuenta antes de mirar: si el titular es solo el
    // nombre no queda nada que revisar y no hay incumplimiento por este motivo.
    const termino = contieneProhibida(sinNombrePropio(titular, contexto.nombre), prohibido);
    if (termino !== null) {
      malo(15, "titular", `titular que nombra «${termino}»: este hueco lo tiene prohibido`);
    }
  }

  // 16. El bloque de la oferta: qué incluye, precio y objeciones, con sus rangos y
  //     sin frases repetidas. Sin bloque no se reprocha nada —la página cae al
  //     respaldo del motor—; con bloque inválido, la página entera cae al motor,
  //     igual que con cualquier otra regla.
  const oferta = validarOferta(crudo.oferta, contexto.arquetipo, malo);

  // Cada dato que falta ya dejó su incumplimiento: si la lista está vacía, están todos.
  if (
    incumplimientos.length > 0 ||
    direccion === null ||
    papel === null ||
    tinta === null ||
    acento === null ||
    titular === null ||
    entradilla === null ||
    parrafos === null ||
    gesto === null ||
    fotos === null ||
    columnas === null ||
    secciones === null ||
    defensa === null
  ) {
    return { valido: false, incumplimientos, salida: null };
  }

  const salida: SalidaDirector = {
    direccion,
    // La paleta que sale es la que se pinta: la impuesta si hay hueco.
    paleta: coloresImpuestos ?? { papel, tinta, acento },
    titular,
    entradilla,
    parrafos,
    gesto,
    fotos,
    columnas,
    secciones,
    defensa,
    ...(oferta === null ? {} : { oferta }),
  };
  return {
    valido: true,
    incumplimientos,
    salida: excepcion === null ? salida : { ...salida, excepcion },
  };
}

/**
 * El bloque `oferta` del contrato (regla 16): los rangos de sus textos, la cifra
 * con su moneda y ninguna frase repetida. Solo se juzga en una oferta y solo si
 * vino; sin bloque la página cae al respaldo del motor, no al rechazo.
 *
 * Devuelve el bloque normalizado (sin espacios de sobra) o null. Los motivos se
 * acumulan en `problemas` y se anotan al final, para que el reintento los lleve
 * todos de una vez y no uno por llamada.
 */
function validarOferta(
  crudo: unknown,
  arquetipo: Arquetipo | undefined,
  malo: (regla: number, campo: string, motivo: string) => void,
): OfertaPlan | null {
  if (arquetipo !== "oferta" || crudo === undefined) return null;
  if (!esObjeto(crudo)) {
    malo(16, "oferta", "«oferta» tiene que ser un objeto con lo que se vende");
    return null;
  }

  const problemas: { campo: string; motivo: string }[] = [];
  const falta = (campo: string, motivo: string): void => {
    problemas.push({ campo, motivo });
  };

  /**
   * Lo que tiene un texto del bloque si sirve: su valor limpio y acotado, o el
   * motivo por el que no. No anota nada: quien llama decide si eso tumba el
   * bloque o si solo pide el respaldo del motor.
   */
  const medir = (
    campo: string,
    valor: unknown,
    minimo: number,
    tope: number,
  ): { valor: string } | { motivo: string } => {
    if (typeof valor !== "string" || valor.trim() === "") return { motivo: `falta «${campo}»` };
    const limpio = valor.trim();
    const acotado = acotar(limpio, minimo, tope);
    if (acotado === null) {
      return { motivo: `«${campo}» mide ${largo(limpio)} caracteres: hacen falta ${minimo}–${tope}` };
    }
    const prohibida = contieneProhibida(acotado, PROHIBIDAS);
    if (prohibida !== null) {
      return { motivo: `«${campo}» lleva «${prohibida}», que la regla 6 no admite` };
    }
    const marca = contieneMarcador(acotado);
    if (marca !== null) return { motivo: `«${campo}» lleva el marcador de relleno «${marca}»` };
    return { valor: acotado };
  };

  /** Un texto obligatorio del bloque: sin él, el bloque no sirve y se pide otro. */
  const revisar = (campo: string, valor: unknown, minimo: number, tope: number): string | null => {
    const medido = medir(campo, valor, minimo, tope);
    if ("valor" in medido) return medido.valor;
    falta(campo, medido.motivo);
    return null;
  };

  /**
   * Un título del bloque. Si no llega —o llega de una forma que no se pinta— se
   * toma el del respaldo del motor y el hueco sigue: medido en producción, un
   * `falta oferta.tituloObjeciones` tumbaba el hueco entero por un rótulo.
   */
  const titulo = (campo: string, valor: unknown, tope: number, respaldo: string): string => {
    const medido = medir(campo, valor, 2, tope);
    return "valor" in medido ? medido.valor : respaldo;
  };

  const tituloIncluye = titulo(
    "oferta.tituloIncluye",
    crudo.tituloIncluye,
    TOPE_TITULO_OFERTA,
    TITULOS_OFERTA.tituloIncluye,
  );
  const tituloObjeciones = titulo(
    "oferta.tituloObjeciones",
    crudo.tituloObjeciones,
    TOPE_TITULO_OFERTA,
    TITULOS_OFERTA.tituloObjeciones,
  );
  const rotuloPrecio = titulo("oferta.rotuloPrecio", crudo.rotuloPrecio, TOPE_ROTULO, TITULOS_OFERTA.rotuloPrecio);

  let cifra = revisar("oferta.cifra", crudo.cifra, OFERTA_RANGOS.cifra.min, OFERTA_RANGOS.cifra.max);
  if (cifra !== null) {
    if (monedasDe(cifra).length === 0) {
      falta("oferta.cifra", `«${cifra}» no lleva su moneda: escribe la cifra con la suya, «2.400.000 COP»`);
      cifra = null;
    } else {
      const moneda = unaSolaMoneda(cifra);
      if ("motivo" in moneda) {
        falta("oferta.cifra", moneda.motivo);
        cifra = null;
      } else {
        cifra = moneda.cifra;
      }
    }
  }
  const condicion = revisar(
    "oferta.condicion",
    crudo.condicion,
    OFERTA_RANGOS.condicion.min,
    OFERTA_RANGOS.condicion.max,
  );

  const incluyeCruda = crudo.incluye;
  const incluye: string[] = [];
  const rango = OFERTA_RANGOS.incluye;
  const toleraIncluye = OFERTA_TOLERANCIA.incluye;
  if (
    !Array.isArray(incluyeCruda) ||
    incluyeCruda.length < toleraIncluye.aceptaMin ||
    incluyeCruda.length > toleraIncluye.aceptaMax
  ) {
    const cuantas = Array.isArray(incluyeCruda) ? incluyeCruda.length : "ninguna";
    falta("oferta.incluye", `«incluye» trae ${cuantas} frases: hacen falta entre ${rango.min} y ${rango.max}`);
  } else {
    for (const [indice, frase] of incluyeCruda.entries()) {
      const limpia = revisar(`oferta.incluye.${indice}`, frase, rango.fraseMin, rango.fraseMax);
      if (limpia !== null) incluye.push(limpia);
    }
    // De más no tumba la página: se queda con las frases que caben en el tope.
    if (incluye.length > rango.max) incluye.length = rango.max;
  }

  const objecionesCrudas = crudo.objeciones;
  const objeciones: Objecion[] = [];
  const rangoObjeciones = OFERTA_RANGOS.objeciones;
  const toleraObjeciones = OFERTA_TOLERANCIA.objeciones;
  if (
    !Array.isArray(objecionesCrudas) ||
    objecionesCrudas.length < toleraObjeciones.aceptaMin ||
    objecionesCrudas.length > toleraObjeciones.aceptaMax
  ) {
    const cuantas = Array.isArray(objecionesCrudas) ? objecionesCrudas.length : "ninguna";
    falta(
      "oferta.objeciones",
      `«objeciones» trae ${cuantas} parejas: hacen falta entre ${rangoObjeciones.min} y ${rangoObjeciones.max}`,
    );
  } else {
    for (const [indice, par] of objecionesCrudas.entries()) {
      if (!esObjeto(par)) {
        falta(`oferta.objeciones.${indice}`, "cada objeción es un par con pregunta y respuesta");
        continue;
      }
      const pregunta = revisar(
        `oferta.objeciones.${indice}.pregunta`,
        par.pregunta,
        rangoObjeciones.preguntaMin,
        rangoObjeciones.preguntaMax,
      );
      if (pregunta !== null && !pregunta.endsWith("?")) {
        falta(`oferta.objeciones.${indice}.pregunta`, `«${pregunta}» tiene que terminar en «?»`);
      }
      const respuesta = revisar(
        `oferta.objeciones.${indice}.respuesta`,
        par.respuesta,
        rangoObjeciones.respuestaMin,
        rangoObjeciones.respuestaMax,
      );
      if (pregunta !== null && respuesta !== null) objeciones.push({ pregunta, respuesta });
    }
    // De más no tumba la página: se queda con las parejas que caben en el tope.
    if (objeciones.length > rangoObjeciones.max) objeciones.length = rangoObjeciones.max;
  }

  // Ninguna frase repetida: decir dos veces lo mismo con otro espacio o sin tildes
  // sigue siendo la misma frase, y en una lista de entregables se nota.
  const vistos = new Map<string, string>();
  const registrar = (campo: string, valor: string): void => {
    const clave = normalizar(valor);
    if (clave === "") return;
    const antes = vistos.get(clave);
    if (antes !== undefined) {
      falta(campo, `repite la frase de «${antes}»`);
      return;
    }
    vistos.set(clave, campo);
  };
  for (const [indice, frase] of incluye.entries()) registrar(`oferta.incluye.${indice}`, frase);
  for (const [indice, par] of objeciones.entries()) {
    registrar(`oferta.objeciones.${indice}.pregunta`, par.pregunta);
    registrar(`oferta.objeciones.${indice}.respuesta`, par.respuesta);
  }

  if (problemas.length > 0) {
    for (const problema of problemas) malo(16, problema.campo, problema.motivo);
    return null;
  }
  // Los tres títulos nunca llegan aquí en null: sin ellos el bloque usa el del
  // respaldo del motor, porque un rótulo no puede tumbar lo que se vende.
  if (cifra === null || condicion === null) {
    return null;
  }
  return { tituloIncluye, incluye, rotuloPrecio, cifra, condicion, tituloObjeciones, objeciones };
}

/** Los tres colores que impone una dirección, en el formato del contrato. */
export function paletaDe(direccion: DireccionId): Paleta {
  const elegida = DIRECCIONES[direccion];
  return { papel: elegida.papel, tinta: elegida.tinta, acento: elegida.acento };
}
