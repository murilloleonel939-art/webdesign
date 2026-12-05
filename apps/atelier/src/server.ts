// Servidor propio de Atelier: Node `http`, sin Postgres y sin sesión.
//   GET  /            → la app (React) con la página de ejemplo ya generada
//   GET  /p/:id       → el sitio publicado, HTML autocontenido
//   POST /api/publicar→ deja el plan en memoria para que `/p/:id` lo sirva
//   GET  /fotos/:x    → las fotos reales de `public/fotos/`
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import estilos from "./lienzo/estilos.css";
import { Pagina } from "./lienzo/Pagina.tsx";
import { PLAN_DEMO } from "./demo.ts";
import {
  documentoPublicado,
  escaparHtml,
  esFotoValida,
  sonCandidatasValidas,
  textoNoPublicable,
  urlEnlaceSegura,
} from "./motor/index.ts";
import type { Plan } from "./motor/index.ts";

const PUERTO = Number(process.env.PORT ?? 4400);

/** La hoja se sirve por la misma ruta que declara el HTML: una sola constante. */
export const RUTA_ESTILOS = "/estilos.css";

/**
 * Las publicadas viven en memoria: como no hay base de datos, el servidor se
 * protege solo. Tope de planes y tope de bytes, con expulsión de la más antigua
 * (`Map` conserva el orden de inserción, así que la primera clave es la más vieja).
 */
const MAXIMO_PLANES = 200;
const MAXIMO_BYTES = 8 * 1024 * 1024;
type Hoja = { plan: Plan; bytes: number };
const planes = new Map<string, Hoja>();
let bytesPlanes = 0;

function recordarPlan(id: string, plan: Plan): void {
  const bytes = Buffer.byteLength(JSON.stringify(plan));
  planes.set(id, { plan, bytes });
  bytesPlanes += bytes;
  // La publicada de ejemplo no se expulsa: `/` y su enlace no deben romperse.
  while ((planes.size > MAXIMO_PLANES || bytesPlanes > MAXIMO_BYTES) && planes.size > 1) {
    const masVieja = [...planes.keys()].find((clave) => clave !== PLAN_DEMO.id);
    if (masVieja === undefined) break;
    bytesPlanes -= planes.get(masVieja)?.bytes ?? 0;
    planes.delete(masVieja);
  }
}

recordarPlan(PLAN_DEMO.id, PLAN_DEMO);

/** Lo que se acepta publicar: el plan entero. El id no lo elige el cliente. */
const ID_VALIDO_MAX = 80;
const ID_VALIDO = new RegExp(`^[a-z0-9][a-z0-9-]{0,${ID_VALIDO_MAX - 1}}$`);
const CUERPO_MAXIMO = 512 * 1024;

/** El id de publicación lo pone el servidor: slug saneado + 6 hex aleatorios. */
const ALEATORIO = 6;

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

function idDePublicacion(slug: string): string {
  const base = sanearSlug(slug);
  for (;;) {
    const id = `${base}-${randomBytes(ALEATORIO / 2).toString("hex")}`;
    if (!planes.has(id)) return id;
  }
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function todosTexto(crudo: Record<string, unknown>, campos: string[]): boolean {
  return campos.every((campo) => typeof crudo[campo] === "string");
}

/**
 * El plan viene del navegador: se comprueba campo a campo antes de servirlo.
 * El `id` no entra en la comprobación: el de publicación lo genera el servidor.
 */
function esPlanPublicable(crudo: unknown): crudo is Omit<Plan, "id"> {
  if (!esObjeto(crudo)) return false;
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
  return Array.isArray(omitidas);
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

/** Cascarón de la app: el plan viaja como JSON y React pinta la página sobre él. */
function paginaApp(plan: Plan): string {
  const datos = JSON.stringify(plan).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Atelier · ${escaparHtml(plan.datos.nombre)}</title>
<meta name="description" content="${escaparHtml(plan.copy.entradilla)}">
<link rel="stylesheet" href="${RUTA_ESTILOS}">
</head>
<body>
<div id="raiz"></div>
<script type="application/json" id="datos-plan">${datos}</script>
<script type="module" src="/cliente.js"></script>
</body>
</html>
`;
}

/** Las fotos se sirven desde `public/fotos/`, junto al paquete compilado. */
const FOTOS = new URL("../public/fotos/", import.meta.url);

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
): void {
  res.writeHead(estado, {
    "content-type": tipo,
    "content-length": Buffer.byteLength(cuerpo),
    "cache-control": cache,
  });
  res.end(cuerpo);
}

function texto(res: ServerResponse, estado: number, mensaje: string): void {
  enviar(res, estado, "text/plain; charset=utf-8", `${mensaje}\n`);
}

async function atender(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const ruta = url.pathname;

  if (req.method === "POST" && ruta === "/api/publicar") {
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
    if (!esPlanPublicable(crudo)) {
      texto(res, 400, "El plan no tiene la forma de un sitio publicado.");
      return;
    }
    // El id lo pone el servidor, nunca el cliente: el `id` que venga se descarta.
    const plan: Plan = { ...crudo, id: sanearSlug(crudo.datos.slug) };
    const id = idDePublicacion(plan.id);
    recordarPlan(id, plan);
    enviar(res, 200, "application/json; charset=utf-8", JSON.stringify({ id, enlace: `/p/${id}` }));
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    texto(res, 405, "Atelier solo responde a GET, salvo /api/publicar.");
    return;
  }

  if (ruta === "/") {
    enviar(res, 200, "text/html; charset=utf-8", paginaApp(PLAN_DEMO));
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
    let id: string;
    try {
      id = decodeURIComponent(ruta.slice(3));
    } catch {
      texto(res, 404, "URI mal codificada.");
      return;
    }
    const hoja = planes.get(id);
    if (hoja === undefined) {
      texto(res, 404, "Ese sitio no está publicado en este proceso.");
      return;
    }
    const plan = hoja.plan;
    const html = documentoPublicado({
      titulo: `${plan.datos.nombre} · ${plan.oficio}`,
      descripcion: plan.copy.entradilla,
      css: estilos,
      id: plan.id,
      // Sin JSX en un `.ts`: se crea el elemento a mano.
      cuerpo: renderToStaticMarkup(createElement(Pagina, { plan })),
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

export function crearServidor() {
  return createServer((req, res) => {
    for (const [nombre, valor] of Object.entries(CABECERAS_SEGURAS)) res.setHeader(nombre, valor);
    void atender(req, res).catch((error: unknown) => {
      console.error("atelier: fallo atendiendo", req.url, error);
      if (!res.headersSent) texto(res, 500, "Error interno.");
    });
  });
}

const ejecutadoDirectamente =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (ejecutadoDirectamente) {
  crearServidor().listen(PUERTO, () => {
    console.log(`atelier escuchando en http://localhost:${PUERTO}`);
    console.log(`publicada de ejemplo: http://localhost:${PUERTO}/p/${PLAN_DEMO.id}`);
  });
}
