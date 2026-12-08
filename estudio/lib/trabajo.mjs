// El trabajo largo: descubrir, medir, elegir, fotografiar, escribir y publicar.
//
// Corre en segundo plano. El POST que lo dispara termina enseguida; el cliente ve
// el estado en la página y la página se refresca sola. La decisión está tomada
// así porque descubrir y medir seis sitios tarda minutos y una petición HTTP que
// espera todo eso deja al navegador colgado y sin señal de vida.

import fs from 'node:fs';
import path from 'node:path';

import { LIMITES } from './config.mjs';
import { buscar } from './busqueda.mjs';
import { candidatosDe, consultasDe } from './descubrir.mjs';
import { elegirEstructura } from './estructura.mjs';
import { conseguirFotos } from './fotos.mjs';
import { coincidenciaDeTono, inspeccionarUrl, veredictoDeInspeccion } from './inspeccion.mjs';
import { medirEnSerie, medirUrl } from './medir.mjs';
import { componerObra, slugDisponible, unirBrief } from './obra.mjs';
import { cargarSkill, nombreEsProvisional } from './conversacion.mjs';
import { datosDeEjemplo } from './contacto.mjs';
import { pedirContenido } from './contenido.mjs';
import { pedidoDe } from './pedido.mjs';
import { FORMULA_NOTA_COMERCIAL, capturaDeReferencia, capturarObra, juzgarObra, notaComercialDe } from './juicio.mjs';
import { llamarModelo } from './modelo.mjs';
import { paletasDe } from './paletas.mjs';
import { carpetasDeFotos, dominioDe, replicarPropuesta } from './replica.mjs';
import {
  paginaOpciones,
  propuestasDe,
  resumenPropuestas,
  rutaDeCapturaDeReferencia,
  rutaDePropuesta,
} from './propuestas.mjs';
import { marcaDeTiempo, texto } from './util.mjs';

export const FASES = {
  encolado: 'Preparando el trabajo',
  descubriendo: 'Buscando referencias del sector',
  midiendo: 'Midiendo los sitios encontrados',
  eligiendo: 'Eligiendo la estructura',
  fotos: 'Buscando fotos con licencia',
  escribiendo: 'Escribiendo el contenido',
  publicando: 'Construyendo la página',
  listo: 'Publicada',
  error: 'Se detuvo',
};

// Calcula el estado de medición y la frase descriptiva. Son tres números porque
// son tres cosas distintas: los candidatos encontrados, los que se llegaron a
// intentar (el tope corta la lista) y los que se midieron bien. Restar candidatos
// menos medidos contaba como fallidos los que nunca se intentaron.
export function estadoMedicion(numCandidatos, numIntentados, numMedicionesOk) {
  const candidatos = Math.max(0, Number(numCandidatos) || 0);
  const intentados = Math.max(0, Number(numIntentados) || 0);
  const bien = Math.max(0, Number(numMedicionesOk) || 0);
  const noIntentados = Math.max(0, candidatos - intentados);
  const fallidos = Math.max(0, intentados - bien);
  const porElTope = noIntentados
    ? `${noIntentados} no se intentaron por el tope de ${intentados} mediciones.`
    : '';

  if (candidatos === 0) {
    return {
      estado: 'sin_candidatos',
      frase:
        'No se pudo consultar ningún buscador, así que no hay referencias medidas. La página se generó solo con lo que dijo el cliente; no se inventó ninguna referencia.',
    };
  }
  if (intentados === 0) {
    return {
      estado: 'candidatos_sin_medicion',
      frase: `Se encontraron ${candidatos} candidatos, pero no se intentó medir ninguno. La página sale solo del encargo.`,
    };
  }
  if (bien === 0) {
    return {
      estado: 'candidatos_sin_medicion',
      frase:
        `Se encontraron ${candidatos} candidatos, pero ninguno se pudo medir (${intentados} intentados).` +
        `${porElTope ? ` ${porElTope}` : ''} La página sale solo del encargo.`,
    };
  }
  if (fallidos === 0 && noIntentados === 0) {
    return {
      estado: 'completa',
      frase: `Se midieron los ${bien} candidatos sin errores.`,
    };
  }
  if (fallidos === 0) {
    return {
      estado: 'medicion_parcial',
      frase:
        `De ${candidatos} candidatos, ${bien} se midieron correctamente; ` +
        `los otros ${noIntentados} no se intentaron por el tope de ${intentados} mediciones.`,
    };
  }
  if (noIntentados === 0) {
    return {
      estado: 'medicion_parcial',
      frase: `De ${candidatos} candidatos, ${bien} se midieron correctamente y ${fallidos} fallaron.`,
    };
  }
  return {
    estado: 'medicion_parcial',
    frase:
      `De ${candidatos} candidatos, ${bien} se midieron correctamente, ` +
      `${fallidos} fallaron y ${noIntentados} no se intentaron por el tope de ${intentados} mediciones.`,
  };
}

export function trabajoNuevo() {
  return {
    fase: 'encolado',
    detalle: FASES.encolado,
    iniciado_en: marcaDeTiempo(),
    actualizado_en: marcaDeTiempo(),
    consultas: [],
    motores: [],
    referencias: [],
    mediciones: [],
    descartes: [],
    estructura: null,
    fotos: [],
    aviso: null,
    error: null,
    motivos: [],
  };
}

// Motivos tal como se enseñan fuera del registro: la ruta, el motivo y el texto
// que lo disparó, recortado. Enteros viven en el informe; en el estado HTTP no
// tiene sentido arrastrar un párrafo entero.
export const RECORTE_MOTIVO = 200;
export const motivosVisibles = (motivos) =>
  (Array.isArray(motivos) ? motivos : []).map((m) => ({
    ruta: m?.ruta ?? null,
    motivo: m?.motivo ?? null,
    texto: m?.texto ? String(m.texto).slice(0, RECORTE_MOTIVO) : null,
  }));

