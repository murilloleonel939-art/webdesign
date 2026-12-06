// Plan de la página: la anatomía del documento, decidida por el oficio del negocio.
// Una sección sin datos reales no se pinta: se omite y se convierte en sugerencia.
import { cartaPorSector, totalPlatos } from "./carta.ts";
import { redactarCopy, redactarCopyOferta, titularPorAngulo } from "./copy.ts";
import { normalizarDatos } from "./datos.ts";
import { DIRECCIONES, direccionPara } from "./direcciones.ts";
import { candidatasPorUso, elegirFotos } from "./fotos.ts";
import { ciudadDe, detectarArquetipo, detectarSector, oficioDeFrase } from "./sectores.ts";
import type {
  Arquetipo,
  Asignacion,
  Carta,
  Candidatas,
  ColumnasCarta,
  CopyNegocio,
  EntradaNegocio,
  Foto,
  GestoPortada,
  OfertaPlan,
  OrigenPlan,
  Plan,
  Seccion,
  SeccionId,
  SeccionOmitida,
  SectorId,
  TransporteDirector,
} from "./tipos.ts";
import type { ResultadoDirector } from "./director.ts";

/**
 * Orden fijo de la anatomía local (docs/ATELIER.md). No se reordena por dirección.
 * Es la de un negocio con puerta: barra, local y horario. La oferta tiene la suya.
 */
export const ORDEN_ANATOMIA: SeccionId[] = [
  "cabecera",
  "portada",
  "barra",
  "local",
  "horario",
  "frase",
  "cierre",
];

/**
 * La anatomía de lo que se vende sin local: promesa y llamada a la acción, qué
 * incluye, prueba, precio, objeciones y cierre. Nada de barra, local ni horario,
 * porque no hay nada que visitar ni nada que servir.
 */
export const ORDEN_OFERTA: SeccionId[] = [
  "cabecera",
  "portada",
  "incluye",
  "prueba",
  "precio",
  "objeciones",
  "cierre",
];

/** La anatomía que corresponde a cada arquetipo. El local no cambia. */
export function anatomiaDe(arquetipo: Arquetipo): SeccionId[] {
  return arquetipo === "oferta" ? ORDEN_OFERTA : ORDEN_ANATOMIA;
}

/**
 * Todas las secciones que existen en algún arquetipo. La usa lo que valida una
 * salida del Director sin saber todavía de qué arquetipo habla.
 */
export const TODAS_LAS_SECCIONES: SeccionId[] = [
  ...ORDEN_ANATOMIA,
  ...ORDEN_OFERTA.filter((id) => !ORDEN_ANATOMIA.includes(id)),
];

const TITULOS: Record<SeccionId, string> = {
  cabecera: "Cabecera",
  portada: "Portada",
  barra: "La barra",
  local: "El local",
  horario: "Horario y sitio",
  frase: "Lo que dice la gente",
  cierre: "Cierre",
  incluye: "Qué incluye",
  prueba: "Resultados",
  precio: "Precio",
  objeciones: "Lo que se pregunta antes",
};

const VARIANTES: Record<SeccionId, Seccion["variante"]> = {
  cabecera: "papel",
  portada: "papel",
  barra: "papel",
  local: "papel",
  horario: "tinta",
  frase: "papel",
  cierre: "tinta",
  incluye: "papel",
  prueba: "papel",
  precio: "tinta",
  objeciones: "papel",
};

/** Columnas de la barra al salir del estudio: dos, como el documento. */
const RETICULA_BASE = 2;

/** De seis platos en adelante la carta cabe en tres columnas sin dejar huérfanas. */
const PLATOS_PARA_TRES_COLUMNAS = 6;

/**
 * La defensa que escribe el motor cuando no hay Director: una línea de argumento
 * por oficio, sin adjetivos de folleto (regla 12) y con algo que se pueda comprobar.
 */
