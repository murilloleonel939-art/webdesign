// Servidor propio de Atelier: Node `http`, sin Postgres y sin sesión.
//   GET  /            → la cáscara de la app (React), sin tanda y sin llamadas
//   POST /api/generar → la frase del cliente: tres propuestas del Director
//   GET  /p/:id       → el sitio publicado, HTML autocontenido
//   POST /api/publicar→ guarda el plan en disco (`ATELIER_DATA`) para `/p/:id`
//   GET  /fotos/:x    → las fotos reales de `public/fotos/`
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { isIP } from "node:net";
import { pathToFileURL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DATOS_POR_DEFECTO, crearAlmacen } from "./almacen/planes.ts";
import type { Almacen } from "./almacen/planes.ts";
import estilos from "./lienzo/estilos.css";
import { Pagina } from "./lienzo/Pagina.tsx";
import type { CambioDeIdioma } from "./lienzo/Pagina.tsx";
import { PLAN_DEMO } from "./demo.ts";
import { transporteDesdeEntorno } from "./gateway/transporte.ts";
import {
  ASIGNACIONES,
  crearPropuestas,
  documentoPublicado,
  entradaVacia,
  escaparHtml,
  esFotoValida,
  metadatosDe,
  planEnIdioma,
  sonCandidatasValidas,
  textoNoPublicable,
  urlEnlaceSegura,
  urlPublicada,
} from "./motor/index.ts";
import { limpiarNoPublicables } from "./motor/publicable.ts";
import type {
  Idioma,
  OrigenPlan,
  Plan,
  Propuesta,
  TransporteDirector,
} from "./motor/index.ts";

const PUERTO = Number(process.env.PORT ?? 4400);

/** La hoja se sirve por la misma ruta que declara el HTML: una sola constante. */
export const RUTA_ESTILOS = "/estilos.css";

/**
 * Las publicadas viven en disco (`src/almacen/planes.ts`): un reinicio ya no borra
 * la página de nadie. El servidor se protege solo igual que antes: tope de planes
 * y tope de bytes, con expulsión de la más antigua, que ahora borra su fichero.
 */
const MAXIMO_PLANES = 200;
const MAXIMO_BYTES = 8 * 1024 * 1024;

/** Lo que se responde cuando el volumen de datos no admite escritura. */
const MENSAJE_SIN_ESCRITURA =
  "No se puede publicar: el directorio de datos (ATELIER_DATA) no admite escritura.";

function recordarPlan(planes: Almacen, id: string, plan: Plan): void {
  planes.guardar(id, plan);
  // La publicada de ejemplo no se expulsa: `/` y su enlace no deben romperse.
  while ((planes.tamano() > MAXIMO_PLANES || planes.bytes() > MAXIMO_BYTES) && planes.tamano() > 1) {
    const masVieja = planes.claves().find((clave) => clave !== PLAN_DEMO.id);
    if (masVieja === undefined) break;
    planes.purgar(masVieja);
  }
}

/**
 * Lo que se acepta publicar: el plan entero. El id no lo elige el cliente.
 * El tope lo manda el almacén (`ID_PLAN`: 60 caracteres), porque el id es el
 * nombre del fichero: uno más largo no cabría en disco.
 */
const ID_VALIDO_MAX = 60;
const ID_VALIDO = new RegExp(`^[a-z0-9][a-z0-9-]{0,${ID_VALIDO_MAX - 1}}$`);
const CUERPO_MAXIMO = 512 * 1024;

/** El id de publicación lo pone el servidor: slug saneado + 8 bytes al azar (16 hex).
 *  Con 6 hex (24 bits) el id se adivinaba por fuerza bruta; con 64 bits, no. */
const ALEATORIO = 16;

function sanearSlug(texto: string): string {
  const limpio = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, ID_VALIDO_MAX - ALEATORIO - 1)
    .replace(/-+$/g, "");
  return ID_VALIDO.test(limpio) ? limpio : "sitio";
}

function idDePublicacion(planes: Almacen, slug: string): string {
  const base = sanearSlug(slug);
  for (;;) {
    const id = `${base}-${randomBytes(ALEATORIO / 2).toString("hex")}`;
    if (!planes.existe(id)) return id;
  }
}

/**
 * Una tanda son tres llamadas de pago: se cobra una cada 20 s por IP y 20 por
 * proceso. Sin tope, un bucle vacía la cuenta del gateway.
 */
const VENTANA_TANDA_MS = 20_000;
const RETRY_TANDA_SEG = Math.ceil(VENTANA_TANDA_MS / 1000);
const MAXIMO_TANDAS = 20;
const RETRY_PROCESO_SEG = 60;
/** IPs recordadas a la vez: por encima se podan las ventanas ya vencidas. */
const MAXIMO_IPS = 1000;

/** El 429: cuántos segundos esperar y por qué. */
type Cobro = { espera: number; mensaje: string };

/**
 * La IP del cliente. Sin proxy declarado manda el socket: `x-forwarded-for` la
 * escribe cualquiera, y creerla regalaría una ventana nueva por petición. Con
 * proxy (`ATELIER_TRAS_PROXY=1`) se toma el ÚLTIMO salto, que es el que añadió
 * nuestro proxy; los de su izquierda los pone el cliente y se pueden inventar.
 */
function ipDelCliente(req: IncomingMessage, trasProxy: boolean): string {
  if (trasProxy) {
    const cabecera = req.headers["x-forwarded-for"];
    const valor = Array.isArray(cabecera) ? cabecera[cabecera.length - 1] : cabecera;
    if (typeof valor === "string") {
      const saltos = valor
        .split(",")
        .map((salto) => salto.trim())
        .filter((salto) => salto !== "");
      const ultimo = saltos[saltos.length - 1];
      if (ultimo !== undefined && isIP(ultimo) !== 0) return ultimo;
    }
  }
  return req.socket.remoteAddress ?? "desconocida";
}

