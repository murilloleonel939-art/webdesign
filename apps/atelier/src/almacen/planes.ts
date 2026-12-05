// Los planes publicados viven en disco: un JSON por plan dentro de `ATELIER_DATA`.
// Antes eran un `Map` en memoria y un reinicio borraba la página de todos los
// clientes. La interfaz es la misma que la del mapa: guardar, leer, existe, purgar.
//
// Dos reglas que no se negocian, porque el id acaba en una ruta:
//   1. El id se valida SIEMPRE contra `ID_PLAN` antes de tocar el disco. Uno que
//      no cumpla no escribe, no lee y no borra: el servidor responde 404.
//   2. La escritura es atómica (temporal + rename en el mismo directorio), así
//      que un corte a mitad deja el plan anterior intacto y nunca un JSON a medias.
//
// Y dos reglas que vienen del despliegue real:
//   3. Solo se leen ficheros regulares. Un enlace simbólico plantado dentro de
//      `ATELIER_DATA` apuntando fuera se servía por HTTP; ahora se rechaza.
//   4. Abrir el almacén no puede tumbar el proceso: con un volumen que no admite
//      escritura el servidor arranca en modo lectura y publicar responde 503, en
//      vez de morir en `mkdirSync` y reiniciarse en bucle.
import { randomBytes } from "node:crypto";
import {
  constants,
  accessSync,
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Plan } from "../motor/index.ts";

/**
 * La única forma de un id de plan: minúsculas, dígitos y guiones, empezando por
 * letra o dígito, y 60 caracteres como mucho. Sin barras, sin puntos, sin `%`:
 * un id válido no puede salirse del directorio de datos.
 */
export const ID_PLAN = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** Directorio por defecto, relativo al proceso. `compose.yaml` lo monta en `/data`. */
export const DATOS_POR_DEFECTO = "./.datos";

export type Hoja = { plan: Plan; bytes: number };

export type Almacen = {
  /** Escribe el plan, pisando el anterior con el mismo id. Id inválido: no escribe. */
  guardar(id: string, plan: Plan): void;
  /** Devuelve el plan, o `null` si no está, si el id no vale o si el fichero está roto. */
  leer(id: string): Hoja | null;
  existe(id: string): boolean;
  /** Borra el fichero, si estaba. */
  purgar(id: string): void;
  /** Ids de la más antigua a la más reciente: así se elige la que se expulsa. */
  claves(): string[];
  tamano(): number;
  bytes(): number;
  /** Ficheros ilegibles que se ignoraron al leerlos: se cuentan, no se propagan. */
  ignorados(): number;
  /**
   * Si el directorio existe y admite escritura. En falso el almacén sirve lo que
   * haya y `guardar` lanza: el servidor lo traduce a 503, no a un 500.
   */
  readonly escribible: boolean;
  readonly directorio: string;
};

/** El nombre del fichero de un id, o `null` si el id no cumple el patrón. */
function nombreDe(id: string): string | null {
  return ID_PLAN.test(id) ? `${id}.json` : null;
}

const NOMBRE_EN_DISCO = /^([a-z0-9][a-z0-9-]{0,59})\.json$/;

/**
 * El temporal exacto que deja `guardar` si el proceso muere entre el `write` y
 * el `rename`: `.` + id + `.` + 12 hex + `.tmp`. Más estrecho que «acaba en
 * `.tmp`» a propósito: un fichero ajeno del directorio no se toca nunca.
 */
const NOMBRE_TEMPORAL = /^\.[a-z0-9][a-z0-9-]{0,59}\.[0-9a-f]{12}\.tmp$/;

/**
 * Borra los temporales huérfanos de un corte anterior. Tolerante: si leer o
 * borrar falla (directorio de solo lectura) se sigue, porque no poder limpiar
 * no puede impedir arrancar. Solo ficheros regulares: ni enlaces ni directorios.
 */
function barrerTemporales(base: string, entradas: string[]): void {
  for (const entrada of entradas) {
    if (!NOMBRE_TEMPORAL.test(entrada)) continue;
    const ruta = join(base, entrada);
    try {
      if (!lstatSync(ruta).isFile()) continue;
      unlinkSync(ruta);
    } catch {
      // no estaba o no se puede borrar: el almacén arranca igual
    }
  }
}

/**
 * Abre el almacén de un directorio (lo crea si no existe). El orden de antigüedad
 * se siembra del disco —por fecha de modificación—, así que tras un reinicio la
 * expulsión sigue siendo la de la más vieja, no la que diga el sistema de ficheros.
 */
