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
import { medirEnSerie, medirUrl } from './medir.mjs';
import { componerObra, slugDisponible, unirBrief } from './obra.mjs';
import { cargarSkill, nombreEsProvisional } from './conversacion.mjs';
import { pedirContenido } from './contenido.mjs';
import { FORMULA_NOTA_COMERCIAL, capturaDeReferencia, capturarObra, juzgarObra, notaComercialDe } from './juicio.mjs';
import { llamarModelo } from './modelo.mjs';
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
    medirEnSerie: (urls, opciones) => medirEnSerie(urls, { cfg, capturaCarpeta: capturasDeReferencias, ...opciones }),
    conseguirFotos: (args) => conseguirFotos({ cfg, ...args }),
    componerObra: (args) => componerObra({ cfg, ...args }),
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
        juzgar: (captura) => modulo.juzgar(captura),
        comparar: (a, b) => modulo.comparar(a, b),
        referencia: referencia ? { url: referencia.url, captura: capturaDeReferencia(cfg, referencia) } : null,
      });
    },
  };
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

// Las dos notas juntas y con nombre, para que el informe no pueda decir 9.2 y
// esconder un 4 de confianza. `apto` es tri-estado a propósito: `null` significa
// "no hubo juicio", que no es lo mismo que "no apta".
export function aptitud({ notaTecnica = null, notaComercial = null, motivo = null } = {}) {
  const tecnica = typeof notaTecnica === 'number' && !Number.isNaN(notaTecnica) ? notaTecnica : null;
  const comercial = typeof notaComercial === 'number' && !Number.isNaN(notaComercial) ? notaComercial : null;
  const apto = comercial === null ? null : comercial >= UMBRAL_APTO;

  return {
    nota_tecnica: tecnica,
    nota_comercial: comercial,
    apto,
    umbral: UMBRAL_APTO,
    formula: FORMULA_NOTA_COMERCIAL,
    motivo: apto === null ? motivo || 'Sin juicio visual: no hay nota comercial que sostener.' : null,
  };
}

const decimal = (numero) => (typeof numero === 'number' ? numero.toFixed(1) : 'sin dato');

// La frase que se lee en el informe y en el mensaje al cliente. La nota técnica
// y la comercial van juntas: una sola de las dos cuenta media verdad.
export function fraseDePuntuacion({ nota_tecnica, nota_comercial, apto, umbral, motivo }) {
  const tecnica = `Nota técnica ${decimal(nota_tecnica)}/10`;
  if (apto === null) {
    return `${tecnica}; sin nota comercial (${motivo}), así que no se declara apta ni no apta.`;
  }
  const comercial = `nota comercial ${decimal(nota_comercial)}/10`;
  return apto
    ? `${tecnica}; ${comercial}: es apta para entregar (umbral ${umbral}).`
    : `${tecnica}; ${comercial}: no es apta para entregar (umbral ${umbral}), aunque la página se entrega igual.`;
}