/** Lo que viaja de cada propuesta: lo justo para pintarla y publicarla después. */
type PropuestaGuardada = {
  id: string;
  etiqueta: string;
  direccion: string;
  gesto: string;
  origen: OrigenPlan;
  plan: Plan;
  enlace: string;
};

/**
 * Las tres propuestas van a disco con un id derivado de la frase: con él se
 * publican después (`/p/<id>`). Si el volumen no admite escritura se contestan
 * igual, porque la tanda ya está hecha y cobrada; solo no se podrá publicar.
 */
function guardarTanda(planes: Almacen, frase: string, tanda: Propuesta[]): PropuestaGuardada[] {
  const slug = sanearSlug(frase);
  return tanda.map((propuesta) => {
    const id = idDePublicacion(planes, slug);
    // El id del plan es el del fichero: `/p/:id` y el guardado no pueden discrepar.
    const plan: Plan = { ...propuesta.plan, id };
    try {
      recordarPlan(planes, id, plan);
    } catch {
      // Sin escritura: la propuesta se devuelve; publicarla dará 503.
    }
    return {
      id,
      etiqueta: propuesta.asignacion.etiqueta,
      direccion: plan.direccion.id,
      gesto: plan.gesto,
      origen: propuesta.origen,
      plan,
      enlace: `/p/${id}`,
    };
  });
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

// ——— La frase del cliente: de 3 a 400 caracteres, sin HTML ni controles ———
const FRASE_MIN = 3;
const FRASE_MAX = 400;

type FraseLeida = { frase: string } | { motivo: string };

/**
 * Lo que se acepta como encargo. La frase acaba en la página publicada y en el
 * material del Director, así que se mide, se recorta y se le prohíbe lo que no
 * es texto de un negocio: etiquetas y caracteres de control.
 */
function leerFrase(crudo: unknown): FraseLeida {
  if (!esObjeto(crudo) || typeof crudo.frase !== "string") {
    return { motivo: 'Falta la frase del negocio: manda {"frase": "una cafetería en Pasto"}.' };
  }
  if (/[<>]/.test(crudo.frase)) {
    return { motivo: "La frase no puede llevar HTML: cuenta el negocio en texto." };
  }
  // La frase es lo que la persona escribe en el estudio: un invisible colado no
  // puede costarle la página, así que se limpia con el criterio compartido en vez
  // de rechazar. El ZWJ (U+200D) no está en ese criterio, así que un emoji
  // compuesto como 👨‍👩‍👧 llega entero al plan.
  const frase = limpiarNoPublicables(crudo.frase).trim();
  if (frase.length < FRASE_MIN) {
    return { motivo: `La frase es demasiado corta: ${FRASE_MIN} caracteres como mínimo.` };
  }
  if (frase.length > FRASE_MAX) {
    return { motivo: `La frase es demasiado larga: ${FRASE_MAX} caracteres como máximo.` };
  }
  return { frase };
}

function todosTexto(crudo: Record<string, unknown>, campos: string[]): boolean {
  return campos.every((campo) => typeof crudo[campo] === "string");
}

/** Textos de una palabra o una frase: presentes y con algo dentro. */
function textosLlenos(crudo: Record<string, unknown>, campos: readonly string[]): boolean {
  return campos.every((campo) => {
    const valor = crudo[campo];
    return typeof valor === "string" && valor.trim() !== "";
  });
}

/** Una lista de textos con exactamente `cuantos` elementos, todos con algo dentro. */
function listaDeTextos(valor: unknown, cuantos: number): boolean {
  return (
    Array.isArray(valor) &&
    cuantos >= 0 &&
    valor.length === cuantos &&
    valor.every((texto) => typeof texto === "string" && texto.trim() !== "")
  );
}

/**
 * Los textos de `TextosEn` que son una cadena y no una lista. Los metadatos no
 * vienen del español —los escribe la traducción— y por eso solo se les pide que
 * estén y no estén vacíos.
 */
const TEXTO_EN = [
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
  "metaTitulo",
  "metaDescripcion",
] as const;

/**
 * El inglés puesto en las rutas del español: así lo miden `textoNoPublicable` y
 * su tabla de topes, sin copiar aquí ni un tope. Lo que el inglés no trae —el
 * ancla de un enlace, la foto, la cifra— no se mide: se reutiliza del español.
 */
function espejoPublicable(en: Record<string, unknown>): Record<string, unknown> {
  const espejo: Record<string, unknown> = {
    copy: {
      titular: en.titular,
      entradilla: en.entradilla,
      llamadaPrimaria: en.llamadaPrimaria,
      llamadaSecundaria: en.llamadaSecundaria,
      localParrafos: en.parrafos,
      navegacion: en.navegacion,
      cartaTitulo: en.cartaTitulo,
      cartaNota: en.cartaNota,
      localTitulo: en.localTitulo,
      horarioTitulo: en.horarioTitulo,
      horarioNota: en.horarioNota,
      testimonioTitulo: en.testimonioTitulo,
      cierre: en.cierre,
    },
    // La carta ya tiene la forma del español (familias y platos), así que se pone
    // tal cual: sus textos caen en las rutas de la tabla y se miden con sus topes.
    carta: en.carta,
    fotos: en.fotos,
  };
  // El testimonio del cliente solo se mide cuando el inglés lo trae: sin él no hay
  // `texto` que pesar, y una clave de más en el espejo sería un texto sin regla.
  if (en.testimonio !== null && en.testimonio !== undefined) {
    espejo.datos = { testimonio: en.testimonio };
  }
  if (en.oferta !== undefined) espejo.oferta = en.oferta;
  return espejo;
}

/**
 * El inglés de la página, juzgado contra su español: todas las claves, ninguna
 * vacía, las listas del mismo tamaño y los mismos topes de `publicable.ts`. Un
 * `en` a medias no se acepta nunca: `Plan.en` o está entero o no está.
 */
export function esTextosEnPublicable(crudo: unknown, es: Record<string, unknown>): boolean {
  if (!esObjeto(crudo)) return false;
  if (!textosLlenos(crudo, TEXTO_EN)) return false;

  const cierre = crudo.cierre;
  if (!esObjeto(cierre) || !textosLlenos(cierre, ["titulo", "texto", "accion"])) return false;

  // Las listas se miden contra el español: un párrafo menos deja la página a medias
  // y uno de más es una frase que nadie escribió en el original.
  const plano = es.copy;
  if (!esObjeto(plano)) return false;
  const parrafosEs = Array.isArray(plano.localParrafos) ? plano.localParrafos.length : -1;
  const navegacionEs = Array.isArray(plano.navegacion) ? plano.navegacion.length : -1;
  const fotosEs = Array.isArray(es.fotos) ? es.fotos : [];

  if (!listaDeTextos(crudo.parrafos, parrafosEs)) return false;

  const navegacion = crudo.navegacion;
  if (!Array.isArray(navegacion) || navegacion.length !== navegacionEs) return false;
  if (
    !navegacion.every(
      (enlace) => esObjeto(enlace) && typeof enlace.etiqueta === "string" && enlace.etiqueta.trim() !== "",
    )
  ) {
    return false;
  }

  const fotos = crudo.fotos;
  if (!Array.isArray(fotos) || fotos.length !== fotosEs.length) return false;
  for (const [indice, foto] of fotos.entries()) {
    if (!esObjeto(foto) || typeof foto.alt !== "string") return false;
    // Un `alt` vacío en español significa «no se sabe»: el inglés puede dejarlo
    // vacío, pero no puede vaciar uno que el español sí cuenta.
    const altEs = fotosEs[indice];
    const original = esObjeto(altEs) && typeof altEs.alt === "string" ? altEs.alt : "";
    if (foto.alt.trim() === "" && original.trim() !== "") return false;
  }

  // La carta: las mismas familias y los mismos platos, en el mismo orden. Una
  // familia o un plato de menos deja la carta medio en español, y uno de más es un
  // plato que nadie escribió. El precio no viaja en el inglés: se reutiliza.
  const cartaEs = es.carta;
  if (!esObjeto(cartaEs) || !Array.isArray(cartaEs.familias)) return false;
  const carta = crudo.carta;
  if (!esObjeto(carta) || !Array.isArray(carta.familias)) return false;
  const familiasEs = cartaEs.familias;
  if (carta.familias.length !== familiasEs.length) return false;
  for (const [indice, familia] of carta.familias.entries()) {
    if (!esObjeto(familia) || !textosLlenos(familia, ["nombre"])) return false;
    const familiaEs = familiasEs[indice];
    if (!esObjeto(familiaEs)) return false;
    const platosEs = Array.isArray(familiaEs.platos) ? familiaEs.platos : [];
    if (!Array.isArray(familia.platos) || familia.platos.length !== platosEs.length) return false;
    for (const [orden, plato] of familia.platos.entries()) {
      if (!esObjeto(plato) || !textosLlenos(plato, ["nombre"])) return false;
      if (typeof plato.descripcion !== "string") return false;
      // La descripción va vacía solo si la española lo está, como el `alt` de las
      // fotos: vacío significa «no se sabe», no «no se tradujo».
      const original = platosEs[orden];
      const descripcionEs =
        esObjeto(original) && typeof original.descripcion === "string" ? original.descripcion : "";
      if (plato.descripcion.trim() === "" && descripcionEs.trim() !== "") return false;
    }
  }

  // El testimonio: la forma la manda el español. Sin testimonio en español no hay
  // nada que traducir y el inglés trae `null`; con él, trae su `texto` lleno. El
  // autor no viaja —es un nombre propio— y `planEnIdioma` lo reutiliza.
  const testimonioEs = esObjeto(es.datos) ? es.datos.testimonio : null;
  const testimonio = crudo.testimonio;
  if (!esObjeto(testimonioEs)) {
    if (testimonio !== null) return false;
  } else {
    if (!esObjeto(testimonio) || !textosLlenos(testimonio, ["texto"])) return false;
  }

  // El bloque de la oferta está si y solo si está en el español: una oferta sin
  // su inglés queda medio traducida y un negocio con puerta no gana uno de más.
  const ofertaEs = es.oferta;
  const oferta = crudo.oferta;
  if (ofertaEs === undefined || oferta === undefined) {
    if (ofertaEs !== oferta) return false;
  } else {
    if (!esObjeto(ofertaEs) || !esObjeto(oferta)) return false;
    if (
      !textosLlenos(oferta, [
        "tituloIncluye",
        "rotuloPrecio",
        "condicion",
        "tituloObjeciones",
      ])
    ) {
      return false;
    }
    const incluyeEs = Array.isArray(ofertaEs.incluye) ? ofertaEs.incluye.length : -1;
    if (!listaDeTextos(oferta.incluye, incluyeEs)) return false;
    const objecionesEs = Array.isArray(ofertaEs.objeciones) ? ofertaEs.objeciones.length : -1;
    const objeciones = oferta.objeciones;
    if (!Array.isArray(objeciones) || objeciones.length !== objecionesEs) return false;
    if (!objeciones.every((par) => esObjeto(par) && textosLlenos(par, ["pregunta", "respuesta"]))) {
      return false;
    }
  }

  // Los topes y los caracteres de control, con la tabla del español.
  return textoNoPublicable(espejoPublicable(crudo)) === null;
}

/**
 * El plan viene del navegador: se comprueba campo a campo antes de servirlo.
 * El `id` no entra en la comprobación: el de publicación lo genera el servidor.
 */
export function esPlanPublicable(crudo: unknown): crudo is Omit<Plan, "id"> {
  if (!esObjeto(crudo)) return false;
  // El plan que se publica es el español: es el original y el molde de la
  // traducción. Un plan que se declara en inglés no es un original publicable, y
  // sin `idioma` se acepta para no romper las hojas publicadas antes de esta fase.
  if (crudo.idioma !== undefined && crudo.idioma !== "es") return false;
  // Las columnas de la carta acaban en `--columnas` del `style` de la página
  // publicada: ahí solo entra un número del contrato, nunca una cadena con CSS.
  if (crudo.columnas !== 2 && crudo.columnas !== 3) return false;
  // La retícula del contrato es dos o tres: cuatro columnas no se sirven.
  if (crudo.reticulaCarta !== 2 && crudo.reticulaCarta !== 3) return false;
  // El gesto manda la portada entera: uno inventado deja la página sin portada y sin `h1`.
  if (crudo.gesto !== "foto-completa" && crudo.gesto !== "partida" && crudo.gesto !== "tipografica") {
    return false;
  }
  if (typeof crudo.frase !== "string" || typeof crudo.oficio !== "string") return false;
  if (typeof crudo.sector !== "string") return false;

  // Todo el texto publicado pasa por la misma tabla: sin controles y con el tope
  // de su campo (titular 24–68, entradilla 40–140, párrafos 1–3 de 260, defensa…).
  if (typeof crudo.defensa !== "string") return false;
  if (textoNoPublicable(crudo) !== null) return false;

  const direccion = crudo.direccion;
  if (!esObjeto(direccion)) return false;
  if (direccion.id !== "tostado" && direccion.id !== "acero" && direccion.id !== "sala") return false;
  if (!esObjeto(direccion.display) || !esObjeto(direccion.texto) || !esObjeto(direccion.datos)) return false;
  if (!todosTexto(direccion, ["etiqueta", "usos", "papel", "tinta", "acento"])) return false;

  const datos = crudo.datos;
  if (!esObjeto(datos)) return false;
  if (
    !todosTexto(datos, [
      "nombre",
      "ciudad",
      "telefono",
      "telefonoTexto",
      "telefonoEnlace",
      "whatsapp",
      "direccion",
      "mapa",
      "slug",
    ])
  ) {
    return false;
  }
  const horario = datos.horario;
  if (!Array.isArray(horario)) return false;
  if (!horario.every((tramo) => esObjeto(tramo) && todosTexto(tramo, ["dia", "horas"]))) return false;
  // Un campo vacío es un enlace que no está; uno con valor tiene que ser seguro.
  for (const campo of ["telefonoEnlace", "whatsapp", "mapa"]) {
    const valor = datos[campo];
    if (typeof valor !== "string") return false;
    if (valor !== "" && !urlEnlaceSegura(valor)) return false;
  }
  if (datos.testimonio !== null) {
    if (!esObjeto(datos.testimonio) || !todosTexto(datos.testimonio, ["texto", "autor"])) return false;
  }

  const copy = crudo.copy;
  if (!esObjeto(copy)) return false;
  if (!todosTexto(copy, ["titular", "entradilla", "llamadaPrimaria", "llamadaSecundaria"])) return false;
  if (!todosTexto(copy, ["cartaTitulo", "cartaNota", "localTitulo", "horarioTitulo", "horarioNota"])) return false;
  if (!todosTexto(copy, ["testimonioTitulo", "pie"])) return false;
  if (!Array.isArray(copy.navegacion)) return false;
  if (!copy.navegacion.every((enlace) => esObjeto(enlace) && todosTexto(enlace, ["etiqueta", "ancla"]))) {
    return false;
  }
  // El ancla de la navegación acaba en un `href`: tiene que ser un ancla real.
  if (!copy.navegacion.every((enlace) => urlEnlaceSegura((enlace as { ancla: string }).ancla))) {
    return false;
  }
  // El titular es el `h1`: su longitud la mide `textoNoPublicable` (regla 6).
  if (typeof copy.titular !== "string") return false;
  if (!Array.isArray(copy.localParrafos) || !copy.localParrafos.every((p) => typeof p === "string")) return false;
  if (!esObjeto(copy.cierre) || !todosTexto(copy.cierre, ["titulo", "texto", "accion"])) return false;

  const carta = crudo.carta;
  if (!esObjeto(carta) || !Array.isArray(carta.familias)) return false;
  for (const familia of carta.familias) {
    if (!esObjeto(familia) || typeof familia.nombre !== "string" || !Array.isArray(familia.platos)) return false;
    for (const plato of familia.platos) {
      if (!esObjeto(plato)) return false;
      if (!todosTexto(plato, ["nombre", "descripcion"])) return false;
      if (plato.precio !== null && typeof plato.precio !== "number") return false;
    }
  }

  const fotos = crudo.fotos;
  if (!Array.isArray(fotos) || fotos.length > 6) return false;
  if (!fotos.every((foto) => esFotoValida(foto))) return false;

  const candidatas = crudo.candidatas;
  if (!esObjeto(candidatas)) return false;
  for (const uso of ["portada", "local", "detalle"]) {
    if (!sonCandidatasValidas((candidatas as Record<string, unknown>)[uso])) return false;
  }

  const secciones = crudo.secciones;
  if (!Array.isArray(secciones)) return false;
  if (!secciones.every((seccion) => esObjeto(seccion) && todosTexto(seccion, ["id", "titulo", "variante"]))) {
    return false;
  }

  const omitidas = crudo.omitidas;
  if (!Array.isArray(omitidas)) return false;

  // El inglés es la traducción del español ya validado: o entra entero, o no entra.
  if (crudo.en !== undefined && !esTextosEnPublicable(crudo.en, crudo)) return false;

  // El bloque propio de la oferta: si viaja, su forma se comprueba campo a campo
  // como el resto del plan. Es opcional porque las páginas de negocio no lo
  // llevan y las ya publicadas sin él siguen sirviéndose.
  const oferta = crudo.oferta;
  if (oferta === undefined) return true;
  if (!esObjeto(oferta)) return false;
  if (
    !todosTexto(oferta, ["tituloIncluye", "rotuloPrecio", "cifra", "condicion", "tituloObjeciones"])
  ) {
    return false;
  }
  // Los topes de cada texto los mide `textoNoPublicable`; aquí solo la forma.
  if (!Array.isArray(oferta.incluye) || oferta.incluye.length > 6) return false;
  if (!oferta.incluye.every((frase) => typeof frase === "string")) return false;
  if (!Array.isArray(oferta.objeciones) || oferta.objeciones.length > 4) return false;
  return oferta.objeciones.every(
    (par) => esObjeto(par) && todosTexto(par, ["pregunta", "respuesta"]),
  );
}

/**
 * El plan tal como se publica, o `null` si ni el español se sostiene. Un `en`
 * incompleto **no** tumba la publicación: se descarta y la página sale solo en
 * español. La traducción es un extra y el original es lo que se vende; además
 * `Plan.en === undefined` ya es un estado que la página sabe contar.
 */
function planPublicado(crudo: unknown): Omit<Plan, "id"> | null {
  if (esPlanPublicable(crudo)) return crudo;
  if (!esObjeto(crudo) || crudo.en === undefined) return null;
  const { en: _descartado, ...sinIngles } = crudo;
  return esPlanPublicable(sinIngles) ? sinIngles : null;
}

function leerCuerpo(req: IncomingMessage): Promise<string> {
  return new Promise((resolver, rechazar) => {
    let total = 0;
    let excedido = false;
    const trozos: Buffer[] = [];
    req.on("data", (trozo: Buffer) => {
      if (excedido) return;
      total += trozo.byteLength;
      if (total > CUERPO_MAXIMO) {
        // No se corta aquí: si el socket se destruye con datos sin leer, el cliente
        // ve ECONNRESET y nunca llega a leer el 413. Se avisa y se sigue vaciando.
        excedido = true;
        trozos.length = 0;
        rechazar(new Error("cuerpo demasiado grande"));
        return;
      }
      trozos.push(trozo);
    });
    req.on("end", () => resolver(Buffer.concat(trozos).toString("utf8")));
    req.on("error", rechazar);
  });
}

/**
 * Responde 413 y cierra el socket solo cuando la petición terminó de llegar:
 * los datos que el cliente sigue enviando se descartan, no se cortan. Si se
 * destruye antes, el navegador recibe un reinicio de conexión y no el código.
 */
function rechazarPorTamano(req: IncomingMessage, res: ServerResponse): void {
  texto(res, 413, "El plan no cabe en lo que el servidor acepta.");
  req.resume();
  const cerrar = (): void => {
    if (!req.destroyed) req.destroy();
  };
  res.on("finish", () => {
    if (req.readableEnded || req.destroyed) cerrar();
    else req.once("end", cerrar);
  });
}

/** El paquete del cliente se sirve desde `dist/`; si no está, el servidor lo dice. */
function clienteJs(): string | null {
  try {
    return readFileSync(new URL("./cliente.js", import.meta.url), "utf8");
  } catch {
    return null;
  }
}

/**
 * Lo que la tira de propuestas necesita de cada una: etiqueta, dirección, de dónde
 * salió y el plan. El `origen` viaja para que la miniatura pueda avisar de la que
 * cayó al motor y para que la app abra en la del Director.
 */
type PropuestaVista = { etiqueta: string; direccion: string; origen: OrigenPlan; plan: Plan };

function propuestasParaLaApp(propuestas: Propuesta[]): PropuestaVista[] {
  return propuestas.map((propuesta) => ({
    etiqueta: propuesta.asignacion.etiqueta,
    direccion: propuesta.plan.direccion.id,
    origen: propuesta.origen,
    plan: propuesta.plan,
  }));
}

/**
 * Cascarón de la app: el plan, si lo hay, viaja como JSON (`datos-plan`) y la
 * tanda en `datos-propuestas`. La tanda la pide el cliente a `/api/generar`: aquí
 * llega vacía porque nadie la ha pedido. Sin plan (`null`) el estudio abre en su
 * pantalla de encargo: no se sirve el negocio de ejemplo como si fuera de nadie.
 */
function paginaApp(plan: Plan | null, propuestas: Propuesta[]): string {
  const datos = plan === null ? "null" : JSON.stringify(plan).replace(/</g, "\\u003c");
  const tanda = JSON.stringify(propuestasParaLaApp(propuestas)).replace(/</g, "\\u003c");
  const titulo = plan === null ? "Atelier · un estudio de diseño en una caja" : `Atelier · ${escaparHtml(plan.datos.nombre)}`;
  const descripcion =
    plan === null
      ? "Cuenta tu negocio en una frase y el estudio devuelve tres páginas terminadas."
      : escaparHtml(plan.copy.entradilla);
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo}</title>
<meta name="description" content="${descripcion}">
<link rel="stylesheet" href="${RUTA_ESTILOS}">
</head>
<body>
<div id="raiz"></div>
<script type="application/json" id="datos-plan">${datos}</script>
<script type="application/json" id="datos-propuestas">${tanda}</script>
<script type="module" src="/cliente.js"></script>
</body>
</html>
`;
}

/** Las fotos se sirven desde `public/fotos/`, junto al paquete compilado. */
const FOTOS = new URL("../public/fotos/", import.meta.url);

/**
 * El 404 de `/p/<id>/en`: la página existe, su inglés no. Se responde en español
 * —es el idioma en el que sí está— con el enlace de vuelta, y sin indexar: un 404
 * no debe quedarse en el buscador de nadie.
 */
function paginaSinIngles(id: string): string {
  const espanol = escaparHtml(urlPublicada(id, "es"));
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Esta página no está publicada en inglés</title>
</head>
<body>
<h1>Esta página solo está publicada en español</h1>
<p><a href="${espanol}">Ver la página en español</a></p>
</body>
</html>
`;
}

