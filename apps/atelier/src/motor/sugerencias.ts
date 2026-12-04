// Sugerencias por reglas sobre la página ya generada. Cada una es un cambio
// aplicable en un clic: no hay consejo sin acción.
import { direccionPara } from "./direcciones.ts";
import { conEnlace, conParche } from "./ediciones.ts";
import { elegirFotos } from "./fotos.ts";
import { platosDe, totalPlatos } from "./carta.ts";
import { anclaDe, seccionPresente } from "./plan.ts";
import type { AccionSugerencia, Ediciones, Impacto, Plan, SeccionId, Sugerencia } from "./tipos.ts";

const ORDEN_IMPACTO: Record<Impacto, number> = { alta: 0, media: 1, baja: 2 };

/** Recorta el titular a `maximo` caracteres sin cortar palabras ni dejar adornos. */
export function acortarTitular(titular: string, maximo = 56): string {
  const limpio = titular.trim().replace(/\s+/g, " ");
  if (limpio.length <= maximo) return limpio;

  const corte = limpio.slice(0, maximo);
  const ultimoEspacio = corte.lastIndexOf(" ");
  const recortado = ultimoEspacio > 20 ? corte.slice(0, ultimoEspacio) : corte;
  return recortado.replace(/[\s,;:—–-]+$/u, "");
}

/** La primera frase de un texto, sin adornos: lo que cabe en la portada. */
export function primeraFrase(texto: string): string {
  const limpio = texto.trim().replace(/\s+/g, " ");
  const corte = /[.!?](\s|$)/.exec(limpio);
  if (corte === null) return limpio;
  return limpio.slice(0, corte.index + 1).trim();
}

/** Cuenta frases de verdad: los puntos de «6:30» o de «300.214» no separan nada. */
export function contarFrases(texto: string): number {
  const limpio = texto.trim().replace(/\s+/g, " ");
  if (limpio === "") return 0;
  const senales = limpio.match(/[.!?](?=\s|$)/g);
  return (senales?.length ?? 0) > 0 ? (senales?.length ?? 0) : 1;
}

function sinContenido(plan: Plan, id: SeccionId): boolean {
  switch (id) {
    case "portada":
      return plan.copy.titular.trim() === "";
    case "barra":
      return totalPlatos(plan.carta) === 0;
    case "local":
      return plan.copy.localParrafos.every((parrafo) => parrafo.trim() === "");
    case "horario":
      return plan.datos.horario.length === 0 && plan.datos.direccion === "";
    case "frase":
      return plan.datos.testimonio === null;
    case "cierre":
      return plan.copy.cierre.titulo.trim() === "" && plan.copy.cierre.accion.trim() === "";
    case "cabecera":
      return plan.datos.nombre.trim() === "";
  }
}

/**
 * Sugerencias ordenadas por impacto (alto primero). Las de falta de dato van primero
 * porque son las que el cliente puede resolver sin tocar el diseño.
 */
