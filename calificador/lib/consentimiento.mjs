// Cierre del banner de cookies antes de medir y de capturar.
//
// Se llama una sola vez por URL, después de cargar la página y antes de medir:
// un banner fijo tapa el hero en la captura fullPage y sus palabras contaminan
// las medidas del primer viewport.
//
// Orden de preferencia: rechazar / solo necesarias / cerrar antes que aceptar.
// No activamos rastreo en sitios ajenos si hay una alternativa que lo evite.
// El clic es real (Input.dispatchMouseEvent), no .click() de JavaScript: los CMP
// escuchan eventos de puntero y muchos ignoran los sintéticos.

import { evaluar, dormir } from './cdp.mjs';

// Selectores conocidos de los CMP más frecuentes. Primero rechazar, luego cerrar,
// luego aceptar: si solo hay aceptar, se acepta.
export const SELECTORES_CONSENTIMIENTO = [
  {
    cmp: 'OneTrust',
    rechazar: ['#onetrust-reject-all-handler', '#onetrust-reject-btn-handler'],
    cerrar: ['#onetrust-close-btn-container button', '.onetrust-close-btn-handler'],
    aceptar: ['#onetrust-accept-btn-handler'],
  },
  {
    cmp: 'Cookiebot',
    rechazar: ['#CybotCookiebotDialogBodyLevelButtonDecline', '#CybotCookiebotDialogBodyButtonDecline'],
    cerrar: ['#CybotCookiebotDialogBodyLevelButtonClose'],
    aceptar: ['#CybotCookiebotDialogBodyLevelButtonAccept', '#CybotCookiebotDialogBodyButtonAccept'],
  },
  {
    cmp: 'Didomi',
    rechazar: ['#didomi-notice-disagree-button', '.didomi-notice-disagree-button'],
    cerrar: ['.didomi-popup-notice-close', '#didomi-notice-close'],
    aceptar: ['#didomi-notice-agree-button', '.didomi-notice-agree-button'],
  },
  {
    cmp: 'TrustArc',
    rechazar: ['#truste-reject-btn', '#truste-consent-required'],
    cerrar: [],
    aceptar: ['#truste-consent-button'],
  },
  {
    cmp: 'Quantcast',
    rechazar: ['.qc-cmp2-summary-buttons button[mode="secondary"]', '#qc-cmp2-ui button[mode="secondary"]'],
    cerrar: [],
    aceptar: ['.qc-cmp2-summary-buttons button[mode="primary"]', '#qc-cmp2-ui button[mode="primary"]'],
  },
  {
    cmp: 'Usercentrics',
    rechazar: ['#uc-deny-all-button', '[data-testid="uc-deny-all-button"]'],
    cerrar: ['#uc-close-button', '[data-testid="uc-close-button"]'],
    aceptar: ['#uc-accept-all-button', '[data-testid="uc-accept-all-button"]'],
  },
  {
    cmp: 'Osano',
    rechazar: ['.osano-cm-deny', '.osano-cm-button--type_deny'],
    cerrar: ['.osano-cm-close'],
    aceptar: ['.osano-cm-accept-all', '.osano-cm-button--type_accept'],
  },
  {
    cmp: 'Complianz',
    rechazar: ['#cmplz-deny', '.cmplz-deny'],
    cerrar: [],
    aceptar: ['#cmplz-accept', '.cmplz-accept'],
  },
  {
    cmp: 'Borlabs',
    rechazar: ['[data-cookie-accept-essential]', '#CookiePrefDenyAll'],
    cerrar: ['.borlabs-cookie-close'],
    aceptar: ['[data-cookie-accept-all]', '.borlabs-cookie-btn-accept-all'],
  },
  {
    cmp: 'CookieYes',
    rechazar: ['.cky-btn-reject', '[data-cky-tag="reject-button"]'],
    cerrar: ['.cky-btn-close'],
    aceptar: ['.cky-btn-accept', '[data-cky-tag="accept-button"]'],
  },
  {
    cmp: 'Sourcepoint',
    rechazar: ['.sp_choice_type_12', 'button[title="Reject All"]', 'button[aria-label="Reject All"]'],
    cerrar: ['.sp_choice_type_13', 'button[title="Close"]'],
    aceptar: ['.sp_choice_type_11', 'button[title="Accept All"]', 'button[aria-label="Accept All"]'],
  },
  {
    cmp: 'Google Funding Choices',
    rechazar: ['button.fc-cta-do-not-consent', '.fc-cta-do-not-consent'],
    cerrar: [],
    aceptar: ['button.fc-cta-consent', 'button.fc-button.fc-cta-consent'],
  },
  {
    // Módulo EU Cookie Compliance de Drupal (Garrigues, entre otros): el botón
    // de aceptar se llama "agree-button" y el de rechazar "decline-button".
    cmp: 'EU Cookie Compliance (Drupal)',
    rechazar: ['#sliding-popup .decline-button', '.eu-cookie-compliance-banner .decline-button'],
    cerrar: [],
    aceptar: ['#sliding-popup .agree-button', '.eu-cookie-compliance-banner .agree-button'],
  },
];

