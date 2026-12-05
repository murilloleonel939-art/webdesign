// Plan de la página: la anatomía del documento, decidida por el oficio del negocio.
// Una sección sin datos reales no se pinta: se omite y se convierte en sugerencia.
import { cartaPorSector, totalPlatos } from "./carta.ts";
import { redactarCopy, titularPorAngulo } from "./copy.ts";
import { normalizarDatos } from "./datos.ts";
import { DIRECCIONES, direccionPara } from "./direcciones.ts";
import { candidatasPorUso, elegirFotos } from "./fotos.ts";
import { ciudadDe, detectarSector, oficioDeFrase } from "./sectores.ts";
import type {
  Asignacion,
  Carta,
  ColumnasCarta,
  EntradaNegocio,
  GestoPortada,
  OrigenPlan,
  Plan,
  Seccion,
  SeccionId,
  SeccionOmitida,
  SectorId,
  TransporteDirector,
} from "./tipos.ts";
import type { ResultadoDirector } from "./director.ts";

/** Orden fijo de la anatomía (docs/ATELIER.md). No se reordena por dirección. */
export const ORDEN_ANATOMIA: SeccionId[] = [
  "cabecera",
  "portada",
  "barra",
  "local",
  "horario",
  "frase",
  "cierre",
];

const TITULOS: Record<SeccionId, string> = {
  cabecera: "Cabecera",
  portada: "Portada",
  barra: "La barra",
  local: "El local",
  horario: "Horario y sitio",
  frase: "Lo que dice la gente",
  cierre: "Cierre",
};

const VARIANTES: Record<SeccionId, Seccion["variante"]> = {
  cabecera: "papel",
  portada: "papel",
  barra: "papel",
  local: "papel",
  horario: "tinta",
  frase: "papel",
  cierre: "tinta",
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
  "negocio-local": "Lo que se vende está en la estantería y el horario es el que dice la puerta.",
};

export type Disponibilidad = {
  carta: boolean;
  horario: boolean;
  frase: boolean;
};

/** Qué se pinta y qué se omite, con el motivo escrito para poder enseñarlo. */
export function componerSecciones(disponibles: Disponibilidad): {
  secciones: Seccion[];
  omitidas: SeccionOmitida[];
} {
  const secciones: Seccion[] = [];
  const omitidas: SeccionOmitida[] = [];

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

/** De la frase del cliente al plan completo. Función pura y determinista. */
function planDelMotor(entrada: EntradaNegocio): Plan {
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
    // Escribe del oficio: la ciudad y la hora las dicen los otros dos huecos.
    prohibe: { ciudad: true, horario: true },
  },
  {
    direccion: "acero",
    gesto: "partida",
    etiqueta: "Acero, portada partida",
    angulo: "el lugar y la gente",
    // Escribe del lugar: el oficio lo dicen los otros dos huecos.
    prohibe: { oficio: true },
  },
  {
    direccion: "sala",
    gesto: "foto-completa",
    etiqueta: "Sala, foto a sangre",
    angulo: "el ritual y la hora",
    // Escribe del ritual y la hora: ni el oficio ni la ciudad.
    prohibe: { oficio: true, ciudad: true },
  },
];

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
  const gesto = gestoPosible(plan, asignacion.gesto);
  return {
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
}

/** Una propuesta de la tanda: el plan, el hueco que le tocó y de dónde salió. */
export type Propuesta = { plan: Plan; asignacion: Asignacion; origen: OrigenPlan };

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

  return Promise.all(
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
  return planDelDirector(entrada, transporte).then((resultado) => resultado.plan);
}

export function seccionPresente(plan: Plan, id: SeccionId): boolean {
  return plan.secciones.some((seccion) => seccion.id === id);
}

/** Ancla pública de cada sección: la carta vive en `#carta`, no en `#barra`. */
export function anclaDe(id: SeccionId): string {
  return id === "barra" ? "#carta" : `#${id}`;
}
