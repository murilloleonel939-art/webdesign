// Ediciones del cliente: un documento serializable (parches de texto, medios,
// secciones retiradas, retícula) del que se recalcula el plan. Nada se inventa:
// una clave que no está en la lista blanca se descarta sin ruido.
import { elegirFotos } from "./fotos.ts";
import { enlaceMapa, enlaceWhatsApp, mostrarTelefono, normalizarTelefono } from "./datos.ts";
import { limpiarNoPublicables, tieneNoPublicable } from "./publicable.ts";
import { TODAS_LAS_SECCIONES, anclaDe } from "./plan.ts";
import type { Ediciones, Foto, Medio, Plan, SeccionId, UsoFoto } from "./tipos.ts";

export type Almacen = {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
};

export const EDICIONES_VACIAS: Ediciones = {
  parches: {},
  medios: {},
  enlaces: [],
  retiradas: [],
  columnas: null,
  fotosCompletas: false,
};

/** Anclas a las que se puede enlazar la cabecera: las que existen de verdad. */
const ANCLAS = new Set(TODAS_LAS_SECCIONES.map((id) => anclaDe(id)));

/** Las secciones de los dos arquetipos: la oferta tiene las suyas y también se retiran. */
const SECCIONES: SeccionId[] = TODAS_LAS_SECCIONES;
const USOS: UsoFoto[] = ["portada", "local", "detalle"];

/** Un `alt` nunca pasa de 160 caracteres ni lleva controles: caben pocos y se leen mal. */
const MAXIMO_ALT = 160;

/** La retícula del contrato: dos columnas, o tres cuando la carta aguanta seis platos. */
const COLUMNAS_MINIMAS = 2;
const COLUMNAS_MAXIMAS = 3;

/**
 * La retícula guardada, dentro del contrato. Lo que llegue de uno o de cuatro se
 * recorta en vez de tirarse: la edición sigue viva y la página no rompe la retícula.
 */
function columnasLegales(valor: number): number {
  return Math.min(COLUMNAS_MAXIMAS, Math.max(COLUMNAS_MINIMAS, Math.round(valor)));
}

/**
 * El `alt` guardado, en limpio: sin los invisibles del criterio de `publicable.ts`
 * —la misma lista, no una copia ASCII—, sin sobras y recortado a 160.
 */
export function limpiarAlt(valor: unknown): string {
  if (typeof valor !== "string") return "";
  return limpiarNoPublicables(valor).trim().slice(0, MAXIMO_ALT);
}

const CAMPOS_COPY = [
  "titular",
  "entradilla",
  "llamadaPrimaria",
  "llamadaSecundaria",
  "cartaTitulo",
  "cartaNota",
  "localTitulo",
  "horarioTitulo",
  "horarioNota",
  "testimonioTitulo",
  "pie",
] as const;

/** Solo se edita lo que la página pinta. El slug, el mapa y el plan no se tocan a mano. */
const CLAVES: RegExp[] = [
  new RegExp(`^copy\\.(${CAMPOS_COPY.join("|")})$`),
  /^copy\.localParrafos\.\d{1,2}$/,
  /^copy\.cierre\.(titulo|texto|accion)$/,
  /^datos\.(nombre|direccion|ciudad|telefonoTexto)$/,
  /^datos\.horario\.\d{1,2}\.(dia|horas)$/,
  /^datos\.testimonio\.(texto|autor)$/,
  /^carta\.familias\.\d{1,2}\.platos\.\d{1,2}\.(nombre|descripcion|precio)$/,
  // El bloque de la oferta: sus cinco textos sueltos, las filas de «qué incluye»
  // y cada par de objeción. Sin ellos, lo que se vende no se puede retocar.
  /^oferta\.(tituloIncluye|rotuloPrecio|cifra|condicion|tituloObjeciones)$/,
  /^oferta\.incluye\.\d{1,2}$/,
  /^oferta\.objeciones\.\d{1,2}\.(pregunta|respuesta)$/,
];