// Dependencias inyectables: los tests ejercitan la secuencia sin red, modelo ni
// Chromium.
export function dependencias(cfg) {
  // La captura de cada referencia medida se guarda aquí. No cuesta un Chromium
  // más: el PNG ya lo escribió el calificador y solo se copia antes de que la
  // corrida borre su carpeta. Sin esta copia no habría con qué comparar la obra.
  const capturasDeReferencias = path.join(cfg.mediciones, 'capturas');

  return {
    buscar: (args) => buscar({ ...args, claves: cfg.busqueda }),
    // Lectura de la candidata por HTTP, sin navegador: qué es la página (tienda
    // o landing), si está al día y qué tono tiene. Una petición por URL.
    inspeccionarUrl: (args) => inspeccionarUrl(args),
    medirEnSerie: (urls, opciones) => medirEnSerie(urls, { cfg, capturaCarpeta: capturasDeReferencias, ...opciones }),
    conseguirFotos: (args) => conseguirFotos({ cfg, ...args }),
    componerObra: (args) => componerObra({ cfg, ...args }),
    // Réplica de una página real: captura del esqueleto (una vez, con Chromium)
    // y aplicación sin navegador. Los tests la inyectan falsa; si no está, la
    // propuesta sale con plantilla y el informe lo dice.
    replicarPropuesta: (args) => replicarPropuesta({ cfg, ...args }),
    pedirContenido: (args) => pedirContenido({ cfg, ...args }),
    llamarModelo: (args) => llamarModelo(cfg.modelo, args),
    // La obra se mide con el mismo medidor que las referencias, apuntando a la
    // URL con la que este mismo servidor la sirve.
    capturarObra: (args) => capturarObra({ ...args, medir: (opciones) => medirUrl({ ...opciones, cfg }) }),
    // El juicio visual es opcional: sin juez válido devuelve error y el informe
    // se escribe igual.
    juzgarObra: async (args) => {
      const referencia = args.referencia || null;
      let modulo = null;
      try {
        modulo = await import(path.join(cfg.calificador || '', 'lib', 'juez.mjs'));
      } catch (error) {
        return {
          obra: { error: `Sin juez disponible: ${error.message}` },
          contra_referencia: null,
          referencia_url: referencia?.url ?? null,
        };
      }
      return juzgarObra({
        ...args,
        cfg,
        // Tres pasadas por obra, en serie. El número vive en LIMITES para poder
        // bajarlo a 1 en pruebas sin tocar el juez.
        juzgar: (captura) => modulo.juzgar(captura, { pasadas: LIMITES.pasadas_juicio }),
        comparar: (a, b) => modulo.comparar(a, b),
        referencia: referencia ? { url: referencia.url, captura: capturaDeReferencia(cfg, referencia) } : null,
      });
    },
  };
}

// Cuánto puede pesar el tono frente a la nota técnica. La nota vale de 1 a 10 y
// la coincidencia de tono de -1 a 1: con 1.5, una página que grita cuando se
// pidió sobriedad pierde más de lo que gana por tener medio punto más de nota.
export const PESO_TONO = 1.5;

// Qué referencias se replican y en qué orden. Determinista: la nota técnica más
// la coincidencia con el tono pedido, sin repetir dominio, y a igualdad, por URL.
// Nada de modelo aquí: la nota la puso el calificador y el tono lo midió la
// inspección del HTML.
export function referenciasParaReplicar(mediciones, cuantas = 3, { tono = null, inspecciones = null } = {}) {
  const validas = (Array.isArray(mediciones) ? mediciones : []).filter(
    (m) => m && m.ok && typeof m.nota === 'number' && dominioDe(m.url)
  );

  const inspeccionDe = (url) => {
    if (!inspecciones) return null;
    if (typeof inspecciones.get === 'function') return inspecciones.get(url) || null;
    return inspecciones[url] || null;
  };

  // «neutro» no ordena nada: sin tono pedido, manda la nota y solo la nota.
  const peso = tono && tono !== 'neutro' ? PESO_TONO : 0;
  const puntos = (medicion) =>
    medicion.nota + peso * coincidenciaDeTono(inspeccionDe(medicion.url), tono);

  const ordenadas = [...validas].sort(
    (a, b) => puntos(b) - puntos(a) || String(a.url).localeCompare(String(b.url))
  );

  const salida = [];
  const vistos = new Set();
  for (const medicion of ordenadas) {
    const host = dominioDe(medicion.url);
    if (vistos.has(host)) continue;
    vistos.add(host);
    salida.push({
      url: medicion.url,
      dominio: host,
      nota: medicion.nota,
      tono: redondearTono(coincidenciaDeTono(inspeccionDe(medicion.url), tono)),
    });
    if (salida.length >= cuantas) break;
  }
  return salida;
}

const redondearTono = (valor) => (Number.isFinite(valor) ? valor : 0);

// La frase que dice, con nombres, qué propuesta es réplica y cuál es plantilla.
export function fraseDeOrigenes(propuestas) {
  const trozos = (Array.isArray(propuestas) ? propuestas : []).map((p) => {
    if (p?.origen === 'replica') return `${p.letra} es réplica de ${p.referencia_dominio || p.referencia_url}`;
    return `${p?.letra || '?'} es plantilla${p?.motivo_origen ? ` porque ${p.motivo_origen}` : ''}`;
  });
  return trozos.length ? `${trozos.join('; ')}.` : '';
}

// Lo que el informe dice de la captura de la propia obra. Va con el juicio para
// que un fallo del medidor no se lea como "no hubo nada que decir".
export function diagnosticoDeCaptura(captura) {
  return {
    ok: Boolean(captura?.ok),
    intentada: Boolean(captura?.intentada),
    url: captura?.url || null,
    nota: typeof captura?.nota === 'number' ? captura.nota : null,
    error: captura?.ok ? null : captura?.error || 'No se capturó la obra.',
  };
}

// Debajo de esta nota comercial la página no es apta para entregar a un cliente.
// Es un umbral, no una nota: 6.5 en la escala de 0 a 10 del juez.
export const UMBRAL_APTO = 6.5;

// Dentro de esta distancia del umbral la nota está en el borde: la decisión
// depende de una décima y el juez, entre pasadas, se mueve más que eso. No se
// cambia el veredicto — se dice que está en el borde.
export const MARGEN_BORDE = 0.3;

