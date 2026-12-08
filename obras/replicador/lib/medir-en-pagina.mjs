// La misma medida para la referencia y para la réplica.
//
// Es lo que decide si la copia se parece: cuántas secciones hay, cuántas columnas
// tiene cada una, dónde quedaron los huecos de imagen y en qué orden están los
// bloques. Como se mide con este mismo código en las dos páginas, la comparación
// no depende de interpretar capturas.

export function medirEnPagina() {
  const T = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());

  const zonas = Array.from(document.querySelectorAll('header, section, article, footer')).filter(
    (el) => !el.parentElement || !el.parentElement.closest('section, article, header, footer')
  );

  const columnas = (el) => {
    const estilo = getComputedStyle(el);
    if (!/grid/.test(estilo.display)) return 0;
    const plantilla = estilo.gridTemplateColumns || 'none';
    if (plantilla === 'none') return 0;
    return plantilla.split(/\s+/).filter(Boolean).length;
  };

  // Un logo no es una foto: la réplica lo sustituye por el nombre compuesto y
  // el hueco se sigue contando aparte, en `huecos`.
  const esLogo = (img) => {
    const pista = `${img.getAttribute('alt') || ''} ${img.getAttribute('src') || ''}`;
    if (/logo|marca/i.test(pista)) return true;
    const enCabecera = !!img.closest('header');
    return enCabecera && img.getBoundingClientRect().height <= 96;
  };

  const secciones = zonas.map((el, indice) => {
    const caja = el.getBoundingClientRect();
    // Firma de bloques: solo el tipo de etiqueta de cada hijo directo. El
    // contenido de dentro cambia —eso es el trabajo—, pero un bloque no puede
    // aparecer, desaparecer ni cambiar de sitio sin que se note aquí.
    const hijos = Array.from(el.children)
      .filter((hijo) => !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(hijo.tagName))
      .map((hijo) => hijo.tagName.toLowerCase());
    const imagenes = Array.from(el.querySelectorAll('img')).filter((img) => !esLogo(img)).map((img) => {
      const r = img.getBoundingClientRect();
      return {
        ancho: Math.round(r.width),
        alto: Math.round(r.height),
        proporcion: r.height ? Number((r.width / r.height).toFixed(2)) : 0,
        ajuste: getComputedStyle(img).objectFit,
      };
    });
    return {
      indice,
      etiqueta: el.tagName.toLowerCase(),
      top: Math.round(caja.top + window.scrollY),
      ancho: Math.round(caja.width),
      alto: Math.round(caja.height),
      columnas: columnas(el),
      orden: hijos,
      imagenes,
    };
  });

  const todasLasImagenes = Array.from(document.querySelectorAll('img')).map((img) => {
    const r = img.getBoundingClientRect();
    return {
      ancho: Math.round(r.width),
      alto: Math.round(r.height),
      proporcion: r.height ? Number((r.width / r.height).toFixed(2)) : 0,
      ajuste: getComputedStyle(img).objectFit,
      alt: T(img.getAttribute('alt')),
    };
  });

  return {
    titulo: T(document.title),
    ancho: window.innerWidth,
    altoDocumento: Math.round(document.documentElement.scrollHeight),
    secciones,
    // Huecos de imagen: las fotos más la marca compuesta, que ocupa el sitio del
    // logo. En la referencia el logo es un <img>; en la réplica, texto.
    huecos:
      document.querySelectorAll('img').length + document.querySelectorAll('.replicador-marca').length,
    imagenes: todasLasImagenes,
    textos: {
      titulos: Array.from(document.querySelectorAll('h1, h2, h3')).map((el) => T(el.textContent)),
      parrafos: Array.from(document.querySelectorAll('p'))
        .slice(0, 40)
        .map((el) => T(el.textContent)),
    },
  };
}
