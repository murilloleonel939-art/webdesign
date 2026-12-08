// El HTML del estudio. Una sola página: historial, caja de texto y estado del
// trabajo. Sin dependencias, sin build, sin JavaScript de terceros.

import { esc } from './util.mjs';

const CSS = `:root{--papel:#f6f1e7;--tinta:#17150f;--tinta-suave:#5b554a;--oxblood:#7a1f2b;--linea:#d9d1c1;--verde:#2f5d43}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--papel);color:var(--tinta);font:16px/1.6 "Archivo",-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
main{max-width:820px;margin:0 auto;padding:48px 24px 96px}
header.cabecera{display:flex;align-items:baseline;justify-content:space-between;gap:16px;border-bottom:2px solid var(--tinta);padding-bottom:12px;margin-bottom:32px}
.marca{font:600 20px/1.1 "Newsreader",Georgia,serif;letter-spacing:-.01em}
.marca span{display:block;font:400 12px/1.4 "Archivo",sans-serif;color:var(--tinta-suave);letter-spacing:.14em;text-transform:uppercase;margin-top:6px}
.estado{font-size:13px;color:var(--tinta-suave);text-align:right}
.estado strong{color:var(--tinta)}
.turno{margin:0 0 28px}
.turno--cliente{padding-left:0}
.quien{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--tinta-suave);margin-bottom:6px}
.turno p{margin:0 0 10px}
.turno--estudio{border-left:2px solid var(--oxblood);padding-left:20px}
.turno--estudio .quien{color:var(--oxblood)}
.pregunta{margin:14px 0 0;padding:14px 16px;background:#fff;border:1px solid var(--linea);font-weight:500}
.pregunta::before{content:"Pregunta · ";font-weight:400;color:var(--tinta-suave);font-size:12px;letter-spacing:.1em;text-transform:uppercase}
.opciones{margin:0;padding:12px 16px 14px 20px;background:#fff;border:1px solid var(--linea);border-top:0;list-style:none;font-weight:400}
.opciones li{margin:6px 0}
details{margin:18px 0 0;border-top:1px solid var(--linea);padding-top:10px}
summary{cursor:pointer;font-size:13px;color:var(--tinta-suave)}
pre{margin:12px 0 0;padding:14px;background:#fff;border:1px solid var(--linea);overflow:auto;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;max-height:460px}
form{margin-top:36px;border-top:2px solid var(--tinta);padding-top:20px}
label{display:block;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--tinta-suave);margin-bottom:8px}
textarea{width:100%;min-height:110px;padding:14px;border:1px solid var(--linea);background:#fff;color:var(--tinta);font:inherit;resize:vertical}
textarea:focus{outline:2px solid var(--oxblood);outline-offset:1px}
.boton{margin-top:12px;padding:12px 22px;background:var(--tinta);color:var(--papel);border:0;font:600 14px/1 "Archivo",sans-serif;letter-spacing:.04em;cursor:pointer}
.boton:hover{background:var(--oxblood)}
.boton[disabled]{background:var(--linea);color:#8b8578;cursor:not-allowed}
.trabajo{margin:32px 0;padding:20px;background:#fff;border:1px solid var(--linea);border-left:3px solid var(--oxblood)}
.trabajo h2{margin:0 0 6px;font:600 17px/1.3 "Newsreader",Georgia,serif}
.trabajo p{margin:0;color:var(--tinta-suave);font-size:14px}
.trabajo ul{margin:12px 0 0;padding-left:18px;font-size:13px;color:var(--tinta-suave)}
.error{margin:24px 0;padding:16px 18px;background:#fbf0ee;border:1px solid var(--oxblood);border-left:3px solid var(--oxblood);font-size:14px}
.error p{margin:0 0 8px}
.error p:last-child{margin-bottom:0}
.error ul{margin:8px 0 0;padding-left:18px;font-size:13px}
.error li{margin-bottom:6px}
.error blockquote{margin:4px 0 0;padding-left:10px;border-left:2px solid var(--linea);color:var(--tinta-suave);font-size:13px}
.obra{margin:32px 0;padding:22px;background:#fff;border:1px solid var(--linea)}
.obra h2{margin:0 0 8px;font:600 19px/1.2 "Newsreader",Georgia,serif}
.obra p{margin:0 0 14px;font-size:14px;color:var(--tinta-suave)}
.obra a.enlace{display:inline-block;padding:12px 20px;background:var(--verde);color:#fff;text-decoration:none;font-weight:600;font-size:14px}
.pasos{margin:14px 0 0;padding:0;list-style:none;font-size:13px;color:var(--tinta-suave)}
.pasos li{padding:4px 0 4px 16px;position:relative}
.pasos li::before{content:"·";position:absolute;left:4px;color:var(--oxblood)}
.pie{margin-top:56px;border-top:1px solid var(--linea);padding-top:14px;font-size:12px;color:var(--tinta-suave)}
@media (max-width:560px){main{padding:28px 16px 72px}header.cabecera{flex-direction:column;gap:6px}.estado{text-align:left}}`;