// Las dos notas juntas y con nombre, para que el informe no pueda decir 9.2 y
// esconder un 4 de confianza. `apto` es tri-estado a propósito: `null` significa
// "no hubo juicio", que no es lo mismo que "no apta".
//
// La media de las pasadas es lo que decide `apto`; la dispersión y la marca de
// inestabilidad viajan al lado para que el informe pueda decir que el veredicto
// es de fiar o que hay que repetirlo.
export function aptitud({
  notaTecnica = null,
  notaComercial = null,
  motivo = null,
  pasadasOk = null,
  dispersion = null,
  inestable = false,
  ejesInestables = [],
} = {}) {
  const tecnica = typeof notaTecnica === 'number' && !Number.isNaN(notaTecnica) ? notaTecnica : null;
  const comercial = typeof notaComercial === 'number' && !Number.isNaN(notaComercial) ? notaComercial : null;
  const apto = comercial === null ? null : comercial >= UMBRAL_APTO;
  const pasadas = typeof pasadasOk === 'number' && pasadasOk > 0 ? Math.floor(pasadasOk) : null;
  const porEje = dispersion && typeof dispersion === 'object' ? { ...dispersion } : null;
  const dispersiones = porEje ? Object.values(porEje).filter((valor) => typeof valor === 'number') : [];

  return {
    nota_tecnica: tecnica,
    nota_comercial: comercial,
    apto,
    umbral: UMBRAL_APTO,
    formula: FORMULA_NOTA_COMERCIAL,
    // De dónde sale la nota: cuántas pasadas la sostienen y cuánto se movieron.
    pasadas_ok: pasadas,
    dispersion: porEje,
    dispersion_maxima: dispersiones.length ? Math.max(...dispersiones) : null,
    en_el_borde: comercial === null ? null : Math.abs(comercial - UMBRAL_APTO) < MARGEN_BORDE,
    inestable: inestable === true,
    ejes_inestables: Array.isArray(ejesInestables) ? ejesInestables.filter(Boolean) : [],
    motivo: apto === null ? motivo || 'Sin juicio visual: no hay nota comercial que sostener.' : null,
  };
}

const decimal = (numero) => (typeof numero === 'number' ? numero.toFixed(1) : 'sin dato');

// La dispersión se cuenta en puntos enteros casi siempre: "2 en confianza" se lee
// mejor que "2.0 en confianza", y una décima se sigue viendo cuando toca.
const punto = (numero) => (Number.isInteger(numero) ? String(numero) : numero.toFixed(1));

// De dónde sale la nota comercial y cuánto bailó: "en 3 pasadas (dispersión
// máxima 2 en confianza)". Con una sola pasada se dice que es una muestra.
function procedencia({ pasadas_ok: pasadas, dispersion_maxima: maxima, ejes_inestables: ejes }) {
  if (!pasadas) return '';
  if (pasadas === 1) return ' en 1 pasada (muestra única)';
  if (typeof maxima !== 'number' || maxima === 0) return ` en ${pasadas} pasadas (sin dispersión)`;
  const culpables = Array.isArray(ejes) && ejes.length ? ` en ${ejes.join(', ')}` : '';
  return ` en ${pasadas} pasadas (dispersión máxima ${punto(maxima)}${culpables})`;
}

// La frase que se lee en el informe y en el mensaje al cliente. La nota técnica
// y la comercial van juntas: una sola de las dos cuenta media verdad.
export function fraseDePuntuacion({
  nota_tecnica,
  nota_comercial,
  apto,
  umbral,
  motivo,
  pasadas_ok,
  dispersion_maxima,
  en_el_borde,
  inestable,
  ejes_inestables,
}) {
  const tecnica = `Nota técnica ${decimal(nota_tecnica)}/10`;
  if (apto === null) {
    return `${tecnica}; sin nota comercial (${motivo}), así que no se declara apta ni no apta.`;
  }

  const comercial = `nota comercial ${decimal(nota_comercial)}/10${procedencia({
    pasadas_ok,
    dispersion_maxima,
    ejes_inestables,
  })}`;

  // A menos de tres décimas del umbral no hay veredicto tajante: la media de las
  // pasadas decide, pero la próxima pasada puede caer al otro lado.
  const parte = en_el_borde
    ? apto
      ? `es apta para entregar (umbral ${umbral}), pero está en el borde: la nota queda a menos de ${MARGEN_BORDE} del umbral.`
      : `no es apta para entregar (umbral ${umbral}): está en el borde, la nota queda a menos de ${MARGEN_BORDE} del umbral. La página se entrega igual.`
    : apto
      ? `es apta para entregar (umbral ${umbral}).`
      : `no es apta para entregar (umbral ${umbral}), aunque la página se entrega igual.`;

  const aviso = inestable
    ? ` El veredicto es inestable: las pasadas del juez no coinciden${
        Array.isArray(ejes_inestables) && ejes_inestables.length ? ` en ${ejes_inestables.join(', ')}` : ''
      }, así que hay que repetir el juicio antes de fiarse de la nota.`
    : '';

  return `${tecnica}; ${comercial}: ${parte}${aviso}`;
}

const avanzar = (sesion, guardar, fase, detalle, extra = {}) => {
  sesion.trabajo = { ...sesion.trabajo, ...extra, fase, detalle, actualizado_en: marcaDeTiempo() };
  guardar(sesion);
};

// Los cuatro ejes del juez, sin rellenar huecos: si uno falta, vale null y el
// informe puede decir que no hay con qué comparar ese eje.
export const EJES_DE_JUEZ = ['impacto', 'promesa', 'confianza', 'contacto'];

export function ejesDe(obra) {
  const salida = {};
  for (const eje of EJES_DE_JUEZ) {
    const valor = obra?.[eje];
    salida[eje] = typeof valor === 'number' && !Number.isNaN(valor) ? valor : null;
  }
  return salida;
}

