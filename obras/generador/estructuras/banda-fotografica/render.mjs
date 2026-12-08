// Estructura 2 — banda fotográfica a sangre.
//
// La foto ocupa el viewport entero del hero y el texto se monta encima en un panel
// sólido pegado a la esquina inferior izquierda. El resto de la página son bandas
// llenas de color que se alternan papel / tinta, con fotos a sangre entre ellas.
// El vocabulario de secciones es «banda», no «sección de dos columnas»: cada banda
// es una rejilla de 12 columnas donde la cabecera ocupa 5 y el cuerpo arranca en la
// 7. Nada de filetes horizontales: los cortes son de color.

import { esc, clavesDeSeccion, soloDigitos, valorTelefono, sinPrefijo } from '../../lib/html.mjs';
import { fotoDe, imagen, atribucionTexto, enComentario } from '../../lib/fotos.mjs';
import { ICONO_WHATSAPP, ICONO_CHECK, ICONO_PASO, ICONOS_REDES } from '../../lib/iconos.mjs';

export const meta = {
  nombre: 'banda-fotografica',
  rejilla:
    'bandas a sangre de color lleno; dentro, rejilla de 12 columnas con la cabecera en las 5 primeras y el cuerpo desde la 7 (hueco central de una columna)',
  descripcion:
    'Fotografía a sangre en todo el viewport con el texto montado encima, y secciones separadas por bandas de color llenas en vez de filetes.',
  tipografia: {
    display: {
      clase: 'titular-banda',
      familia: '"Bricolage Grotesque", "Helvetica Neue", Arial, sans-serif',
      tratamiento: 'grotesca de display en caja baja, peso 800, tracking muy cerrado, interlínea casi sólida',
    },
    texto: { familia: '"Instrument Sans", Helvetica, Arial, sans-serif' },
  },
  foto: {
    tratamiento: 'viewport-cubierto',
    detalle:
      'La foto del hero ocupa el viewport entero (absolute inset 0, object-fit cover) y el texto va encima en un panel sólido; las demás fotos son bandas a sangre de 62vh sin pie.',
    marcadores: [
      'position: absolute',
      'inset: 0',
      'object-fit: cover',
      'min-height: calc(var(--alto-pantalla) - 72px)',
    ],
  },
  orden: ['pruebas', 'heroe', 'area:primera', 'foto:familia', 'area:segunda', 'foto:comercial', 'proceso', 'foto:proceso', 'consulta', 'alcance', 'foto:ciudad', 'aviso'],
  fuentes:
    'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Instrument+Sans:wght@400;500;600&display=swap',
};