const DEFENSAS: Record<SectorId, string> = {
  cafeteria: "El tueste es de la Sierra y el molino se ve desde la barra: nadie muele por ti.",
  restaurante: "La carta cambia con el mercado de la mañana; lo que no hay, no se promete.",
  panaderia: "Masa madre fermentada en frío y horneada por tandas: el pan se acaba, no se guarda.",
  artesania: "Cada pieza sale de un taller y de unas manos; no hay dos iguales ni catálogo.",
  taller: "Diagnóstico, presupuesto por escrito y factura con el repuesto que se puso.",
  obra: "Cronograma escrito antes de mover un ladrillo y aviso el mismo día que algo se atrasa.",
  "servicio-tecnico": "Cada equipo entra con número de orden y sale probado delante del cliente.",
  belleza: "Se pregunta qué se hizo antes con el pelo y se propone sabiendo lo que aguanta.",
  clinica: "Historia, diagnóstico y tratamiento explicados sin prisa y con el precio a la vista.",
  bienestar: "Grupos pequeños y horarios reales: la sala no se llena de gente que no cabe.",
  despacho: "Honorarios y alcance por escrito antes de radicar; el caso tiene un responsable con nombre.",
  contaduria: "Cierre mensual con soportes revisados y la cifra del impuesto explicada antes del vencimiento.",
  inmobiliaria: "Linderos y certificado revisados antes de la visita; lo que no sirve se dice en la primera llamada.",
  educacion: "Programa, trabajos y evaluación entregados por escrito al empezar cada periodo.",
  veterinaria: "Diagnóstico explicado al dueño y presupuesto antes de tocar al animal.",
  hoteleria: "Reserva por escrito con entrada, salida y lo que incluye: nada aparece al llegar.",
  tecnologia: "Entregas cada dos semanas probadas con datos del cliente, y el código en su cuenta.",
  "salud-mental": "Primera sesión para acordar si este es el sitio, y el tiempo que el trabajo necesita.",
  "negocio-local": "Lo que se vende está en la estantería y el horario es el que dice la puerta.",
};

/** La defensa de una oferta: no hay puerta que enseñar, así que se explica el trato. */
const DEFENSA_OFERTA =
  "Lo que se vende, lo que entra en el precio y lo que pasa después: escrito antes de cobrar.";

/**
 * El bloque propio de la oferta cuando no lo escribió el modelo. Sale de lo que
 * ya redacta `redactarCopyOferta` —los mismos textos que el lienzo pinta hoy— para
 * que la página no pierda nada y el hueco quede con la forma del contrato.
 *
 * La cifra no se inventa: el motor no conoce el precio de lo que se vende, así
 * que dice «A consultar» en vez de poner un número que nadie ha dado.
 */
function ofertaDeRespaldo(copy: CopyNegocio): OfertaPlan {
  return {
    tituloIncluye: copy.localTitulo,
    incluye: copy.localParrafos,
    rotuloPrecio: copy.cartaTitulo,
    cifra: "A consultar",
    condicion: copy.cartaNota,
    tituloObjeciones: copy.horarioTitulo,
    objeciones: [
      { pregunta: "¿Qué entra en el precio y qué no?", respuesta: copy.cartaNota },
      { pregunta: "¿Hay que decidir algo antes de empezar?", respuesta: copy.horarioNota },
    ],
  };
}

export type Disponibilidad = {
  carta: boolean;
  horario: boolean;
  frase: boolean;
  /** Solo lo mira el arquetipo `oferta`: sin resultados ni casos, no hay prueba. */
  prueba?: boolean;
};

/** Qué se pinta y qué se omite, con el motivo escrito para poder enseñarlo. */
export function componerSecciones(
  disponibles: Disponibilidad,
  arquetipo: Arquetipo = "local",
): {
  secciones: Seccion[];
  omitidas: SeccionOmitida[];
} {
  const secciones: Seccion[] = [];
  const omitidas: SeccionOmitida[] = [];

  if (arquetipo === "oferta") {
    for (const id of ORDEN_OFERTA) {
      // Vender sin resultados que enseñar es pedir confianza sin motivo.
      if (id === "prueba" && disponibles.prueba !== true) {
        omitidas.push({ id, motivo: "no hay resultados ni casos que enseñar" });
        continue;
      }
      secciones.push({ id, titulo: TITULOS[id], variante: VARIANTES[id] });
    }
    return { secciones, omitidas };
  }

  for (const id of ORDEN_ANATOMIA) {
    if (id === "barra" && !disponibles.carta) {
      omitidas.push({ id, motivo: "no hay carta publicada todavía" });
      continue;
    }
    if (id === "horario" && !disponibles.horario) {
      omitidas.push({ id, motivo: "el cliente no dio horario ni dirección" });
      continue;
    }
    if (id === "frase" && !disponibles.frase) {
      omitidas.push({ id, motivo: "no hay una frase de cliente real" });
      continue;
    }
    secciones.push({ id, titulo: TITULOS[id], variante: VARIANTES[id] });
  }

  return { secciones, omitidas };
}