// Captura y juicio de UNA propuesta. Se repite tres veces por obra —una por
// propuesta— y por eso vive aquí y no dentro del bucle: el error de una no puede
// arrastrar a las otras ni tumbar la publicación.
export async function juicioDePropuesta({ deps, directorio, slug, puerto, propuesta = null, referencia = null }) {
  let resultadoCaptura = {
    ok: false,
    intentada: false,
    url: null,
    nota: null,
    error: `No se intentó capturar la propuesta ${propuesta || 'de la obra'}.`,
  };
  if (typeof deps.capturarObra === 'function') {
    resultadoCaptura = { ...resultadoCaptura, intentada: true };
    try {
      const medida = await deps.capturarObra({ directorio, slug, puerto, propuesta });
      resultadoCaptura = { ...resultadoCaptura, ...(medida || {}), intentada: true };
    } catch (error) {
      resultadoCaptura.error = error && error.message ? error.message : String(error);
    }
  }

  let juicio = null;
  if (typeof deps.juzgarObra === 'function') {
    try {
      juicio = await deps.juzgarObra({ directorio, referencia, propuesta });
    } catch (error) {
      juicio = {
        obra: { error: error && error.message ? error.message : String(error) },
        contra_referencia: null,
        referencia_url: referencia?.url ?? null,
      };
    }
  }

  // `juzgarObra` devuelve null cuando no llegó a haber captura. Ese null mudo
  // era el defecto: el informe tiene que decir que no hubo juicio y por qué.
  const juicioInforme = {
    ...(juicio || { obra: null, contra_referencia: null, referencia_url: referencia?.url ?? null }),
    // Siempre: qué pasó con la captura, aunque el juicio haya salido bien.
    captura: diagnosticoDeCaptura(resultadoCaptura),
  };

  // Dos notas, dos preguntas: la técnica dice si la página está bien hecha
  // (rúbrica del calificador) y la comercial si además convence a quien compra
  // (media ponderada del juez). `apto` no bloquea nada: la página se entrega
  // igual, pero el informe dice la verdad sobre lo que es.
  const obraJuzgada = juicioInforme.obra || {};
  const puntuacion = aptitud({
    notaTecnica: resultadoCaptura?.nota ?? null,
    notaComercial: notaComercialDe(juicioInforme.obra),
    motivo: juicioInforme.obra?.error || (!juicioInforme.obra ? juicioInforme.captura.error : null),
    pasadasOk: obraJuzgada.pasadas_ok ?? null,
    dispersion: obraJuzgada.dispersion ?? null,
    inestable: obraJuzgada.inestable === true,
    ejesInestables: obraJuzgada.ejes_inestables || [],
  });

  return { captura: resultadoCaptura, juicio: juicioInforme, puntuacion };
}