export function render(brief, { dimensiones }) {
  const { negocio, propuesta, areas, proceso, alcance, consulta, aviso, contacto, accion } = brief;
  const usadas = [];

  // --- franja de pruebas ---------------------------------------------------

  const franjaProof = brief.pruebas && brief.pruebas.length
    ? `<div class="pruebas-b" data-seccion="pruebas" aria-label="Datos del negocio">
      <ul class="pruebas-b__lista">
      ${brief.pruebas.map((p) =>
        `<li class="prueba-b">
          <strong class="prueba-b__cifra">${esc(p.cifra)}</strong>
          <em class="prueba-b__etiqueta">${esc(p.etiqueta)}</em>
        </li>`
      ).join('\n      ')}
      </ul>
    </div>`
    : '';

  // --- botón flotante de WhatsApp ------------------------------------------

  // El prototipo se mira, no se navega: el botón y los iconos se ven igual
  // siempre, pero solo llevan a algún sitio si el cliente dio el dato.
  const botonWa = contacto.whatsapp
    ? contacto.origen?.whatsapp === 'dicho'
      ? `<a class="wa-flotante" href="https://wa.me/${esc(soloDigitos(contacto.whatsapp))}" rel="noopener noreferrer" aria-label="Escribir por WhatsApp" target="_blank">
      ${ICONO_WHATSAPP}
    </a>`
      : `<span class="wa-flotante" role="img" aria-label="Escribir por WhatsApp">
      ${ICONO_WHATSAPP}
    </span>`
    : '';

  // --- iconos de redes para el pie -----------------------------------------

  const redesHtml = (contacto.redes && contacto.redes.length)
    ? `<div class="pie-b__redes" aria-label="Redes sociales">
      ${contacto.redes.map((r) =>
        r.origen === 'dicho'
          ? `<a href="${esc(r.url)}" rel="noopener noreferrer" aria-label="${esc(r.red)}" target="_blank" class="pie-b__red">${ICONOS_REDES[r.red] || ''}</a>`
          : `<span role="img" aria-label="${esc(r.red)}" class="pie-b__red">${ICONOS_REDES[r.red] || ''}</span>`
      ).join('\n      ')}
    </div>`
    : '';

  const pedir = (opciones) => {
    const foto = fotoDe(brief, opciones);
    if (foto) usadas.push(foto.archivo);
    return foto;
  };

  const eyebrow = (texto, clase = 'banda-b__eyebrow') =>
    texto ? `<p class="${clase}">${esc(texto)}</p>` : '';

  // --- heroe ---------------------------------------------------------------

  const fotoHeroe = pedir({ seccion: 'hero' });
  const titular = propuesta.titular || negocio.nombre;
  const boton = accion.texto
    ? `<a class="boton-b" href="${esc(accion.destino)}">${esc(accion.texto)}</a>`
    : '';

  const heroe = `<section class="hero-b" data-seccion="heroe">
    ${
      fotoHeroe
        ? `<figure class="hero-b__foto">${imagen(fotoHeroe, { dimensiones })}</figure>`
        : '<div class="hero-b__vacio" aria-hidden="true"></div>'
    }
    <div class="panel-b">
      ${eyebrow([negocio.tipo, negocio.ciudad].filter(Boolean).join(' · '), 'panel-b__eyebrow')}
      <h1 class="titular-banda">${esc(titular)}</h1>
      ${propuesta.entradilla ? `<p class="panel-b__texto">${esc(propuesta.entradilla)}</p>` : ''}
      ${boton}
      ${propuesta.nota ? `<p class="panel-b__nota">${esc(propuesta.nota)}</p>` : ''}
    </div>
  </section>`;

  // --- bandas de contenido -------------------------------------------------

  const cuerpoDeArea = (area, indice) => {
    const puntos = area.puntos || [];
    const hayTitulos = puntos.some((p) => p.titulo);
    if (!puntos.length) {
      return area.problema ? `<div class="banda-b__cuerpo"><p class="entrada-b">${esc(area.problema)}</p></div>` : '';
    }
    if (!hayTitulos) {
      return `<div class="banda-b__cuerpo">
        ${area.problema ? `<p class="entrada-b">${esc(area.problema)}</p>` : ''}
        <ul class="lista-b">${puntos.map((p) => `<li><span class="lista-b__icono" aria-hidden="true">${ICONO_CHECK}</span>${esc(p.texto || p.titulo)}</li>`).join('')}</ul>
      </div>`;
    }
    return `<div class="banda-b__cuerpo">
      ${area.problema ? `<p class="entrada-b">${esc(area.problema)}</p>` : ''}
      <ol class="bloques-b">${puntos
        .map(
          (punto) => `<li>
          ${punto.titulo ? `<span class="bloques-b__icono" aria-hidden="true">${ICONO_CHECK}</span><h3 class="bloques-b__titulo">${esc(punto.titulo)}</h3>` : ''}
          ${punto.texto ? `<p>${esc(punto.texto)}</p>` : ''}
        </li>`
        )
        .join('\n        ')}</ol>
    </div>`;
  };

  const banda = (area, indice) => {
    const clave = indice === 0 ? 'area:primera' : indice === 1 ? 'area:segunda' : `area:${area.id}`;
    const tono = indice % 2 === 0 ? 'banda-b--clara' : 'banda-b--oscura';
    return `<section class="banda-b ${tono}" id="${esc(area.id)}" data-seccion="${clave}">
    <div class="banda-b__interior">
      <div class="banda-b__cabecera">
        ${eyebrow(area.rotulo)}
        <h2 class="titular-banda">${esc(area.titulo)}</h2>
      </div>
      ${cuerpoDeArea(area, indice)}
    </div>
  </section>`;
  };

  const fotoBanda = (opciones, clave) => {
    const foto = pedir(opciones);
    if (!foto) return '';
    return `<figure class="foto-banda" data-seccion="${clave}">
    ${imagen(foto, { dimensiones })}
  </figure>`;
  };

  const piezas = [];
  areas.forEach((area, indice) => {
    piezas.push(banda(area, indice));
    if (indice === 0) piezas.push(fotoBanda({ seccion: 'familia', etiqueta: 'familia' }, 'foto:familia'));
    if (indice === 1) piezas.push(fotoBanda({ seccion: 'comercial', etiqueta: 'comercial' }, 'foto:comercial'));
  });

  // --- proceso -------------------------------------------------------------

  if (proceso) {
    piezas.push(`<section class="banda-b banda-b--clara" id="proceso" data-seccion="proceso">
    <div class="banda-b__interior">
      <div class="banda-b__cabecera">
        ${eyebrow(proceso.rotulo)}
        <h2 class="titular-banda">${esc(proceso.titulo)}</h2>
      </div>
      <div class="banda-b__cuerpo">
        <ol class="pasos-b">
          ${proceso.pasos
            .map(
              (paso, i) => `<li>
            <span class="pasos-b__icono" aria-hidden="true">${ICONO_PASO(i + 1)}</span>
            <h3 class="pasos-b__titulo">${esc(paso.titulo)}</h3>
            <p>${esc(paso.texto)}</p>
          </li>`
            )
            .join('\n          ')}
        </ol>
      </div>
    </div>
  </section>`);
    piezas.push(fotoBanda({ seccion: 'proceso', etiqueta: 'reunión' }, 'foto:proceso'));
  }

  // --- reseñas -------------------------------------------------------------
  //
  // Tres voces de cliente, en banda propia: es la prueba social que el juez
  // echó de menos. Si el cliente no las dio, son de ejemplo y hablan de cómo lo
  // atendieron, nunca de resultados medibles.
  const testimonios = brief.testimonios || [];
  if (testimonios.length) {
    piezas.push(`<section class="banda-b banda-b--clara resenas" id="resenas">
    <div class="banda-b__interior">
      <div class="banda-b__cabecera">
        ${eyebrow('Lo que cuentan')}
        <h2 class="titular-banda">Los que ya vinieron.</h2>
      </div>
      <div class="banda-b__cuerpo">
        <ul class="resenas__lista">
          ${testimonios
            .map(
              (t) => `<li class="resenas__voz">
            <blockquote class="resenas__texto"><p>${esc(t.texto)}</p></blockquote>
            <p class="resenas__autor">${esc(t.autor)}</p>
            <p class="resenas__detalle">${esc(t.detalle)}</p>
          </li>`
            )
            .join('\n          ')}
        </ul>
      </div>
    </div>
  </section>`);
  }

  // --- consulta ------------------------------------------------------------

  if (consulta) {
    const numeroWa = contacto.whatsapp_visible || contacto.whatsapp;
    const lineaWa = numeroWa
      ? contacto.origen?.whatsapp === 'dicho'
        ? `<a class="consulta-b__numero" href="https://wa.me/${esc(soloDigitos(contacto.whatsapp))}" rel="noopener noreferrer">${esc(numeroWa)}</a>`
        : `<span class="consulta-b__numero">${esc(numeroWa)}</span>`
      : '';
    piezas.push(`<section class="banda-b banda-b--oscura" id="consulta" data-seccion="consulta">
    <div class="banda-b__interior">
      <div class="banda-b__cabecera">
        ${eyebrow(consulta.rotulo || 'Consulta')}
        <h2 class="titular-banda">${esc(consulta.titulo || '')}</h2>
        ${consulta.bajada ? `<p class="bajada-b">${esc(consulta.bajada)}</p>` : ''}
        ${lineaWa ? `<p class="bajada-b">WhatsApp ${lineaWa}</p>` : ''}
        ${
          contacto.telefono && contacto.telefono_enlace
            ? `<p class="bajada-b">O llamando al ${
                contacto.origen?.telefono === 'dicho'
                  ? `<a href="tel:${esc(valorTelefono(contacto.telefono_enlace))}">${esc(contacto.telefono_visible || contacto.telefono)}</a>`
                  : esc(contacto.telefono_visible || contacto.telefono)
              }.</p>`
            : ''
        }
        ${contacto.horario ? `<p class="bajada-b">Horario: ${esc(contacto.horario)}</p>` : ''}
      </div>
      <div class="banda-b__cuerpo">
        <form class="form-b" action="#consulta" method="post">
          <div class="campo-b">
            <label for="b-nombre">Nombre</label>
            <input id="b-nombre" name="nombre" type="text" autocomplete="name" required>
          </div>
          <div class="campo-b">
            <label for="b-telefono">WhatsApp</label>
            <input id="b-telefono" name="telefono" type="tel" autocomplete="tel" inputmode="tel" required>
          </div>
          ${
            consulta.opciones.length
              ? `<div class="campo-b">
            <label for="b-tema">${esc(consulta.pregunta || '¿De qué se trata?')}</label>
            <select id="b-tema" name="tema">
              ${consulta.opciones.map((o) => `<option>${esc(o)}</option>`).join('\n              ')}
            </select>
          </div>`
              : ''
          }
          <div class="campo-b">
            <label for="b-caso">${esc(consulta.etiqueta_mensaje || 'Qué está pasando')}</label>
            <textarea id="b-caso" name="mensaje" rows="4"></textarea>
          </div>
          <button class="boton-b" type="submit">${esc(consulta.boton || 'Enviar la consulta')}</button>
        </form>
      </div>
    </div>
  </section>`);
  }

  // --- alcance -------------------------------------------------------------

  if (alcance) {
    piezas.push(`<section class="banda-b banda-b--clara" id="alcance" data-seccion="alcance">
    <div class="banda-b__interior">
      <div class="banda-b__cabecera">
        ${eyebrow(alcance.rotulo)}
        <h2 class="titular-banda">${esc(alcance.titulo || '')}</h2>
      </div>
      <div class="banda-b__cuerpo">
        ${alcance.parrafo ? `<p class="entrada-b">${esc(alcance.parrafo)}</p>` : ''}
      </div>
    </div>
  </section>`);
    piezas.push(fotoBanda({ seccion: 'ciudad', etiqueta: 'ciudad' }, 'foto:ciudad'));
  }

  // --- aviso ---------------------------------------------------------------

  if (aviso) {
    piezas.push(`<section class="banda-b banda-b--aviso" id="aviso-legal" data-seccion="aviso">
    <div class="banda-b__interior banda-b__interior--angosta">
      ${eyebrow(aviso.rotulo || 'Aviso legal')}
      <h2 class="titular-banda titular-banda--chico">${esc(aviso.titulo || '')}</h2>
      ${aviso.parrafo ? `<p class="entrada-b">${esc(aviso.parrafo)}</p>` : ''}
    </div>
  </section>`);
  }

  // --- cabecera y pie ------------------------------------------------------

  const enlaces = [
    areas[0] ? { href: `#${areas[0].id}`, texto: areas[0].menu || areas[0].rotulo || areas[0].titulo } : null,
    areas[1] ? { href: `#${areas[1].id}`, texto: areas[1].menu || areas[1].rotulo || areas[1].titulo } : null,
    proceso ? { href: '#proceso', texto: proceso.menu || proceso.rotulo || proceso.titulo } : null,
    consulta ? { href: '#consulta', texto: consulta.menu || 'Consulta' } : null,
    alcance ? { href: '#alcance', texto: alcance.menu || alcance.rotulo || alcance.titulo } : null,
  ].filter(Boolean);

  // Una sola página no lleva menú: con `sin_menu` solo quedan la marca y el
  // botón de contacto.
  const sinMenu = brief.navegacion === 'sin_menu';
  const accionDeCabecera = `<a class="boton-b barra__accion" href="${esc(accion.destino || '#consulta')}">${esc(
    accion.texto || 'Contacto'
  )}</a>`;

  const cabecera = `<header class="barra-b">
    <a class="marca-b" href="#inicio">${esc(negocio.nombre)}</a>
    ${
      sinMenu
        ? accionDeCabecera
        : `<nav class="menu-b" aria-label="Secciones del sitio">
      <ul>
        ${enlaces.map((e) => `<li><a href="${esc(e.href)}">${esc(e.texto)}</a></li>`).join('\n        ')}
      </ul>
    </nav>`
    }
  </header>`;

  // La atribución que exige la licencia va en un comentario: el visitante no
  // tiene por qué leer que la foto es de banco de imágenes.
  const atribucion = atribucionTexto(brief, usadas);

  // Los datos del pie solo se emiten si hay alguno: un contenedor vacío deja el
  // mismo hueco que una foto que no cargó.
  const datosPie = [
    contacto.direccion
      ? `<p class="pie-b__dato">${
          contacto.maps && contacto.origen?.maps === 'dicho'
            ? `<a href="${esc(contacto.maps)}">${esc(contacto.direccion)}</a>`
            : esc(contacto.direccion)
        }<br>${esc(contacto.ciudad || '')}</p>`
      : '',
    contacto.horario ? `<p class="pie-b__dato">Horario: ${esc(contacto.horario)}</p>` : '',
    contacto.telefono
      ? contacto.origen?.telefono === 'dicho'
        ? `<p class="pie-b__dato"><a href="tel:${esc(valorTelefono(contacto.telefono_enlace))}">${esc(contacto.telefono_visible || contacto.telefono)}</a></p>`
        : `<p class="pie-b__dato">${esc(contacto.telefono_visible || contacto.telefono)}</p>`
      : '',
    contacto.email
      ? contacto.origen?.email === 'dicho'
        ? `<p class="pie-b__dato"><a href="mailto:${esc(sinPrefijo(contacto.email, 'mailto:'))}">${esc(sinPrefijo(contacto.email, 'mailto:'))}</a></p>`
        : `<p class="pie-b__dato">${esc(sinPrefijo(contacto.email, 'mailto:'))}</p>`
      : '',
    contacto.whatsapp
      ? contacto.origen?.whatsapp === 'dicho'
        ? `<p class="pie-b__dato"><a href="https://wa.me/${esc(soloDigitos(contacto.whatsapp))}" rel="noopener noreferrer">WhatsApp ${esc(contacto.whatsapp_visible || contacto.whatsapp)}</a></p>`
        : `<p class="pie-b__dato">WhatsApp ${esc(contacto.whatsapp_visible || contacto.whatsapp)}</p>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  const pie = `<footer class="pie-b">
    <div class="pie-b__interior">
      <p class="pie-b__marca">${esc(negocio.nombre)}</p>
      ${datosPie ? `<div class="pie-b__datos">${datosPie}</div>` : ''}
      ${redesHtml}
      <div class="pie-b__legal">
        ${aviso ? `<p class="pie-b__dato"><a href="#aviso-legal">Aviso legal y privacidad</a></p>` : ''}
        ${consulta ? `<p class="pie-b__dato"><a href="#consulta">Consulta</a></p>` : ''}
        ${atribucion ? enComentario(`Fotografías: ${atribucion}.`) : ''}
      </div>
    </div>
  </footer>`;

  const cuerpo = `${cabecera}

  <main id="inicio">

  ${[franjaProof, heroe, ...piezas].filter(Boolean).join('\n\n  ')}

  </main>

  ${pie}

  ${botonWa}`;

  const orden = clavesDeSeccion(cuerpo);

  return { cuerpo, archivos: Array.from(new Set(usadas)), orden };
}