/**
 * Con transporte, el plan lo piensa el Director (asíncrono). Sin él, se comporta
 * exactamente como siempre: determinista, sin red y sin esperas.
 */
export type CrearPlanOpciones = { transporte?: TransporteDirector };

/**
 * El plan de una oferta: lo que se compra sin ir a ningún sitio. Se parece a una
 * landing y no a una página de negocio, y por eso no se le pide lo que no tiene:
 * ni banco de fotos del sector —vender software no se ilustra con una barbería—,
 * ni carta, ni horario, ni una portada con foto que no existe.
 *
 * El gesto y las fotos los decide el motor en este arquetipo, no el modelo: un
 * modelo al que se le pide una portada elige foto, y aquí no hay foto que valga.
 */
function planDeOferta(entrada: EntradaNegocio): Plan {
  const frase = entrada.frase.trim();
  const sector = detectarSector(frase);
  const oficio = oficioDeFrase(frase);
  const ciudad = ciudadDe(frase);
  const datos = normalizarDatos(entrada, oficio, ciudad);
  const copy = redactarCopyOferta(datos);
  const carta: Carta = { familias: [] };
  const fotos: Foto[] = [];
  const candidatas: Candidatas = { portada: [], local: [], detalle: [] };
  const hayPrueba = datos.testimonio !== null;

  const { secciones, omitidas } = componerSecciones(
    { carta: false, horario: false, frase: hayPrueba, prueba: hayPrueba },
    "oferta",
  );

  // La navegación solo enlaza secciones que existen, como en el arquetipo local.
  const anclas = new Set(secciones.map((seccion) => anclaDe(seccion.id)));
  const navegacion = copy.navegacion.filter((enlace) => anclas.has(enlace.ancla));

  return {
    id: datos.slug,
    frase,
    idioma: "es",
    arquetipo: "oferta",
    sector,
    oficio,
    direccion: direccionPara(sector),
    datos,
    carta,
    copy: { ...copy, navegacion },
    fotos,
    candidatas,
    secciones,
    omitidas,
    gesto: "tipografica",
    defensa: DEFENSA_OFERTA,
    columnas: RETICULA_BASE,
    reticulaCarta: RETICULA_BASE,
    origen: "motor",
    oferta: ofertaDeRespaldo(copy),
  };
}

/** De la frase del cliente al plan completo. Función pura y determinista. */
function planDelMotor(entrada: EntradaNegocio): Plan {
  if (detectarArquetipo(entrada.frase) === "oferta") return planDeOferta(entrada);

  const frase = entrada.frase.trim();
  const sector = detectarSector(frase);
  const oficio = oficioDeFrase(frase);
  const ciudad = ciudadDe(frase);
  const direccion = direccionPara(sector);
  const datos = normalizarDatos(entrada, oficio, ciudad);
  const carta: Carta = entrada.carta ?? cartaPorSector(sector);
  const copy = redactarCopy(sector, datos);
  const fotos = elegirFotos(sector, direccion);
  const candidatas = candidatasPorUso(sector);
  const platos = totalPlatos(carta);
  const columnas: ColumnasCarta = platos >= PLATOS_PARA_TRES_COLUMNAS ? 3 : 2;
  const gesto: GestoPortada = fotos.some((foto) => foto.uso === "portada")
    ? "foto-completa"
    : "tipografica";

  const { secciones, omitidas } = componerSecciones({
    carta: platos > 0,
    horario: datos.horario.length > 0 || datos.direccion !== "",
    frase: datos.testimonio !== null,
  });

  // La navegación solo enlaza secciones que existen.
  const anclas = new Set(secciones.map((seccion) => anclaDe(seccion.id)));
  const navegacion = copy.navegacion.filter((enlace) => anclas.has(enlace.ancla));
  const copyFinal = { ...copy, navegacion };

  return {
    id: datos.slug,
    frase,
    idioma: "es",
    arquetipo: "local",
    sector,
    oficio,
    direccion,
    datos,
    carta,
    copy: copyFinal,
    fotos,
    candidatas,
    secciones,
    omitidas,
    gesto,
    defensa: DEFENSAS[sector],
    columnas,
    reticulaCarta: RETICULA_BASE,
    origen: "motor",
  };
}