/**
 * El enlace que el visitante ve para pasar de un idioma al otro, solo si el plan
 * tiene su inglés. La etiqueta va en el idioma al que lleva —«English» se lee
 * igual en las dos páginas— y el nombre accesible en el de la página que se está
 * leyendo: quien no ve el texto necesita saber qué va a encontrar al pulsar.
 */
function cambioDeIdiomaDe(
  id: string,
  idioma: Idioma,
  hayIngles: boolean,
): CambioDeIdioma | undefined {
  // Sin inglés publicado no hay a dónde cambiar: la página se queda como está.
  if (!hayIngles) return undefined;
  return idioma === "es"
    ? {
        href: urlPublicada(id, "en"),
        etiqueta: "English",
        idioma: "en",
        aria: "Ver la página en inglés",
      }
    : {
        href: urlPublicada(id, "es"),
        etiqueta: "Español",
        idioma: "es",
        aria: "View this page in Spanish",
      };
}

const TIPOS_FOTO: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/**
 * Lista blanca de fotos: solo estos archivos, que son los del banco de `src/motor/fotos.ts`
 * (docs/FOTOS.md). Sin barras, sin `..` y sin nada que no esté aquí escrito.
 */
export const ARCHIVO_FOTO = new Set([
  "hero-01.jpg",
  "gallery-02.jpg",
  "hero-03.jpg",
  "restaurante-portada.jpg",
  "restaurante-local.jpg",
  "restaurante-detalle.jpg",
  "panaderia-portada.jpg",
  "panaderia-local.jpg",
  "panaderia-detalle.jpg",
  "artesania-portada.jpg",
  "artesania-local.jpg",
  "artesania-detalle.jpg",
  "taller-portada.jpg",
  "taller-local.jpg",
  "taller-detalle.jpg",
  "obra-portada.jpg",
  "obra-local.jpg",
  "obra-detalle.jpg",
  "servicio-tecnico-portada.jpg",
  "servicio-tecnico-local.jpg",
  "servicio-tecnico-detalle.jpg",
  "belleza-portada.jpg",
  "belleza-local.jpg",
  "belleza-detalle.jpg",
  "clinica-portada.jpg",
  "clinica-local.jpg",
  "clinica-detalle.jpg",
  "negocio-local-portada.jpg",
  "negocio-local-local.jpg",
  "negocio-local-detalle.jpg",
  "cafeteria-portada-3.jpg",
  "cafeteria-local-2.jpg",
  "cafeteria-local-3.jpg",
  "cafeteria-detalle-2.jpg",
  "cafeteria-detalle-3.jpg",
  "restaurante-portada-2.jpg",
  "restaurante-local-2.jpg",
  "belleza-portada-2.jpg",
  "belleza-portada-3.jpg",
  "belleza-local-2.jpg",
  "belleza-local-3.jpg",
  "belleza-detalle-2.jpg",
  "belleza-detalle-3.jpg",
  "clinica-portada-2.jpg",
  "clinica-portada-3.jpg",
  "clinica-local-2.jpg",
  "clinica-local-3.jpg",
  "clinica-detalle-2.jpg",
  "clinica-detalle-3.jpg",
  "negocio-local-portada-2.jpg",
  "negocio-local-portada-3.jpg",
  "negocio-local-local-2.jpg",
  "negocio-local-local-3.jpg",
  "negocio-local-detalle-2.jpg",
  "negocio-local-detalle-3.jpg",
  "taller-portada-2.jpg",
  "taller-portada-3.jpg",
]);