// Textos normalizados que reconocemos como control de consentimiento.
export const PATRONES_TEXTO = {
  rechazar: [
    'rechazar',
    'rechazo',
    'rechazar todo',
    'rechazar todas',
    'rechazar cookies',
    'lo rechazo',
    'denegar',
    'denegar todo',
    'denegar cookies',
    'declinar',
    'no aceptar',
    'no acepto',
    'solo necesarias',
    'solo las necesarias',
    'solo cookies necesarias',
    'solo esenciales',
    'solo lo esencial',
    'necesarias solamente',
    'reject',
    'reject all',
    'reject cookies',
    'decline',
    'decline all',
    'deny',
    'deny all',
    'refuse',
    'refuse all',
    'necessary only',
    'only necessary',
    'essential only',
    'only essential',
    'use necessary cookies only',
  ],
  cerrar: ['cerrar', 'close', '×', 'x', 'aceptar y cerrar', 'entendido y cerrar'],
  aceptar: [
    'aceptar',
    'acepto',
    'aceptar todo',
    'aceptar todas',
    'aceptar cookies',
    'acepto todo',
    'estoy de acuerdo',
    'de acuerdo',
    'consentir',
    'consiento',
    'permitir',
    'permitir todo',
    'permitir todas',
    'entendido',
    'vale',
    'ok',
    'okey',
    'accept',
    'accept all',
    'accept cookies',
    'agree',
    'i agree',
    'got it',
    'allow',
    'allow all',
  ],
};

// --- Código que corre dentro de la página -----------------------------------
//
// Se serializa con toString() y se evalúa con Runtime.evaluate, igual que
// lib/medidas-en-pagina.mjs. No puede importar nada ni ver variables del módulo.

const RE_BANNER =
  'cookie|consent|consentimiento|gdpr|cmp|banner|privacy|privacidad|aviso|didomi|onetrust|truste|usercentrics|osano|complianz|borlabs|cky|cookieyes|sp_message|fc-consent|qc-cmp|CybotCookiebot|sliding-popup|eu-cookie-compliance|iubenda|klaro|tarteaucitron|axeptio|moove_gdpr';

// Espera a que la página esté asentada: carga completa, fuentes listas y un
// frame pintado. Los CMP aparecen después del load, así que luego se sondea.
export function asentarEnPagina() {
  return (async () => {
    const t0 = Date.now();
    while (document.readyState !== 'complete' && Date.now() - t0 < 45000) {
      await new Promise((r) => setTimeout(r, 100));
    }
    try {
      await document.fonts.ready;
    } catch {
      /* sin Font Loading API: no es bloqueante */
    }
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 120)));
    return { readyState: document.readyState, ms: Date.now() - t0 };
  })();
}