/**
 * La llamada al Director vive en `director.ts`, que importa este módulo: se carga
 * en el momento de usarla para no cerrar un ciclo de módulos.
 */
async function planDelDirector(
  entrada: EntradaNegocio,
  transporte: TransporteDirector,
): Promise<ResultadoDirector> {
  const { crearDirector } = await import("./director.ts");
  return crearDirector(transporte).pensar(entrada);
}

/**
 * El plan ya validado, traducido al inglés. Se pide al final a propósito: es una
 * traducción del español terminado, no una segunda redacción en paralelo.
 * `traduccion.ts` importa `director.ts`, que importa este módulo: se carga en el
 * momento de usarla para no cerrar un ciclo de módulos.
 */
async function conTraduccion(plan: Plan, transporte: TransporteDirector | undefined): Promise<Plan> {
  if (transporte === undefined) return plan;
  const { traducirPlan } = await import("./traduccion.ts");
  return traducirPlan(plan, transporte);
}

/**
 * Las tres propuestas curadas: cada una es una dirección de arte distinta con
 * un gesto distinto, para que el cliente elija entre tres páginas de verdad y
 * no entre tres variaciones del mismo color.
 *
 * Y cada una con su ángulo editorial: las tres llamadas salen a la vez y no se
 * ven entre sí, así que lo único que las separa es la orden. Sin ángulo, tres
 * huecos paralelos escriben el mismo dato —«dieciocho horas en frío»— y el
 * cliente elige entre tres copias.
 */
export const ASIGNACIONES: Asignacion[] = [
  {
    direccion: "tostado",
    gesto: "tipografica",
    etiqueta: "Tostado, solo tipos",
    angulo: "el oficio y el origen",
    anguloOferta: "el precio cerrado y lo que entra en él",
    // Escribe del oficio: la ciudad y la hora las dicen los otros dos huecos.
    prohibe: { ciudad: true, horario: true },
  },
  {
    direccion: "acero",
    gesto: "partida",
    etiqueta: "Acero, portada partida",
    angulo: "el lugar y la gente",
    anguloOferta: "el plazo y lo que no se cobra después",
    // Escribe del lugar: el oficio lo dicen los otros dos huecos.
    prohibe: { oficio: true },
  },
  {
    direccion: "sala",
    gesto: "foto-completa",
    etiqueta: "Sala, foto a sangre",
    angulo: "el ritual y la hora",
    anguloOferta: "la prueba y el miedo a que quede mal",
    // Escribe del ritual y la hora: ni el oficio ni la ciudad.
    prohibe: { oficio: true, ciudad: true },
  },
];

/**
 * El ángulo que se le manda al hueco según lo que sea la página. Los tres ángulos
 * de `ASIGNACIONES` están escritos para un negocio con puerta —oficio, lugar,
 * ritual— y en una oferta producían «como el pan de la esquina» y «espacio de
 * trabajo»: material de otro negocio. En una oferta el hueco habla del precio, del
 * plazo o de la prueba, que es lo que se pregunta quien va a pagar.
 */
export function anguloDeHueco(asignacion: Asignacion, arquetipo: Arquetipo): string {
  if (arquetipo === "oferta" && asignacion.anguloOferta !== undefined) return asignacion.anguloOferta;
  return asignacion.angulo;
}

/**
 * El gesto que se puede pintar de verdad. `foto-completa` sin foto de portada
 * deja el hueco vacío en la portada, así que baja a `partida`; un oficio sin
 * banco entero baja a `tipografica`. La asignación manda, pero no inventa fotos.
 */
function gestoPosible(plan: Plan, gesto: GestoPortada): GestoPortada {
  if (gesto !== "foto-completa") return gesto;
  if (plan.fotos.some((foto) => foto.uso === "portada" && foto.src !== "")) return gesto;
  return plan.fotos.length > 0 ? "partida" : "tipografica";
}

/**
 * El hueco de una propuesta: la dirección y el gesto los pone la asignación, no
 * el modelo. Se aplica sobre el plan ya construido —del Director o del motor—
 * porque es una restricción del encargo, no una decisión de la página.
 *
 * Con el gesto `tipografica` la portada no pinta foto: se quita del plan aunque
 * el modelo (o el motor) la hubiera elegido, porque la decisión es del hueco.
 * Y si el plan es el del motor, el titular cambia con el ángulo: sin Director,
 * las tres propuestas decían lo mismo con otra paleta.
 */