function leerFoto(archivo: string): { cuerpo: Buffer; tipo: string } | null {
  if (!ARCHIVO_FOTO.has(archivo)) return null;
  const tipo = TIPOS_FOTO[archivo.slice(archivo.lastIndexOf(".") + 1).toLowerCase()];
  if (tipo === undefined) return null;
  try {
    return { cuerpo: readFileSync(new URL(archivo, FOTOS)), tipo };
  } catch {
    return null;
  }
}

function enviar(
  res: ServerResponse,
  estado: number,
  tipo: string,
  cuerpo: string,
  cache: string = "no-store",
  extra: Record<string, string> = {},
): void {
  res.writeHead(estado, {
    "content-type": tipo,
    "content-length": Buffer.byteLength(cuerpo),
    "cache-control": cache,
    ...extra,
  });
  res.end(cuerpo);
}

function texto(
  res: ServerResponse,
  estado: number,
  mensaje: string,
  extra: Record<string, string> = {},
): void {
  enviar(res, estado, "text/plain; charset=utf-8", `${mensaje}\n`, "no-store", extra);
}

/** Lo que la tanda a petición necesita del proceso: transporte, IP y cupo. */
type Encargo = {
  /** `null` sin gateway: `crearPropuestas` devuelve la tanda del motor. */
  transporte: TransporteDirector | null;
  /** IP del cliente, ya resuelta con la regla del proxy. */
  ip: string;
  /** Cobra una tanda; `null` si está dentro del cupo. */
  cobrar: (ip: string) => Cobro | null;
};