/** Clave de texto que la página puede editar y guardar. */
export function clavePermitida(clave: string): boolean {
  if (clave.length > 80) return false;
  if (/__proto__|constructor|prototype/i.test(clave)) return false;
  return CLAVES.some((patron) => patron.test(clave));
}

/** `/fotos/x.jpg`, `data:image/…` o una URL http(s). Lo demás no entra en un `<img>`. */
export function urlMedioSegura(src: string): boolean {
  const limpio = src.trim();
  if (limpio === "") return false;
  if (limpio.includes("..") || /[\s<>"]/.test(limpio)) return false;
  if (limpio.startsWith("/fotos/")) return /^\/fotos\/[a-z0-9][a-z0-9.-]*$/i.test(limpio);
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(limpio)) return true;
  if (/^data:video\/(mp4|webm);base64,[a-z0-9+/=]+$/i.test(limpio)) return true;
  try {
    const url = new URL(limpio);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Valida un objeto `Foto` que llega del cliente (campo `fotos[]` del plan publicable).
 * Devuelve true solo si todos los campos tienen el tipo y los valores esperados.
 */
export function esFotoValida(foto: unknown): boolean {
  if (typeof foto !== "object" || foto === null || Array.isArray(foto)) return false;
  const f = foto as Record<string, unknown>;
  if (typeof f.clave !== "string" || typeof f.proporcion !== "string" || typeof f.uso !== "string") return false;
  if (typeof f.src !== "string") return false;
  if (f.src !== "" && !urlMedioSegura(f.src)) return false;
  if (f.poster !== undefined && f.poster !== "" && (typeof f.poster !== "string" || !urlMedioSegura(f.poster as string))) return false;
  if (typeof f.alt !== "string") return false;
  // El mismo criterio que el resto del texto publicado: un control de dirección en
  // un `alt` lo lee en voz alta el lector de pantalla al revés, y se publica.
  if (tieneNoPublicable(f.alt)) return false;
  if ([...f.alt].length > 160) return false;
  if (f.video !== undefined && typeof f.video !== "boolean") return false;
  return true;
}

/**
 * Valida el array `candidatas[uso]` del plan publicable: array de {src, alt}, ≤ 12 ítems.
 */
export function sonCandidatasValidas(candidatas: unknown): boolean {
  if (!Array.isArray(candidatas)) return false;
  if (candidatas.length > 12) return false;
  for (const c of candidatas) {
    if (typeof c !== "object" || c === null) return false;
    const item = c as Record<string, unknown>;
    if (typeof item.src !== "string" || typeof item.alt !== "string") return false;
    if (item.src !== "" && !urlMedioSegura(item.src)) return false;
  }
  return true;
}

/** Una URL de vídeo es la que termina en mp4 o webm. */
export function esVideo(src: string): boolean {
  const limpio = src.trim();
  const ruta = limpio.split(/[?#]/)[0] ?? "";
  return /\.(mp4|webm)$/i.test(ruta) || /^data:video\/(mp4|webm);/i.test(limpio);
}

/** Escalón de índices: `carta.familias.0.platos.2.precio`. */
function entero(parte: string | undefined, maximo: number): number | null {
  if (parte === undefined || !/^\d{1,2}$/.test(parte)) return null;
  const valor = Number(parte);
  return valor >= 0 && valor <= maximo ? valor : null;
}

/**
 * Escribe una clave permitida en una copia del plan. El plan original no se muta:
 * dos ediciones seguidas dan un plan nuevo cada vez.
 */
export function fijarTexto(plan: Plan, clave: string, valor: string): Plan {
  if (!clavePermitida(clave)) return plan;
  const copia = structuredClone(plan);
  const [raiz, segundo, tercero, cuarto, quinto] = clave.split(".");

  if (raiz === "copy" && segundo !== undefined) {
    if (segundo === "localParrafos") {
      const indice = entero(tercero, 9);
      if (indice !== null) copia.copy.localParrafos[indice] = valor;
      return copia;
    }
    if (segundo === "cierre" && tercero !== undefined) {
      if (tercero === "titulo" || tercero === "texto" || tercero === "accion") {
        copia.copy.cierre[tercero] = valor;
      }
      return copia;
    }
    const campo = CAMPOS_COPY.find((nombre) => nombre === segundo);
    if (campo !== undefined) copia.copy[campo] = valor;
    return copia;
  }

  if (raiz === "datos" && segundo !== undefined) {
    if (segundo === "nombre" || segundo === "ciudad") {
      copia.datos[segundo] = valor;
      return copia;
    }
    if (segundo === "direccion") {
      copia.datos.direccion = valor;
      copia.datos.mapa = enlaceMapa(valor, copia.datos.ciudad);
      return copia;
    }
    if (segundo === "telefonoTexto") {
      const telefono = normalizarTelefono(valor);
      copia.datos.telefono = telefono;
      copia.datos.telefonoTexto = mostrarTelefono(telefono);
      copia.datos.telefonoEnlace = telefono === "" ? "" : `tel:${telefono}`;
      copia.datos.whatsapp = enlaceWhatsApp(telefono);
      return copia;
    }
    if (segundo === "horario") {
      const indice = entero(tercero, 9);
      if (indice === null) return copia;
      while (copia.datos.horario.length <= indice) {
        copia.datos.horario.push({ dia: "", horas: "" });
      }
      const tramo = copia.datos.horario[indice];
      if (tramo !== undefined && (cuarto === "dia" || cuarto === "horas")) tramo[cuarto] = valor;
      return copia;
    }
    if (segundo === "testimonio" && copia.datos.testimonio !== null) {
      if (tercero === "texto" || tercero === "autor") copia.datos.testimonio[tercero] = valor;
    }
    return copia;
  }

  if (raiz === "carta" && segundo === "familias") {
    const familia = copia.carta.familias[entero(tercero, 99) ?? -1];
    if (familia === undefined || cuarto !== "platos") return copia;
    const plato = familia.platos[entero(quinto, 99) ?? -1];
    const campo = clave.split(".")[5];
    if (plato === undefined || campo === undefined) return copia;
    if (campo === "precio") {
      const digitos = valor.replace(/[^\d]/g, "");
      plato.precio = digitos === "" ? null : Number(digitos);
    } else if (campo === "nombre" || campo === "descripcion") {
      plato[campo] = valor;
    }
    return copia;
  }

  if (raiz === "oferta") {
    const bloque = copia.oferta;
    // Un plan sin bloque de oferta no estrena secciones al editarlo: la página
    // publicada sigue pintando lo que tenía.
    if (bloque === undefined || segundo === undefined) return copia;
    if (segundo === "incluye") {
      const indice = entero(tercero, 9);
      if (indice !== null && indice < bloque.incluye.length) bloque.incluye[indice] = valor;
      return copia;
    }
    if (segundo === "objeciones") {
      const par = bloque.objeciones[entero(tercero, 9) ?? -1];
      if (par === undefined) return copia;
      if (cuarto === "pregunta" || cuarto === "respuesta") par[cuarto] = valor;
      return copia;
    }
    // Los cinco textos sueltos del bloque, uno por caso: sin índice que crear.
    switch (segundo) {
      case "tituloIncluye":
        bloque.tituloIncluye = valor;
        break;
      case "rotuloPrecio":
        bloque.rotuloPrecio = valor;
        break;
      case "cifra":
        bloque.cifra = valor;
        break;
      case "condicion":
        bloque.condicion = valor;
        break;
      case "tituloObjeciones":
        bloque.tituloObjeciones = valor;
        break;
    }
    return copia;
  }

  return copia;
}

/**
 * La foto con el medio encima. El `alt` es el del medio —recortado a 160— y, si viene
 * vacío, «Foto de <nombre>»: nunca se hereda el de la foto anterior. Sin `poster` no se
 * escribe la clave.
 */
function fotoConMedio(base: Foto, medio: Medio, nombre: string): Foto {
  const video = medio.tipo === "video" && esVideo(medio.src);
  const alt = limpiarAlt(medio.alt);
  const foto: Foto = {
    clave: base.clave,
    alt: alt === "" ? `Foto de ${nombre}` : alt,
    src: medio.src,
    proporcion: base.proporcion,
    uso: base.uso,
    video,
  };
  if (video && medio.poster !== "") foto.poster = medio.poster;
  return foto;
}

function aplicarMedios(fotos: Foto[], medios: Record<string, Medio | null>, plan: Plan): Foto[] {
  let resultado = fotos;
  for (const uso of USOS) {
    if (!(uso in medios)) continue;
    const medio = medios[uso] ?? null;
    if (medio === null) {
      resultado = resultado.filter((foto) => foto.uso !== uso);
      continue;
    }
    if (!urlMedioSegura(medio.src)) continue;
    const existente = resultado.find((foto) => foto.uso === uso);
    if (existente !== undefined) {
      resultado = resultado.map((foto) =>
        foto.uso === uso ? fotoConMedio(foto, medio, plan.datos.nombre) : foto,
      );
    } else {
      resultado = [
        ...resultado,
        fotoConMedio(
          {
            clave: `${plan.direccion.id}-${uso}`,
            alt: "",
            src: "",
            proporcion: uso === "portada" ? "7/5" : uso === "local" ? "1/1" : "4/3",
            uso,
          },
          medio,
          plan.datos.nombre,
        ),
      ];
    }
  }
  return resultado;
}

/** El plan que se ve: el de partida con todo lo que el cliente ha tocado. */
export function aplicarEdiciones(base: Plan, ediciones: Ediciones): Plan {
  let plan = structuredClone(base);

  if (ediciones.fotosCompletas) plan.fotos = elegirFotos(plan.sector, plan.direccion);
  if (ediciones.columnas !== null) plan.reticulaCarta = columnasLegales(ediciones.columnas);

  if (ediciones.retiradas.length > 0) {
    plan.secciones = plan.secciones.filter((seccion) => !ediciones.retiradas.includes(seccion.id));
    const anclas = new Set(plan.secciones.map((seccion) => anclaDe(seccion.id)));
    plan.copy.navegacion = plan.copy.navegacion.filter((enlace) => anclas.has(enlace.ancla));
  }

  // Los enlaces añadidos solo entran si su sección sigue en la página.
  if (ediciones.enlaces.length > 0) {
    const anclas = new Set(plan.secciones.map((seccion) => anclaDe(seccion.id)));
    const puestas = new Set(plan.copy.navegacion.map((enlace) => enlace.ancla));
    for (const enlace of ediciones.enlaces) {
      if (!anclas.has(enlace.ancla) || puestas.has(enlace.ancla)) continue;
      plan.copy.navegacion = [...plan.copy.navegacion, { etiqueta: enlace.etiqueta, ancla: enlace.ancla }];
      puestas.add(enlace.ancla);
    }
  }

  for (const [clave, valor] of Object.entries(ediciones.parches)) {
    plan = fijarTexto(plan, clave, valor);
  }

  plan.fotos = aplicarMedios(plan.fotos, ediciones.medios, plan);

  // El gesto no viaja en `Ediciones`: se coacciona con los medios ya aplicados, que son
  // lo único que decide si hay foto de portada. Una portada tipográfica no pinta foto;
  // una foto a sangre sin foto no es foto a sangre, es una portada de tipos.
  const conPortada = plan.fotos.some((foto) => foto.uso === "portada");
  if (plan.gesto === "tipografica") {
    if (conPortada) plan.fotos = plan.fotos.filter((foto) => foto.uso !== "portada");
  } else if (plan.gesto === "foto-completa" && !conPortada) {
    plan.gesto = "tipografica";
  }

  return plan;
}

export function conParche(ediciones: Ediciones, clave: string, valor: string): Ediciones {
  if (!clavePermitida(clave)) return ediciones;
  return { ...ediciones, parches: { ...ediciones.parches, [clave]: valor } };
}

export function conEnlace(ediciones: Ediciones, etiqueta: string, ancla: string): Ediciones {
  const limpia = etiqueta.trim().slice(0, 24);
  if (!ANCLAS.has(ancla) || limpia === "") return ediciones;
  if (ediciones.enlaces.some((enlace) => enlace.ancla === ancla)) return ediciones;
  return { ...ediciones, enlaces: [...ediciones.enlaces, { etiqueta: limpia, ancla }] };
}

export function conMedio(ediciones: Ediciones, uso: string, medio: Medio | null): Ediciones {
  if (!USOS.includes(uso as UsoFoto)) return ediciones;
  return { ...ediciones, medios: { ...ediciones.medios, [uso]: medio } };
}

/** Todo lo que llega de fuera (localStorage o POST) pasa por aquí antes de usarse. */
export function sanearEdiciones(crudo: unknown): Ediciones {
  if (typeof crudo !== "object" || crudo === null) return EDICIONES_VACIAS;
  const datos = crudo as Record<string, unknown>;
  const ediciones: Ediciones = { ...EDICIONES_VACIAS, parches: {}, medios: {}, enlaces: [], retiradas: [] };

  const enlaces = datos.enlaces;
  if (Array.isArray(enlaces)) {
    for (const crudoEnlace of enlaces) {
      if (typeof crudoEnlace !== "object" || crudoEnlace === null) continue;
      const { etiqueta, ancla } = crudoEnlace as Record<string, unknown>;
      if (typeof etiqueta !== "string" || typeof ancla !== "string") continue;
      ediciones.enlaces = conEnlace(ediciones, etiqueta, ancla).enlaces;
    }
  }

  const parches = datos.parches;
  if (typeof parches === "object" && parches !== null) {
    for (const [clave, valor] of Object.entries(parches as Record<string, unknown>)) {
      if (clavePermitida(clave) && typeof valor === "string") ediciones.parches[clave] = valor.slice(0, 2000);
    }
  }

  const medios = datos.medios;
  if (typeof medios === "object" && medios !== null) {
    for (const uso of USOS) {
      const crudoUso = (medios as Record<string, unknown>)[uso];
      if (crudoUso === null) {
        ediciones.medios[uso] = null;
        continue;
      }
      if (typeof crudoUso !== "object" || crudoUso === undefined) continue;
      const medio = crudoUso as Record<string, unknown>;
      const src = typeof medio.src === "string" ? medio.src.trim().slice(0, 2000) : "";
      const poster = typeof medio.poster === "string" ? medio.poster.trim().slice(0, 2000) : "";
      if (!urlMedioSegura(src)) continue;
      // Un vídeo se reconoce por su URL; el `poster` es opcional y no lo convierte en imagen.
      // El `alt` raro (número, objeto, controls) cae a cadena vacía sin tirar la edición.
      ediciones.medios[uso] = {
        tipo: medio.tipo === "video" && esVideo(src) ? "video" : "imagen",
        src,
        poster: urlMedioSegura(poster) ? poster : "",
        alt: limpiarAlt(medio.alt),
      };
    }
  }

  const retiradas = datos.retiradas;
  if (Array.isArray(retiradas)) {
    for (const seccion of retiradas) {
      if (typeof seccion === "string" && SECCIONES.includes(seccion as SeccionId)) {
        ediciones.retiradas.push(seccion as SeccionId);
      }
    }
  }

  const columnas = datos.columnas;
  if (typeof columnas === "number" && Number.isFinite(columnas)) {
    ediciones.columnas = columnasLegales(columnas);
  }

  ediciones.fotosCompletas = datos.fotosCompletas === true;
  return ediciones;
}

export function claveAlmacen(id: string): string {
  return `atelier:ediciones:${id}`;
}

export function leerEdiciones(almacen: Almacen, id: string): Ediciones {
  try {
    const crudo = almacen.getItem(claveAlmacen(id));
    if (crudo === null) return EDICIONES_VACIAS;
    return sanearEdiciones(JSON.parse(crudo));
  } catch {
    return EDICIONES_VACIAS;
  }
}

export function guardarEdiciones(almacen: Almacen, id: string, ediciones: Ediciones): void {
  almacen.setItem(claveAlmacen(id), JSON.stringify(sanearEdiciones(ediciones)));
}
