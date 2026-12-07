// Medidas tomadas en la página renderizada.
//
// Esta función NO se llama como módulo: se serializa con toString() y se evalúa
// dentro de la página vía CDP Runtime.evaluate. Por eso no puede importar nada
// ni usar variables del módulo. Las funciones de color llegan inyectadas en el
// mismo ámbito por lib/medir.mjs (mismas implementaciones que testea el test de
// contraste), y por eso se llaman en modo declaración, sin ámbito propio.

/* eslint-disable no-unused-vars */

export function medidasDeLaPagina() {
  const VW = window.innerWidth;
  const VH = window.innerHeight;
  const doc = document;
  const cuerpo = doc.body || doc.documentElement;
  const estilos = new Map();
  const errores = [];

  const intentar = (nombre, fn, defecto) => {
    try {
      return fn();
    } catch (error) {
      errores.push(`${nombre}: ${error && error.message ? error.message : String(error)}`);
      return defecto;
    }
  };

  const estilo = (el) => {
    let cs = estilos.get(el);
    if (!cs) {
      cs = getComputedStyle(el);
      estilos.set(el, cs);
    }
    return cs;
  };

  const esVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = estilo(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (parseFloat(cs.opacity || '1') === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };

  const palabras = (texto) => {
    if (!texto) return 0;
    return texto.trim().split(/\s+/).filter(Boolean).length;
  };

  const normalizarEspacios = (texto) => (texto || '').replace(/\s+/g, ' ').trim();

  const rectDeTexto = (nodo) => {
    try {
      const rango = doc.createRange();
      rango.selectNodeContents(nodo);
      const caja = rango.getBoundingClientRect();
      return caja;
    } catch {
      return null;
    }
  };

  const IGNORADAS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'TITLE', 'META', 'LINK', 'BASE']);

  const recopilarTexto = () => {
    const salida = [];
    const paseo = doc.createTreeWalker(cuerpo, NodeFilter.SHOW_TEXT, {
      acceptNode(nodo) {
        if (!nodo.nodeValue || !nodo.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const padre = nodo.parentElement;
        if (!padre || IGNORADAS.has(padre.tagName)) return NodeFilter.FILTER_REJECT;
        if (!esVisible(padre)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    while (paseo.nextNode()) {
      const nodo = paseo.currentNode;
      const caja = rectDeTexto(nodo);
      if (!caja || caja.width < 1 || caja.height < 1) continue;
      salida.push({
        padre: nodo.parentElement,
        texto: normalizarEspacios(nodo.nodeValue),
        rect: caja,
      });
    }
    return salida;
  };

  const nodos = recopilarTexto();

  // Overlays (banners de cookies, modales) no representan el diseño de la página:
  // se excluyen SOLO al elegir el párrafo dominante y el contenedor principal.
  // Los recuentos de texto visible sí los incluyen, porque se ven de verdad.
  const estaEnOverlay = (el) => {
    let nodo = el;
    while (nodo && nodo !== doc.documentElement) {
      if (nodo.tagName === 'DIALOG') return true;
      if (nodo.getAttribute && nodo.getAttribute('aria-modal') === 'true') return true;
      const rol = ((nodo.getAttribute && nodo.getAttribute('role')) || '').toLowerCase();
      if (rol === 'dialog' || rol === 'alertdialog') return true;
      const posicion = estilo(nodo).position;
      if (posicion === 'fixed' || posicion === 'sticky') return true;
      nodo = nodo.parentElement;
    }
    return false;
  };

  // --- Elige el párrafo dominante.
  //
  // Regla: entre los <p> visibles con ≥30 caracteres (sin overlays), me quedo con
  // el tamaño de letra MÁS FRECUENTE, y dentro de ese tamaño, con el bloque con
  // más texto. Así se mide el texto de cuerpo y no una línea de titular suelta.
  // El bloque elegido queda descrito en `parrafo_dominante` para poder auditarlo.
  const textoDe = (el) => normalizarEspacios(el.innerText || el.textContent || '');

  let parrafoDominante = null;
  let parrafoDominanteInfo = null;
  try {
    const parrafos = Array.from(doc.querySelectorAll('p')).filter(
      (p) => esVisible(p) && textoDe(p).length >= 30
    );
    const fueraDeOverlays = parrafos.filter((p) => !estaEnOverlay(p));
    const candidatos = fueraDeOverlays.length ? fueraDeOverlays : parrafos;
    if (candidatos.length) {
      const porTamano = new Map();
      for (const p of candidatos) {
        const tam = parseFloat(estilo(p).fontSize) || 0;
        if (!porTamano.has(tam)) porTamano.set(tam, []);
        porTamano.get(tam).push(p);
      }
      // Tamaño más frecuente; si hay empate, el mayor (más legible y más probable como cuerpo).
      let tamanoElegido = null;
      let grupoElegido = [];
      for (const [tam, grupo] of porTamano) {
        if (
          tamanoElegido === null ||
          grupo.length > grupoElegido.length ||
          (grupo.length === grupoElegido.length && tam > tamanoElegido)
        ) {
          tamanoElegido = tam;
          grupoElegido = grupo;
        }
      }
      parrafoDominante = grupoElegido.reduce((a, b) => (textoDe(b).length > textoDe(a).length ? b : a));
      const caja = parrafoDominante.getBoundingClientRect();
      parrafoDominanteInfo = {
        muestra: textoDe(parrafoDominante).slice(0, 90),
        tamano_px: tamanoElegido,
        ancho_px: Math.round(caja.width),
        caracteres: textoDe(parrafoDominante).length,
        criterio:
          'entre los <p> visibles con ≥30 caracteres fuera de overlays: tamaño de letra más frecuente y, dentro de él, el texto más largo',
        parrafos_considerados: candidatos.length,
        parrafos_en_ese_tamano: grupoElegido.length,
      };
    }
  } catch (error) {
    errores.push(`parrafo_dominante: ${error.message}`);
  }

  // --- Dimensión 1: claridad de propuesta de valor

  // H1: se separa lo que existe de lo que se ve. Un <h1 style="display:none">
  // es relleno para SEO: cuenta en semántica, no en claridad (nadie lo lee).
  const h1Todos = Array.from(doc.querySelectorAll('h1'));
  const motivoOculto = (el) => {
    const cs = estilo(el);
    if (cs.display === 'none') return 'display:none';
    if (cs.visibility === 'hidden' || cs.visibility === 'collapse') return 'visibility:hidden';
    if (parseFloat(cs.opacity || '1') === 0) return 'opacity:0';
    const r = el.getBoundingClientRect();
    if (r.width <= 0.5 || r.height <= 0.5) return 'tamaño 0';
    if (el.closest('[aria-hidden="true"]')) return 'aria-hidden';
    return null;
  };
  const h1Ocultos = h1Todos
    .map((el) => ({
      elemento: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`,
      texto: normalizarEspacios(el.textContent).slice(0, 120),
      motivo: motivoOculto(el),
    }))
    .filter((x) => x.motivo);
  const h1Visibles = h1Todos.filter((el) => !motivoOculto(el));
  const h1 = h1Visibles[0] || null;
  // Un H1 puede ser solo un logo: se mide el texto, y se deja la evidencia del alt.
  const altDelH1 = h1
    ? normalizarEspacios(
        Array.from(h1.querySelectorAll('img'))
          .map((img) => img.getAttribute('alt') || '')
          .join(' ')
      )
    : null;

  const buscarSubtitulo = () => {
    if (!h1) return { hay: false, motivo: 'sin h1' };
    const ETIQUETAS = new Set(['P', 'H2', 'H3', 'H4', 'DIV', 'SPAN', 'HEADER', 'BLOCKQUOTE', 'LI']);
    const candidatos = [];
    let hermano = h1;
    while (candidatos.length < 2) {
      hermano = hermano.nextElementSibling;
      if (!hermano) break;
      candidatos.push(hermano);
    }
    if (!candidatos.length) {
      // Sin hermanos: los 2 elementos siguientes en orden de documento.
      const todos = Array.from(cuerpo.querySelectorAll('*'));
      const posicion = todos.indexOf(h1);
      if (posicion >= 0) candidatos.push(...todos.slice(posicion + 1, posicion + 3));
    }
    for (const el of candidatos) {
      if (!ETIQUETAS.has(el.tagName)) continue;
      if (!esVisible(el)) continue;
      const texto = normalizarEspacios(el.textContent);
      if (palabras(texto) >= 3 && texto.length >= 15) {
        return { hay: true, etiqueta: el.tagName.toLowerCase(), texto: texto.slice(0, 300) };
      }
    }
    return { hay: false, motivo: 'ningún bloque de texto tras el h1' };
  };

  const areaDe = (caja, limiteAlto) => {
    const x0 = Math.max(0, caja.left);
    const x1 = Math.min(VW, caja.right);
    const y0 = Math.max(0, caja.top);
    const y1 = Math.min(limiteAlto, caja.bottom);
    if (x1 <= x0 || y1 <= y0) return 0;
    return (x1 - x0) * (y1 - y0);
  };

  const palabrasPrimerViewport = nodos
    .filter((n) => n.rect.top < VH && n.rect.bottom > 0 && n.rect.left < VW && n.rect.right > 0)
    .reduce((suma, n) => suma + palabras(n.texto), 0);

  // Bloques de texto hoja: elementos con texto propio y sin descendientes con texto propio.
  // Se usan para el área (sin contar dos veces el mismo texto) y para el % centrado.
  const padresConTexto = new Set(nodos.map((n) => n.padre));
  const ancestrosConTexto = new Set();
  for (const padre of padresConTexto) {
    let subiendo = padre.parentElement;
    while (subiendo) {
      ancestrosConTexto.add(subiendo);
      subiendo = subiendo.parentElement;
    }
  }
  const bloquesHoja = Array.from(padresConTexto).filter((el) => !ancestrosConTexto.has(el));

  const areaTextoPrimerViewport = bloquesHoja.reduce(
    (suma, el) => suma + areaDe(el.getBoundingClientRect(), VH),
    0
  );

  const imagenes = intentar(
    'imagenes',
    () => {
      const candidatas = Array.from(doc.querySelectorAll('img, video, canvas, svg, iframe, picture')).filter(esVisible);
      const conjunto = new Set(candidatas);
      // Quita las que están dentro de otra candidata (picture > img, por ejemplo).
      return candidatas.filter((el) => {
        let subiendo = el.parentElement;
        while (subiendo) {
          if (conjunto.has(subiendo)) return false;
          subiendo = subiendo.parentElement;
        }
        return true;
      });
    },
    []
  );

  const areaImagenPrimerViewport = imagenes.reduce(
    (suma, el) => suma + areaDe(el.getBoundingClientRect(), VH),
    0
  );

  // --- Dimensión 2: diseño y legibilidad

  const tamanoFuente = (el) => (el ? parseFloat(estilo(el).fontSize) || null : null);
  const primerVisible = (selector) => Array.from(doc.querySelectorAll(selector)).find(esVisible) || null;

  const h2 = primerVisible('h2');
  const h3 = primerVisible('h3');

  const ratios = (a, b) => (a && b ? Math.round((a / b) * 100) / 100 : null);

  const fondoEfectivo = (el) => {
    const capas = [];
    let indeterminado = false;
    let nodo = el;
    while (nodo) {
      const cs = estilo(nodo);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') indeterminado = true;
      const color = parsearColor(cs.backgroundColor);
      if (color && color.a > 0) {
        capas.push(color);
        if (color.a >= 0.999) break;
      }
      nodo = nodo.parentElement;
    }
    let fondo = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = capas.length - 1; i >= 0; i--) fondo = mezclarSobre(capas[i], fondo);
    return { fondo, indeterminado };
  };

  // ¿Hay una imagen pintada detrás del texto? elementsFromPoint lo resuelve con
  // el propio motor de render en vez de adivinar con CSS.
  const hayImagenDetras = (el) => {
    const caja = el.getBoundingClientRect();
    if (!(caja.width > 0 && caja.height > 0)) return false;
    const puntosMuestra = [
      [0.5, 0.5],
      [0.2, 0.5],
      [0.8, 0.5],
      [0.5, 0.25],
      [0.5, 0.75],
    ];
    for (const [fx, fy] of puntosMuestra) {
      const x = caja.left + caja.width * fx;
      const y = caja.top + caja.height * fy;
      if (x < 0 || x > window.innerWidth || y < 0 || y > window.innerHeight) continue;
      const apilados = doc.elementsFromPoint(x, y) || [];
      for (const nodo of apilados) {
        if (nodo === el || el.contains(nodo)) continue;
        if (/^(IMG|VIDEO|CANVAS|SVG|PICTURE)$/.test(nodo.tagName)) return true;
      }
    }
    return false;
  };

  const contrasteDe = (el) => {
    if (!el) return null;
    const { fondo, indeterminado: fondoConImagenCss } = fondoEfectivo(el);
    const indeterminado = fondoConImagenCss || hayImagenDetras(el);
    const colorCrudo = parsearColor(estilo(el).color) || { r: 0, g: 0, b: 0, a: 1 };
    const colorTexto = colorCrudo.a < 0.999 ? mezclarSobre(colorCrudo, fondo) : colorCrudo;
    const ratioExacto = ratioContraste(colorTexto, fondo);
    return {
      // `ratio` va a 2 decimales para leerlo; `ratio_exacto` es el que decide el nivel,
      // porque redondear antes de comparar puede convertir un 4.4999 en un falso 4.5.
      ratio: Math.round(ratioExacto * 100) / 100,
      ratio_exacto: Math.round(ratioExacto * 10000) / 10000,
      nivel: nivelWCAG(ratioExacto),
      color_texto: formatoRgb(colorTexto),
      color_fondo: formatoRgb(fondo),
      indeterminado,
    };
  };

  // Caracteres por línea: ancho de contenido del bloque / ancho medio de carácter
  // medido con canvas usando la tipografía computada del propio bloque.
  const caracteresPorLinea = (el) => {
    if (!el) return null;
    const cs = estilo(el);
    const caja = el.getBoundingClientRect();
    const anchoContenido =
      caja.width -
      (parseFloat(cs.paddingLeft) || 0) -
      (parseFloat(cs.paddingRight) || 0) -
      (parseFloat(cs.borderLeftWidth) || 0) -
      (parseFloat(cs.borderRightWidth) || 0);
    if (!(anchoContenido > 40)) return null;
    const texto = textoDe(el).slice(0, 500);
    if (!texto) return null;
    const lienzo = doc.createElement('canvas');
    const ctx = lienzo.getContext('2d');
    if (!ctx) return null;
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const anchoTotal = ctx.measureText(texto).width;
    if (!(anchoTotal > 0)) return null;
    const anchoMedio = anchoTotal / texto.length;
    const caracteres = Math.round(anchoContenido / anchoMedio);
    return {
      caracteres,
      ancho_px: Math.round(anchoContenido),
      ancho_medio_caracter_px: Math.round(anchoMedio * 100) / 100,
      dentro_de_rango: caracteres >= 45 && caracteres <= 75,
    };
  };

  const saltosDeNivel = () => {
    const niveles = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      .filter(esVisible)
      .map((el) => ({ nivel: parseInt(el.tagName.slice(1), 10), texto: normalizarEspacios(el.textContent).slice(0, 60) }));
    const saltos = [];
    for (let i = 1; i < niveles.length; i++) {
      const anterior = niveles[i - 1].nivel;
      const actual = niveles[i].nivel;
      if (actual - anterior > 1) saltos.push(`h${anterior}→h${actual}`);
    }
    return { cantidad: saltos.length, saltos: saltos.slice(0, 20) };
  };

  const familias = new Set();
  for (const nodo of nodos) familias.add(estilo(nodo.padre).fontFamily);

  const radiosYSombras = intentar(
    'radios_y_sombras',
    () => {
      const radios = new Set();
      const sombras = new Set();
      for (const nodo of nodos) {
        const cs = estilo(nodo.padre);
        const radio = cs.borderRadius;
        if (radio && radio !== '0px') radios.add(radio);
        const sombra = cs.boxShadow;
        if (sombra && sombra !== 'none') sombras.add(sombra);
      }
      return {
        radios_distintos: radios.size,
        sombras_distintas: sombras.size,
        valores_radios: Array.from(radios).slice(0, 10),
        valores_sombras: Array.from(sombras).slice(0, 10),
      };
    },
    { radios_distintos: 0, sombras_distintas: 0, valores_radios: [], valores_sombras: [] }
  );

  const centrados = intentar(
    'centrados',
    () => {
      const enDosViewports = bloquesHoja.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.top < VH * 2 && r.bottom > 0;
      });
      if (!enDosViewports.length) return { pct: 0, bloques: 0, centrados: 0 };
      const centradosN = enDosViewports.filter((el) => estilo(el).textAlign === 'center').length;
      return {
        pct: Math.round((centradosN / enDosViewports.length) * 1000) / 10,
        bloques: enDosViewports.length,
        centrados: centradosN,
      };
    },
    { pct: 0, bloques: 0, centrados: 0 }
  );

  const contenedor = intentar(
    'contenedor',
    () => {
      const limite = VW * 0.92;
      const candidatos = Array.from(doc.querySelectorAll('main, section, article, div, header, footer, form'))
        .filter((el) => {
          if (!esVisible(el)) return false;
          if (estaEnOverlay(el)) return false;
          const r = el.getBoundingClientRect();
          if (r.width < 240 || r.width > limite) return false;
          return textoDe(el).length >= 200;
        })
        .map((el) => ({ el, largo: textoDe(el).length, ancho: el.getBoundingClientRect().width }))
        .sort((a, b) => (b.largo - a.largo) || (b.ancho - a.ancho));
      if (!candidatos.length) return null;
      const elegido = candidatos[0].el;
      const cs = estilo(elegido);
      const caja = elegido.getBoundingClientRect();
      return {
        // `el` se queda en el ámbito de la función: no se serializa, lo usan las
        // medidas de columnas y alineación más abajo.
        el: elegido,
        ancho_px: Math.round(
          caja.width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
        ),
        margen_lateral_px: Math.round(caja.left),
        etiqueta: elegido.tagName.toLowerCase(),
        metodo: 'elemento con más texto visible y ancho ≤ 92% del viewport',
      };
    },
    null
  );

  // --- Dimensión 3: confianza y credibilidad

  const textoPlano = normalizarEspacios(cuerpo.innerText || '');
  const enlaces = Array.from(doc.querySelectorAll('a'));

  const telefonoDeHref = enlaces
    .map((a) => a.getAttribute('href') || '')
    .find((href) => /^tel:/i.test(href));

  const patronesTelefono = [
    { nombre: 'internacional', re: /(?:\+|00)\d{1,3}[\s.\-]?(?:\(\d{1,4}\)[\s.\-]?)?\d{1,4}(?:[\s.\-]?\d{1,4}){1,4}/ },
    { nombre: 'con-palabra', re: /\b(?:tel[eé]fono|tel|tfno|m[oó]vil|celular|whatsapp|ll[aá]ma(?:nos|r))\s*[:.]?\s*(\+?\d[\d\s().\-]{6,}\d)/i },
    { nombre: 'agrupado', re: /\b\d{3}[\s.\-]\d{2,3}[\s.\-]\d{2}[\s.\-]\d{2}\b/ },
    { nombre: 'nueve-digitos', re: /\b\d{9}\b/ },
  ];

  const telefono = intentar(
    'telefono',
    () => {
      for (const patron of patronesTelefono) {
        const coincidencia = textoPlano.match(patron.re);
        if (coincidencia) {
          return {
            encontrado: true,
            valor: normalizarEspacios(coincidencia[0]),
            patron: patron.nombre,
            href: telefonoDeHref || null,
          };
        }
      }
      if (telefonoDeHref) {
        return { encontrado: true, valor: telefonoDeHref.replace(/^tel:/i, ''), patron: 'href-tel', href: telefonoDeHref };
      }
      return { encontrado: false, valor: null, patron: null, href: null };
    },
    { encontrado: false, valor: null, patron: null, href: null }
  );

  const email = intentar(
    'email',
    () => {
      const hrefMail = enlaces
        .map((a) => a.getAttribute('href') || '')
        .find((href) => /^mailto:/i.test(href));
      const coincidencia = textoPlano.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
      if (coincidencia) {
        return { encontrado: true, valor: coincidencia[0], fuente: 'texto', href: hrefMail || null };
      }
      if (hrefMail) {
        const valor = hrefMail.replace(/^mailto:/i, '').split('?')[0];
        return { encontrado: true, valor, fuente: 'href-mailto', href: hrefMail };
      }
      return { encontrado: false, valor: null, fuente: null, href: null };
    },
    { encontrado: false, valor: null, fuente: null, href: null }
  );

  const jsonLd = intentar(
    'json_ld',
    () => {
      const tipos = [];
      const documentos = [];
      for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
        const crudo = (script.textContent || '').trim();
        if (!crudo) continue;
        try {
          const dato = JSON.parse(crudo);
          documentos.push(dato);
          const visitar = (nodo) => {
            if (!nodo || typeof nodo !== 'object') return;
            if (Array.isArray(nodo)) {
              nodo.forEach(visitar);
              return;
            }
            if (nodo['@type']) {
              const lista = Array.isArray(nodo['@type']) ? nodo['@type'] : [nodo['@type']];
              for (const tipo of lista) if (typeof tipo === 'string') tipos.push(tipo);
            }
            if (Array.isArray(nodo['@graph'])) nodo['@graph'].forEach(visitar);
          };
          visitar(dato);
        } catch {
          tipos.push('json-ld-inválido');
        }
      }
      return { tipos: Array.from(new Set(tipos)), documentos };
    },
    { tipos: [], documentos: [] }
  );

  const RELEVANTES = ['LegalService', 'LocalBusiness', 'ProfessionalService', 'Organization', 'Attorney'];

  const direccion = intentar(
    'direccion',
    () => {
      const VIA =
        '(?:calle|c/|cl\\.|avenida|avda\\.?|av\\.|carrera|cra\\.?|paseo|plaza|ronda|traves[ií]a|camino|street|road|avenue|suite)';
      const patrones = [
        new RegExp(`\\b${VIA}\\s+[A-Za-zÀ-ÿ0-9'’."\\s-]{2,45}?,?\\s*(?:n[º°o]\\.?\\s*)?\\d{1,4}\\b`, 'i'),
        /\b\d{1,4}\s+(?:calle|avenida|carrera|paseo|plaza|street|road|avenue)\b/i,
        /\b\d{5}\s+[A-Za-zÀ-ÿ]{3,}/,
      ];
      for (const re of patrones) {
        const coincidencia = textoPlano.match(re);
        if (coincidencia) {
          return { encontrado: true, valor: normalizarEspacios(coincidencia[0]).slice(0, 200), fuente: 'texto visible' };
        }
      }
      const conDireccion = (nodo) => {
        if (!nodo || typeof nodo !== 'object') return false;
        if (Array.isArray(nodo)) return nodo.some(conDireccion);
        if (typeof nodo['@type'] === 'string' && nodo['@type'].includes('PostalAddress')) return true;
        return Object.values(nodo).some((valor) => conDireccion(valor));
      };
      if (jsonLd.documentos.some(conDireccion)) {
        return { encontrado: true, valor: 'schema.org PostalAddress', fuente: 'schema' };
      }
      return { encontrado: false, valor: null, fuente: null };
    },
    { encontrado: false, valor: null, fuente: null }
  );

  const buscarEnlace = (re) => {
    for (const a of enlaces) {
      if (!esVisible(a)) continue;
      const texto = normalizarEspacios(a.textContent);
      const href = a.getAttribute('href') || '';
      if (re.test(texto) || re.test(href)) {
        return { encontrado: true, texto: texto.slice(0, 120), href: href.slice(0, 300) };
      }
    }
    return { encontrado: false, texto: null, href: null };
  };

  const enlaceContacto = buscarEnlace(/contact|contacto|consulta|presupuesto|quote/i);

  const testimonios = intentar(
    'testimonios',
    () => {
      const blockquotes = Array.from(doc.querySelectorAll('blockquote')).filter(esVisible).length;
      const tiposSchema = jsonLd.tipos;
      const schema = tiposSchema.some((t) => /Review|AggregateRating|Testimonial/i.test(t));
      const menciones = /testimonios?|opiniones|rese[ñn]as|testimonial|reviews?|clientes opinan/i.test(textoPlano);
      const citaLarga = /[«"“][^«»"“”]{60,300}[»"”]/.test(textoPlano);
      const indicios = [];
      if (blockquotes) indicios.push(`${blockquotes} blockquote(s)`);
      if (schema) indicios.push('schema Review/AggregateRating');
      if (menciones) indicios.push('mención textual de testimonios/opiniones/reseñas');
      if (citaLarga) indicios.push('cita larga entrecomillada');
      return { encontrado: indicios.length > 0, indicios, blockquotes, schema, menciones };
    },
    { encontrado: false, indicios: [], blockquotes: 0, schema: false, menciones: false }
  );

  const avisoLegal = buscarEnlace(
    /aviso[- ]legal|privacidad|privacy|protecci[oó]n de datos|pol[ií]tica de cookies|legal notice/i
  );

  const DOMINIOS_SOCIALES = [
    'linkedin.com', 'facebook.com', 'instagram.com', 'twitter.com', 'x.com',
    'youtube.com', 'tiktok.com', 'pinterest.com', 'wa.me', 'whatsapp.com', 'threads.net',
  ];

  const redes = intentar(
    'redes',
    () => {
      const encontradas = new Map();
      for (const a of enlaces) {
        const href = (a.getAttribute('href') || '').toLowerCase();
        if (!href) continue;
        const dominio = DOMINIOS_SOCIALES.find((d) => href.includes(d));
        if (dominio) encontradas.set(dominio, (encontradas.get(dominio) || 0) + 1);
      }
      return { cantidad: encontradas.size, dominios: Array.from(encontradas.keys()), enlaces: encontradas.size };
    },
    { cantidad: 0, dominios: [], enlaces: 0 }
  );

  const imagenesDePersonas = intentar(
    'imagenes_de_personas',
    () => {
      const PISTAS = /(persona|retrato|abogad|letrad|equipo|socio|socia|doctor|dra\.|team|attorney|lawyer|portrait|partner|fundador|cliente|testimonio|profile|avatar)/i;
      const imgs = Array.from(doc.querySelectorAll('img')).filter(esVisible);
      const personas = imgs.filter((img) => {
        const alt = img.getAttribute('alt') || '';
        if (PISTAS.test(alt)) return true;
        const r = img.getBoundingClientRect();
        const area = r.width * r.height;
        return r.height / Math.max(1, r.width) > 1.15 && area > 12000;
      });
      return {
        cantidad: personas.length,
        total_imagenes: imgs.length,
        ejemplos: personas.slice(0, 5).map((img) => (img.getAttribute('alt') || '').slice(0, 80)),
      };
    },
    { cantidad: 0, total_imagenes: 0, ejemplos: [] }
  );

  // --- Dimensión 4: CTA y conversión

  const formaDeBoton = (el) => {
    const tag = el.tagName;
    if (tag === 'BUTTON' || tag === 'INPUT') return true;
    if ((el.getAttribute('role') || '').toLowerCase() === 'button') return true;
    if (tag !== 'A') return false;
    const cs = estilo(el);
    const fondo = parsearColor(cs.backgroundColor);
    const tieneFondo = Boolean(fondo && fondo.a > 0.05);
    const tieneBorde =
      cs.borderStyle !== 'none' && (parseFloat(cs.borderTopWidth) || 0) > 0;
    const tieneRelleno =
      (parseFloat(cs.paddingLeft) || 0) >= 8 &&
      (parseFloat(cs.paddingRight) || 0) >= 8 &&
      cs.display !== 'inline';
    return tieneFondo || tieneBorde || tieneRelleno;
  };

  const recopilarCtas = (limiteAlto) => {
    const candidatos = Array.from(doc.querySelectorAll('a, button, [role="button"], input[type="submit"], input[type="button"]'));
    const salida = [];
    for (const el of candidatos) {
      if (!esVisible(el)) continue;
      if (!formaDeBoton(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 18) continue;
      if (limiteAlto !== null && !(r.top < limiteAlto && r.bottom > 0)) continue;
      let texto = normalizarEspacios(el.innerText || el.value || '');
      if (!texto) texto = normalizarEspacios(el.getAttribute('aria-label') || el.getAttribute('title') || '');
      if (!texto) continue;
      salida.push(texto.slice(0, 120));
    }
    return Array.from(new Set(salida));
  };

  const ctasPrimerViewport = recopilarCtas(VH);
  const ctasPagina = recopilarCtas(null);

  const GENERICOS = [
    'enviar', 'enviar mensaje', 'enviar formulario', 'mas info', 'mas informacion', 'info',
    'click aqui', 'contacto', 'contactanos', 'contactar', 'leer mas', 'ver mas', 'aqui',
    'submit', 'send', 'more info', 'contact', 'ver', 'ir', 'comenzar',
  ];
  const normalizarCta = (texto) =>
    texto
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const ctaEspecifico = ctasPagina.length
    ? ctasPagina.some((texto) => {
        const limpio = normalizarCta(texto);
        if (!limpio) return false;
        return !GENERICOS.includes(limpio) && palabras(limpio) >= 2;
      })
    : false;

  const formularios = intentar(
    'formularios',
    () => {
      const lista = Array.from(doc.querySelectorAll('form'));
      const campos = lista.map((form) =>
        Array.from(form.querySelectorAll('input, select, textarea'))
          .filter((campo) => {
            const tipo = (campo.getAttribute('type') || '').toLowerCase();
            return !['hidden', 'submit', 'button', 'reset', 'image'].includes(tipo);
          })
          .map((campo) => ({
            etiqueta: campo.tagName.toLowerCase(),
            tipo: (campo.getAttribute('type') || campo.tagName).toLowerCase(),
            nombre: campo.getAttribute('name') || null,
            marcador: campo.getAttribute('placeholder') || null,
            requerido: campo.hasAttribute('required'),
          }))
      );
      return {
        cantidad: lista.length,
        visibles: lista.filter(esVisible).length,
        campos_por_formulario: campos,
        total_campos: campos.reduce((suma, c) => suma + c.length, 0),
      };
    },
    { cantidad: 0, visibles: 0, campos_por_formulario: [], total_campos: 0 }
  );

  // ================= Medidas de la rúbrica de 10 dimensiones =================
  // Todo lo que sigue se apoya en lo ya calculado arriba y queda en medidas.json.

  const redondear = (n, decimales = 2) => {
    const f = Math.pow(10, decimales);
    return Math.round((n + Number.EPSILON) * f) / f;
  };

  const firma = (el) => {
    const clases = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean).slice(0, 2).join('.');
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${clases ? `.${clases}` : ''}`;
  };

  // Un solo recorrido del DOM, reutilizado por paleta, alineación, semántica y
  // adaptabilidad. Se corta a 6000 elementos para no castigar páginas gigantes.
  const todosVisibles = intentar(
    'todos_visibles',
    () => {
      const lista = [];
      for (const el of doc.querySelectorAll('*')) {
        if (IGNORADAS.has(el.tagName)) continue;
        if (!esVisible(el)) continue;
        lista.push(el);
        if (lista.length >= 6000) break;
      }
      return lista;
    },
    []
  );

  const interactivosPrimerViewport = intentar(
    'interactivos_primer_viewport',
    () =>
      Array.from(
        doc.querySelectorAll('a, button, [role="button"], input[type="submit"], input[type="button"]')
      ).filter((el) => {
        if (!esVisible(el)) return false;
        if (!formaDeBoton(el)) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.height < 18) return false;
        return r.top < VH && r.bottom > 0;
      }),
    []
  );

  // --- Estética: paleta realmente usada (colores deduplicados)

  // Un widget flotante de terceros —el botón de WhatsApp, una burbuja de chat—
  // no pinta el sitio: es un control pegado a una esquina. Se reconoce por su
  // forma (fijo o pegajoso, pocas decenas de píxeles de lado, anclado a una
  // esquina), no por su color: un sitio de marca verde también es verde.
  const WIDGET_LADO_MAX = 160;
  const WIDGET_MARGEN = 48;
  const esWidgetDeEsquina = (el, cs) => {
    if (cs.position !== 'fixed' && cs.position !== 'sticky') return false;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    if (r.width > WIDGET_LADO_MAX || r.height > WIDGET_LADO_MAX) return false;
    const cerca = (a, b) => Math.abs(a - b) <= WIDGET_MARGEN;
    const enLadoX = cerca(r.left, 0) || cerca(r.right, VW);
    const enLadoY = cerca(r.top, 0) || cerca(r.bottom, VH);
    return enLadoX && enLadoY;
  };

  const paleta = intentar(
    'paleta',
    () => {
      const claveColor = (color) => {
        const alfa = color.a >= 0.999 ? '' : `/${Math.round(color.a * 100) / 100}`;
        return `${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)}${alfa}`;
      };
      const fondos = new Map();
      const textos = new Map();
      const excluidos = new Map();
      // El fondo dominante se decide por área pintada, no por número de nodos:
      // un <div> de 60 px no puede pesar lo mismo que el body de la página.
      const areaPintada = (el) => {
        const r = el.getBoundingClientRect();
        return Math.max(0, r.width) * Math.max(0, r.height);
      };
      for (const el of todosVisibles) {
        const cs = estilo(el);
        const fondo = parsearColor(cs.backgroundColor);
        if (fondo && fondo.a > 0.05) {
          const k = claveColor(fondo);
          if (esWidgetDeEsquina(el, cs)) {
            const previo = excluidos.get(k) || { usos: 0, motivo: 'flotante-fijo-en-esquina' };
            excluidos.set(k, { ...previo, usos: previo.usos + 1 });
          } else {
            const actual = fondos.get(k) || { usos: 0, area: 0 };
            fondos.set(k, { usos: actual.usos + 1, area: actual.area + areaPintada(el) });
          }
        }
        if (padresConTexto.has(el)) {
          const texto = parsearColor(cs.color);
          if (texto && texto.a > 0.05) {
            const k = claveColor(texto);
            textos.set(k, (textos.get(k) || 0) + 1);
          }
        }
      }
      const ordenarFondos = (mapa) =>
        Array.from(mapa.entries())
          .sort((a, b) => b[1].area - a[1].area || b[1].usos - a[1].usos)
          .map(([color, datos]) => ({
            color,
            usos: datos.usos,
            area: Math.round(datos.area),
          }));
      const ordenarTextos = (mapa) =>
        Array.from(mapa.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([color, usos]) => ({ color, usos }));
      const listaFondos = ordenarFondos(fondos);
      const listaTextos = ordenarTextos(textos);
      const areaDocumento =
        Math.max(1, Math.round(cuerpo.scrollWidth * cuerpo.scrollHeight)) ||
        Math.round(VW * VH);
      return {
        fondos_distintos: listaFondos.length,
        textos_distintos: listaTextos.length,
        fondos: listaFondos.slice(0, 12),
        textos: listaTextos.slice(0, 12),
        area_documento: Math.max(areaDocumento, Math.round(VW * VH)),
        widgets_excluidos: Array.from(excluidos.entries()).map(([color, datos]) => ({
          color,
          motivo: datos.motivo,
          elementos: datos.usos,
        })),
        elementos_considerados: todosVisibles.length,
        criterio:
          'color computado con alfa > 0.05, deduplicado por valor rgb exacto, ordenado por área pintada; ' +
          'fuera los widgets fijos o pegajosos anclados a una esquina',
      };
    },
    {
      fondos_distintos: 0,
      textos_distintos: 0,
      fondos: [],
      textos: [],
      area_documento: 0,
      widgets_excluidos: [],
      elementos_considerados: 0,
    }
  );

  // --- Estética: color de acento
  //
  // El acento no sale de una lista de colores "bonitos": se busca un color que
  // (a) tenga saturación de verdad —los grises no cuentan—, (b) esté lejos del
  // fondo y del texto dominantes y (c) aparezca en un control. Si no hay, es que
  // la página es toda del mismo tono.
  const acento = intentar(
    'acento',
    () => {
      const rgb = (c) => ({ r: c.r, g: c.g, b: c.b });
      const saturacion = (c) => {
        const max = Math.max(c.r, c.g, c.b) / 255;
        const min = Math.min(c.r, c.g, c.b) / 255;
        return max === 0 ? 0 : (max - min) / max;
      };
      const distancia = (a, b) =>
        Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
      const clave = (c) => `${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)}`;

      const fondoBase = paleta.fondos && paleta.fondos[0] ? parsearColor(paleta.fondos[0].color) : null;
      const textoBase = paleta.textos && paleta.textos[0] ? parsearColor(paleta.textos[0].color) : null;

      // Candidatos: los colores que la paleta ya vio, con sus usos.
      const candidatos = new Map();
      const sumar = (color, usos) => {
        if (!color || color.a < 0.05) return;
        const k = clave(color);
        const previo = candidatos.get(k);
        candidatos.set(k, { color: rgb(color), usos: (previo ? previo.usos : 0) + usos, saturacion: saturacion(color) });
      };
      for (const c of paleta.fondos || []) sumar(parsearColor(c.color), c.usos);
      for (const c of paleta.textos || []) sumar(parsearColor(c.color), c.usos);

      // La paleta guarda solo los 12 colores más usados, y el acento es justo el
      // que menos se usa: un botón rojo aparece una vez y se queda fuera. Por eso
      // los controles se miran aparte y sus colores entran como candidatos.
      const controles = Array.from(
        doc.querySelectorAll('a, button, [role="button"], input[type="submit"], input[type="button"]')
      ).filter((el) => esVisible(el) && formaDeBoton(el));
      const coloresDeControl = (el) => {
        const cs = estilo(el);
        return [
          parsearColor(cs.backgroundColor),
          parsearColor(cs.borderTopColor),
          parsearColor(cs.borderBottomColor),
          parsearColor(cs.color),
        ].filter((c) => c && c.a > 0.05);
      };
      for (const el of controles) {
        for (const color of coloresDeControl(el)) sumar(color, 1);
      }

      let elegido = null;
      for (const cand of candidatos.values()) {
        if (cand.saturacion < 0.25) continue; // gris: no es acento
        if (fondoBase && distancia(cand.color, fondoBase) < 60) continue;
        if (textoBase && distancia(cand.color, textoBase) < 60) continue;
        if (
          !elegido ||
          cand.usos > elegido.usos ||
          (cand.usos === elegido.usos && cand.saturacion > elegido.saturacion)
        ) {
          elegido = cand;
        }
      }

      if (!elegido) {
        return {
          hay: false,
          color: null,
          usos: 0,
          en_cta: false,
          contraste_con_fondo: null,
          criterio: 'sin color saturado distinto del fondo y del texto dominantes',
        };
      }

      // ¿Ese acento se usa en algún control con forma de botón?
      const claveAcento = clave(elegido.color);
      let usosEnCta = 0;
      let ejemploCta = null;
      for (const el of controles) {
        const delControl = coloresDeControl(el);
        if (delControl.some((c) => clave(c) === claveAcento)) {
          usosEnCta += 1;
          if (!ejemploCta) ejemploCta = normalizarEspacios(el.innerText || el.value || '').slice(0, 60) || null;
        }
      }

      const contraste = fondoBase ? ratioContraste(elegido.color, fondoBase) : null;
      return {
        hay: true,
        color: claveAcento,
        usos: elegido.usos,
        en_cta: usosEnCta > 0,
        usos_en_cta: usosEnCta,
        ejemplo_cta: ejemploCta,
        contraste_con_fondo: contraste === null ? null : redondear(contraste, 2),
        criterio:
          'saturación ≥ 0.25 y distancia ≥ 60 en algún canal contra el fondo y el texto dominantes; en_cta si tiñe fondo, borde o texto de un control',
      };
    },
    {
      hay: false,
      color: null,
      usos: 0,
      en_cta: false,
      contraste_con_fondo: null,
      criterio: 'no medido',
    }
  );

  // --- Estética: imagen a escala
  //
  // La foto más grande que se ve en el primer viewport, medida en ancho como
  // porcentaje del ancho de pantalla. Un icono de 48px no es una imagen; una foto
  // a sangre sí. Se cuentan <img>, <video>, <canvas>, <svg> e <iframe> visibles.
  const imagenEscala = intentar(
    'imagen_escala',
    () => {
      let mejor = null;
      for (const el of imagenes) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.top >= VH || r.bottom <= 0) continue; // tiene que verse en el primer viewport
        const area = r.width * r.height;
        if (!mejor || area > mejor.area) mejor = { el, r, area };
      }
      if (!mejor) {
        return {
          hay: false,
          ancho_px: 0,
          alto_px: 0,
          pct_ancho_viewport: 0,
          etiqueta: null,
          criterio: 'ninguna imagen visible en el primer viewport',
        };
      }
      return {
        hay: true,
        ancho_px: Math.round(mejor.r.width),
        alto_px: Math.round(mejor.r.height),
        pct_ancho_viewport: redondear((mejor.r.width / VW) * 100, 1),
        etiqueta: mejor.el.tagName.toLowerCase(),
        criterio: 'imagen visible más grande del primer viewport, ancho / ancho de pantalla',
      };
    },
    { hay: false, ancho_px: 0, alto_px: 0, pct_ancho_viewport: 0, etiqueta: null, criterio: 'no medido' }
  );

  // --- Estética: proporción de aire del primer viewport
  //
  // Rejilla fija de 24x15 celdas sobre los 1440x900. Una celda cuenta como
  // ocupada si la toca un bloque de texto, una imagen o un control interactivo.
  // Sumar áreas daría dobles cuentas por solapamiento; la rejilla no.

  const aire = intentar(
    'aire',
    () => {
      const COLS = 24;
      const FILAS = 15;
      const cw = VW / COLS;
      const ch = VH / FILAS;
      const ocupadas = new Uint8Array(COLS * FILAS);
      const marcar = (r) => {
        if (!(r.width > 0 && r.height > 0)) return;
        if (r.bottom <= 0 || r.top >= VH) return;
        const x0 = Math.max(0, Math.floor(r.left / cw));
        const x1 = Math.min(COLS - 1, Math.ceil(r.right / cw) - 1);
        const y0 = Math.max(0, Math.floor(r.top / ch));
        const y1 = Math.min(FILAS - 1, Math.ceil(r.bottom / ch) - 1);
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) ocupadas[y * COLS + x] = 1;
        }
      };
      let bloques = 0;
      for (const el of bloquesHoja) {
        const r = el.getBoundingClientRect();
        if (r.top < VH && r.bottom > 0) {
          marcar(r);
          bloques++;
        }
      }
      // Las imágenes no marcan rejilla: una foto a sangre no es aire, pero
      // tampoco es ruido tipográfico. Se mide el hueco alrededor del texto.
      let controles = 0;
      for (const el of interactivosPrimerViewport) {
        marcar(el.getBoundingClientRect());
        controles++;
      }
      let celdasOcupadas = 0;
      for (let i = 0; i < ocupadas.length; i++) celdasOcupadas += ocupadas[i];
      const celdas = COLS * FILAS;
      return {
        celdas,
        celdas_ocupadas: celdasOcupadas,
        pct_ocupado: redondear((celdasOcupadas / celdas) * 100, 1),
        pct_aire: redondear(((celdas - celdasOcupadas) / celdas) * 100, 1),
        bloques_texto: bloques,
        controles,
        metodo: `rejilla ${COLS}x${FILAS} de celdas sobre el primer viewport; celda ocupada si la toca un bloque de texto o un control (las imágenes no cuentan como ocupación)`,
      };
    },
    { celdas: 0, celdas_ocupadas: 0, pct_ocupado: 0, pct_aire: 0, bloques_texto: 0, controles: 0 }
  );

  // --- Consistencia: alineación de bordes izquierdos

  const alineacion = intentar(
    'alineacion',
    () => {
      // Solo bloques principales: ancho ≥ 240px (nivel columna), los 30 más
      // grandes por área. Contar cada hoja de texto convierte cualquier rejilla
      // de tarjetas en "desalineada".
      const candidatos = bloquesHoja
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(
          (x) =>
            x.r.bottom > 0 &&
            x.r.top < VH * 2 &&
            x.r.width >= 240 &&
            x.r.height > 8
        )
        .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)
        .slice(0, 30);
      const xs = candidatos.map((x) => x.r.left);
      const grupos = [];
      for (const x of xs) {
        const grupo = grupos.find((g) => Math.abs(g.x - x) <= 4);
        if (grupo) {
          grupo.n++;
          grupo.suma += x;
        } else {
          grupos.push({ x, suma: x, n: 1 });
        }
      }
      grupos.sort((a, b) => b.n - a.n);
      return {
        elementos: xs.length,
        valores_x_distintos: grupos.length,
        valores: grupos.slice(0, 12).map((g) => ({ x: Math.round(g.suma / g.n), elementos: g.n })),
        criterio:
          'borde izquierdo de los 30 bloques de texto más grandes (≥240px de ancho) en los 2 primeros viewports, agrupado con tolerancia de ±4px',
      };
    },
    { elementos: 0, valores_x_distintos: 0, valores: [] }
  );

  // --- Consistencia: resolución real de las imágenes

  const resolucionImagenes = intentar(
    'resolucion_imagenes',
    () => {
      const dpr = window.devicePixelRatio || 1;
      const todas = Array.from(doc.querySelectorAll('img')).filter(esVisible);
      let ampliadas = 0;
      let sinAlt = 0;
      let noMedibles = 0;
      const detalle = [];
      for (const img of todas) {
        const alt = img.getAttribute('alt');
        if (alt === null) sinAlt++;
        const mostrado = Math.round(img.getBoundingClientRect().width);
        const necesario = Math.round(mostrado * dpr);
        const natural = img.naturalWidth || 0;
        // Un PNG de 1x1 es un píxel de seguimiento o el marcador de carga diferida:
        // no es una foto pixelada y no debe contar como tal.
        if (!natural || !mostrado || natural <= 2) {
          noMedibles++;
          continue;
        }
        // Se marca ampliada cuando el navegador tiene que estirar píxeles reales.
        const ampliada = natural < necesario;
        if (ampliada) ampliadas++;
        if (detalle.length < 25) {
          detalle.push({
            alt: (alt || '').slice(0, 60),
            natural_px: natural,
            mostrado_px: mostrado,
            requerido_px: necesario,
            ampliada,
            factor: redondear(natural / necesario, 2),
          });
        }
      }
      const medibles = todas.length - noMedibles;
      return {
        total: todas.length,
        medibles,
        no_medibles: noMedibles,
        ampliadas,
        pct_ampliadas: medibles ? redondear((ampliadas / medibles) * 100, 1) : null,
        sin_alt: sinAlt,
        dpr,
        detalle,
        criterio: 'ampliada si naturalWidth < clientWidth × devicePixelRatio (píxeles reales insuficientes)',
      };
    },
    { total: 0, medibles: 0, no_medibles: 0, ampliadas: 0, pct_ampliadas: null, sin_alt: 0, dpr: 1, detalle: [] }
  );

  // --- Jerarquía visual

  const pesoDe = (el) => (el ? parseInt(estilo(el).fontWeight, 10) || 400 : null);

  const jerarquia = intentar(
    'jerarquia',
    () => {
      const h1Px = tamanoFuente(h1);
      const h2Px = tamanoFuente(h2);
      const cuerpoPx = tamanoFuente(parrafoDominante) || tamanoFuente(cuerpo);
      const h1Peso = pesoDe(h1);
      const cuerpoPeso = pesoDe(parrafoDominante) || pesoDe(cuerpo);

      const competidores = bloquesHoja.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.top < VH && r.bottom > 0 && r.left < VW && r.right > 0;
      }).length;

      // CTA principal = el control visible sin scroll que parece un botón: texto
      // propio, alto de botón (24–200px) y área suficiente. Antes entraban barras
      // verticales y campos de buscador, que no son CTAs.
      const textoDeControl = (el) =>
        normalizarEspacios(
          el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || ''
        );
      const conArea = interactivosPrimerViewport
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { el, r, area: r.width * r.height, ancho: Math.round(r.width), alto: Math.round(r.height) };
        })
        .filter(
          (x) =>
            textoDeControl(x.el).length >= 2 &&
            x.r.height >= 24 &&
            x.r.height <= 200 &&
            x.r.width >= 80 &&
            x.area >= 1500 &&
            x.r.top < VH &&
            !estaEnOverlay(x.el)
        )
        .sort((a, b) => b.area - a.area);
      const principal = conArea[0] || null;
      let ctaDominante = null;
      if (principal) {
        const textoPrincipal = textoDeControl(principal.el).slice(0, 80);
        const fondoPagina = fondoEfectivo(cuerpo).fondo;
        const fondoBoton = fondoEfectivo(principal.el).fondo;
        const contrasteFondo = ratioContraste(fondoBoton, fondoPagina);
        const areaOtroMax = conArea
          .slice(1)
          .reduce((maximo, item) => (item.area > maximo ? item.area : maximo), 0);
        const areaMayorTexto = bloquesHoja.reduce((maximo, el) => {
          const r = el.getBoundingClientRect();
          return r.width * r.height > maximo ? r.width * r.height : maximo;
        }, 0);
        ctaDominante = {
          texto: textoPrincipal,
          ancho_px: principal.ancho,
          alto_px: principal.alto,
          area_px2: Math.round(principal.area),
          fuente_px: tamanoFuente(principal.el),
          peso: pesoDe(principal.el),
          fondo: formatoRgb(fondoBoton),
          contraste_fondo_vs_pagina: redondear(contrasteFondo, 2),
          es_mas_grande_que_otros_controles: conArea.length > 1 ? principal.area >= areaOtroMax : null,
          area_mayor_bloque_texto_px2: Math.round(areaMayorTexto),
          area_vs_mayor_bloque_texto: areaMayorTexto
            ? redondear(principal.area / areaMayorTexto, 2)
            : null,
          destaca_sobre_fondo: contrasteFondo >= 3,
          controles_primer_viewport: conArea.length,
        };
      }

      return {
        escala: {
          h1_px: h1Px,
          h2_px: h2Px,
          cuerpo_px: cuerpoPx,
          ratio_h1_h2: ratios(h1Px, h2Px),
          ratio_h2_cuerpo: ratios(h2Px, cuerpoPx),
          ratio_h1_cuerpo: ratios(h1Px, cuerpoPx),
        },
        peso: {
          h1: h1Peso,
          cuerpo: cuerpoPeso,
          diferencia: h1Peso !== null && cuerpoPeso !== null ? h1Peso - cuerpoPeso : null,
        },
        competencia_primer_viewport: {
          bloques_texto: competidores,
          controles: interactivosPrimerViewport.length,
          total: competidores + interactivosPrimerViewport.length,
          metodo: 'bloques de texto con texto propio + controles con forma de botón, visibles en los primeros 900px',
        },
        cta_dominante: ctaDominante,
      };
    },
    { escala: {}, peso: {}, competencia_primer_viewport: null, cta_dominante: null }
  );

  // --- Legibilidad: interlineado y longitud de línea en píxeles

  const legibilidad = intentar(
    'legibilidad',
    () => {
      const el = parrafoDominante;
      if (!el) return { line_height: null, longitud_linea_px: null };
      const cs = estilo(el);
      const fuentePx = parseFloat(cs.fontSize) || null;
      const altoLinea = parseFloat(cs.lineHeight);
      const lineHeightPx = Number.isFinite(altoLinea) ? altoLinea : null;
      const caja = el.getBoundingClientRect();
      const anchoContenido =
        caja.width -
        (parseFloat(cs.paddingLeft) || 0) -
        (parseFloat(cs.paddingRight) || 0) -
        (parseFloat(cs.borderLeftWidth) || 0) -
        (parseFloat(cs.borderRightWidth) || 0);
      return {
        line_height: {
          valor_computado: cs.lineHeight,
          px: lineHeightPx,
          ratio: lineHeightPx && fuentePx ? redondear(lineHeightPx / fuentePx, 2) : null,
          fuente_px: fuentePx,
        },
        longitud_linea_px: anchoContenido > 0 ? Math.round(anchoContenido) : null,
      };
    },
    { line_height: null, longitud_linea_px: null }
  );

  // --- Navegación y arquitectura de información

  const navegacion = intentar(
    'navegacion',
    () => {
      const navs = Array.from(doc.querySelectorAll('nav, [role="navigation"]'))
        .filter(esVisible)
        .map((nav) => ({ nav, enlaces: Array.from(nav.querySelectorAll('a')).filter(esVisible) }))
        .sort((a, b) => b.enlaces.length - a.enlaces.length);
      const elegido = navs[0] || null;

      let profundidad = 0;
      if (elegido) {
        for (const lista of elegido.nav.querySelectorAll('ul, ol')) {
          let nivel = 1;
          let subiendo = lista.parentElement;
          while (subiendo && subiendo !== elegido.nav) {
            if (subiendo.tagName === 'UL' || subiendo.tagName === 'OL') nivel++;
            subiendo = subiendo.parentElement;
          }
          if (nivel > profundidad) profundidad = nivel;
        }
      }

      const items = elegido
        ? elegido.enlaces
            .map((a) => normalizarEspacios(a.textContent))
            .filter((t) => t && t.length <= 60)
        : [];

      const navConContacto = elegido
        ? elegido.enlaces.some((a) => {
            const href = a.getAttribute('href') || '';
            const texto = normalizarEspacios(a.textContent);
            return /contact|contacto|consulta|presupuesto|quote/i.test(`${texto} ${href}`);
          })
        : false;

      // Secciones: el hijo de <main> si existe, más <section>/<article>; si así
      // salen menos de 3, se mira también el primer nivel del body.
      const principalDeSecciones = doc.querySelector('main') || cuerpo;
      let secciones = Array.from(principalDeSecciones.children).filter(
        (el) => esVisible(el) && textoDe(el).length >= 80
      );
      const sueltas = Array.from(doc.querySelectorAll('section, article')).filter(
        (el) => esVisible(el) && textoDe(el).length >= 80
      );
      secciones = Array.from(new Set(secciones.concat(sueltas)));
      if (secciones.length < 3) {
        const nivel1 = Array.from(cuerpo.children).filter(
          (el) => esVisible(el) && textoDe(el).length >= 80
        );
        secciones = Array.from(new Set(secciones.concat(nivel1)));
      }
      secciones = secciones.slice(0, 30);
      const conTitulo = secciones.filter((s) => s.querySelector('h1, h2, h3, h4, h5, h6')).length;
      // Sin <section>/<article> la "arquitectura" se infiere de divs: el orden no
      // se puede juzgar con honestidad, así que se marca como no evaluable.
      const conEtiquetaEstructural = secciones.filter(
        (el) => el.tagName === 'SECTION' || el.tagName === 'ARTICLE'
      ).length;

      // Orden esperado: hero → contenido → prueba → contacto.
      const tituloDe = (el) =>
        normalizarEspacios((el.querySelector('h1, h2, h3, h4, h5, h6') || el).textContent).slice(0, 80);
      const esContacto = (el) => {
        const titulo = tituloDe(el).toLowerCase();
        if (/contact|contacto|hablemos|escr[ií]benos|pedir cita|solicitar (?:una )?(?:reuni[oó]n|informaci[oó]n)|hablar con/.test(titulo)) {
          return true;
        }
        for (const form of el.querySelectorAll('form')) {
          const campos = Array.from(form.querySelectorAll('input, textarea, select')).map((campo) =>
            `${campo.getAttribute('name') || ''} ${campo.getAttribute('type') || ''}`.toLowerCase()
          );
          const propiosDeContacto = campos.filter((c) => /email|mail|mensaje|message|nombre|name|tel/.test(c));
          if (propiosDeContacto.length >= 2) return true;
        }
        return false;
      };
      const esPrueba = (el) =>
        /testimonio|opinion|opini[oó]n|rese[ñn]a|casos de [eé]xito|clientes conf|conf[ií]an en|reconocimient/.test(
          normalizarEspacios(el.innerText || '').toLowerCase()
        );

      const mapa = secciones.map((el, indice) => {
        let tipo = 'contenido';
        if (el.querySelector('h1')) tipo = 'heroe';
        else if (esContacto(el)) tipo = 'contacto';
        else if (esPrueba(el)) tipo = 'prueba';
        return { indice, tipo, titulo: tituloDe(el), etiqueta: firma(el), heroe_por_defecto: false };
      });

      // Si ningún bloque tiene H1, el hero es el primer bloque de contenido: no
      // se inventa un defecto de orden por una decisión semántica (el H1 en el logo).
      let indiceHeroe = mapa.findIndex((s) => s.tipo === 'heroe');
      if (indiceHeroe === -1) {
        indiceHeroe = mapa.findIndex((s) => s.tipo === 'contenido');
        if (indiceHeroe !== -1) {
          mapa[indiceHeroe].tipo = 'heroe';
          mapa[indiceHeroe].heroe_por_defecto = true;
        }
      }
      const indiceDe = (tipo) => mapa.findIndex((s) => s.tipo === tipo);

      const motivos = [];
      if (mapa.length < 2) {
        motivos.push('menos de 2 secciones identificables');
      } else if (indiceHeroe === -1) {
        motivos.push('ninguna sección de contenido reconocible');
      } else {
        if (indiceHeroe > 1) motivos.push('el hero no está entre las dos primeras secciones');
        const contacto = indiceDe('contacto');
        const prueba = indiceDe('prueba');
        if (contacto !== -1 && contacto < indiceHeroe) motivos.push('el contacto aparece antes que el hero');
        if (prueba !== -1 && prueba < indiceHeroe) motivos.push('la prueba social aparece antes que el hero');
      }

      return {
        hay_nav: Boolean(elegido),
        navs_visibles: navs.length,
        items_menu: items.length,
        items: items.slice(0, 20),
        profundidad,
        nav_enlace_contacto: navConContacto,
        secciones: secciones.length,
        secciones_con_titulo: conTitulo,
        pct_secciones_con_titulo: secciones.length
          ? redondear((conTitulo / secciones.length) * 100, 1)
          : null,
        orden: {
          logico: mapa.length >= 2 && motivos.length === 0,
          evaluable: mapa.length >= 2 && conEtiquetaEstructural >= 2,
          secciones_con_etiqueta_estructural: conEtiquetaEstructural,
          heroe: indiceHeroe,
          heroe_por_defecto: indiceHeroe !== -1 ? mapa[indiceHeroe].heroe_por_defecto : null,
          tipos: mapa.slice(0, 12).map((s) => `${s.indice}:${s.tipo}`),
          secciones: mapa.slice(0, 12).map((s) => ({ indice: s.indice, tipo: s.tipo, titulo: s.titulo })),
          motivos,
          criterio:
            'hero (bloque con H1, o el primer bloque de contenido si el H1 está en el logo), contacto y prueba social después del hero',
        },
      };
    },
    { hay_nav: false, navs_visibles: 0, items_menu: 0, items: [], profundidad: 0, nav_enlace_contacto: false, secciones: 0, secciones_con_titulo: 0, pct_secciones_con_titulo: null, orden: { logico: false, motivos: ['no evaluable'], tipos: [] } }
  );

  // --- Semántica y jerarquía HTML

  const semantica = intentar(
    'semantica',
    () => {
      const contar = (etiqueta) =>
        Array.from(doc.getElementsByTagName(etiqueta)).filter(esVisible).length;
      const presencia = {
        header: contar('header'),
        nav: contar('nav'),
        main: contar('main'),
        footer: contar('footer'),
        section: contar('section'),
        article: contar('article'),
      };
      const landmarks = ['header', 'nav', 'main', 'footer'].filter((t) => presencia[t] > 0).length;
      const bloque = (presencia.section || 0) + (presencia.article || 0);

      // Encabezados visuales hechos con div/span/p: mismo tamaño y peso que un
      // título, pero sin etiqueta de heading.
      const fuenteCuerpo = tamanoFuente(parrafoDominante) || tamanoFuente(cuerpo) || 16;
      const falsos = [];
      for (const el of todosVisibles) {
        if (/^H[1-6]$/.test(el.tagName)) continue;
        if (!padresConTexto.has(el)) continue;
        if (el.closest('button, a, label, nav, footer') && el.tagName !== 'DIV') continue;
        const cs = estilo(el);
        const tam = parseFloat(cs.fontSize) || 0;
        const peso = parseInt(cs.fontWeight, 10) || 400;
        const texto = textoDe(el);
        if (
          tam >= fuenteCuerpo * 1.4 &&
          tam >= 20 &&
          peso >= 600 &&
          palabras(texto) <= 12 &&
          texto.length >= 8
        ) {
          falsos.push({ etiqueta: firma(el), texto: texto.slice(0, 60), fuente_px: Math.round(tam), peso });
        }
      }

      // Encabezados usados para párrafos completos.
      const parrafosEnHeading = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'))
        .filter(esVisible)
        .filter((el) => palabras(textoDe(el)) > 25)
        .map((el) => ({ etiqueta: firma(el), palabras: palabras(textoDe(el)) }));

      return {
        presencia,
        landmarks_presentes: landmarks,
        elementos_seccion: bloque,
        main_count: presencia.main,
        h1_count: h1Visibles.length,
        h1_total: h1Todos.length,
        h1_ocultos: h1Ocultos.length,
        saltos: saltosDeNivel(),
        imagenes_sin_alt: resolucionImagenes.sin_alt,
        titulos_visuales_sin_heading: {
          cantidad: falsos.length,
          ejemplos: falsos.slice(0, 6),
        },
        encabezados_con_parrafo: {
          cantidad: parrafosEnHeading.length,
          ejemplos: parrafosEnHeading.slice(0, 5),
        },
        criterio:
          'landmarks visibles = header+nav+main+footer; heading falso = div/span/p con ≥1.4× el cuerpo, peso ≥600 y ≤12 palabras',
      };
    },
    { presencia: {}, landmarks_presentes: 0, elementos_seccion: 0, main_count: 0, h1_count: 0, h1_total: 0, h1_ocultos: 0, saltos: { cantidad: 0, saltos: [] }, imagenes_sin_alt: 0, titulos_visuales_sin_heading: { cantidad: 0, ejemplos: [] }, encabezados_con_parrafo: { cantidad: 0, ejemplos: [] } }
  );

  // --- Adaptabilidad y fluidez estructural, SOLO a 1440x900

  const adaptabilidad = intentar(
    'adaptabilidad',
    () => {
      const raiz = doc.documentElement;
      const desborde = raiz.scrollWidth - raiz.clientWidth;

      // Un elemento que se sale del viewport solo es un defecto de maquetación si
      // está en el flujo normal. Los carruseles (ancestro con overflow oculto),
      // los menús fuera de lienzo y lo posicionado en absoluto o fijo se salen a
      // propósito y no cuentan.
      const porQueNoCuenta = (el) => {
        const propia = estilo(el).position;
        if (propia === 'fixed' || propia === 'absolute') return 'posicionado';
        let nodo = el.parentElement;
        while (nodo && nodo !== doc.documentElement) {
          const cs = estilo(nodo);
          if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return 'contenedor desplazable';
          if (cs.overflowX === 'hidden' || cs.overflowX === 'clip') return 'contenedor recortado';
          if (cs.position === 'fixed' || cs.position === 'absolute') return 'posicionado';
          nodo = nodo.parentElement;
        }
        return null;
      };

      let fuera = 0;
      const ejemplosFuera = [];
      const excluidos = { posicionado: 0, 'contenedor desplazable': 0, 'contenedor recortado': 0 };
      let ocultos = 0;
      const ejemplosOcultos = [];
      for (const el of todosVisibles) {
        const r = el.getBoundingClientRect();
        if (r.right > VW + 1) {
          const motivo = porQueNoCuenta(el);
          if (motivo) {
            excluidos[motivo] = (excluidos[motivo] || 0) + 1;
          } else {
            fuera++;
            if (ejemplosFuera.length < 8) {
              ejemplosFuera.push({
                elemento: firma(el),
                right_px: Math.round(r.right),
                exceso_px: Math.round(r.right - VW),
              });
            }
          }
        }
        if (
          el.scrollWidth > el.clientWidth + 4 &&
          /(hidden|auto|scroll|clip)/.test(estilo(el).overflowX) &&
          textoDe(el).length > 20
        ) {
          ocultos++;
          if (ejemplosOcultos.length < 8) {
            ejemplosOcultos.push({
              elemento: firma(el),
              visible_px: el.clientWidth,
              contenido_px: el.scrollWidth,
              recorte_px: el.scrollWidth - el.clientWidth,
            });
          }
        }
      }

      // Columnas del contenedor principal: hijos visibles agrupados por fila.
      const raizColumnas =
        (contenedor && contenedor.el) || Array.from(doc.querySelectorAll('main, section, div')).find(esVisible) || null;
      let columnas = { primera_fila: 0, maximo: 0, filas: 0, hijos: 0, contenedor: null };
      if (raizColumnas) {
        const hijos = Array.from(raizColumnas.children).filter((el) => {
          if (!esVisible(el)) return false;
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 30;
        });
        const filas = [];
        for (const el of hijos) {
          const top = el.getBoundingClientRect().top;
          const fila = filas.find((f) => Math.abs(f.top - top) <= 12);
          if (fila) fila.n++;
          else filas.push({ top, n: 1 });
        }
        filas.sort((a, b) => a.top - b.top);
        columnas = {
          primera_fila: filas.length ? filas[0].n : 0,
          maximo: filas.reduce((maximo, f) => (f.n > maximo ? f.n : maximo), 0),
          filas: filas.length,
          hijos: hijos.length,
          contenedor: firma(raizColumnas),
        };
      }

      // Solapamientos entre hermanos que llevan texto (texto encima de texto).
      const porPadre = new Map();
      for (const el of todosVisibles) {
        const padre = el.parentElement;
        if (!padre) continue;
        if (!porPadre.has(padre)) porPadre.set(padre, []);
        porPadre.get(padre).push(el);
      }
      let solapes = 0;
      const ejemplosSolape = [];
      for (const [, hermanos] of porPadre) {
        if (hermanos.length < 2 || hermanos.length > 24) continue;
        const cajas = hermanos
          .map((el) => ({ el, r: el.getBoundingClientRect(), texto: textoDe(el) }))
          .filter(
            (x) =>
              x.r.width > 8 &&
              x.r.height > 8 &&
              x.texto.length > 15 &&
              !/^(IMG|VIDEO|CANVAS|SVG|PICTURE)$/.test(x.el.tagName)
          );
        for (let i = 0; i < cajas.length; i++) {
          for (let j = i + 1; j < cajas.length; j++) {
            const a = cajas[i].r;
            const b = cajas[j].r;
            const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ox > 4 && oy > 4) {
              solapes++;
              if (ejemplosSolape.length < 5) {
                ejemplosSolape.push({
                  a: firma(cajas[i].el),
                  b: firma(cajas[j].el),
                  solape_px: `${Math.round(ox)}x${Math.round(oy)}`,
                });
              }
            }
          }
        }
      }

      return {
        viewport: { ancho: VW, alto: VH },
        desborde_horizontal_px: desborde,
        hay_desborde: desborde > 0,
        scroll_width: raiz.scrollWidth,
        client_width: raiz.clientWidth,
        elementos_fuera_viewport: fuera,
        elementos_fuera_excluidos: excluidos,
        ejemplos_fuera: ejemplosFuera,
        elementos_que_ocultan_contenido: ocultos,
        ejemplos_ocultos: ejemplosOcultos,
        columnas,
        solapamientos: solapes,
        ejemplos_solapamiento: ejemplosSolape,
        criterio:
          'medido solo a 1440x900: desborde = scrollWidth−clientWidth del documento; fuera = rect.right > viewport en elementos del flujo normal (se excluyen posicionados y contenedores que recortan o desplazan); solape = hermanos con texto que se pisan >4px en ambos ejes',
      };
    },
    {
      viewport: { ancho: VW, alto: VH },
      desborde_horizontal_px: null,
      hay_desborde: null,
      elementos_fuera_viewport: null,
      elementos_que_ocultan_contenido: null,
      columnas: { primera_fila: 0, maximo: 0, filas: 0, hijos: 0, contenedor: null },
      solapamientos: null,
      ejemplos_fuera: [],
      ejemplos_ocultos: [],
      ejemplos_solapamiento: [],
      elementos_fuera_excluidos: {},
    }
  );

  const medidas = {
    // Dimensión 1
    h1_count: h1Visibles.length,
    h1_total: h1Todos.length,
    h1_visibles: h1Visibles.length,
    h1_ocultos: h1Ocultos.length,
    h1_ocultos_detalle: h1Ocultos.slice(0, 10),
    h1_texto: h1 ? normalizarEspacios(h1.textContent).slice(0, 400) : null,
    h1_palabras: h1 ? palabras(normalizarEspacios(h1.textContent)) : 0,
    h1_alt_imagen: altDelH1 || null,
    parrafo_dominante: parrafoDominanteInfo,
    hay_subtitulo_tras_h1: buscarSubtitulo(),
    palabras_primer_viewport: palabrasPrimerViewport,
    title_pagina: doc.title || null,
    title_palabras: palabras(doc.title || ''),
    ratio_texto_imagen_primer_viewport:
      areaImagenPrimerViewport > 0
        ? Math.round((areaTextoPrimerViewport / areaImagenPrimerViewport) * 100) / 100
        : null,
    area_texto_primer_viewport_px2: Math.round(areaTextoPrimerViewport),
    area_imagen_primer_viewport_px2: Math.round(areaImagenPrimerViewport),

    // Dimensión 2
    fuente_body_px: tamanoFuente(cuerpo),
    fuente_base_px: tamanoFuente(parrafoDominante) || tamanoFuente(cuerpo),
    fuente_base_fuente: parrafoDominante ? 'párrafo dominante' : 'body',
    escala_tipografica: {
      h1_px: tamanoFuente(h1),
      h2_px: tamanoFuente(h2),
      h3_px: tamanoFuente(h3),
      ratio_h1_h2: ratios(tamanoFuente(h1), tamanoFuente(h2)),
      ratio_h2_h3: ratios(tamanoFuente(h2), tamanoFuente(h3)),
      ratio_h1_body: ratios(tamanoFuente(h1), tamanoFuente(cuerpo)),
    },
    contraste_wcag: {
      parrafo: contrasteDe(parrafoDominante),
      // Sin texto no hay contraste que medir (H1 de logo, por ejemplo).
      h1: h1 && textoDe(h1).length ? contrasteDe(h1) : null,
    },
    caracteres_por_linea: caracteresPorLinea(parrafoDominante),
    saltos_de_nivel_heading: saltosDeNivel(),
    familias_tipograficas_distintas: {
      cantidad: familias.size,
      valores: Array.from(familias).slice(0, 12),
    },
    radios_y_sombras: {
      radios_distintos: radiosYSombras.radios_distintos,
      sombras_distintas: radiosYSombras.sombras_distintas,
      valores_radios: radiosYSombras.valores_radios,
      valores_sombras: radiosYSombras.valores_sombras,
    },
    elementos_centrados_pct: centrados.pct,
    elementos_centrados_bloques: centrados.bloques,
    ancho_contenedor_px: contenedor ? contenedor.ancho_px : null,
    margen_lateral_px: contenedor ? contenedor.margen_lateral_px : null,
    contenedor_metodo: contenedor ? `${contenedor.etiqueta}: ${contenedor.metodo}` : null,

    // Dimensión 3
    telefono_visible: telefono,
    email_visible: email,
    direccion_visible: direccion,
    enlace_contacto: enlaceContacto,
    testimonios,
    aviso_legal_o_privacidad: avisoLegal,
    redes_sociales: redes,
    schema_org: {
      tipos: jsonLd.tipos,
      relevantes: jsonLd.tipos.filter((t) => RELEVANTES.includes(t)),
      bloques_json_ld: jsonLd.documentos.length,
    },
    imagenes_de_personas: imagenesDePersonas,

    // Dimensión 4
    ctas_primer_viewport: ctasPrimerViewport.length,
    cta_texto: ctasPagina.slice(0, 20),
    cta_especifico: ctaEspecifico,
    total_ctas_pagina: ctasPagina.length,
    formularios: {
      cantidad: formularios.cantidad,
      visibles: formularios.visibles,
      total_campos: formularios.total_campos,
    },
    campos_por_formulario: formularios.campos_por_formulario,

    // Rúbrica de 10 dimensiones: medidas nuevas, agrupadas por dimensión.
    jerarquia,
    estetica: {
      colores: paleta,
      acento,
      imagen_escala: imagenEscala,
      contraste: contrasteDe(parrafoDominante),
      aire,
      familias_tipograficas: {
        cantidad: familias.size,
        valores: Array.from(familias).slice(0, 12),
      },
      radios_y_sombras: {
        radios_distintos: radiosYSombras.radios_distintos,
        sombras_distintas: radiosYSombras.sombras_distintas,
        valores_radios: radiosYSombras.valores_radios,
        valores_sombras: radiosYSombras.valores_sombras,
      },
      centrados: {
        pct: centrados.pct,
        bloques: centrados.bloques,
        centrados: centrados.centrados,
      },
    },
    consistencia: {
      alineacion,
      imagenes: resolucionImagenes,
      contenedor: contenedor
        ? {
            ancho_px: contenedor.ancho_px,
            margen_lateral_px: contenedor.margen_lateral_px,
            etiqueta: contenedor.etiqueta,
          }
        : null,
    },
    legibilidad: {
      contraste_parrafo: contrasteDe(parrafoDominante),
      parrafo_dominante: parrafoDominanteInfo,
      caracteres_por_linea: caracteresPorLinea(parrafoDominante),
      ...legibilidad,
    },
    navegacion,
    semantica,
    adaptabilidad,

    // Contexto
    viewport: { ancho: VW, alto: VH },
    alto_documento_px: Math.round(doc.documentElement.scrollHeight),
    errores_medicion: errores,
  };

  return medidas;
}