export async function ejecutarTrabajo({ sesion, almacen, cfg, deps = dependencias(cfg) }) {
  const guardar = (s) => almacen.guardar(s);
  const encargo = sesion.encargo;
  const registro = [];

  // Estado de la corrida que se escribe SIEMPRE en informe.json, incluso si aborta.
  let estadoInforme = 'sin_candidatos';
  let medicionesParaInforme = [];
  let directorioInforme = null;
  // Conteos de la corrida para el informe. Son cinco números distintos a
  // propósito: un candidato sin intentar no es una medición fallida.
  let conteos = { total: 0, intentados: 0, no_intentados: 0, ok: 0, fallidas: 0 };
  // Lo que se tiró antes de medir, con motivo y número. Vive fuera del try para
  // que el informe parcial también pueda decirlo.
  let descartesInspeccion = [];
  let pedido = pedidoDe(encargo, sesion?.mensajes || []);

  try {
    // --- a) descubrir ------------------------------------------------------
    // Lo que pidió el cliente manda sobre la búsqueda: la intención se lee de
    // sus mensajes, entra en las consultas y decide qué candidatas se tiran.
    pedido = pedidoDe(encargo, sesion.mensajes);
    const consultas = consultasDe(encargo, { pedido });
    avanzar(sesion, guardar, 'descubriendo', `${FASES.descubriendo} (${consultas.length} consultas)`, {
      consultas: consultas.map((c) => c.q),
    });

    const respuestas = [];
    for (const consulta of consultas) {
      const r = await deps.buscar({ q: consulta.q, num: 10 });
      respuestas.push({ ...r, etiqueta: consulta.etiqueta, q: consulta.q });
      registro.push({ tipo: 'busqueda', consulta: consulta.q, motor: r.motor, resultados: r.resultados.length, error: r.error });
      if (!r.motor) sesion.trabajo.aviso = r.error;
    }

    const { candidatos, descartados, total } = candidatosDe(respuestas, { tope: LIMITES.candidatos });
    const motores = [...new Set(respuestas.map((r) => r.motor).filter(Boolean))];

    // --- a2) leer cada candidata y descartar la que no es lo que se pidió ----
    //
    // Antes se medía todo y se replicaban las de mejor nota: un catálogo de 30
    // tarjetas con precio tiene buena nota técnica y arruina una landing. Aquí
    // se lee el HTML de cada candidata —una petición, sin navegador— y se tira la
    // que es una tienda cuando el encargo pedía una landing, o la que está
    // desactualizada. El descarte va con su motivo y su número.
    const inspecciones = new Map();
    let candidatosVivos = candidatos;
    descartesInspeccion = [];

    if (typeof deps.inspeccionarUrl === 'function' && candidatos.length) {
      const vivos = [];
      for (const candidato of candidatos) {
        let inspeccion = null;
        try {
          inspeccion = await deps.inspeccionarUrl({ url: candidato.url });
        } catch (error) {
          inspeccion = { ok: false, url: candidato.url, error: error?.message || String(error) };
        }
        inspecciones.set(candidato.url, inspeccion);

        const veredicto = veredictoDeInspeccion(inspeccion, { pedido });
        if (veredicto.descartar) {
          const descarte = {
            url: candidato.url,
            dominio: candidato.dominio,
            motivo: veredicto.motivo,
            numero: veredicto.numero,
            senal: veredicto.senal,
          };
          descartesInspeccion.push(descarte);
          registro.push({ tipo: 'descarte', ...descarte });
          continue;
        }
        vivos.push(candidato);
      }
      candidatosVivos = vivos;
    }

    avanzar(sesion, guardar, 'midiendo', FASES.midiendo, {
      motores,
      referencias: candidatosVivos,
      descartes: [
        ...sesion.trabajo.descartes,
        ...descartados.slice(0, 20),
        ...descartesInspeccion,
      ],
    });

    if (!candidatosVivos.length) {
      const { frase } = estadoMedicion(0, 0, 0);
      sesion.trabajo.aviso = frase;
      registro.push({ tipo: 'sin-referencias', motores, total });
    }

    // --- b) medir ----------------------------------------------------------
    sesion.trabajo.mediciones = [];
    const mediciones = await deps.medirEnSerie(candidatosVivos.map((c) => c.url), {
      limite: LIMITES.medidos,
      alMedir: (medicion, hechas) => {
        avanzar(sesion, guardar, 'midiendo', `${FASES.midiendo}: ${hechas}/${Math.min(candidatosVivos.length, LIMITES.medidos)}`, {
          mediciones: [...(sesion.trabajo.mediciones || []), medicion],
        });
      },
    });
    sesion.trabajo.mediciones = mediciones;
    registro.push({ tipo: 'medicion', sitios: mediciones });

    // Enriquecer cada candidato con el resultado de medición.
    // { url, ok, motivo, nota } — motivo es el error real del medidor o "sin_error".
    const candidatosMedidos = candidatosVivos.slice(0, LIMITES.medidos);
    medicionesParaInforme = candidatosMedidos.map((c) => {
      const m = mediciones.find((x) => x.url === c.url);
      return {
        url: c.url,
        ok: m ? m.ok : false,
        motivo: m ? (m.error || 'sin_error') : 'no_medido',
        nota: m ? (m.nota ?? null) : null,
        inspeccion: resumenInspeccion(inspecciones.get(c.url)),
      };
    });

    conteos = {
      total: candidatos.length,
      intentados: mediciones.length,
      no_intentados: Math.max(0, candidatosVivos.length - mediciones.length),
      descartados: descartesInspeccion.length,
      ok: mediciones.filter((m) => m.ok).length,
      fallidas: mediciones.filter((m) => !m.ok).length,
    };

    const medidasBienParcial = mediciones.filter((m) => m.ok);
    // Los intentados son los que devolvieron un resultado: la lista se corta en
    // LIMITES.medidos y el resto nunca se llegó a abrir.
    const intentados = mediciones.length;
    const { estado: estParcial, frase: fraseParcial } = estadoMedicion(
      candidatosVivos.length,
      intentados,
      medidasBienParcial.length
    );
    estadoInforme = estParcial;
    if (estParcial === 'candidatos_sin_medicion' || estParcial === 'medicion_parcial') {
      sesion.trabajo.aviso = fraseParcial;
    }
    guardar(sesion);

    // --- c) estructura -----------------------------------------------------
    const estructura = elegirEstructura(encargo);
    avanzar(sesion, guardar, 'fotos', FASES.fotos, { estructura });

    // --- d) fotos ----------------------------------------------------------
    // El plan que devuelve conseguirFotos dice, sección por sección, qué consulta
    // ganó, cuántos resultados trajo y cuáles fallaron antes: eso es lo que
    // permite auditar por qué esta página lleva esta foto y no otra.
    const { fotos, descartes: fotosDescartadas, plan: planFotos } = await deps.conseguirFotos({ encargo });
    for (const paso of planFotos || []) {
      if (paso.ganadora) {
        registro.push({
          tipo: 'foto-elegida',
          seccion: paso.seccion,
          consulta: paso.ganadora,
          resultados: paso.resultados,
          alt: paso.alt,
        });
      }
      for (const intento of paso.intentos || []) {
        registro.push({ tipo: 'foto-descartada', seccion: paso.seccion, consulta: intento.consulta, motivo: intento.motivo });
      }
    }
    avanzar(sesion, guardar, 'escribiendo', FASES.escribiendo, { fotos });

    // --- e) contenido + generar -------------------------------------------
    const skill = cargarSkill(cfg.calificador);
    const referencias = mediciones.filter((m) => m.ok).map((m) => ({ url: m.url, nota: m.nota }));
    const { brief, intentos, auditoria } = await deps.pedirContenido({
      encargo,
      sesion,
      estructura,
      fotos,
      referencias,
      skill,
      llamar: (args) => deps.llamarModelo({ sistema: args.sistema, mensajes: args.mensajes }),
    });
    registro.push({ tipo: 'contenido', intentos });
    // La revisión de contenido ya no veta: lo que encontró se guarda aquí y la
    // página se publica igual. Es un aviso para quien lea el informe, no una
    // puerta.
    const avisosContenido = avisosDeContenido(auditoria);

    const briefFinal = unirBrief(brief, { fotos, encargo });
    // El nombre de la carpeta sale del brief final, que es el que se imprime. Si
    // el cliente nunca dio un nombre, el contenido usa uno descriptivo y aquí se
    // deja constancia de que es provisional.
    const slugObra = slugDisponible(cfg, slugDe(briefFinal));
    const nombreProvisional = nombreEsProvisional(encargo);
    directorioInforme = path.join(cfg.obras, slugObra);
    fs.mkdirSync(directorioInforme, { recursive: true });
    avanzar(sesion, guardar, 'publicando', FASES.publicando, {});

    // --- f) publicar -------------------------------------------------------
    const medidasBien = mediciones.filter((m) => m.ok);
    const { estado: estadoFinal, frase: fraseFinal } = estadoMedicion(
      candidatosVivos.length,
      mediciones.length,
      medidasBien.length
    );
    estadoInforme = estadoFinal;

    // PARTE C: la referencia mejor puntuada aporta el kit de diseño (paleta,
    // familias, radio, sombras). El generador lo aplica a la estructura elegida.
    const mejorReferencia = medidasBien
      .filter((m) => typeof m.nota === 'number')
      .sort((a, b) => b.nota - a.nota)[0] || null;
    const kit = mejorReferencia?.kit || null;
    if (kit) {
      registro.push({
        tipo: 'kit-diseno',
        url: mejorReferencia.url,
        nota: mejorReferencia.nota,
        colores: kit.colores,
        tipografia: kit.tipografia,
        contraste: kit.contraste,
      });
    }

    // Un encargo, tres propuestas: mismo brief y mismas fotos. Ahora la
    // composición no la inventa una plantilla nuestra: cada propuesta replica
    // una página real del sector que ya se midió. Las referencias se eligen sin
    // modelo y sin azar: mejor nota técnica primero, sin repetir dominio.
    const directorioObra = path.join(cfg.obras, slugObra);
    fs.mkdirSync(directorioObra, { recursive: true });
    // El tono que pidió el cliente manda sobre la paleta: con "sobrio" el kit se
    // apaga; con "con_fuerza" o sin tono, el color se queda como está.
    const tono = encargo?.tono?.valor || null;
    const listaPropuestas = propuestasDe(estructura.nombre, { tono });
    const paletas = paletasDe(kit, { tono });
    const referenciasReplica = referenciasParaReplicar(medidasBien, listaPropuestas.length, {
      tono,
      inspecciones,
    });
    const carpetasFotos = carpetasDeFotos(cfg, directorioObra);
    const compuestas = [];
    for (const [indice, propuesta] of listaPropuestas.entries()) {
      const referencia = referenciasReplica[indice] || null;
      const destino = path.join(directorioObra, propuesta.id);
      let compuesta = null;
      let origen = 'plantilla';
      let motivo = null;
      let esqueleto = null;

      if (referencia && typeof deps.replicarPropuesta === 'function') {
        try {
          compuesta = await deps.replicarPropuesta({
            url: referencia.url,
            destino,
            brief: briefFinal,
            carpetas: carpetasFotos,
          });
          origen = 'replica';
          esqueleto = compuesta.esqueleto || null;
          registro.push({ tipo: 'propuesta-replicada', propuesta: propuesta.id, url: referencia.url });
        } catch (error) {
          // Una réplica que falla no deja al cliente sin propuesta: se cae a la
          // plantilla y el informe dice por qué, con la URL y el error.
          compuesta = null;
          motivo = `la réplica de ${referencia.dominio} falló: ${error?.message || String(error)}`;
          registro.push({ tipo: 'replica-fallida', propuesta: propuesta.id, url: referencia.url, error: motivo });
        }
      } else if (!referencia) {
        const ordinal = ['primera', 'segunda', 'tercera', 'cuarta'][indice] || `${indice + 1}ª`;
        motivo = `no hubo una ${ordinal} referencia utilizable`;
      } else {
        motivo = `no hay replicador disponible para ${referencia.dominio}`;
      }

      if (!compuesta) {
        compuesta = await deps.componerObra({
          brief: briefFinal,
          estructura: propuesta.estructura,
          destino,
          kit,
          paleta: paletas[propuesta.id],
        });
        origen = 'plantilla';
      }

      // La captura de la referencia se copia con la obra: la página de opciones
      // la sirve desde aquí, al lado de la réplica, para que el cliente compare
      // las dos y decida él.
      const capturaReferencia =
        origen === 'replica'
          ? copiarCapturaDeReferencia({ cfg, directorioObra, propuesta: propuesta.id, url: referencia.url })
          : null;

      compuestas.push({
        ...propuesta,
        obra: compuesta,
        paleta: paletas[propuesta.id],
        origen,
        referencia_url: origen === 'replica' ? referencia.url : null,
        captura_referencia: capturaReferencia,
        motivo_origen: origen === 'replica' ? null : motivo,
        esqueleto,
      });
      registro.push({
        tipo: 'propuesta-publicada',
        propuesta: propuesta.id,
        estructura: propuesta.estructura,
        origen,
        referencia_url: origen === 'replica' ? referencia.url : null,
        paleta: paletas[propuesta.id]?.rol || null,
        colores: paletas[propuesta.id]?.tokens || {},
      });
    }
    // La propuesta A (la recomendada) es la que sostiene los campos de siempre
    // del informe: estructura, secciones y orden. Las tres están en `propuestas`.
    const obra = compuestas[0].obra;

    // El brief y el informe quedan en la carpeta de la obra.
    fs.writeFileSync(path.join(directorioObra, 'brief.json'), `${JSON.stringify(briefFinal, null, 2)}\n`);

    // --- g) captura y juicio visual de lo publicado ------------------------
    //
    // La obra ya está en disco y este mismo proceso la sirve en /obra/<slug>, así
    // que se mide esa URL con el medidor de siempre y el PNG se queda en la
    // carpeta de la obra. Todo esto es control de calidad: si el medidor, el juez
    // o el comparador fallan, se anota el motivo y el cliente ve su página igual.
    const referenciaJuicio = mejorReferencia
      ? { url: mejorReferencia.url, captura: mejorReferencia.captura || null }
      : null;

    // Se captura y se juzga CADA propuesta: tres capturas y tres juicios por
    // obra. La página de opciones necesita la captura de cada una y la nota
    // comercial solo compara si las tres se midieron con la misma vara.
    const juicios = [];
    for (const compuesta of compuestas) {
      juicios.push(
        await juicioDePropuesta({
          deps,
          directorio: directorioObra,
          slug: slugObra,
          puerto: cfg.puerto,
          propuesta: compuesta.id,
          referencia: referenciaJuicio,
        })
      );
    }

    // La propuesta A es la que da la nota de portada del informe; las tres van
    // enteras en `propuestas`.
    const principal = juicios[0];
    const resultadoCaptura = principal.captura;
    const juicioInforme = principal.juicio;
    const puntuacion = principal.puntuacion;

    // Dos notas, dos preguntas: la técnica dice si la página está bien hecha
    // (rúbrica del calificador) y la comercial si además convence a quien
    // compra (media ponderada del juez). `apto` no bloquea nada: la página se
    // entrega igual, pero el informe dice la verdad sobre lo que es.
    const textoPuntuacion = fraseDePuntuacion(puntuacion);

    const propuestasInforme = compuestas.map((compuesta, indice) => {
      const { captura, juicio: juicioDeLaPropuesta, puntuacion: nota } = juicios[indice];
      return {
        id: compuesta.id,
        letra: compuesta.letra,
        estructura: compuesta.estructura,
        nombre_estructura: compuesta.nombre_estructura,
        rol_paleta: compuesta.paleta?.rol || null,
        frase_estructura: compuesta.frase_estructura,
        frase_paleta: compuesta.frase_paleta,
        ruta: rutaDePropuesta(slugObra, compuesta.id),
        captura: captura.ok ? `capturas/${compuesta.id}.png` : null,
        // De dónde sale la composición de esta propuesta: una página real
        // replicada, o nuestra plantilla como respaldo. El dominio va aparte
        // para que la página de opciones no tenga que parsear la URL.
        origen: compuesta.origen || 'plantilla',
        referencia_url: compuesta.referencia_url || null,
        referencia_dominio: dominioDe(compuesta.referencia_url),
        // La captura de la página real, copiada a `capturas/` de la obra: la
        // página de opciones la enseña al lado de la réplica. null cuando no hay
        // (referencia sin captura o propuesta de plantilla).
        captura_referencia: compuesta.captura_referencia || null,
        motivo_origen: compuesta.motivo_origen || null,
        paleta: {
          rol: compuesta.paleta?.rol || null,
          notas: compuesta.paleta?.notas || [],
          colores: compuesta.paleta?.tokens || {},
          contraste: compuesta.paleta?.contraste || null,
        },
        nota_tecnica: nota.nota_tecnica,
        nota_comercial: nota.nota_comercial,
        apto: nota.apto,
        ejes: ejesDe(juicioDeLaPropuesta.obra),
        pasadas_ok: nota.pasadas_ok,
        dispersion_maxima: nota.dispersion_maxima,
        inestable: nota.inestable,
        error: juicioDeLaPropuesta.obra?.error || captura.error || null,
        juicio: juicioDeLaPropuesta,
      };
    });
    const resumenDePropuestas = resumenPropuestas(propuestasInforme, { umbral: UMBRAL_APTO });
    // La verdad sobre el origen, dicha con letras y nombres.
    const fraseOrigenes = fraseDeOrigenes(propuestasInforme);
    // Qué datos puso el estudio porque el cliente no los dio. Es lo que hay que
    // reemplazar antes de publicar, y se dice en el informe y en la página de
    // opciones: dentro de la página publicada no se avisa de nada.
    const ejemplo = datosDeEjemplo(briefFinal);

    const informeObj = {
      generado_en: marcaDeTiempo(),
      estado: estadoFinal,
      encargo,
      // Qué entendió la búsqueda de lo que pidió el cliente, y cuántas
      // candidatas se tiraron por no serlo. Sin esto no se puede auditar por qué
      // se replicó una página y no otra.
      pedido: { clase: pedido.clase, señales: pedido.señales, motivos: pedido.motivos },
      tono: {
        valor: tono || 'neutro',
        origen: encargo?.tono?.origen || null,
        aplicado: Boolean(tono),
      },
      datos_de_ejemplo: ejemplo,
      // Lo que la revisión de contenido vio, con su ruta y su texto. No bloquea
      // nada: la página ya está publicada cuando se escribe esto.
      avisos_contenido: avisosContenido,
      nombre_provisional: nombreProvisional,
      estructura: {
        ...estructura,
        // Una réplica no trae nuestras secciones ni nuestro orden: se dejan
        // vacíos en vez de atribuirle los del molde que no se usó.
        secciones: obra.secciones || [],
        orden: obra.orden || [],
        meta: obra.meta || null,
      },
      consultas_ejecutadas: sesion.trabajo.consultas || [],
      buscadores_usados: sesion.trabajo.motores || [],
      candidatos_total: conteos.total,
      candidatos_intentados: conteos.intentados,
      candidatos_no_intentados: conteos.no_intentados,
      // Descartadas antes de medir por no ser lo que pidió el cliente.
      candidatos_descartados: descartesInspeccion.length,
      candidatos: medicionesParaInforme,
      mediciones_ok: medidasBien.length,
      mediciones_fallidas: conteos.fallidas,
      // Marca de aptitud en la raíz: quien abra el informe la ve sin buscarla.
      apto: puntuacion.apto,
      puntuacion,
      // Lectura visual de la obra, en paralelo a la nota de la rúbrica. El
      // calificador mide hechos; esto dice si la página vende.
      juicio: juicioInforme,
      // Las tres propuestas, cada una con su estructura, su paleta, su ruta y
      // sus dos notas. `elegida` solo se sabe cuando el cliente elige: el
      // archivo en disco se escribe con null y /informe.json lo completa al
      // servir con lo que haya en eleccion.json.
      propuestas: propuestasInforme,
      resumen_propuestas: resumenDePropuestas,
      replicas: {
        referencias: referenciasReplica,
        replicadas: propuestasInforme.filter((p) => p.origen === 'replica').length,
        plantillas: propuestasInforme.filter((p) => p.origen !== 'replica').length,
        frase: fraseOrigenes,
      },
      umbral_apto: UMBRAL_APTO,
      elegida: null,
      kit_diseno: kit
        ? {
            url_referencia: mejorReferencia.url,
            nota_referencia: mejorReferencia.nota,
            ...kit,
          }
        : null,
      descartes: {
        dominios: descartados.length,
        inspeccion: descartesInspeccion,
        fotos: fotosDescartadas,
      },
      // Cada foto con la consulta que la ganó: el informe dice de dónde salió, no
      // solo qué archivo es.
      fotos: fotos.map((f) => ({
        archivo: f.archivo,
        seccion: f.seccion,
        alt: f.alt,
        etiquetas: f.etiquetas,
        consulta: f.unsplash?.consulta || null,
        // La URL que se pidió a Unsplash, con su recorte: así se audita en el
        // informe que la foto de personas se pidió centrada en caras.
        url_pedida: f.unsplash?.url_pedida || null,
        recorte: f.unsplash?.recorte || null,
        credito: f.credito,
      })),
      plan_fotos: (planFotos || []).map((paso) => ({
        seccion: paso.seccion,
        cadena: paso.cadena,
        ganadora: paso.ganadora ?? null,
        resultados: paso.resultados ?? 0,
        alt: paso.alt ?? null,
        fallidas: paso.intentos || [],
      })),
      aviso: sesion.trabajo.aviso || null,
      // El resumen de portada dice también qué pasó con las tres: cuál sacó
      // mejor nota y si alguna llega al umbral.
      resumen: [fraseFinal, textoPuntuacion, resumenDePropuestas.frase, ejemplo.frase].filter(Boolean).join(' '),
      bitacora: registro,
    };
    fs.writeFileSync(path.join(directorioObra, 'informe.json'), `${JSON.stringify(informeObj, null, 2)}\n`);

    // La puerta de la obra es la página de opciones: las tres propuestas con su
    // captura, su estructura y sus notas. Se escribe aquí y se vuelve a componer
    // al servirla, para que enseñe la elección en cuanto el cliente elija.
    fs.writeFileSync(
      path.join(directorioObra, 'index.html'),
      paginaOpciones({
        slug: slugObra,
        nombre: briefFinal.negocio?.nombre || slugObra,
        propuestas: propuestasInforme,
        eleccion: null,
        resumen: resumenDePropuestas,
        tono: tono || null,
        datos: ejemplo,
        directorio: directorioObra,
      })
    );

    const frase = [
      `Hay tres propuestas en /obra/${slugObra}: ${compuestas
        .map((c) => `${c.letra} ${c.nombre_estructura}`)
        .join(', ')}. Elige una ahí y pasa a ser la página final.`,
      medidasBien.length
        ? `Se midieron ${medidasBien.length} referencias del sector (nota media ${promedio(medidasBien)}/10).`
        : fraseFinal,
      textoPuntuacion,
      `La primera, ${estructura.nombre}, porque ${minuscula(estructura.razon)}`,
      resumenDePropuestas.frase,
      nombreProvisional
        ? `No me diste el nombre del negocio, así que la página usa uno descriptivo y provisional: cámbialo cuando quieras.`
        : null,
      sesion.trabajo.aviso ? `Aviso: ${sesion.trabajo.aviso}` : null,
    ]
      .filter(Boolean)
      .join(' ');

    sesion.obra = {
      slug: slugObra,
      estructura: estructura.nombre,
      razon: estructura.razon,
      secciones: obra.secciones.length,
      referencias_medidas: medidasBien.length,
      nota_media: medidasBien.length ? promedio(medidasBien) : null,
      fotos: fotos.length,
      nota_tecnica: puntuacion.nota_tecnica,
      nota_comercial: puntuacion.nota_comercial,
      apto: puntuacion.apto,
      propuestas: propuestasInforme.map((p) => ({
        id: p.id,
        letra: p.letra,
        estructura: p.estructura,
        ruta: p.ruta,
        nota_comercial: p.nota_comercial,
      })),
      mejor_propuesta: resumenDePropuestas.mejor?.id || null,
      resumen_propuestas: resumenDePropuestas.frase,
      elegida: null,
      generada_en: marcaDeTiempo(),
    };
    sesion.mensajes.push({ rol: 'estudio', texto: frase, en: marcaDeTiempo() });
    avanzar(sesion, guardar, 'listo', FASES.listo, { error: null });
    sesion.estado = 'listo';
    sesion.error = null;
    guardar(sesion);
    return sesion;
  } catch (error) {
    // El informe de la corrida se escribe aunque aborte, con los motivos enteros
    // de la auditoría. Si el aborto llegó antes de tener carpeta de obra —el caso
    // de un contenido rechazado— va a datos/informes: no se publica una carpeta
    // de obra vacía, pero queda constancia de por qué se detuvo.
    const motivos = Array.isArray(error?.motivos) ? error.motivos : [];
    const sinObra = aptitud({ motivo: 'la corrida abortó antes de poder juzgar la obra.' });
    const informeParcial = {
      generado_en: marcaDeTiempo(),
      estado: estadoInforme,
      encargo,
      pedido: { clase: pedido.clase, señales: pedido.señales, motivos: pedido.motivos },
      consultas_ejecutadas: sesion.trabajo?.consultas || [],
      buscadores_usados: sesion.trabajo?.motores || [],
      candidatos_total: conteos.total,
      candidatos_intentados: conteos.intentados,
      candidatos_no_intentados: conteos.no_intentados,
      candidatos: medicionesParaInforme,
      descartes: { inspeccion: descartesInspeccion },
      mediciones_ok: medicionesParaInforme.filter((m) => m.ok).length,
      mediciones_fallidas: conteos.fallidas,
      // Sin obra no hay nota técnica ni juicio: se dice, no se deja el hueco.
      apto: null,
      puntuacion: sinObra,
      aviso: sesion.trabajo?.aviso || null,
      resumen: `La corrida abortó con estado "${estadoInforme}": ${error?.message || 'error inesperado'}`,
      error: error?.message || 'error inesperado',
      motivos,
      // Sin contenido no hubo revisión que registrar.
      avisos_contenido: [],
      bitacora: registro,
    };
    const rutaInforme = directorioInforme
      ? path.join(directorioInforme, 'informe.json')
      : path.join(cfg.datos, 'informes', `${sesion.id}.json`);
    try {
      fs.mkdirSync(path.dirname(rutaInforme), { recursive: true });
      fs.writeFileSync(rutaInforme, `${JSON.stringify(informeParcial, null, 2)}\n`);
    } catch {
      // No interrumpir el manejo del error principal si falla escribir el informe.
    }
    // Al cliente, una frase. La traza se queda en el registro del servidor.
    const mensaje =
      error?.motivos?.length
        ? 'El contenido propuesto no pasó la revisión del estudio: se detectaron datos que el cliente no dio. No se publicó nada inventado.'
        : texto(error?.message) || 'El trabajo se detuvo por un error inesperado.';
    sesion.trabajo = {
      ...(sesion.trabajo || trabajoNuevo()),
      fase: 'error',
      detalle: FASES.error,
      error: mensaje,
      // Qué lo provocó, para que /estado y la página puedan decirlo.
      motivos: motivosVisibles(motivos),
    };
    sesion.estado = 'error';
    sesion.error = mensaje;
    sesion.mensajes.push({ rol: 'estudio', texto: `No pude terminar la página. ${mensaje}`, en: marcaDeTiempo() });
    guardar(sesion);
    return sesion;
  }
}