export function detectarCandidatosEnPagina(opciones) {
  const { selectores, patrones, reBanner, esperaMs, intervaloMs } = opciones;
  const VW = window.innerWidth;
  const VH = window.innerHeight;
  const doc = document;
  const RE = new RegExp(reBanner, 'i');

  const normalizar = (texto) =>
    (texto || '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[.·:;!¡?¿]+$/g, '')
      .trim();

  const visible = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (parseFloat(cs.opacity || '1') === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  };

  const firma = (el) => {
    const clases = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean).slice(0, 2).join('.');
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${clases ? `.${clases}` : ''}`;
  };

  const areaEnViewport = (el) => {
    const r = el.getBoundingClientRect();
    const ancho = Math.max(0, Math.min(r.right, VW) - Math.max(r.left, 0));
    const alto = Math.max(0, Math.min(r.bottom, VH) - Math.max(r.top, 0));
    return ancho * alto;
  };

  // ¿El control vive dentro de algo que parece un banner de cookies? Solo se
  // aceptan dos pruebas: id/clase de banner en algún ancestro, o un contenedor
  // fijo que ocupe al menos el 15% del viewport.
  const contenedorDeBanner = (el) => {
    let nodo = el;
    let fijo = null;
    while (nodo && nodo !== doc.documentElement) {
      const etiquetas = `${nodo.id || ''} ${nodo.getAttribute && (nodo.getAttribute('class') || '')}`;
      if (RE.test(etiquetas)) return { banner: true, motivo: 'id/clase de banner', selector: firma(nodo) };
      const cs = getComputedStyle(nodo);
      if (!fijo && (cs.position === 'fixed' || cs.position === 'sticky')) {
        const area = areaEnViewport(nodo);
        if (area >= 0.15 * VW * VH) {
          fijo = { motivo: 'contenedor fijo ≥15% del viewport', selector: firma(nodo) };
        }
      }
      nodo = nodo.parentElement;
    }
    return fijo ? { banner: true, ...fijo } : { banner: false };
  };

  const textoDe = (el) =>
    (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();

  const clasificar = (texto) => {
    const t = normalizar(texto);
    if (!t || t.length > 60) return null;
    if (patrones.rechazar.includes(t)) return 'rechazar';
    if (patrones.cerrar.includes(t)) return 'cerrar';
    if (patrones.aceptar.includes(t)) return 'aceptar';
    return null;
  };

  const candidato = (el, tipo, via, cmp) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    // El centro puede estar tapado por otro nodo del propio banner (un span, un
    // icono, una capa con posición). Se prueban varios puntos del rect y se elige
    // el primero donde el clic cae de verdad en el botón: un clic ciego al centro
    // no dispara el handler y el banner sigue abierto.
    const fracciones = [
      [0.5, 0.5],
      [0.25, 0.5],
      [0.75, 0.5],
      [0.5, 0.3],
      [0.5, 0.7],
    ];
    let x = null;
    let y = null;
    let alcanzado = false;
    for (const [fx, fy] of fracciones) {
      const px = Math.round(r.left + r.width * fx);
      const py = Math.round(r.top + r.height * fy);
      if (px < 0 || py < 0 || px > VW || py > VH) continue;
      if (x === null) {
        x = px;
        y = py;
      }
      const golpeado = doc.elementFromPoint(px, py);
      if (golpeado && (golpeado === el || el.contains(golpeado))) {
        x = px;
        y = py;
        alcanzado = true;
        break;
      }
    }
    if (x === null) return null;
    return {
      tipo,
      via,
      cmp: cmp || null,
      firma: firma(el),
      texto: normalizar(textoDe(el)).slice(0, 60),
      x,
      y,
      ancho: Math.round(r.width),
      alto: Math.round(r.height),
      alcanzado,
    };
  };

  // 1) Selectores conocidos, por prioridad de tipo.
  const conocidos = [];
  for (const tipo of ['rechazar', 'cerrar', 'aceptar']) {
    for (const cmp of selectores) {
      for (const selector of cmp[tipo] || []) {
        let el = null;
        try {
          el = doc.querySelector(selector);
        } catch {
          el = null;
        }
        if (!el || !visible(el)) continue;
        const c = candidato(el, tipo, 'selector', cmp.cmp);
        if (c) c.selector = selector;
        if (c) conocidos.push(c);
      }
    }
  }

  // 2) Heurística genérica: texto reconocible dentro de un banner.
  const heuristicos = [];
  const controles = Array.from(
    doc.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]')
  ).filter(visible);
  for (const el of controles) {
    const tipo = clasificar(textoDe(el));
    if (!tipo) continue;
    const dentro = contenedorDeBanner(el);
    if (!dentro.banner) continue;
    const c = candidato(el, tipo, 'heuristica', null);
    if (!c) continue;
    c.contenedor = dentro.selector;
    c.motivo_contenedor = dentro.motivo;
    heuristicos.push(c);
  }

  // Orden: rechazar → cerrar → aceptar. Dentro del mismo tipo, el más grande
  // primero (los CTA de consentimiento suelen ser los más grandes del banner).
  const ORDEN = { rechazar: 0, cerrar: 1, aceptar: 2 };
  heuristicos.sort((a, b) => ORDEN[a.tipo] - ORDEN[b.tipo] || b.ancho * b.alto - a.ancho * a.alto);

  // El tipo manda: rechazar siempre antes que aceptar, aunque el botón de
  // aceptar esté mejor alcanzado. Ordenar por "alcanzado" primero hacía que un
  // banner con el declive a medio pintar acabara aceptando.
  const prioridad = (c) => [ORDEN[c.tipo] ?? 9, c.alcanzado ? 0 : 1];
  const comparar = (a, b) => {
    const [ta, aa] = prioridad(a);
    const [tb, ab] = prioridad(b);
    return ta - tb || aa - ab || b.ancho * b.alto - a.ancho * a.alto;
  };

  // Un mismo botón puede aparecer por varios selectores del mismo CMP: se
  // deduplica por firma + texto para no gastar clics en el mismo elemento.
  const vistos = new Set();
  const candidatos = [];
  for (const c of [...conocidos, ...heuristicos].sort(comparar)) {
    const clave = `${c.firma}|${c.texto}|${c.tipo}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    candidatos.push(c);
  }

  // 3) ¿Hay banner aunque no haya botón reconocible?
  let banner = null;
  if (!candidatos.length) {
    const sospechosos = [];
    for (const el of doc.querySelectorAll('body *')) {
      if (!visible(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      const etiquetas = `${el.id || ''} ${el.getAttribute('class') || ''}`;
      const area = areaEnViewport(el);
      if (area < 0.05 * VW * VH) continue;
      if (!RE.test(etiquetas)) continue;
      sospechosos.push({
        selector: el.id ? `#${el.id}` : firma(el),
        texto: normalizar(el.innerText || '').slice(0, 120),
        area_pct: Math.round((area / (VW * VH)) * 1000) / 10,
        area_px2: Math.round(area),
      });
    }
    sospechosos.sort((a, b) => b.area_px2 - a.area_px2);
    banner = sospechosos[0] || null;
  }

  return {
    detectado: Boolean(candidatos.length || banner),
    candidatos: candidatos.slice(0, 6),
    conocido: conocidos.length > 0,
    banner,
  };
}

// Quita el bloqueo de scroll y esconde los overlays que sobrevivieron al cierre.
export function limpiarPaginaEnPagina(opciones) {
  const { reBanner, umbralResidual } = opciones;
  const VW = window.innerWidth;
  const VH = window.innerHeight;
  const doc = document;
  const RE = new RegExp(reBanner, 'i');

  const firma = (el) => {
    const clases = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean).slice(0, 2).join('.');
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${clases ? `.${clases}` : ''}`;
  };

  // Sin esto la captura fullPage sale cortada: un overflow:hidden en html/body
  // recorta el clip a la altura del viewport.
  let overflowDesbloqueado = false;
  const raices = [doc.documentElement, doc.body].filter(Boolean);
  for (const el of raices) {
    const cs = getComputedStyle(el);
    if (cs.overflow === 'hidden' || cs.overflowY === 'hidden' || cs.overflowX === 'hidden' || cs.overflow === 'clip') {
      el.style.setProperty('overflow', 'visible', 'important');
      el.style.setProperty('overflow-y', 'visible', 'important');
      overflowDesbloqueado = true;
    }
    if (cs.position === 'fixed') {
      el.style.setProperty('position', 'static', 'important');
      overflowDesbloqueado = true;
    }
    if (cs.height === '100%' && (cs.overflow === 'hidden' || cs.overflowY === 'hidden')) {
      el.style.setProperty('height', 'auto', 'important');
    }
  }

  // Texto total del documento: un overlay no puede llevarse medio sitio consigo.
  let palabrasTotales = 0;
  try {
    palabrasTotales = (doc.body.innerText || '').trim().split(/\s+/).filter(Boolean).length;
  } catch {
    palabrasTotales = 0;
  }

  const residuales = [];
  for (const el of doc.querySelectorAll('body *')) {
    if (!el.isConnected) continue;
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const z = parseInt(cs.zIndex, 10);
    if (!Number.isFinite(z) || z < 100) continue;
    const r = el.getBoundingClientRect();
    const ancho = Math.max(0, Math.min(r.right, VW) - Math.max(r.left, 0));
    const alto = Math.max(0, Math.min(r.bottom, VH) - Math.max(r.top, 0));
    const area = ancho * alto;
    const etiquetas = `${el.id || ''} ${el.getAttribute('class') || ''}`;
    const pareceBanner = RE.test(etiquetas);
    // Dos criterios: un overlay de cookies conocido se oculta aunque se haya
    // encogido a una pestaña (los CMP colapsan al aceptar y dejan una barra con
    // su texto); el resto de la página solo se toca si ocupa ≥20% del viewport.
    if (pareceBanner ? area < 0.01 * VW * VH : area < umbralResidual * VW * VH) continue;
    // Guarda: si el elemento contiene casi todo el texto de la página no es un
    // overlay, es la página. Esconderlo sería destruir la medición.
    const propias = ((el.innerText || '').trim().split(/\s+/).filter(Boolean).length || 0);
    if (palabrasTotales > 0 && propias / palabrasTotales >= 0.5) continue;
    el.style.setProperty('display', 'none', 'important');
    residuales.push({
      selector: el.id ? `#${el.id}` : firma(el),
      area_pct: Math.round((area / (VW * VH)) * 1000) / 10,
      z_index: z,
      parece_banner: pareceBanner,
    });
  }

  return { overflow_desbloqueado: overflowDesbloqueado, residual_oculto: residuales };
}

