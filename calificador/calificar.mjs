#!/usr/bin/env node
// Calificador de sitios web: mide, no interpreta.
//
// Uso:
//   node tools/calificador/calificar.mjs <url> [url2 ...]
//   node tools/calificador/calificar.mjs --json <url>    # solo JSON a stdout
//
// Salidas por URL:
//   informes/calificador/<slug>/captura-escritorio.png   (1440x900, fullPage)
//   informes/calificador/<slug>/medidas.json
//   informes/calificador/tabla.md                        (al final de la corrida)

import fs from 'node:fs';
import path from 'node:path';
import { lanzarNavegador, abrirPagina, cerrarPagina, navegarYEsperar, capturaPantallaCompleta, evaluar } from './lib/cdp.mjs';
import { medirPagina } from './lib/medir.mjs';
import { cerrarConsentimiento } from './lib/consentimiento.mjs';
import { puntuar } from './lib/puntuar.mjs';
import { tablaComparativa } from './lib/tabla.mjs';
import { cargarRubrica } from './lib/rubrica.mjs';
import { slugDeUrl, normalizarUrl, esUrlSoportada, marcaDeTiempo } from './lib/util.mjs';

const VIEWPORT = { ancho: 1440, alto: 900 };
const SALIDA = path.resolve(process.cwd(), 'informes', 'calificador');

const argumentos = process.argv.slice(2);
const soloJson = argumentos.includes('--json');
const entradas = argumentos.filter((a) => !a.startsWith('--'));

const progreso = (mensaje) => {
  if (soloJson) process.stderr.write(`${mensaje}\n`);
  else process.stdout.write(`${mensaje}\n`);
};

if (!entradas.length) {
  process.stderr.write('Uso: node tools/calificador/calificar.mjs [--json] <url> [url2 ...]\n');
  process.exit(2);
}

async function medirUna(navegador, urlCruda, rubrica) {
  const inicio = Date.now();
  const url = normalizarUrl(urlCruda);
  const slug = slugDeUrl(url);
  const directorio = path.join(SALIDA, slug);
  fs.mkdirSync(directorio, { recursive: true });

  const informe = {
    url,
    url_final: null,
    slug,
    directorio,
    directorio_relativo: path.relative(SALIDA, directorio),
    iniciado_en: marcaDeTiempo(),
    capturado_en: null,
    ok: false,
    error: null,
    medidas: null,
    puntuacion: null,
    consentimiento: null,
    capturas: {},
    duracion_ms: 0,
  };

  let pagina = null;
  try {
    if (!esUrlSoportada(url)) throw new Error(`Esquema no soportado en ${url}`);
    pagina = await abrirPagina(navegador.cdp, { ancho: VIEWPORT.ancho, alto: VIEWPORT.alto });
    await navegarYEsperar(navegador.cdp, pagina.sessionId, url);

    informe.url_final = (await evaluar(navegador.cdp, pagina.sessionId, 'location.href')) || url;

    // Un banner de cookies tapa el hero en la captura y sus palabras se cuelan en
    // las medidas del primer viewport. Se cierra una vez, antes de medir.
    const consentimiento = await cerrarConsentimiento(navegador.cdp, pagina.sessionId);
    informe.consentimiento = consentimiento;
    if (consentimiento.medicion_contaminada) {
      progreso(`  ${slug}: AVISO banner de cookies sin cerrar (${consentimiento.metodo})`);
    }

    const medidas = await medirPagina(navegador.cdp, pagina.sessionId, { consentimiento });
    const puntuacion = puntuar(medidas, { rubrica });

    const rutaCaptura = path.join(directorio, 'captura-escritorio.png');
    const captura = await capturaPantallaCompleta(navegador.cdp, pagina.sessionId, rutaCaptura, {
      ancho: VIEWPORT.ancho,
    });
    informe.capturado_en = marcaDeTiempo();

    informe.medidas = medidas;
    informe.puntuacion = puntuacion;
    informe.capturas.escritorio = {
      archivo: path.relative(process.cwd(), rutaCaptura),
      ancho: captura.ancho,
      alto: captura.alto,
      recortada_a_20000px: captura.recortada,
    };
    informe.ok = true;

    const destino = path.join(directorio, 'medidas.json');
    fs.writeFileSync(
      destino,
      `${JSON.stringify(
        {
          url: informe.url,
          url_final: informe.url_final,
          iniciado_en: informe.iniciado_en,
          capturado_en: informe.capturado_en,
          consentimiento,
          medicion_contaminada: Boolean(consentimiento && consentimiento.medicion_contaminada),
          viewport: VIEWPORT,
          rubrica: {
            version: rubrica.version,
            dimensiones: rubrica.dimensiones.map((d) => ({ id: d.id, nombre: d.nombre, peso: d.peso })),
          },
          medidas,
          puntuacion,
        },
        null,
        2
      )}\n`
    );

    const d = informe.puntuacion.dimensiones;
    progreso(
      `  ${slug}: nota ${informe.puntuacion.nota_final} ` +
        `(claridad ${d.claridad.nota} · jerarquía ${d.jerarquia.nota} · estética ${d.estetica.nota} · ` +
        `consistencia ${d.consistencia.nota} · legibilidad ${d.legibilidad.nota} · navegación ${d.navegacion.nota} · ` +
        `semántica ${d.semantica.nota} · adaptabilidad ${d.adaptabilidad.nota} · confianza ${d.confianza.nota} · ` +
        `cta ${d.cta.nota})`
    );
  } catch (error) {
    informe.ok = false;
    informe.error = error.message;
    progreso(`  ${slug}: ERROR ${error.message}`);
  } finally {
    if (pagina) await cerrarPagina(navegador.cdp, pagina.targetId);
    informe.duracion_ms = Date.now() - inicio;
  }

  return informe;
}