export function sugerencias(plan: Plan): Sugerencia[] {
  const lista: Sugerencia[] = [];

  if (plan.datos.horario.length === 0) {
    lista.push({
      id: "falta-horario",
      regla: "falta-horario",
      texto: "A tu página le falta el horario. Es lo que más se pregunta antes de ir.",
      impacto: "alta",
      accion: { tipo: "pedir-dato", campo: "horario", pregunta: "¿Qué días y a qué horas abres?" },
    });
  }

  if (plan.datos.direccion === "") {
    lista.push({
      id: "falta-direccion",
      regla: "falta-direccion",
      texto: "Sin dirección, la sección de sitio no se puede pintar.",
      impacto: "alta",
      accion: { tipo: "pedir-dato", campo: "direccion", pregunta: "¿En qué dirección queda el local?" },
    });
  }

  if (plan.datos.telefono === "") {
    lista.push({
      id: "falta-telefono",
      regla: "falta-telefono",
      texto: "La cabecera pide un teléfono al que responder. Ahora mismo no hay ninguno.",
      impacto: "alta",
      accion: { tipo: "pedir-dato", campo: "telefono", pregunta: "¿A qué número te llaman?" },
    });
  }

  const sinPrecio = platosDe(plan.carta).filter((plato) => plato.precio === null);
  if (sinPrecio.length > 0) {
    lista.push({
      id: "precios-sin-precio",
      regla: "precios-sin-precio",
      texto: `Hay ${sinPrecio.length} platos en la barra sin precio. Se numeran y la lista queda pareja.`,
      impacto: "media",
      accion: { tipo: "numerar-precios", platos: sinPrecio.map((plato) => plato.nombre) },
    });
  }

  const fraseEntradilla = primeraFrase(plan.copy.entradilla);
  if (
    contarFrases(plan.copy.entradilla) >= 2 &&
    fraseEntradilla.length >= 20 &&
    fraseEntradilla !== plan.copy.entradilla.trim()
  ) {
    lista.push({
      id: "entradilla-dos-frases",
      regla: "entradilla-dos-frases",
      texto: "La entradilla dice dos cosas a la vez y en la portada solo cabe una. Se queda la primera frase.",
      impacto: "media",
      accion: { tipo: "acortar-entradilla", propuesta: fraseEntradilla },
    });
  }

  const anclaCierre = anclaDe("cierre");
  if (
    seccionPresente(plan, "cierre") &&
    !plan.copy.navegacion.some((enlace) => enlace.ancla === anclaCierre)
  ) {
    lista.push({
      id: "navegacion-sin-cierre",
      regla: "navegacion-sin-cierre",
      texto: "La cabecera termina en «Horario»: el cierre, donde está el botón de escribir, no tiene enlace.",
      impacto: "media",
      accion: { tipo: "anadir-enlace", etiqueta: "Contacto", ancla: anclaCierre },
    });
  }

  if (plan.copy.titular.length > 60) {
    lista.push({
      id: "titular-largo",
      regla: "titular-largo",
      texto: `El titular tiene ${plan.copy.titular.length} caracteres. A 60 se lee entero en la portada.`,
      impacto: "media",
      accion: { tipo: "acortar-titular", propuesta: acortarTitular(plan.copy.titular) },
    });
  }

  if (plan.fotos.length === 1 && plan.fotos[0] !== undefined) {
    const propuestas = elegirFotos(plan.sector, direccionPara(plan.sector));
    lista.push({
      id: "una-sola-foto",
      regla: "una-sola-foto",
      texto: `Con una sola foto la página se queda coja. Estas tres son del mismo oficio que ${plan.fotos[0].alt.toLowerCase()}.`,
      impacto: "media",
      accion: { tipo: "anadir-fotos", claves: propuestas.map((foto) => foto.clave) },
    });
  }

  for (const seccion of plan.secciones) {
    if (sinContenido(plan, seccion.id)) {
      lista.push({
        id: `retirar-${seccion.id}`,
        regla: "seccion-sin-trabajo",
        texto: `«${seccion.titulo}» está en la página sin contenido. Se retira hasta que haya algo que decir.`,
        impacto: "media",
        accion: { tipo: "retirar-seccion", seccion: seccion.id },
      });
    }
  }

  const platos = totalPlatos(plan.carta);
  const columnas = platos === 4 ? 2 : platos === 8 ? 4 : 0;
  if (seccionPresente(plan, "barra") && columnas > 0 && plan.reticulaCarta !== columnas) {
    lista.push({
      id: "reticula-huerfana",
      regla: "reticula-huerfana",
      texto: `La barra tiene ${platos} platos: se reparten en ${columnas} columnas para que no quede ninguno huérfano.`,
      impacto: "baja",
      accion: { tipo: "reticula", columnas },
    });
  }

  return lista.sort((a, b) => ORDEN_IMPACTO[a.impacto] - ORDEN_IMPACTO[b.impacto]);
}

/** «Lunes a sábado, 7:00 — 19:00» → día y horas. Sin coma, todo el texto son horas. */
function partirHorario(respuesta: string): { dia: string; horas: string } {
  const limpio = respuesta.trim().replace(/\s+/g, " ");
  const corte = limpio.indexOf(",");
  if (corte === -1) return { dia: "", horas: limpio };
  return { dia: limpio.slice(0, corte).trim(), horas: limpio.slice(corte + 1).trim() };
}