async function atender(
  req: IncomingMessage,
  res: ServerResponse,
  planes: Almacen,
  encargo: Encargo,
): Promise<void> {
  // La ruta se toma tal como llegó (sin la query): `new URL` normaliza los
  // segmentos de punto y convertiría `/p/%2e%2e` en `/`, donde ya no queda id
  // que validar. Con la ruta cruda, ese ataque llega al almacén y da 404.
  const pedida = (req.url ?? "/").split("?")[0] ?? "/";
  const ruta = pedida.startsWith("/")
    ? pedida
    : new URL(pedida, `http://${req.headers.host ?? "localhost"}`).pathname;

  if (req.method === "POST" && ruta === "/api/generar") {
    let cuerpo: string;
    try {
      cuerpo = await leerCuerpo(req);
    } catch {
      rechazarPorTamano(req, res);
      return;
    }
    let crudo: unknown;
    try {
      crudo = JSON.parse(cuerpo);
    } catch {
      texto(res, 400, 'El cuerpo no es JSON: manda {"frase": "..."}.');
      return;
    }
    const leida = leerFrase(crudo);
    if ("motivo" in leida) {
      texto(res, 400, leida.motivo);
      return;
    }
    // Una frase inválida no gasta cupo; una válida se cobra antes de llamar, para
    // que dos peticiones a la vez no se cuelen las dos.
    const cobro = encargo.cobrar(encargo.ip);
    if (cobro !== null) {
      texto(res, 429, cobro.mensaje, { "retry-after": String(cobro.espera) });
      return;
    }
    let tanda: Propuesta[];
    try {
      tanda = await crearPropuestas(entradaVacia(leida.frase), encargo.transporte ?? undefined, ASIGNACIONES);
    } catch {
      // `crearPropuestas` ya cae al motor por hueco: esto es el fallo de todo.
      texto(res, 502, "El estudio no pudo terminar la tanda. Prueba de nuevo.");
      return;
    }
    enviar(
      res,
      200,
      "application/json; charset=utf-8",
      JSON.stringify({ propuestas: guardarTanda(planes, leida.frase, tanda) }),
    );
    return;
  }

  if (req.method === "POST" && ruta === "/api/publicar") {
    // Sin escritura no hay publicación posible. Se dice con 503 y un motivo: un
    // 500 opaco no le dice a nadie que el volumen está montado en solo lectura.
    if (!planes.escribible) {
      req.resume();
      texto(res, 503, MENSAJE_SIN_ESCRITURA);
      return;
    }
    let cuerpo: string;
    try {
      cuerpo = await leerCuerpo(req);
    } catch {
      rechazarPorTamano(req, res);
      return;
    }
    let crudo: unknown;
    try {
      crudo = JSON.parse(cuerpo);
    } catch {
      texto(res, 400, "El plan no es JSON.");
      return;
    }
    // Un inglés a medias se descarta en vez de tumbar la publicación entera: la
    // página española ya está terminada y se publica igual.
    const publicado = planPublicado(crudo);
    if (publicado === null) {
      texto(res, 400, "El plan no tiene la forma de un sitio publicado.");
      return;
    }
    // El id lo pone el servidor, nunca el cliente: el `id` que venga se descarta.
    // Y el plan lo lleva **igual** que la ruta (`/api/generar` ya lo hace así): el
    // documento publica sus `hreflang` y su canónica con el id del plan, y con el
    // slug a secas apuntaban a una URL que no existe.
    const id = idDePublicacion(planes, sanearSlug(publicado.datos.slug));
    const plan: Plan = { ...publicado, id };
    try {
      recordarPlan(planes, id, plan);
    } catch {
      // El disco dijo que no en el último momento (lleno, permisos, volumen caído):
      // es un problema del almacenamiento, no del plan. 503, no 500.
      texto(res, 503, MENSAJE_SIN_ESCRITURA);
      return;
    }
    // Las dos URLs viajan para que el estudio las pueda enseñar: la del inglés es
    // `null` cuando el plan se quedó sin traducción.
    enviar(
      res,
      200,
      "application/json; charset=utf-8",
      JSON.stringify({
        id,
        enlace: urlPublicada(id, "es"),
        enlaceEn: plan.en === undefined ? null : urlPublicada(id, "en"),
      }),
    );
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    texto(res, 405, "Atelier solo responde a GET, salvo /api/publicar y /api/generar.");
    return;
  }

  if (ruta === "/") {
    // La cáscara, sin plan y sin tanda: nada sale hasta que el cliente escribe su
    // negocio y pide la tanda en `/api/generar`. Servir el plan de ejemplo hacía
    // que cualquiera abriera el estudio en un negocio que no era el suyo.
    enviar(res, 200, "text/html; charset=utf-8", paginaApp(null, []));
    return;
  }

  if (ruta === RUTA_ESTILOS) {
    // Sin caché: el paquete y la hoja cambian con cada build y no llevan hash.
    enviar(res, 200, "text/css; charset=utf-8", estilos, "no-cache");
    return;
  }

  if (ruta === "/cliente.js") {
    const codigo = clienteJs();
    if (codigo === null) {
      texto(res, 503, "Falta dist/cliente.js: ejecuta pnpm --filter @webdesign/atelier build.");
      return;
    }
    enviar(res, 200, "text/javascript; charset=utf-8", codigo, "no-cache");
    return;
  }

  if (ruta.startsWith("/p/")) {
    // El inglés vive en `/p/<id>/en`. El id es un solo segmento y nunca lleva
    // barra (`ID_PLAN`), así que el sufijo no se puede confundir con un id: un
    // sitio llamado `cafeteria-1234-en` se sigue sirviendo en `/p/cafeteria-1234-en`.
    const resto = ruta.slice("/p/".length);
    const enIngles = resto.endsWith("/en");
    let id: string;
    try {
      id = decodeURIComponent(enIngles ? resto.slice(0, -"/en".length) : resto);
    } catch {
      texto(res, 404, "URI mal codificada.");
      return;
    }
    const hoja = planes.leer(id);
    if (hoja === null) {
      texto(res, 404, "Ese sitio no está publicado.");
      return;
    }
    // Sin inglés no hay versión inglesa: 404 con el camino de vuelta, nunca la
    // española disfrazada de inglés ni una página a medio traducir.
    if (enIngles && hoja.plan.en === undefined) {
      enviar(res, 404, "text/html; charset=utf-8", paginaSinIngles(id));
      return;
    }
    const idioma: Idioma = enIngles ? "en" : "es";
    const plan = planEnIdioma(hoja.plan, idioma);
    const meta = metadatosDe(hoja.plan, idioma);
    const hayIngles = hoja.plan.en !== undefined;
    const cambioDeIdioma = cambioDeIdiomaDe(id, idioma, hayIngles);
    const html = documentoPublicado({
      titulo: meta.titulo,
      descripcion: meta.descripcion,
      css: estilos,
      id: plan.id,
      // Los dos alternos solo cuando el inglés existe de verdad.
      en: hayIngles,
      idioma,
      // Sin JSX en un `.ts`: se crea el elemento a mano.
      cuerpo: renderToStaticMarkup(
        createElement(Pagina, {
          plan,
          idioma,
          // Sin inglés no hay enlace: el lienzo no pinta nada sin la prop.
          ...(cambioDeIdioma === undefined ? {} : { cambioDeIdioma }),
        }),
      ),
    });
    enviar(res, 200, "text/html; charset=utf-8", html);
    return;
  }

  if (ruta.startsWith("/fotos/")) {
    let archivoFoto: string;
    try {
      archivoFoto = decodeURIComponent(ruta.slice("/fotos/".length));
    } catch {
      texto(res, 404, "URI mal codificada.");
      return;
    }
    const foto = leerFoto(archivoFoto);
    if (foto === null) {
      texto(res, 404, "Foto no encontrada.");
      return;
    }
    res.writeHead(200, {
      "content-type": foto.tipo,
      "content-length": foto.cuerpo.byteLength,
      "cache-control": "public, max-age=3600",
    });
    res.end(foto.cuerpo);
    return;
  }

  texto(res, 404, "Ruta no encontrada.");
}

