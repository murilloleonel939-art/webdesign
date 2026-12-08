// Puente al replicador: lo que el estudio necesita de él, y nada más.
//
// Tres funciones y una regla: la elección de referencias es determinista (mejor
// nota técnica, sin repetir dominio), la captura del esqueleto abre Chromium una
// vez por referencia, y la aplicación —la que corre cada vez que el cliente
// edita— no abre nada. El editor recomponer es instantáneo porque de aquí no
// sale ningún navegador.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// El replicador se resuelve desde la configuración (`cfg.replicador`); en local
// cuelga de la raíz de proyectos y en la imagen Docker se copia aparte.
export async function moduloReplicador(cfg) {
  if (!cfg?.replicador) throw new Error('no tengo la carpeta del replicador (REPLICADOR_DIR)');
  const ruta = path.join(cfg.replicador, 'lib', 'esqueleto.mjs');
  if (!fs.existsSync(ruta)) throw new Error(`el replicador no está en ${ruta}`);
  return import(pathToFileURL(ruta).href);
}

export const NOMBRE_ESQUELETO = 'esqueleto';

// El dominio sin `www.`: es lo que se imprime en la página de opciones y en el
// informe para decir de qué página es la réplica.
export function dominioDe(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

export const rutaDelEsqueleto = (directorioPropuesta) => path.join(directorioPropuesta, NOMBRE_ESQUELETO);

export const hayEsqueleto = (directorioPropuesta) =>
  fs.existsSync(path.join(rutaDelEsqueleto(directorioPropuesta), 'plantilla.html'));

// Las fotos de una obra pueden estar en dos sitios: las que subió el cliente (en
// la carpeta de la obra) y las de la biblioteca del estudio. Se buscan en ese
// orden, igual que al componer con el generador.
export function carpetasDeFotos(cfg, directorioObra) {
  return [path.join(directorioObra, 'img'), cfg.biblioteca].filter(Boolean);
}

// Fase 1 + fase 2 sin más: captura el esqueleto de una página real y lo rellena
// con nuestro brief. Devuelve lo que `componerObra` devuelve de una plantilla,
// con la diferencia de que la composición no la decidimos nosotros: la decidió
// la referencia.
export async function replicarPropuesta({ cfg, url, destino, brief, carpetas, ancho = 1440, alto = 900 }) {
  const { capturarEsqueleto, aplicarEnCarpeta } = await moduloReplicador(cfg);
  const esqueleto = rutaDelEsqueleto(destino);

  const capturado = await capturarEsqueleto({ url, destino: esqueleto, ancho, alto });
  const aplicado = aplicarEnCarpeta({ esqueleto, brief, fotos: carpetas, destino });

  return {
    directorio: aplicado.directorio,
    index: aplicado.index,
    archivos: aplicado.fotos,
    // Una réplica no tiene nuestras secciones ni nuestro orden: tiene los de la
    // referencia. Se deja vacío a propósito en vez de inventar los del molde.
    secciones: [],
    orden: [],
    meta: {
      nombre: `replica:${capturado.esqueleto?.referencia?.dominio || 'referencia'}`,
      rejilla: 'la de la referencia',
      descripcion: `Réplica de ${capturado.esqueleto?.referencia?.dominio || url}`,
      tipografia: null,
    },
    referencia: capturado.esqueleto?.referencia || { url, dominio: null },
    esqueleto: { huella: capturado.esqueleto?.huella || null },
  };
}

// Fase 2 sola: rellena un esqueleto que ya está en disco. Es lo que corre al
// guardar una edición. Sin navegador, sin red.
export async function aplicarReplica({ cfg, destino, brief, carpetas }) {
  const { aplicarEnCarpeta } = await moduloReplicador(cfg);
  const esqueleto = rutaDelEsqueleto(destino);
  const aplicado = aplicarEnCarpeta({ esqueleto, brief, fotos: carpetas, destino });
  return {
    directorio: aplicado.directorio,
    index: aplicado.index,
    archivos: aplicado.fotos,
    secciones: [],
    orden: [],
    meta: {
      nombre: 'replica',
      rejilla: 'la de la referencia',
      descripcion: 'edición aplicada sobre la réplica',
      tipografia: null,
    },
  };
}