export function imponerAsignacion(plan: Plan, asignacion: Asignacion): Plan {
  // En una oferta el gesto no se negocia: sin banco de fotos solo hay tipos, y
  // cambiarlo pediría una imagen que no existe. El titular tampoco se reescribe
  // por ángulo: la promesa de una oferta no es «<oficio> en <ciudad>».
  if (plan.arquetipo === "oferta") {
    return {
      ...plan,
      direccion: { ...DIRECCIONES[asignacion.direccion] },
      gesto: "tipografica",
      fotos: [],
    };
  }

  const gesto = gestoPosible(plan, asignacion.gesto);
  const impuesto: Plan = {
    ...plan,
    direccion: { ...DIRECCIONES[asignacion.direccion] },
    gesto,
    fotos: gesto === "tipografica" ? plan.fotos.filter((foto) => foto.uso !== "portada") : plan.fotos,
    copy:
      plan.origen === "motor"
        ? {
            ...plan.copy,
            titular: titularPorAngulo(asignacion.angulo, plan.oficio, plan.datos, plan.copy.titular),
          }
        : plan.copy,
  };
  // Si el titular cambió con el ángulo, el inglés que hubiera era del titular
  // anterior. Un inglés que ya no dice lo mismo que el español se descarta.
  if (impuesto.copy === plan.copy) return impuesto;
  const { en: _desactualizado, ...sinIngles } = impuesto;
  return sinIngles;
}

/** Una propuesta de la tanda: el plan, el hueco que le tocó y de dónde salió. */
export type Propuesta = { plan: Plan; asignacion: Asignacion; origen: OrigenPlan };

/**
 * Las tres piezas que son decisión del negocio y no del hueco: cuánto cuesta,
 * con qué rótulo se anuncia y qué entra en esa cifra. Si cada hueco escribiera
 * las suyas, el mismo encargo saldría a tres precios distintos y con tres
 * condiciones que se contradicen entre sí.
 */
type Precio = Pick<OfertaPlan, "rotuloPrecio" | "cifra" | "condicion">;

/**
 * El precio que manda en una oferta: el del primer hueco que lo escribió el
 * Director y lo trajo entero. `null` cuando ninguno lo trajo, y entonces manda
 * el respaldo del motor, que dice «A consultar» en vez de inventar una cifra.
 *
 * Un hueco al que el modelo no le escribió el bloque se queda con el respaldo
 * del motor dentro de su plan, y ese plan también viene del Director: por eso un
 * precio idéntico al del respaldo no cuenta como precio del Director.
 */
function precioDeLaTanda(tanda: readonly Propuesta[], respaldo: OfertaPlan | undefined): Precio | null {
  const deRespaldo: Precio | null =
    respaldo === undefined
      ? null
      : { rotuloPrecio: respaldo.rotuloPrecio, cifra: respaldo.cifra, condicion: respaldo.condicion };
  const esDeRespaldo = (precio: Precio): boolean =>
    deRespaldo !== null &&
    precio.rotuloPrecio === deRespaldo.rotuloPrecio &&
    precio.cifra === deRespaldo.cifra &&
    precio.condicion === deRespaldo.condicion;

  for (const propuesta of tanda) {
    if (propuesta.origen !== "director") continue;
    const bloque = propuesta.plan.oferta;
    if (bloque === undefined) continue;
    const precio = { rotuloPrecio: bloque.rotuloPrecio, cifra: bloque.cifra, condicion: bloque.condicion };
    const completa = [precio.rotuloPrecio, precio.cifra, precio.condicion].every((texto) => texto.trim() !== "");
    if (completa && !esDeRespaldo(precio)) return precio;
  }
  return null;
}

/**
 * El precio puesto en las tres propuestas de una oferta. Lo demás del bloque
 * —qué incluye, el título de esa lista, el de las objeciones y las objeciones
 * mismas— se deja como lo escribió cada hueco: ahí sí conviene que difieran.
 */
function conPrecio(propuesta: Propuesta, precio: Precio): Propuesta {
  const bloque = propuesta.plan.oferta;
  if (bloque === undefined) return propuesta;
  return { ...propuesta, plan: { ...propuesta.plan, oferta: { ...bloque, ...precio } } };
}