const ROTULO_ESTADO = {
  conversando: 'Conversando',
  trabajando: 'Trabajando',
  listo: 'Obra publicada',
  error: 'Detenido',
};

// Las preguntas del estudio son de opciones cerradas: van con su lista numerada
// debajo, para que el cliente conteste con un número o con sus palabras.
const opcionesDe = (opciones) => {
  const lista = (Array.isArray(opciones) ? opciones : []).filter(Boolean);
  if (!lista.length) return '';
  return `<ul class="opciones">${lista.map((opcion) => `<li>${esc(opcion)}</li>`).join('')}</ul>`;
};

const turno = (mensaje) => {
  const clase = mensaje.rol === 'cliente' ? 'turno--cliente' : 'turno--estudio';
  const quien = mensaje.rol === 'cliente' ? 'Cliente' : 'Estudio';
  const parrafos = String(mensaje.texto || '')
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join('');
  return `<article class="turno ${clase}">
      <p class="quien">${quien}</p>
      ${parrafos}
      ${mensaje.pregunta ? `<p class="pregunta">${esc(mensaje.pregunta)}</p>${opcionesDe(mensaje.opciones)}` : ''}
    </article>`;
};

function panelTrabajo(sesion) {
  if (sesion.estado !== 'trabajando' || !sesion.trabajo) return '';
  const t = sesion.trabajo;
  const hechos = [
    t.consultas?.length ? `${t.consultas.length} consultas lanzadas` : null,
    t.referencias?.length ? `${t.referencias.length} candidatos, ${t.descartes?.length || 0} dominios descartados` : null,
    // Un intento fallido no es un sitio medido: se cuentan los buenos y se dice
    // sobre cuántos.
    t.mediciones?.length
      ? `${t.mediciones.filter((m) => m.ok).length} de ${t.mediciones.length} sitios medidos`
      : null,
    t.fotos?.length ? `${t.fotos.length} fotos con licencia` : null,
  ].filter(Boolean);

  return `<section class="trabajo" id="trabajo">
      <h2>${esc(t.detalle || 'Trabajando')}</h2>
      <p>Esto tarda unos minutos: se busca, se mide y se construye. La página se actualiza sola.</p>
      ${hechos.length ? `<ul>${hechos.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    </section>
    <script>
      (function () {
        var intentos = 0;
        var t = setInterval(function () {
          intentos += 1;
          if (intentos > 200) { clearInterval(t); return; }
          fetch('/estado', { headers: { accept: 'application/json' } })
            .then(function (r) { return r.json(); })
            .then(function (d) {
              if (d.estado !== 'trabajando') { location.reload(); }
            })
            .catch(function () {});
        }, 3000);
      })();
    </script>`;
}

function panelObra(sesion) {
  if (!sesion.obra) return '';
  const o = sesion.obra;
  const referencias =
    o.referencias_medidas > 0
      ? `Se midieron ${o.referencias_medidas} sitios del sector (nota media ${o.nota_media}/10) y no se copió nada de ellos.`
      : 'No hubo referencias medibles en esta corrida.';
  return `<section class="obra">
      <h2>La página está publicada</h2>
      <p>${esc(referencias)}</p>
      <p><strong>Estructura:</strong> ${esc(o.estructura)} — ${esc(o.razon)}</p>
      <a class="enlace" href="/obra/${esc(o.slug)}">Abrir /obra/${esc(o.slug)}</a>
      <details>
        <summary>Qué se hizo, paso a paso</summary>
        <pre>${esc(JSON.stringify(obraResumen(sesion), null, 2))}</pre>
      </details>
    </section>`;
}

const obraResumen = (sesion) => ({
  obra: sesion.obra,
  estructura: sesion.trabajo?.estructura || null,
  consultas: sesion.trabajo?.consultas || [],
  motores: sesion.trabajo?.motores || [],
  mediciones: (sesion.trabajo?.mediciones || []).map((m) => ({ url: m.url, ok: m.ok, nota: m.nota, error: m.error })),
  fotos: (sesion.trabajo?.fotos || []).map((f) => ({ archivo: f.archivo, seccion: f.seccion, alt: f.alt })),
});

const panelBrief = (sesion) => {
  if (!sesion.encargo) return '';
  return `<details>
      <summary>Brief de encargo (lo que el estudio entendió — corrígelo con un mensaje)</summary>
      <pre>${esc(JSON.stringify(sesion.encargo, null, 2))}</pre>
    </details>`;
};

// Dónde estaba lo rechazado, dicho como lo diría una persona. La ruta del brief
// ("propuesta.titular") es jerga de programador y no se enseña.
const SECCIONES = [
  [/^propuesta/, 'la propuesta'],
  [/^areas/, 'una de las áreas'],
  [/^proceso/, 'el proceso'],
  [/^alcance/, 'el alcance'],
  [/^consulta/, 'la consulta'],
  [/^aviso/, 'el aviso'],
  [/^seo/, 'el título o el resumen que salen en Google'],
  [/^direccion_diseno/, 'la dirección de diseño'],
  [/^fotos/, 'el texto de una foto'],
];

// El motivo de la auditoría, sin los nombres internos de cada regla.
const MOTIVOS_LEGIBLES = [
  [/cifra (\d+)/i, (m) => `una cifra que no nos diste (${m[1]})`],
  [/cifra con unidad/i, () => 'una cantidad que no nos diste'],
  [/años o trayectoria/i, () => 'años de trayectoria que no nos diste'],
  [/testimonio|recomendaci/i, () => 'una recomendación de un cliente'],
  [/promesa/i, () => 'una promesa de resultado'],
  [/JSON/i, () => 'un texto que no se pudo leer'],
];

const seccionDe = (ruta) => SECCIONES.find(([patron]) => patron.test(String(ruta || '')))?.[1] || 'el texto';

const motivoLegible = (motivo) => {
  const encontrado = MOTIVOS_LEGIBLES.find(([patron]) => patron.test(String(motivo || '')));
  return encontrado ? encontrado[1](String(motivo).match(encontrado[0])) : 'un dato que no consta en lo que nos contaste';
};

// Un rechazo sin explicación no sirve de nada al cliente: esto cuenta qué se
// rechazó y dónde estaba, en palabras normales.
function panelMotivos(sesion) {
  const motivos = sesion.estado === 'error' ? sesion.trabajo?.motivos || [] : [];
  if (!motivos.length) return '';

  const vistos = motivos.slice(0, 8).map((m) => {
    const texto = m.texto ? `<blockquote>${esc(m.texto)}</blockquote>` : '';
    return `<li><strong>En ${esc(seccionDe(m.ruta))}:</strong> ${esc(motivoLegible(m.motivo))}.${texto}</li>`;
  });
  const resto = motivos.length > vistos.length ? `<li>Y ${motivos.length - vistos.length} más con el mismo problema.</li>` : '';

  return `<div class="error">
      <p><strong>${esc(sesion.error)}</strong></p>
      <p>El texto de la página incluía esto, que no salió de lo que nos contaste:</p>
      <ul>${vistos.join('')}${resto}</ul>
      <p>Cuéntame esos datos o dime que los quite, y vuelvo a escribir la página sin ellos.</p>
    </div>`;
}

export function paginaChat(sesion) {
  const terminado = sesion.estado === 'trabajando';
  const historial = sesion.mensajes.map(turno).join('\n');

  return `<!DOCTYPE html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Estudio · encargo y obra</title>
<meta name="robots" content="noindex">
${terminado ? '<meta http-equiv="refresh" content="6">' : ''}
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="cabecera">
    <div class="marca">Estudio de página web<span>encargo · medición · obra</span></div>
    <p class="estado"><strong>${esc(ROTULO_ESTADO[sesion.estado] || sesion.estado)}</strong><br>${esc(
      sesion.trabajo?.fase && sesion.estado === 'trabajando' ? sesion.trabajo.detalle || '' : ''
    )}</p>
  </header>

  ${historial || `<article class="turno turno--estudio"><p class="quien">Estudio</p><p>Cuéntame qué negocio es y para qué necesita la página. Con eso empiezo el encargo.</p></article>`}

  ${panelTrabajo(sesion)}
  ${panelObra(sesion)}

  ${sesion.error ? panelMotivos(sesion) || `<p class="error">${esc(sesion.error)}</p>` : ''}

  ${panelBrief(sesion)}

  <form method="post" action="/mensaje">
    <label for="mensaje">${terminado ? 'Espera a que termine el trabajo' : 'Tu mensaje'}</label>
    <textarea id="mensaje" name="mensaje" ${terminado ? 'disabled' : 'required'} placeholder="Cuéntame qué negocio es, dónde está y para qué necesitas la página."></textarea>
    <button class="boton" type="submit" ${terminado ? 'disabled' : ''}>Enviar</button>
  </form>

  <p class="pie">Las referencias se buscan, se miden y se descartan; nunca se copian. Las fotos son de Unsplash con su crédito. Lo que el encargo no trae no se imprime.</p>
</main>
</body>
</html>
`;
}

export function paginaError({ titulo, detalle, estado = 500 }) {
  return `<!DOCTYPE html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="cabecera">
    <div class="marca">Estudio<span>encargo · medición · obra</span></div>
    <p class="estado">${estado}</p>
  </header>
  <p class="error">${esc(titulo)}</p>
  <p>${esc(detalle)}</p>
  <p><a class="enlace" href="/" style="background:#17150f;color:#f6f1e7;padding:12px 20px;text-decoration:none">Volver al estudio</a></p>
</main>
</body>
</html>
`;
}