function mediana(valores: number[]): number | null {
  if (valores.length === 0) return null;
  const orden = [...valores].sort((a, b) => a - b);
  const mitad = Math.floor(orden.length / 2);
  const centro = orden[mitad];
  if (centro === undefined) return null;
  if (orden.length % 2 === 1) return centro;
  const anterior = orden[mitad - 1];
  return anterior === undefined ? centro : Math.round((anterior + centro) / 2);
}

/** El precio de referencia de una familia: su mediana, o la de la carta entera. */
function precioDeReferencia(plan: Plan, indiceFamilia: number): number | null {
  const precios = (platos: { precio: number | null }[]): number[] =>
    platos.flatMap((plato) => (plato.precio === null ? [] : [plato.precio]));
  const familia = plan.carta.familias[indiceFamilia];
  const deFamilia = familia === undefined ? [] : precios(familia.platos);
  return deFamilia.length > 0 ? mediana(deFamilia) : mediana(precios(platosDe(plan.carta)));
}

/** Los platos sin precio se numeran como los de al lado: no se inventa una cifra. */
function parchesDePrecios(plan: Plan, nombres: string[]): Record<string, string> {
  const parches: Record<string, string> = {};
  plan.carta.familias.forEach((familia, f) => {
    const referencia = precioDeReferencia(plan, f);
    if (referencia === null) return;
    familia.platos.forEach((plato, p) => {
      if (plato.precio !== null || !nombres.includes(plato.nombre)) return;
      parches[`carta.familias.${f}.platos.${p}.precio`] = String(referencia);
    });
  });
  return parches;
}

/** La respuesta del cliente, ya convertida en parche. Vacía no escribe nada. */
function aplicarDato(
  ediciones: Ediciones,
  accion: Extract<AccionSugerencia, { tipo: "pedir-dato" }>,
  respuesta: string,
): Ediciones {
  const valor = respuesta.trim();
  if (valor === "") return ediciones;
  if (accion.campo === "direccion") return conParche(ediciones, "datos.direccion", valor);
  if (accion.campo === "telefono") return conParche(ediciones, "datos.telefonoTexto", valor);

  const { dia, horas } = partirHorario(valor);
  let siguiente = ediciones;
  if (dia !== "") siguiente = conParche(siguiente, "datos.horario.0.dia", dia);
  if (horas !== "") siguiente = conParche(siguiente, "datos.horario.0.horas", horas);
  return siguiente;
}

/**
 * Aplica una sugerencia: devuelve las ediciones que la dejan hecha. Es idempotente,
 * así el botón se puede pulsar dos veces sin duplicar secciones ni parches.
 */
export function aplicarSugerencia(
  plan: Plan,
  ediciones: Ediciones,
  sugerencia: Sugerencia,
  respuesta = "",
): Ediciones {
  const accion = sugerencia.accion;
  switch (accion.tipo) {
    case "pedir-dato":
      return aplicarDato(ediciones, accion, respuesta);
    case "acortar-titular":
      return conParche(ediciones, "copy.titular", accion.propuesta);
    case "acortar-entradilla":
      return conParche(ediciones, "copy.entradilla", accion.propuesta);
    case "anadir-enlace":
      return conEnlace(ediciones, accion.etiqueta, accion.ancla);
    case "anadir-fotos":
      return accion.claves.length === 0 ? ediciones : { ...ediciones, fotosCompletas: true };
    case "retirar-seccion": {
      const retiradas = ediciones.retiradas.includes(accion.seccion)
        ? ediciones.retiradas
        : [...ediciones.retiradas, accion.seccion];
      return { ...ediciones, retiradas };
    }
    case "reticula":
      return { ...ediciones, columnas: accion.columnas };
    case "numerar-precios": {
      let siguiente = ediciones;
      for (const [clave, valor] of Object.entries(parchesDePrecios(plan, accion.platos))) {
        siguiente = conParche(siguiente, clave, valor);
      }
      return siguiente;
    }
  }
}
