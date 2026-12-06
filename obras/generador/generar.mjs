#!/usr/bin/env node
// Generador de páginas a partir de un brief de cliente.
//
//   node generar.mjs --brief briefs/abogados-bogota.json --estructura editorial-asimetrica --salida salida/editorial
//   node generar.mjs --brief briefs/abogados-bogota.json --todas
//
// Determinista: el mismo brief produce la misma página, byte a byte. No llama a
// ningún modelo, no lee red y no necesita claves de API. Lo que el brief no trae
// no se imprime; no hay texto de relleno.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { USO, ErrorDeUso, parsearArgumentos } from './lib/argumentos.mjs';
import { cargarBrief, ErrorDeBrief } from './lib/brief.mjs';
import { construirJsonLd, serializarJsonLd } from './lib/jsonld.mjs';
import { dimensionesDeFotos } from './lib/fotos.mjs';
import { escribirPagina } from './lib/salida.mjs';
import { htmlIndice } from './lib/indice.mjs';
import { esc, clavesDeSeccion } from './lib/html.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CARPETA_ESTRUCTURAS = path.join(AQUI, 'estructuras');
const CARPETA_IMG = path.join(AQUI, 'img');
const RAIZ_SALIDA = path.join(AQUI, 'salida');

// Orden de presentación en --todas. El índice respeta este orden.
const ESTRUCTURAS = ['editorial-asimetrica', 'banda-fotografica', 'bloques-duros'];

export async function cargarEstructura(nombre) {
  const directorio = path.join(CARPETA_ESTRUCTURAS, nombre);
  if (!fs.existsSync(path.join(directorio, 'render.mjs'))) {
    throw new ErrorDeUso(`no existe la estructura "${nombre}" (mira en ${CARPETA_ESTRUCTURAS})`);
  }
  const modulo = await import(path.join(directorio, 'render.mjs'));
  const css = fs.readFileSync(path.join(directorio, 'estilos.css'), 'utf8');
  return { modulo, css, directorio };
}

export function documento({ brief, estructura, cuerpo }) {
  const titulo = brief.seo.titulo || brief.negocio.nombre;
  const descripcion = brief.seo.descripcion || brief.propuesta.entradilla || '';
  const jsonld = serializarJsonLd(construirJsonLd(brief));
  const fuentes = estructura.meta.fuentes;

  return `<!DOCTYPE html>
<html lang="${esc(brief.idioma || 'es-CO')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(descripcion)}">
${fuentes ? `<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="${esc(fuentes)}" rel="stylesheet">\n` : ''}<link rel="stylesheet" href="css/estilos.css">
<script type="application/ld+json">
${jsonld}
</script>
</head>
<body>

${cuerpo}

</body>
</html>
`;
}

export async function generarUna({ brief, nombre, salida }) {
  const { modulo, css } = await cargarEstructura(nombre);
  const dimensiones = dimensionesDeFotos(brief, CARPETA_IMG);
  const { cuerpo, archivos, orden } = modulo.render(brief, { dimensiones, ancla: '#' });

  // Un archivo que la estructura pidió pero el brief no trae es un error, no una
  // advertencia: la página saldría con una imagen rota.
  for (const archivo of archivos) {
    if (!fs.existsSync(path.join(CARPETA_IMG, archivo))) {
      throw new Error(`la estructura "${nombre}" usa ${archivo}, que no está en ${CARPETA_IMG}`);
    }
  }

  const html = documento({ brief, estructura: modulo, cuerpo });
  const escritos = escribirPagina({
    destino: salida,
    html,
    css,
    archivos,
    carpetaImg: CARPETA_IMG,
    raizPermitida: RAIZ_SALIDA,
  });

  return {
    nombre,
    meta: modulo.meta,
    secciones: clavesDeSeccion(cuerpo).length,
    orden,
    ...escritos,
    archivos,
  };
}

export async function principal(argv = process.argv.slice(2)) {
  const opciones = parsearArgumentos(argv);
  if (opciones.ayuda) {
    process.stdout.write(USO);
    return 0;
  }

  const brief = cargarBrief(opciones.brief);
  fs.mkdirSync(RAIZ_SALIDA, { recursive: true });

  const nombres = opciones.todas ? ESTRUCTURAS : [opciones.estructura];
  const resultados = [];

  for (const nombre of nombres) {
    const salida = opciones.salida
      ? opciones.todas
        ? path.join(opciones.salida, nombre)
        : opciones.salida
      : path.join(RAIZ_SALIDA, nombre);
    const resultado = await generarUna({ brief, nombre, salida });
    resultados.push(resultado);
    process.stdout.write(
      `  ${nombre}: ${path.relative(AQUI, resultado.index)} · ${resultado.secciones} secciones · ${resultado.archivos.length} fotos\n`
    );
  }

  if (opciones.todas) {
    const indice = path.join(opciones.salida || RAIZ_SALIDA, 'indice.html');
    fs.mkdirSync(path.dirname(indice), { recursive: true });
    fs.writeFileSync(indice, htmlIndice({ brief, resultados, raiz: path.dirname(indice) }));
    process.stdout.write(`  índice: ${path.relative(AQUI, indice)}\n`);
  }

  return resultados.length;
}

const esEjecutablePrincipal =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (esEjecutablePrincipal) {
  principal().then(
    (n) => {
      process.stdout.write(`\nListo: ${n} página(s).\n`);
      process.exit(0);
    },
    (error) => {
      if (error instanceof ErrorDeUso) {
        process.stderr.write(`${error.message}\n\n${USO}`);
        process.exit(2);
      }
      if (error instanceof ErrorDeBrief) {
        process.stderr.write(`${error.message}\n`);
        process.exit(2);
      }
      process.stderr.write(`Fallo la generación: ${error.message}\n`);
      process.exit(1);
    }
  );
}