const avanzar = (sesion, guardar, fase, detalle, extra = {}) => {
  sesion.trabajo = { ...sesion.trabajo, ...extra, fase, detalle, actualizado_en: marcaDeTiempo() };
  guardar(sesion);
};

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

  try {
    // --- a) descubrir ------------------------------------------------------
    const consultas = consultasDe(encargo);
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
    avanzar(sesion, guardar, 'midiendo', FASES.midiendo, {
      motores,
      referencias: candidatos,
      descartes: [...sesion.trabajo.descartes, ...descartados.slice(0, 20)],
    });

    if (!candidatos.length) {
      const { frase } = estadoMedicion(0, 0, 0);
      sesion.trabajo.aviso = frase;
      registro.push({ tipo: 'sin-referencias', motores, total });
    }

    // --- b) medir ----------------------------------------------------------
    sesion.trabajo.mediciones = [];
    const mediciones = await deps.medirEnSerie(candidatos.map((c) => c.url), {
      limite: LIMITES.medidos,
      alMedir: (medicion, hechas) => {
        avanzar(sesion, guardar, 'midiendo', `${FASES.midiendo}: ${hechas}/${Math.min(candidatos.length, LIMITES.medidos)}`, {
          mediciones: [...(sesion.trabajo.mediciones || []), medicion],
        });
      },
    });
    sesion.trabajo.mediciones = mediciones;
    registro.push({ tipo: 'medicion', sitios: mediciones });

    // Enriquecer cada candidato con el resultado de medición.
    // { url, ok, motivo, nota } — motivo es el error real del medidor o "sin_error".
    const candidatosMedidos = candidatos.slice(0, LIMITES.medidos);
    medicionesParaInforme = candidatosMedidos.map((c) => {
      const m = mediciones.find((x) => x.url === c.url);
      return {
        url: c.url,
        ok: m ? m.ok : false,
        motivo: m ? (m.error || 'sin_error') : 'no_medido',
        nota: m ? (m.nota ?? null) : null,
      };
    });

    conteos = {
      total: candidatos.length,
      intentados: mediciones.length,
      no_intentados: Math.max(0, candidatos.length - mediciones.length),
      ok: mediciones.filter((m) => m.ok).length,
      fallidas: mediciones.filter((m) => !m.ok).length,
    };

    const medidasBienParcial = mediciones.filter((m) => m.ok);
    // Los intentados son los que devolvieron un resultado: la lista se corta en
    // LIMITES.medidos y el resto nunca se llegó a abrir.
    const intentados = mediciones.length;
    const { estado: estParcial, frase: fraseParcial } = estadoMedicion(
      candidatos.length,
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
    const { brief, intentos } = await deps.pedirContenido({
      encargo,
      sesion,
      estructura,
      fotos,
      referencias,
      skill,
      llamar: (args) => deps.llamarModelo({ sistema: args.sistema, mensajes: args.mensajes }),
    });
    registro.push({ tipo: 'contenido', intentos });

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
      candidatos.length,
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

    const obra = await deps.componerObra({
      brief: briefFinal,
      estructura: estructura.nombre,
      destino: path.join(cfg.obras, slugObra),
      kit,
    });

    // El brief y el informe quedan en la carpeta de la obra.
    fs.writeFileSync(path.join(obra.directorio, 'brief.json'), `${JSON.stringify(briefFinal, null, 2)}\n`);

    // --- g) captura y juicio visual de lo publicado ------------------------
    //
    // La obra ya está en disco y este mismo proceso la sirve en /obra/<slug>, así
    // que se mide esa URL con el medidor de siempre y el PNG se queda en la
    // carpeta de la obra. Todo esto es control de calidad: si el medidor, el juez
    // o el comparador fallan, se anota el motivo y el cliente ve su página igual.
    const referenciaJuicio = mejorReferencia
      ? { url: mejorReferencia.url, captura: mejorReferencia.captura || null }
      : null;

    let resultadoCaptura = {
      ok: false,
      intentada: false,
      url: null,
      nota: null,
      error: 'No se intentó capturar la obra.',
    };
    if (typeof deps.capturarObra === 'function') {
      resultadoCaptura = { ...resultadoCaptura, intentada: true };
      try {
        const medida = await deps.capturarObra({
          directorio: obra.directorio,
          slug: slugObra,
          puerto: cfg.puerto,
        });
        resultadoCaptura = { ...resultadoCaptura, ...(medida || {}), intentada: true };
      } catch (error) {
        resultadoCaptura.error = error && error.message ? error.message : String(error);
      }
    }

    let juicio = null;
    if (typeof deps.juzgarObra === 'function') {
      try {
        juicio = await deps.juzgarObra({ directorio: obra.directorio, referencia: referenciaJuicio });
      } catch (error) {
        juicio = {
          obra: { error: error && error.message ? error.message : String(error) },
          contra_referencia: null,
          referencia_url: referenciaJuicio?.url ?? null,
        };
      }
    }

    // `juzgarObra` devuelve null cuando no llegó a haber captura. Ese null mudo
    // era el defecto: el informe tiene que decir que no hubo juicio y por qué.
    const juicioInforme = {
      ...(juicio || { obra: null, contra_referencia: null, referencia_url: referenciaJuicio?.url ?? null }),
      // Siempre: qué pasó con la captura, aunque el juicio haya salido bien.
      captura: diagnosticoDeCaptura(resultadoCaptura),
    };

    // Dos notas, dos preguntas: la técnica dice si la página está bien hecha
    // (rúbrica del calificador) y la comercial si además convence a quien
    // compra (media ponderada del juez). `apto` no bloquea nada: la página se
    // entrega igual, pero el informe dice la verdad sobre lo que es.
    const puntuacion = aptitud({
      notaTecnica: resultadoCaptura?.nota ?? null,
      notaComercial: notaComercialDe(juicioInforme.obra),
      motivo: juicioInforme.obra?.error || (!juicioInforme.obra ? juicioInforme.captura.error : null),
    });
    const textoPuntuacion = fraseDePuntuacion(puntuacion);

    const informeObj = {
      generado_en: marcaDeTiempo(),
      estado: estadoFinal,
      encargo,
      nombre_provisional: nombreProvisional,
      estructura: { ...estructura, secciones: obra.secciones, orden: obra.orden, meta: obra.meta },
      consultas_ejecutadas: sesion.trabajo.consultas || [],
      buscadores_usados: sesion.trabajo.motores || [],
      candidatos_total: conteos.total,
      candidatos_intentados: conteos.intentados,
      candidatos_no_intentados: conteos.no_intentados,
      candidatos: medicionesParaInforme,
      mediciones_ok: medidasBien.length,
      mediciones_fallidas: conteos.fallidas,
      // Marca de aptitud en la raíz: quien abra el informe la ve sin buscarla.
      apto: puntuacion.apto,
      puntuacion,
      // Lectura visual de la obra, en paralelo a la nota de la rúbrica. El
      // calificador mide hechos; esto dice si la página vende.
      juicio: juicioInforme,
      kit_diseno: kit
        ? {
            url_referencia: mejorReferencia.url,
            nota_referencia: mejorReferencia.nota,
            ...kit,
          }
        : null,
      descartes: { dominios: descartados.length, fotos: fotosDescartadas },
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
      resumen: `${fraseFinal} ${textoPuntuacion}`,
      bitacora: registro,
    };
    fs.writeFileSync(path.join(obra.directorio, 'informe.json'), `${JSON.stringify(informeObj, null, 2)}\n`);

    const frase = [
      `La página está en /obra/${slugObra}.`,
      medidasBien.length
        ? `Se midieron ${medidasBien.length} referencias del sector (nota media ${promedio(medidasBien)}/10).`
        : fraseFinal,
      textoPuntuacion,
      `Estructura: ${estructura.nombre}, porque ${minuscula(estructura.razon)}`,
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
      consultas_ejecutadas: sesion.trabajo?.consultas || [],
      buscadores_usados: sesion.trabajo?.motores || [],
      candidatos_total: conteos.total,
      candidatos_intentados: conteos.intentados,
      candidatos_no_intentados: conteos.no_intentados,
      candidatos: medicionesParaInforme,
      mediciones_ok: medicionesParaInforme.filter((m) => m.ok).length,
      mediciones_fallidas: conteos.fallidas,
      // Sin obra no hay nota técnica ni juicio: se dice, no se deja el hueco.
      apto: null,
      puntuacion: sinObra,
      aviso: sesion.trabajo?.aviso || null,
      resumen: `La corrida abortó con estado "${estadoInforme}": ${error?.message || 'error inesperado'}`,
      error: error?.message || 'error inesperado',
      motivos,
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

const promedio = (mediciones) => {
  const notas = mediciones.map((m) => m.nota).filter((n) => typeof n === 'number');
  if (!notas.length) return null;
  return Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10;
};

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