export function crearAlmacen(directorio: string = process.env.ATELIER_DATA ?? DATOS_POR_DEFECTO): Almacen {
  const base = join(directorio);
  // 0700: el directorio lo abre su dueño y nadie más, igual que los ficheros (0600).
  // Si no se puede crear no se lanza: el proceso arranca, sirve lo que haya y
  // publicar dará 503. Con `restart: unless-stopped`, caerse aquí es un bucle.
  let escribible = true;
  try {
    mkdirSync(base, { recursive: true, mode: 0o700 });
  } catch {
    escribible = false;
  }
  if (escribible) {
    try {
      accessSync(base, constants.W_OK);
    } catch {
      escribible = false;
    }
  }

  const orden: string[] = [];
  const tamanos = new Map<string, number>();
  let ignorados = 0;

  // Siembra: nombres válidos, ordenados de más viejo a más nuevo por `mtime`.
  const sembrados: { id: string; mtime: number }[] = [];
  let entradas: string[] = [];
  try {
    entradas = readdirSync(base);
  } catch {
    entradas = []; // directorio ilegible o inexistente: no hay nada que sembrar
  }
  barrerTemporales(base, entradas);
  for (const entrada of entradas) {
    const id = NOMBRE_EN_DISCO.exec(entrada)?.[1];
    if (id === undefined) continue;
    let mtime: number;
    let bytes: number;
    try {
      const ficha = lstatSync(join(base, entrada));
      // `lstat` no sigue el enlace: un `x.json` que es un enlace no es un plan.
      if (!ficha.isFile()) continue;
      mtime = ficha.mtimeMs;
      bytes = ficha.size;
    } catch {
      continue; // el fichero se fue entre el listado y el `stat`: no es un error
    }
    tamanos.set(id, bytes);
    sembrados.push({ id, mtime });
  }
  sembrados.sort((uno, otro) => uno.mtime - otro.mtime);
  for (const sembrado of sembrados) orden.push(sembrado.id);

  function anotar(id: string, bytes: number): void {
    const posicion = orden.indexOf(id);
    if (posicion !== -1) orden.splice(posicion, 1);
    orden.push(id);
    tamanos.set(id, bytes);
  }

  function guardar(id: string, plan: Plan): void {
    const nombre = nombreDe(id);
    if (nombre === null) return; // id fuera del patrón: nunca se concatena a una ruta
    if (!escribible) throw new Error(`el almacén no es escribible: ${base}`);
    const cuerpo = JSON.stringify(plan);
    const temporal = join(base, `.${id}.${randomBytes(6).toString("hex")}.tmp`);
    try {
      writeFileSync(temporal, cuerpo, { encoding: "utf8", mode: 0o600 });
      renameSync(temporal, join(base, nombre));
    } catch (error) {
      // Un guardado fallido no deja el temporal huérfano en el volumen.
      try {
        unlinkSync(temporal);
      } catch {
        // el temporal ni llegó a crearse: no hay nada que limpiar
      }
      throw error;
    }
    anotar(id, Buffer.byteLength(cuerpo));
  }

  /**
   * Abre un fichero del directorio sin seguir enlaces: `lstat` dice qué es y
   * `O_NOFOLLOW` cierra la ventana entre esa comprobación y el `open`. Devuelve
   * `null` para un enlace, un directorio, un FIFO o algo que se fue.
   */
  function abrirRegular(ruta: string): number | null {
    try {
      if (!lstatSync(ruta).isFile()) return null;
    } catch {
      return null;
    }
    try {
      // `O_NONBLOCK`: si entre el `lstat` y el `open` el fichero pasa a ser un
      // FIFO, abrirlo sin esto bloquea el event loop hasta que alguien escriba.
      return openSync(
        ruta,
        constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
      );
    } catch {
      return null;
    }
  }

  function leer(id: string): Hoja | null {
    const nombre = nombreDe(id);
    if (nombre === null) return null;
    const descriptor = abrirRegular(join(base, nombre));
    if (descriptor === null) return null;
    let cuerpo: string;
    try {
      cuerpo = readFileSync(descriptor, "utf8");
    } catch {
      return null;
    } finally {
      closeSync(descriptor);
    }
    let plan: unknown;
    try {
      plan = JSON.parse(cuerpo);
    } catch {
      ignorados += 1; // un JSON corrupto se ignora y cuenta: no tumba el proceso
      return null;
    }
    if (typeof plan !== "object" || plan === null || Array.isArray(plan)) {
      ignorados += 1;
      return null;
    }
    const plano = plan as Plan;
    const bytes = Buffer.byteLength(cuerpo);
    // Un fichero que no estaba al abrir (lo escribió otra instancia) entra por el
    // final de la cola: es el más nuevo, y así también se puede expulsar.
    if (!tamanos.has(id)) anotar(id, bytes);
    else tamanos.set(id, bytes);
    return { plan: plano, bytes };
  }

  function existe(id: string): boolean {
    const nombre = nombreDe(id);
    if (nombre === null) return false;
    try {
      // `lstat`: un enlace plantado no ocupa el id de una publicación.
      return lstatSync(join(base, nombre)).isFile();
    } catch {
      return false;
    }
  }

  function purgar(id: string): void {
    const nombre = nombreDe(id);
    if (nombre === null) return;
    try {
      unlinkSync(join(base, nombre));
    } catch {
      // no estaba: purgar es idempotente
    }
    const posicion = orden.indexOf(id);
    if (posicion !== -1) orden.splice(posicion, 1);
    tamanos.delete(id);
  }

  return {
    guardar,
    leer,
    existe,
    purgar,
    claves: () => [...orden],
    tamano: () => orden.length,
    bytes: () => {
      let total = 0;
      for (const bytes of tamanos.values()) total += bytes;
      return total;
    },
    ignorados: () => ignorados,
    escribible,
    directorio: base,
  };
}