/**
 * Cabeceras de toda respuesta: nada de olfatear tipos y una CSP mínima que deja
 * vivir a las dos páginas (hoja y guion propios, incrustados, fotos del servidor).
 */
const CABECERAS_SEGURAS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "content-security-policy":
    "default-src 'self'; img-src 'self' data:; media-src 'self' https:; " +
    "style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
};

/**
 * Cada servidor abre su almacén con el directorio que le digan: en producción,
 * `ATELIER_DATA` (por defecto `./.datos`, montado como volumen en `compose.yaml`).
 */
export type OpcionesServidor = {
  /**
   * El servidor está detrás de un proxy propio: se acepta `x-forwarded-for`.
   * Por defecto, `ATELIER_TRAS_PROXY=1`. Sin esto la cabecera se ignora: la
   * escribe cualquiera y creerla saltaría el límite por IP.
   */
  trasProxy?: boolean;
};

export function crearServidor(
  datos: string = process.env.ATELIER_DATA ?? DATOS_POR_DEFECTO,
  // Inyectable para las pruebas; por defecto, encendido solo si están las tres
  // variables (`LLM_GATEWAY_URL`, `DATABASE_URL`, `ATELIER_USER_ID`).
  transporte: TransporteDirector | null = transporteDesdeEntorno(),
  opciones: OpcionesServidor = {},
) {
  const planes = crearAlmacen(datos);
  const trasProxy = opciones.trasProxy ?? process.env.ATELIER_TRAS_PROXY === "1";

  // El cupo es del proceso, no del HTML: se cobra solo cuando el cliente pide una
  // tanda y se guarda aquí, así que un reinicio lo deja a cero (es un tope de gasto).
  const ultimaTanda = new Map<string, number>();
  let tandasDelProceso = 0;

  const cobrarTanda = (ip: string): Cobro | null => {
    if (tandasDelProceso >= MAXIMO_TANDAS) {
      return {
        espera: RETRY_PROCESO_SEG,
        mensaje: `El estudio ya hizo ${MAXIMO_TANDAS} tandas en este proceso. Prueba más tarde.`,
      };
    }
    const ahora = Date.now();
    const anterior = ultimaTanda.get(ip);
    const transcurrido = anterior === undefined ? VENTANA_TANDA_MS : ahora - anterior;
    if (transcurrido < VENTANA_TANDA_MS) {
      const espera = Math.max(1, Math.ceil((VENTANA_TANDA_MS - transcurrido) / 1000));
      return {
        espera,
        mensaje: `Una tanda cada ${RETRY_TANDA_SEG} segundos por cliente: espera ${espera} s.`,
      };
    }
    // Sin esta poda, una IP nueva por petición engordaría el mapa sin tope.
    if (ultimaTanda.size >= MAXIMO_IPS) {
      for (const [clave, marca] of ultimaTanda) {
        if (ahora - marca >= VENTANA_TANDA_MS) ultimaTanda.delete(clave);
      }
      if (ultimaTanda.size >= MAXIMO_IPS) ultimaTanda.clear();
    }
    ultimaTanda.set(ip, ahora);
    tandasDelProceso += 1;
    return null;
  };

  // El plan de ejemplo se guarda al arrancar si se puede. Si el volumen no admite
  // escritura el servidor tiene que arrancar igual: `/` se sirve de memoria. Con
  // `restart: unless-stopped`, morir aquí sería un bucle de reinicios.
  if (planes.escribible) {
    try {
      recordarPlan(planes, PLAN_DEMO.id, PLAN_DEMO);
    } catch {
      // El disco falló en el arranque: queda el modo lectura y publicar dará 503.
    }
  }
  const servidor = createServer((req, res) => {
    for (const [nombre, valor] of Object.entries(CABECERAS_SEGURAS)) res.setHeader(nombre, valor);
    void atender(req, res, planes, {
      transporte,
      ip: ipDelCliente(req, trasProxy),
      cobrar: cobrarTanda,
    }).catch((error: unknown) => {
      console.error("atelier: fallo atendiendo", req.url, error);
      if (!res.headersSent) texto(res, 500, "Error interno.");
    });
  });
  return servidor;
}

const ejecutadoDirectamente =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (ejecutadoDirectamente) {
  crearServidor().listen(PUERTO, () => {
    console.log(`atelier escuchando en http://localhost:${PUERTO}`);
    console.log(`publicada de ejemplo: http://localhost:${PUERTO}/p/${PLAN_DEMO.id}`);
  });
}