async function principal() {
  fs.mkdirSync(SALIDA, { recursive: true });
  // Si los pesos no suman 100, cargarRubrica lanza y la corrida no llega a medir nada.
  const rubrica = cargarRubrica();
  const navegador = await lanzarNavegador();
  const informes = [];
  try {
    for (const entrada of entradas) {
      progreso(`Midiendo ${entrada} …`);
      informes.push(await medirUna(navegador, entrada, rubrica));
    }
  } finally {
    navegador.cerrar();
  }

  const generadoEn = marcaDeTiempo();
  const tabla = tablaComparativa(informes, { generadoEn, viewport: VIEWPORT, rubrica });
  fs.writeFileSync(path.join(SALIDA, 'tabla.md'), `${tabla}\n`);

  if (soloJson) {
    process.stdout.write(
      `${JSON.stringify(
        {
          generado_en: generadoEn,
          viewport: VIEWPORT,
          rubrica: { version: rubrica.version, dimensiones: rubrica.dimensiones.map((d) => ({ id: d.id, nombre: d.nombre, peso: d.peso })) },
          sitios: informes.map((i) => ({
            url: i.url,
            url_final: i.url_final,
            slug: i.slug,
            ok: i.ok,
            error: i.error,
            consentimiento: i.consentimiento,
            medidas: i.medidas,
            puntuacion: i.puntuacion,
            capturas: i.capturas,
          })),
        },
        null,
        2
      )}\n`
    );
  } else {
    process.stdout.write(`\nInforme escrito en ${path.relative(process.cwd(), SALIDA)}/tabla.md\n`);
    for (const informe of informes) {
      if (!informe.ok) continue;
      process.stdout.write(`- ${informe.url} → ${informe.capturas.escritorio.archivo}\n`);
    }
  }

  const fallos = informes.filter((i) => !i.ok).length;
  process.exit(fallos ? 1 : 0);
}

principal().catch((error) => {
  process.stderr.write(`Fallo la corrida: ${error.message}\n`);
  process.exit(1);
});
