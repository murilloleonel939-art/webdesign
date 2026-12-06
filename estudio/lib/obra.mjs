// Publicación de la obra.
//
// El generador no se reescribe ni se toca: se importan sus tres estructuras, sus
// hojas de estilo, su validador y sus utilidades de salida. Lo único propio es la
// ruta de las fotos (la biblioteca descargada, no `img/` del generador) y el
// destino (la carpeta de obras del estudio).

import fs from 'node:fs';
import path from 'node:path';

const estructuras = new Map();

async function piezasDe(cfg, nombre) {
  if (estructuras.has(`${cfg.generador}:${nombre}`)) return estructuras.get(`${cfg.generador}:${nombre}`);
  const carpeta = path.join(cfg.generador, 'estructuras', nombre);
  if (!fs.existsSync(path.join(carpeta, 'render.mjs'))) {
    throw new Error(`La estructura "${nombre}" no existe en el generador.`);
  }
  const modulo = await import(path.join(carpeta, 'render.mjs'));
  const css = fs.readFileSync(path.join(carpeta, 'estilos.css'), 'utf8');
  const piezas = { modulo, css };
  estructuras.set(`${cfg.generador}:${nombre}`, piezas);
  return piezas;
}

const libs = async (cfg) => {
  const base = path.join(cfg.generador, 'lib');
  const [jsonld, fotos, salida, html] = await Promise.all([
    import(path.join(base, 'jsonld.mjs')),
    import(path.join(base, 'fotos.mjs')),
    import(path.join(base, 'salida.mjs')),
    import(path.join(base, 'html.mjs')),
  ]);
  return { jsonld, fotos, salida, html };
};

// El documento es el mismo que arma el generador (misma cabecera, mismo JSON-LD,
// mismas fuentes): si cambiara, la obra dejaría de ser la del generador.
function documento({ brief, meta, cuerpo, esc, serializarJsonLd, construirJsonLd }) {
  const titulo = brief.seo.titulo || brief.negocio.nombre;
  const descripcion = brief.seo.descripcion || brief.propuesta.entradilla || '';
  const jsonld = serializarJsonLd(construirJsonLd(brief));
  const fuentes = meta.fuentes;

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

// Brief final = contenido del modelo + fotos de la biblioteca. Las fotos las pone
// el estudio; el modelo no describe imágenes que no existen.
export function unirBrief(contenido, { fotos, encargo }) {
  return {
    ...contenido,
    idioma: contenido.idioma || 'es-CO',
    negocio: {
      ...contenido.negocio,
      ciudad: contenido.negocio?.ciudad || encargo?.negocio?.ciudad || null,
      pais: contenido.negocio?.pais || encargo?.negocio?.pais || null,
      alcance: contenido.negocio?.alcance || encargo?.negocio?.alcance || null,
      codigo_pais: contenido.negocio?.codigo_pais || null,
    },
    direccion_diseno: contenido.direccion_diseno || encargo?.direccion_diseno || null,
    fotos: fotos.map(({ unsplash, ...resto }) => resto),
  };
}

export async function componerObra({ brief, estructura, destino, cfg }) {
  const { modulo, css } = await piezasDe(cfg, estructura);
  const { jsonld, fotos, salida, html } = await libs(cfg);

  const dimensiones = fotos.dimensionesDeFotos(brief, cfg.biblioteca);
  const { cuerpo, archivos, orden } = modulo.render(brief, { dimensiones, ancla: '#' });

  // Una foto que la estructura pide y el brief no trae sería una imagen rota: se
  // avisa antes de escribir la página.
  for (const archivo of archivos) {
    if (!fs.existsSync(path.join(cfg.biblioteca, archivo))) {
      throw new Error(`La estructura ${estructura} usa ${archivo}, que no está en la biblioteca.`);
    }
  }

  const pagina = documento({
    brief,
    meta: modulo.meta,
    cuerpo,
    esc: html.esc,
    serializarJsonLd: jsonld.serializarJsonLd,
    construirJsonLd: jsonld.construirJsonLd,
  });

  const escritos = salida.escribirPagina({
    destino,
    html: pagina,
    css,
    archivos,
    carpetaImg: cfg.biblioteca,
    raizPermitida: cfg.obras,
  });

  return {
    directorio: escritos.directorio,
    index: escritos.index,
    archivos,
    orden,
    secciones: html.clavesDeSeccion(cuerpo),
    meta: {
      nombre: modulo.meta.nombre,
      rejilla: modulo.meta.rejilla,
      descripcion: modulo.meta.descripcion,
      tipografia: modulo.meta.tipografia,
    },
  };
}

// Nombre de carpeta único: si el cliente repite negocio, no se pisa la anterior.
export function slugDisponible(cfg, base) {
  let candidato = base;
  let n = 2;
  while (fs.existsSync(path.join(cfg.obras, candidato))) {
    candidato = `${base}-${n}`;
    n += 1;
  }
  return candidato;
}
