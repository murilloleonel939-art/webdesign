// Plan de la página: la anatomía del documento, decidida por el oficio del negocio.
// Una sección sin datos reales no se pinta: se omite y se convierte en sugerencia.
import { cartaPorSector, totalPlatos } from "./carta.ts";
import { redactarCopy } from "./copy.ts";
import { normalizarDatos } from "./datos.ts";
import { direccionPara } from "./direcciones.ts";
import { candidatasPorUso, elegirFotos } from "./fotos.ts";
import { ciudadDe, detectarSector, oficioDe } from "./sectores.ts";
import type {
  Carta,
  EntradaNegocio,
  Plan,
  Seccion,
  SeccionId,
  SeccionOmitida,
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
  const oficio = oficioDe(sector);
  const ciudad = ciudadDe(frase);
  const direccion = direccionPara(sector);
  const datos = normalizarDatos(entrada, oficio, ciudad);
  const carta: Carta = entrada.carta ?? cartaPorSector(sector);
  const copy = redactarCopy(sector, datos);
  const fotos = elegirFotos(sector, direccion);
  const candidatas = candidatasPorUso(sector);

  const { secciones, omitidas } = componerSecciones({
    carta: totalPlatos(carta) > 0,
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