// --- Orquestación ------------------------------------------------------------

const serializar = (fn, args) => `(${fn.toString()})(${JSON.stringify(args)})`;

async function clicReal(cdp, sessionId, { x, y }) {
  const base = { x, y, button: 'left', clickCount: 1 };
  await cdp.enviar('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 }, sessionId);
  await cdp.enviar('Input.dispatchMouseEvent', { type: 'mousePressed', ...base }, sessionId);
  await cdp.enviar('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base }, sessionId);
}

/**
 * Cierra el banner de cookies de la página abierta.
 *
 * Nunca lanza por un fallo de cierre: devuelve el bloque de auditoría con
 * metodo:"ninguno" y medicion_contaminada:true para que la corrida siga y el
 * informe diga la verdad.
 *
 * @returns {Promise<{detectado: boolean, metodo: 'selector'|'heuristica'|'oculto'|'ninguno',
 *   selector_usado: string|null, texto_boton: string|null, overflow_desbloqueado: boolean,
 *   residual_oculto: string[], tiempo_ms: number, medicion_contaminada: boolean}>}
 */
export async function cerrarConsentimiento(
  cdp,
  sessionId,
  { esperaMs = 2500, intervaloMs = 200, asentamientoMs = 250, trasCierreMs = 3000, intentosPorClick = 3 } = {}
) {
  const inicio = Date.now();
  const auditoria = {
    detectado: false,
    metodo: 'ninguno',
    selector_usado: null,
    texto_boton: null,
    overflow_desbloqueado: false,
    residual_oculto: [],
    tiempo_ms: 0,
    medicion_contaminada: false,
  };

  try {
    await evaluar(cdp, sessionId, serializar(asentarEnPagina, {}), { awaitPromise: true });

    const opcionesDeteccion = {
      selectores: SELECTORES_CONSENTIMIENTO,
      patrones: PATRONES_TEXTO,
      reBanner: RE_BANNER,
      esperaMs,
      intervaloMs,
    };

    // Sondeo: los CMP se pintan después del load y algunos tardan segundos.
    //
    // No basta con dejar de mirar en cuanto aparece un banner: si el botón de
    // rechazar se pinta un instante después que el de aceptar, cerraríamos por
    // aceptar y activaríamos rastreo sin necesidad. Se sigue sondeando hasta
    // encontrar un rechazo (o agotar el presupuesto), y se guarda la mejor
    // detección vista: rechazar > cerrar > aceptar.
    const PESO = { rechazar: 0, cerrar: 1, aceptar: 2 };
    const peso = (d) => {
      if (!d || !d.detectado) return 99;
      if (!d.candidatos.length) return 50; // banner sin botones: último recurso
      return Math.min(...d.candidatos.map((c) => PESO[c.tipo] ?? 9));
    };
    const limite = Date.now() + esperaMs;
    let deteccion = null;
    do {
      const lectura = await evaluar(cdp, sessionId, serializar(detectarCandidatosEnPagina, opcionesDeteccion));
      if (lectura && (lectura.detectado || lectura.candidatos.length)) {
        if (!deteccion || peso(lectura) < peso(deteccion)) deteccion = lectura;
      }
      if (deteccion && peso(deteccion) === 0) break; // ya hay un rechazo
      await dormir(intervaloMs);
    } while (Date.now() < limite);
    if (!deteccion) {
      deteccion = await evaluar(cdp, sessionId, serializar(detectarCandidatosEnPagina, opcionesDeteccion));
    }

    auditoria.detectado = Boolean(deteccion && deteccion.detectado);

    if (auditoria.detectado && deteccion.candidatos.length) {
      let clicks = 0;
      let rechazoFallido = false;
      for (const candidato of deteccion.candidatos.slice(0, intentosPorClick)) {
        // Si ya se intentó rechazar y no cerró, NO se prueba aceptar: activar
        // rastreo no es un plan B. Se pasa a ocultar y a marcar la medición.
        if (rechazoFallido && candidato.tipo === 'aceptar') break;
        clicks++;
        await clicReal(cdp, sessionId, candidato);
        await dormir(asentamientoMs);
        // Los CMP animan el cierre (200–600 ms). Comprobar una sola vez a los
        // 250 ms hacía creer que el botón no funcionaba y probar el siguiente,
        // que solía ser "aceptar": se rechazaba y luego se aceptaba.
        let cerrado = false;
        const limiteCierre = Date.now() + trasCierreMs;
        do {
          const comprobacion = await evaluar(
            cdp,
            sessionId,
            serializar(detectarCandidatosEnPagina, opcionesDeteccion)
          );
          if (!comprobacion || !comprobacion.detectado) {
            cerrado = true;
            break;
          }
          await dormir(150);
        } while (Date.now() < limiteCierre);
        if (cerrado) {
          auditoria.metodo = candidato.via === 'selector' ? 'selector' : 'heuristica';
          auditoria.selector_usado = candidato.via === 'selector' ? candidato.selector : candidato.firma;
          auditoria.texto_boton = candidato.texto || null;
          break;
        }
        if (candidato.tipo === 'rechazar' || candidato.tipo === 'cerrar') rechazoFallido = true;
      }
      auditoria.clics = clicks;
      if (auditoria.metodo === 'ninguno') {
        // Se hizo clic y el CMP no se cerró: queda el paso de limpieza y, si
        // tampoco basta, la marca de medición contaminada.
        const ultimo = deteccion.candidatos[0];
        auditoria.selector_usado = ultimo.via === 'selector' ? ultimo.selector : ultimo.firma;
        auditoria.texto_boton = ultimo.texto || null;
      }
    }

    // Limpieza: desbloqueo de scroll y overlays que sobrevivieron.
    const limpieza = await evaluar(
      cdp,
      sessionId,
      serializar(limpiarPaginaEnPagina, { reBanner: RE_BANNER, umbralResidual: 0.2 })
    );
    auditoria.overflow_desbloqueado = Boolean(limpieza && limpieza.overflow_desbloqueado);
    auditoria.residual_oculto = (limpieza && limpieza.residual_oculto) || [];

    if (auditoria.detectado && auditoria.metodo === 'ninguno') {
      auditoria.metodo = auditoria.residual_oculto.length ? 'oculto' : 'ninguno';
    }

    // Contaminada si el banner no se cerró con un clic real: ocultarlo es un
    // parche que puede dejar el scroll bloqueado o tapar contenido legítimo.
    auditoria.medicion_contaminada = auditoria.detectado && !['selector', 'heuristica'].includes(auditoria.metodo);
  } catch (error) {
    auditoria.error = error && error.message ? error.message : String(error);
    auditoria.medicion_contaminada = auditoria.detectado;
  }

  auditoria.tiempo_ms = Date.now() - inicio;
  auditoria.terminado_en = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  return auditoria;
}