/**
 * Tres propuestas a la vez. Las llamadas salen en paralelo con `Promise.all` y
 * se devuelven en el orden de las asignaciones, no en el que contesten: el
 * cliente ve siempre el mismo hueco en el mismo sitio. Un hueco que falla cae
 * al plan del motor con su dirección puesta y no tumba a los otros dos.
 */
export async function crearPropuestas(
  entrada: EntradaNegocio,
  transporte: TransporteDirector | undefined,
  asignaciones: Asignacion[] = ASIGNACIONES,
): Promise<Propuesta[]> {
  const base = planDelMotor(entrada);
  const respaldo = (asignacion: Asignacion): Propuesta => ({
    plan: imponerAsignacion(base, asignacion),
    asignacion,
    origen: "motor",
  });

  if (transporte === undefined) return asignaciones.map(respaldo);

  // Mismo motivo que en `planDelDirector`: `director.ts` importa este módulo.
  const { crearDirector } = await import("./director.ts");
  const director = crearDirector(transporte);

  const tanda = await Promise.all(
    asignaciones.map(async (asignacion) => {
      // Dos intentos por hueco antes de rendirse, nunca uno. `pensar` ya repite
      // con los incumplimientos del primer intento; este bucle cubre el otro
      // camino: la llamada que ni siquiera llega a hacerse porque el transporte
      // revienta al invocarlo. Sin él, ese hueco caía al motor con un intento.
      for (let intento = 0; intento < 2; intento += 1) {
        try {
          const resultado = await director.pensar(entrada, asignacion);
          return { plan: resultado.plan, asignacion, origen: resultado.origen };
        } catch {
          // Se reintenta una vez; si vuelve a reventar, este hueco cae al motor
          // y no se lleva por delante a los otros dos.
        }
      }
      return respaldo(asignacion);
    }),
  );

  // Solo la oferta lleva bloque `oferta`: el arquetipo local no se toca.
  const precio = base.arquetipo === "oferta" ? precioDeLaTanda(tanda, base.oferta) : null;
  const curada = precio === null ? tanda : tanda.map((propuesta) => conPrecio(propuesta, precio));

  // El inglés va al final y sobre la propuesta ya cerrada: precio unificado,
  // hueco impuesto y copy definitivo. Traducir antes dejaría `en` hablando de un
  // titular o de una cifra que la tanda acaba de cambiar.
  return Promise.all(
    curada.map(async (propuesta) => ({
      ...propuesta,
      plan: await conTraduccion(propuesta.plan, transporte),
    })),
  );
}

/**
 * La propuesta que se enseña —y se publica— al abrir: la primera que escribió el
 * Director. Si ninguna lo hizo (sin gateway, o los tres huecos cayeron), la
 * primera. El índice 0 a ciegas enseñaba la plantilla del motor como si fuera la
 * propuesta buena.
 */
export function indiceActivo(tanda: readonly { origen: OrigenPlan }[]): number {
  const indice = tanda.findIndex((propuesta) => propuesta.origen === "director");
  return indice >= 0 ? indice : 0;
}

export function crearPlan(entrada: EntradaNegocio): Plan;
export function crearPlan(
  entrada: EntradaNegocio,
  opciones: { transporte: TransporteDirector },
): Promise<Plan>;
export function crearPlan(
  entrada: EntradaNegocio,
  opciones?: CrearPlanOpciones,
): Plan | Promise<Plan> {
  const plan = planDelMotor(entrada);
  const transporte = opciones?.transporte;
  if (transporte === undefined) return plan;
  // Con transporte, la página sale en español y, si la traducción se da por
  // buena, también en inglés. Sin transporte no hay a quién preguntar y el plan
  // se devuelve al instante, como siempre.
  return planDelDirector(entrada, transporte).then((resultado) =>
    conTraduccion(resultado.plan, transporte),
  );
}

export function seccionPresente(plan: Plan, id: SeccionId): boolean {
  return plan.secciones.some((seccion) => seccion.id === id);
}

/** Ancla pública de cada sección: la carta vive en `#carta`, no en `#barra`. */
export function anclaDe(id: SeccionId): string {
  return id === "barra" ? "#carta" : `#${id}`;
}