// Lo que la revisión de contenido encontró, en la forma que se guarda en el
// informe: ruta, motivo y texto de cada aviso. Ni filtra ni decide nada.
const avisosDeContenido = (auditoria) => {
  const avisos = Array.isArray(auditoria?.avisos) ? auditoria.avisos : [];
  return avisos.map((aviso) => ({
    ruta: aviso?.ruta || null,
    motivo: aviso?.motivo || null,
    texto: aviso?.texto ?? null,
    clase: aviso?.clase || 'revision',
  }));
};

// Lo que la inspección vio de una candidata, en corto: el informe no necesita el
// HTML, necesita los números que justificaron medirla.
export function resumenInspeccion(inspeccion) {
  if (!inspeccion) return null;
  if (inspeccion.ok === false) return { ok: false, error: inspeccion.error || null };
  return {
    ok: true,
    tienda: inspeccion.tienda.esTienda,
    textos_de_compra: inspeccion.tienda.textosDeCompra,
    precios: inspeccion.tienda.precios,
    enlaces_producto: inspeccion.tienda.enlacesProducto,
    anio_copyright: inspeccion.vigencia.anioCopyright,
    viewport: inspeccion.vigencia.viewport,
    desactualizada: inspeccion.vigencia.desactualizada,
    tono: inspeccion.tono.valor,
  };
}

