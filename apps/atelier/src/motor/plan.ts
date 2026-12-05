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
  ColumnasCarta,
  EntradaNegocio,
  GestoPortada,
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
  const oficio = oficioDe(sector);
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
