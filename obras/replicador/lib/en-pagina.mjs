// La sustitución, en la página y sobre el DOM ya renderizado.
//
// Esta función se serializa con toString() y se evalúa dentro de Chromium. Por
// eso no importa nada ni usa variables de fuera: todo lo que necesita entra en
// `cfg`. Trabaja mutando el documento que la referencia pintó —se cambian los
// textos, las fotos y los enlaces, no la estructura—, así que la composición que
// se midió en Chrome sigue siendo la misma al serializar el resultado.
//
// No hay modelo de por medio: quién recibe qué texto se decide por la posición
// dentro de la página y por la forma del bloque. Misma entrada, mismo recorrido,
// misma salida.

export function transformarEnPagina(cfg) {
  const doc = document;
  const registro = {
    quitado: [],
    conteo: {
      titulos: 0,
      parrafos: 0,
      rotulos: 0,
      items: 0,
      contacto: 0,
      enlaces: 0,
      imagenes: 0,
      fondos: 0,
      marcas: 0,
      barrido: 0,
      scroll: 0,
      formularios: 0,
      formularioInsertado: false,
    },
    imagenes: [],
    usadas: [],
    scroll: { atrapado: false, soltados: [] },
  };

  const T = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
  const etiqueta = (el) => (el && el.tagName ? el.tagName.toLowerCase() : '');
  const dentroDeSvg = (el) => !!(el && el.closest && el.closest('svg'));
  // Lo que un titular o un párrafo puede llevar dentro sin ser otro bloque: el
  // `span` que colorea media frase, el `strong` del énfasis, el enlace de una
  // línea suelta.
  const EN_LINEA = new Set([
    'span', 'strong', 'em', 'b', 'i', 'u', 's', 'small', 'mark', 'a', 'abbr',
    'time', 'code', 'br', 'wbr', 'sup', 'sub', 'svg',
  ]);

  const quitar = (el, motivo, ejemplo) => {
    if (!el || !el.parentNode) return false;
    registro.quitado.push({ motivo, ejemplo: T(ejemplo || el.textContent).slice(0, 90) });
    el.remove();
    return true;
  };

  // Pone el texto dejando en pie los iconos: un chip es un <svg> más una frase,
  // y el icono no es contenido de la referencia. Los demás hijos (enlaces
  // internos, spans) se van: llevaban texto que hay que sustituir.
  const ponerTexto = (el, valor) => {
    if (!el || !valor) return false;
    for (const hijo of Array.from(el.childNodes)) {
      if (hijo.nodeType === 1 && etiqueta(hijo) === 'svg') continue;
      hijo.remove();
    }
    el.appendChild(doc.createTextNode(valor));
    el.setAttribute('data-replicado', '1');
    return true;
  };

  const ciclo = (lista, i) => (lista && lista.length ? lista[i % lista.length] : '');

  // ── 1. Fuera lo que no se puede reproducir ────────────────────────────────
  // Scripts, incrustados y avisos de terceros: si quedan, la página deja de ser
  // estática y el resultado depende de la red.
  for (const el of Array.from(
    doc.querySelectorAll(
      'script, noscript, template, iframe, object, embed, video, audio, canvas, ' +
        'link[rel="modulepreload"], link[rel="preload"], link[rel="preconnect"], ' +
        'link[rel="dns-prefetch"], link[rel="prefetch"], meta[http-equiv="refresh"], ' +
        '[data-cf-beacon]'
    )
  )) {
    // Un incrustado suele venir envuelto en un div que solo existe para él: sin
    // el iframe queda una caja vacía con altura. Se va también el envoltorio.
    const padre = el.parentElement;
    const esIncrustado = ['iframe', 'object', 'embed', 'video', 'audio', 'canvas'].includes(etiqueta(el));
    quitar(el, etiqueta(el), el.getAttribute('title') || el.getAttribute('src') || '');
    if (esIncrustado && padre && padre !== doc.body && !T(padre.textContent) && !padre.querySelector('img, svg')) {
      quitar(padre, 'envoltorio vacío de incrustado', '');
    }
  }

  // Banners de cookies y avisos de terceros: texto que no es del negocio y que
  // con JS apagado no se cierra.
  for (const el of Array.from(doc.querySelectorAll('[class], [id]'))) {
    const pista = `${el.className || ''} ${el.id || ''}`;
    if (!/cookie|consent|gdpr|aviso-legal-?banner/i.test(pista)) continue;
    if (el.querySelector('main, header, footer, section')) continue;
    quitar(el, 'aviso de cookies', el.textContent);
  }

  // Carruseles: se mueven con JS; sin él son una diapositiva de siete. Mejor
  // quitarlos y decirlo que dejar una fila de fotos inmóvil y recortada.
  for (const el of Array.from(doc.querySelectorAll('[class]'))) {
    if (!/carousel|swiper|slick|slider|owl-carousel|glide/i.test(String(el.className))) continue;
    if (el.querySelector('h1, h2')) continue; // es la sección, no el carrusel
    quitar(el, 'carrusel con script', el.className);
  }

  // Estrellas de valoración: es una nota que la referencia se puso a sí misma.
  // No es nuestra y no se hereda; se quitan y quedan en el informe.
  let estrellas = 0;
  for (const el of Array.from(
    doc.querySelectorAll('[class*="lucide-star"], [class*="fa-star"], [class*="star-rating"]')
  )) {
    const grupo = el.parentElement;
    quitar(el, 'valoración con estrellas', '');
    estrellas += 1;
    if (grupo && grupo !== doc.body && !T(grupo.textContent) && !grupo.querySelector('svg, img')) {
      quitar(grupo, 'valoración con estrellas', '');
    }
  }
  if (estrellas) registro.conteo.estrellas = estrellas;

  // ── 1b. Scroll atrapado ───────────────────────────────────────────────────
  // Una página que mide la ventana y esconde lo que sobra la desplaza su propio
  // script. Sin scripts, esa página se queda en la primera pantalla: el
  // documento mide 900 px y no hay forma de bajar. Aquí se suelta —el alto
  // vuelve a ser el del contenido y lo escondido queda visible— y se anota.
  // Solo se toca cuando la página de verdad no se desplaza: si el documento ya
  // scrollea, esto no mete la mano.
  const altoVentana = window.innerHeight || 0;
  const numerico = (valor) => {
    const n = Number.parseFloat(String(valor == null ? '' : valor));
    return Number.isFinite(n) ? n : NaN;
  };
  const atadoAVentana = (valor) => {
    const n = numerico(valor);
    return Number.isFinite(n) && altoVentana > 0 && Math.abs(n - altoVentana) <= 2;
  };
  const recorta = (estilo) => /(hidden|clip)/.test(`${estilo.overflow} ${estilo.overflowX} ${estilo.overflowY}`);
  const estiloDe = (el) => getComputedStyle(el);

  const raiz = doc.documentElement;
  const cuerpoDocumento = doc.body;
  const estiloRaiz = estiloDe(raiz);
  const estiloCuerpo = estiloDe(cuerpoDocumento);
  const paginaQuieta = altoVentana > 0 && raiz.scrollHeight <= altoVentana + 2;
  const contenidoEscondido =
    cuerpoDocumento.scrollHeight > altoVentana + 2 || recorta(estiloRaiz) || recorta(estiloCuerpo);

  if (paginaQuieta && contenidoEscondido) {
    registro.scroll.atrapado = true;
    registro.scroll.documento = {
      ventana: altoVentana,
      altoHtml: Math.round(raiz.scrollHeight),
      contenido: Math.round(cuerpoDocumento.scrollHeight),
    };

    // El `html` no viaja en el HTML serializado (solo su `class`), así que su
    // arreglo va en la hoja: `CSS_SCROLL_SUELTO`, que se añade al escribir.
    cuerpoDocumento.style.setProperty('height', 'auto', 'important');
    cuerpoDocumento.style.setProperty('max-height', 'none', 'important');
    cuerpoDocumento.style.setProperty('overflow', 'visible', 'important');
    raiz.style.setProperty('height', 'auto', 'important');
    raiz.style.setProperty('max-height', 'none', 'important');
    raiz.style.setProperty('overflow', 'visible', 'important');

    // Y lo mismo en el contenedor que hacía de pantalla: si tenía el alto de la
    // ventana y recortaba, su contenido se queda apilado y visible.
    for (const el of Array.from(doc.body.querySelectorAll('*'))) {
      if (dentroDeSvg(el)) continue;
      const estilo = estiloDe(el);
      if (!recorta(estilo)) continue;
      if (!atadoAVentana(estilo.height) && !atadoAVentana(estilo.maxHeight)) continue;
      el.style.setProperty('height', 'auto', 'important');
      el.style.setProperty('max-height', 'none', 'important');
      el.style.setProperty('overflow', 'visible', 'important');
      el.setAttribute('data-scroll-suelto', '1');
      registro.scroll.soltados.push({
        etiqueta: etiqueta(el),
        clase: T(el.className).slice(0, 60),
        motivo: 'contenedor con alto de ventana y recorte',
      });
      registro.conteo.scroll += 1;
    }
  }

  // ── 2. Enlaces: nada que salga a otro sitio ───────────────────────────────
  for (const a of Array.from(doc.querySelectorAll('a'))) {
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#')) continue;
    if (!/^(https?:|\/\/|\/|\.{1,2}\/|[a-z0-9-]+\.[a-z]{2,})/i.test(href)) continue;
    a.setAttribute('href', cfg.accion.destino);
    registro.conteo.enlaces += 1;
  }

  // ── 3. Navegación ─────────────────────────────────────────────────────────
  // Los ítems del menú pasan a ser nuestros rótulos de área, en orden. El
  // desplegable de la referencia recibe la lista completa, así que un menú de
  // diez enlaces muestra las áreas y luego el proceso.
  let iNav = 0;
  for (const a of Array.from(doc.querySelectorAll('header nav a, nav a'))) {
    if (a.closest('[aria-label*="readcrumb" i], [class*="breadcrumb" i]')) continue;
    if (!T(a.textContent)) continue;
    if (ponerTexto(a, ciclo(cfg.nav, iNav))) {
      iNav += 1;
      a.setAttribute('href', cfg.accion.destino);
    }
  }

  // Migas de pan: «Home · Servicios · Mecánica general». Cada eslabón recibe un
  // rótulo de área; los que no son enlace también, o el último tramo se queda
  // con el texto de la referencia.
  let iMiga = 0;
  for (const el of Array.from(doc.querySelectorAll('[aria-label*="readcrumb" i] li, [class*="breadcrumb" i] li'))) {
    // Los separadores («•», «/») también son <li>: no llevan rótulo.
    if (!/[a-záéíóúüñ0-9]/i.test(T(el.textContent))) continue;
    if (ponerTexto(el, ciclo(cfg.nav, iMiga))) iMiga += 1;
  }

  // Zonas de la página, en orden: cabecera, secciones y pie. Se excluyen las
  // secciones anidadas para no sustituir dos veces el mismo bloque.
  const zonas = Array.from(
    doc.querySelectorAll('header, main > section, main > article, body > section, body > article, footer')
  ).filter((el) => !el.parentElement.closest('section, article'));

  // ── 4. Portada: titular y entradilla ──────────────────────────────────────
  for (const zona of zonas) {
    const h1 = zona.querySelector('h1');
    if (!h1) continue;
    if (ponerTexto(h1, cfg.titular)) registro.conteo.titulos += 1;
    let p = h1.nextElementSibling;
    while (p && etiqueta(p) !== 'p') p = p.nextElementSibling;
    const parrafo = p || (h1.parentElement && h1.parentElement.querySelector('p'));
    if (parrafo && ponerTexto(parrafo, cfg.entradilla)) registro.conteo.parrafos += 1;
    break;
  }

  // ── 5. Cada sección con h2 es una de nuestras áreas ───────────────────────
  let iSeccion = 0;
  for (const zona of zonas) {
    const h2 = zona.querySelector('h2');
    if (!h2 || ['header', 'footer'].includes(etiqueta(zona))) continue;
    const seccion = cfg.secciones.length ? ciclo(cfg.secciones, iSeccion) : null;
    iSeccion += 1;
    if (!seccion) continue;

    if (ponerTexto(h2, seccion.titulo)) registro.conteo.titulos += 1;

    // Rótulo pequeño encima del título (el «eyebrow» de casi todas las
    // plantillas): si existe, recibe el rótulo del área.
    let rotulo = h2.previousElementSibling;
    while (rotulo && !T(rotulo.textContent)) rotulo = rotulo.previousElementSibling;
    if (rotulo && T(rotulo.textContent).length <= 48 && !rotulo.querySelector('h1,h2,img')) {
      if (ponerTexto(rotulo, seccion.rotulo)) registro.conteo.rotulos += 1;
    }

    // Tarjetas: cada h3 con su párrafo es un punto del área.
    let iItem = 0;
    for (const h3 of Array.from(zona.querySelectorAll('h3'))) {
      if (h3.closest('header, footer')) continue;
      const punto = seccion.items.length ? ciclo(seccion.items, iItem) : null;
      iItem += 1;
      if (!punto) continue;
      if (ponerTexto(h3, punto.titulo)) registro.conteo.items += 1;
      const cuerpo = h3.parentElement && h3.parentElement.querySelector('p');
      if (cuerpo && !cuerpo.hasAttribute('data-replicado') && punto.texto) {
        if (ponerTexto(cuerpo, punto.texto)) registro.conteo.parrafos += 1;
      }
    }

    // Párrafos sueltos: problema del área y, detrás, cada punto contado como
    // párrafo. Se gastan en orden y no se repite ninguno hasta agotar la lista.
    let iP = 0;
    for (const p of Array.from(zona.querySelectorAll('p'))) {
      if (p.hasAttribute('data-replicado') || p.closest('header, footer')) continue;
      const valor = ciclo(seccion.parrafos, iP);
      if (!valor) continue;
      if (ponerTexto(p, valor)) {
        iP += 1;
        registro.conteo.parrafos += 1;
      }
    }

    // Listas de viñetas: etiquetas cortas (chips, listas de puntos).
    let iL = 0;
    for (const li of Array.from(zona.querySelectorAll('li'))) {
      if (li.hasAttribute('data-replicado') || li.closest('header, footer')) continue;
      if (li.querySelector('h1, h2, h3, p, img')) continue;
      const valor = ciclo(seccion.etiquetas, iL);
      if (!valor) continue;
      if (ponerTexto(li, valor)) {
        iL += 1;
        registro.conteo.items += 1;
      }
    }
  }

  // ── 6. Contacto, dirección y horario ──────────────────────────────────────
  // Se reconoce el bloque por la forma del texto —un teléfono son siete dígitos,
  // una dirección lleva vía y número, un horario lleva días o «am/pm»—, no por
  // adivinar el contenido de la referencia. Lo que el brief no trae se quita: no
  // se deja el dato viejo y no se inventa uno nuevo.
  const RX = {
    tel: /(^|\D)(\+?\d[\d\s().-]{5,}\d)(\D|$)/,
    correo: /[\w.+-]+@[\w-]+\.[\w.]+/,
    dir: /(carrera|cra\.?\s*\d|calle|cl\.?\s*\d|avenida|av\.?\s*\d|diagonal|transversal|autopista)/i,
    horario: /(lun|mar|mi[eé]|jue|vie|s[áa]b|dom|lunes|horario|\d{1,2}:\d{2}|\d{1,2}\s*(am|pm))/i,
  };

  const clasificar = (texto) => {
    if (!texto || texto.length > 120) return '';
    if (RX.correo.test(texto)) return 'correo';
    if (RX.tel.test(texto) && (texto.match(/\d/g) || []).length >= 7) return 'tel';
    if (RX.horario.test(texto)) return 'horario';
    if (RX.dir.test(texto)) return 'dir';
    return '';
  };

  for (const el of Array.from(doc.querySelectorAll('a, address, p, span, strong, li, div, small'))) {
    if (dentroDeSvg(el)) continue;
    if (el.hasAttribute('data-replicado')) continue;
    if (el.parentElement && el.parentElement.closest('[data-replicado]')) continue;
    if (el.querySelector('img, h1, h2, h3, section')) continue;
    const texto = T(el.textContent);
    const clase = clasificar(texto);
    if (!clase) continue;

    const destino =
      clase === 'tel'
        ? { texto: cfg.contacto.telefono, href: cfg.contacto.telefonoEnlace }
        : clase === 'correo'
          ? { texto: cfg.contacto.email, href: cfg.contacto.emailEnlace }
          : clase === 'dir'
            ? { texto: cfg.contacto.direccion, href: cfg.contacto.maps }
            : { texto: cfg.contacto.horario, href: '' };

    if (!destino.texto) {
      // Sin dato en el brief no hay bloque: se quita y queda en el informe.
      quitar(el, `${clase} sin dato en el brief`, texto);
      continue;
    }
    if (ponerTexto(el, destino.texto)) registro.conteo.contacto += 1;
    if (etiqueta(el) === 'a') {
      if (destino.href) el.setAttribute('href', destino.href);
      else el.removeAttribute('href');
    }
  }

  // ── 7. Botones y llamadas ─────────────────────────────────────────────────
  // Todo lo que invite a dar el paso habla de nuestra llamada, y apunta al
  // formulario que va a existir. Se conserva el icono que tuviera.
  for (const el of Array.from(doc.querySelectorAll('a, button, [role="button"]'))) {
    if (dentroDeSvg(el)) continue;
    const texto = T(el.textContent);
    const href = el.getAttribute('href') || '';
    const llama =
      /wa\.me|whatsapp|tel:|mailto:|t\.me/i.test(href) ||
      /cotiz|agenda|reserv|contact|ll[áa]ma|escr[íi]be|pide|solicita/i.test(texto);
    if (!llama || !texto) continue;
    if (el.closest('nav')) continue; // el menú ya recibió sus rótulos
    if (ponerTexto(el, cfg.accion.texto)) {
      el.setAttribute('href', cfg.accion.destino);
      registro.conteo.rotulos += 1;
    }
  }

  // Enlaces sin texto (el botón flotante de WhatsApp, por ejemplo): solo cambia
  // el destino.
  for (const a of Array.from(doc.querySelectorAll('a'))) {
    if (!T(a.textContent)) a.setAttribute('href', cfg.accion.destino);
  }

  // ── 8. Marca y logo ───────────────────────────────────────────────────────
  // Un logo es una imagen dentro de la cabecera, o una imagen cuyo nombre o alt
  // lo dice. Se sustituye por el nombre compuesto: no hay archivo que copiar.
  for (const img of Array.from(doc.querySelectorAll('img'))) {
    const alt = img.getAttribute('alt') || '';
    const src = img.getAttribute('src') || '';
    const enCabecera = !!img.closest('header') && img.getBoundingClientRect().height <= 96;
    if (!(/logo|marca/i.test(`${alt} ${src}`) || enCabecera)) continue;
    const span = doc.createElement('span');
    span.className = 'replicador-marca';
    span.setAttribute('data-replicado', '1');
    span.textContent = cfg.marca;
    img.replaceWith(span);
    registro.conteo.marcas += 1;
  }

  // ── 9. Fotos ──────────────────────────────────────────────────────────────
  // Cada hueco de imagen recibe una foto nuestra: la de portada para el bloque
  // del h1, las demás en orden y sin repetir hasta agotarlas. Se conserva la
  // caja y el object-fit que tenía (eso vive en el CSS, que no se toca).
  const heroe = cfg.fotos.heroe;
  const resto = cfg.fotos.resto && cfg.fotos.resto.length ? cfg.fotos.resto : [heroe];
  const usar = (foto, papel) => {
    registro.imagenes.push({ archivo: foto.archivo, papel });
    if (!registro.usadas.includes(foto.archivo)) registro.usadas.push(foto.archivo);
  };

  let iResto = 0;
  for (const img of Array.from(doc.querySelectorAll('img'))) {
    if (dentroDeSvg(img)) continue;
    const seccion = img.closest('section');
    const enPortada = !!(seccion && seccion.querySelector('h1'));
    const foto = enPortada ? heroe : resto[iResto++ % resto.length];
    // El hueco de la referencia se mide antes de tocar la imagen: si la caja
    // dependía de la proporción de la foto original, la nuestra la conserva.
    const caja = img.getBoundingClientRect();
    if (caja.width > 0 && caja.height > 0) {
      img.style.aspectRatio = `${Math.round(caja.width)} / ${Math.round(caja.height)}`;
      img.style.objectFit = getComputedStyle(img).objectFit === 'none' ? 'cover' : getComputedStyle(img).objectFit;
    }
    img.setAttribute('src', foto.src);
    img.setAttribute('alt', foto.alt || '');
    img.setAttribute('loading', 'eager');
    img.setAttribute('data-rol', 'foto');
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    if (img.parentElement && etiqueta(img.parentElement) === 'picture') {
      for (const source of Array.from(img.parentElement.querySelectorAll('source'))) source.remove();
    }
    usar(foto, enPortada ? 'portada' : 'seccion');
    registro.conteo.imagenes += 1;
  }

  // Fondos declarados en línea. Los del CSS se reescriben fuera, al reescribir
  // la hoja.
  for (const el of Array.from(doc.querySelectorAll('[style*="background"]'))) {
    const estilo = el.getAttribute('style') || '';
    if (!/url\(/i.test(estilo)) continue;
    const foto = resto[iResto++ % resto.length];
    const nuevo = estilo.replace(
      /background(?:-image)?\s*:\s*[^;]*url\([^)]*\)[^;]*;?/gi,
      `background-image: url("${foto.src}");`
    );
    el.setAttribute('style', nuevo);
    usar(foto, 'fondo');
    registro.conteo.fondos += 1;
  }

  // ── 10. Formulario ────────────────────────────────────────────────────────
  // El de la referencia envía a un endpoint ajeno; el nuestro, no. Si no hay
  // ninguno, se pone dentro del bloque de la llamada para que el destino
  // #consulta exista de verdad.
  const formulario = (() => {
    const molde = doc.createElement('div');
    molde.innerHTML = cfg.formulario.html;
    return molde.firstElementChild;
  })();

  const formularios = Array.from(doc.querySelectorAll('form'));
  if (formularios.length) {
    for (const viejo of formularios) {
      viejo.replaceWith(formulario.cloneNode(true));
      registro.conteo.formularios += 1;
    }
    const primero = doc.querySelector('form');
    if (primero) primero.id = 'consulta';
  } else {
    // El formulario va donde está la llamada, no en la cabecera: el botón del
    // teléfono también es una llamada, y meter el formulario ahí desarma la
    // cabecera. Se prefiere la última llamada de una sección de contenido.
    const llamadas = Array.from(doc.querySelectorAll('a, button')).filter(
      (el) => el.getAttribute('href') === cfg.accion.destino && T(el.textContent) === cfg.accion.texto
    );
    const enContenido = llamadas.filter((el) => el.closest('section') && !el.closest('header, footer'));
    const llamada = enContenido[enContenido.length - 1] || null;
    const seccion = (llamada && llamada.closest('section')) || doc.querySelector('main') || doc.body;
    // El formulario entra donde está el botón —dentro de la tarjeta, si la
    // hay—, no al final de la sección: así hereda el fondo y el relleno.
    const destino = (llamada && llamada.parentElement) || seccion;
    if (seccion) {
      seccion.id = 'consulta';
      destino.appendChild(formulario);
      registro.conteo.formularioInsertado = true;
    }
  }

  // ── 11. Barrido final ─────────────────────────────────────────────────────
  // Lo que no se sustituyó por posición —el pie con su copyright, la miga de
  // pan, las etiquetas de un desplegable— se sustituye aquí. El criterio es la
  // forma del bloque: encabezado, botón, rótulo corto o párrafo. Un texto que
  // era de la referencia no sobrevive, ni corto ni largo.
  const puestas = new Set();
  for (const el of Array.from(doc.querySelectorAll('[data-replicado]'))) puestas.add(T(el.textContent));

  const caminante = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, null);
  const nodos = [];
  while (caminante.nextNode()) nodos.push(caminante.currentNode);

  let iTit = 0;
  let iPar = 0;
  let iRot = 0;
  let iAcc = 0;

  for (const nodo of nodos) {
    if (!nodo.parentElement || dentroDeSvg(nodo.parentElement)) continue;
    // Lo nuestro no se toca: el formulario y la marca ya están en su sitio.
    if (nodo.parentElement.closest('.replicador-formulario, .replicador-marca')) continue;
    // Lo ya replicado tampoco: dentro de un bloque sustituido (el `h1` con su
    // `span` de color, el `p` con su `strong`) los nodos hijos siguen ahí, y
    // rellenarlos pega texto nuevo detrás del nuestro: «…se arregla: Motos
    // Mecánica general de carro y moto».
    if (nodo.parentElement.closest('[data-replicado]')) continue;
    const valor = T(nodo.nodeValue);
    if (!valor) continue;
    if (!/[a-záéíóúüñ]/i.test(valor)) continue; // «•», «5», «©» no son texto de nadie
    if (puestas.has(valor)) continue;
    const el = nodo.parentElement;
    const tag = etiqueta(el);
    let nuevo = '';

    // La línea de copyright lleva el sello del negocio, no un párrafo cualquiera.
    const esCopyright =
      /©|derechos reservados|copyright/i.test(valor) ||
      /©|derechos reservados|copyright/i.test(T(el.textContent));

    if (esCopyright) {
      nuevo = cfg.copyright || cfg.marca;
    } else if ((/^h[1-6]$/.test(tag) || tag === 'legend') && el.closest('footer, header')) {
      // Un encabezado de cabecera o de pie es un rótulo de columna («Contacto»,
      // «Servicios»); un titular completo ahí rompe el pie.
      nuevo = cfg.pools.rotulos[iRot++ % cfg.pools.rotulos.length];
    } else if (/^h[1-6]$/.test(tag) || tag === 'legend') {
      nuevo = cfg.pools.titulos[iTit++ % cfg.pools.titulos.length];
    } else if (tag === 'a' || tag === 'button' || el.closest('button')) {
      nuevo = cfg.pools.acciones[iAcc++ % cfg.pools.acciones.length];
    } else if (tag === 'p' || tag === 'blockquote') {
      // Un párrafo es un párrafo aunque el texto que llevaba fuera corto: si se
      // tratara como rótulo, la entradilla de la portada se quedaría en una
      // etiqueta de dos palabras.
      nuevo = cfg.pools.parrafos[iPar++ % cfg.pools.parrafos.length];
    } else if (valor.length <= 34 && !/[.,;:!?]/.test(valor)) {
      nuevo = cfg.pools.rotulos[iRot++ % cfg.pools.rotulos.length];
    } else {
      nuevo = cfg.pools.parrafos[iPar++ % cfg.pools.parrafos.length];
    }

    if (!nuevo) continue;
    // Un bloque con hijos en línea se sustituye entero, como en el resto del
    // recorrido: escribir nodo a nodo dejaría el texto de sus hijos en pie.
    const hijos = Array.from(el.children);
    const soloEnLinea = hijos.length > 0 && hijos.every((hijo) => EN_LINEA.has(etiqueta(hijo)));
    if (soloEnLinea) {
      ponerTexto(el, nuevo);
    } else {
      nodo.nodeValue = nuevo;
      el.setAttribute('data-replicado', '1');
    }
    registro.conteo.barrido += 1;
  }

  // Lo que quedó marcado como sustituido no debe volver a tocarse en otra
  // corrida dentro de la misma página.
  return registro;
}