const promedio = (mediciones) => {
  const notas = mediciones.map((m) => m.nota).filter((n) => typeof n === 'number');
  if (!notas.length) return null;
  return Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10;
};

// La captura de la página real que se replicó viaja a la carpeta de la obra:
// el calificador la deja en `/data/mediciones/capturas` y ahí no se sirve, y la
// comparación de la página de opciones la necesita al lado de la réplica. Se
// copia tal cual, sin recomprimir. Nunca lanza: sin captura la página enseña el
// hueco y sigue entera.
export function copiarCapturaDeReferencia({ cfg, directorioObra, propuesta, url }) {
  if (!cfg || !directorioObra || !propuesta || !url) return null;
  const origen = capturaDeReferencia(cfg, { url });
  if (!origen) return null;
  const relativa = rutaDeCapturaDeReferencia(propuesta);
  try {
    fs.mkdirSync(path.dirname(path.join(directorioObra, relativa)), { recursive: true });
    fs.copyFileSync(origen, path.join(directorioObra, relativa));
    return relativa;
  } catch {
    return null;
  }
}

const minuscula = (frase) => {
  const limpio = String(frase || '').trim();
  return limpio ? limpio.charAt(0).toLowerCase() + limpio.slice(1) : limpio;
};

const slugDe = (brief) => {
  const nombre = brief?.negocio?.nombre || 'obra';
  return String(nombre)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'obra';
};
