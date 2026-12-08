// Estructura 3 — bloques duros.
//
// Rejilla visible: reglas de 2 px que separan celdas de verdad, no filetes de
// adorno. Tipografía grande de señalización (Oswald condensada, caja alta), sin
// serif. Bloques de color planos, cero redondeo y un amarillo de obra que se usa
// como relleno de celda. La foto no ambienta: entra como bloque rectangular con
// borde, recortada por aspect-ratio.
//
// El vocabulario es «sección con celda de etiqueta» y «fila de tabla», no «banda».

import { esc, dosDigitos, clavesDeSeccion, soloDigitos, valorTelefono, sinPrefijo } from '../../lib/html.mjs';
import { fotoDe, imagen, atribucionTexto, enComentario } from '../../lib/fotos.mjs';
import { ICONO_WHATSAPP, ICONO_CHECK, ICONO_PASO, ICONOS_REDES } from '../../lib/iconos.mjs';

export const meta = {
  nombre: 'bloques-duros',
  rejilla:
    'rejilla visible de 1200 px con reglas de 2 px: celda de etiqueta de 220 px separada por borde derecho del cuerpo flexible; las listas son filas de tabla con número en su propia celda',
  descripcion:
    'Rejilla visible con reglas gruesas, tipografía condensada en caja alta, bloques de color planos y cero redondeo. La foto es un bloque rectangular con borde, no un ambiente.',
  tipografia: {
    display: {
      clase: 'titular-bloque',
      familia: '"Oswald", "Arial Narrow", Impact, sans-serif',
      tratamiento: 'condensada de señalización en caja alta, peso 700, tracking abierto y ancho comprimido',
    },
    texto: { familia: '"IBM Plex Sans", Helvetica, Arial, sans-serif' },
  },
  foto: {
    tratamiento: 'bloque-bordeado',
    detalle:
      'La foto es una celda más de la rejilla: bloque rectangular con borde de 2 px recortado por aspect-ratio 16/9, más una franja de 21/9 a sangre antes del aviso. Sin pie en ningún caso.',
    marcadores: ['aspect-ratio: 16 / 9', 'aspect-ratio: 21 / 9', '.franja-foto-c'],
  },
  orden: ['pruebas', 'heroe', 'indice', 'area:primera', 'area:segunda', 'proceso', 'consulta', 'alcance', 'foto:ciudad', 'aviso'],
  fuentes:
    'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600&family=Oswald:wght@500;700&display=swap',
};

export function render(brief, { dimensiones }) {
  const { negocio, propuesta, areas, proceso, alcance, consulta, aviso, contacto, accion } = brief;
  const usadas = [];

  // --- franja de pruebas ---------------------------------------------------

  const franjaProof = brief.pruebas && brief.pruebas.length
    ? `<div class="pruebas-c" data-seccion="pruebas" aria-label="Datos del negocio">
      <table class="pruebas-c__tabla">
        <tbody>
        ${brief.pruebas.map((p) =>
          `<tr class="prueba-c">
            <td class="prueba-c__cifra">${esc(p.cifra)}</td>
            <td class="prueba-c__etiqueta">${esc(p.etiqueta)}</td>
          </tr>`
        ).join('\n        ')}
        </tbody>
      </table>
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
    ? `<div class="pie-c__redes" aria-label="Redes sociales">
      ${contacto.redes.map((r) =>
        r.origen === 'dicho'
          ? `<a href="${esc(r.url)}" rel="noopener noreferrer" aria-label="${esc(r.red)}" target="_blank" class="pie-c__red">${ICONOS_REDES[r.red] || ''}</a>`
          : `<span role="img" aria-label="${esc(r.red)}" class="pie-c__red">${ICONOS_REDES[r.red] || ''}</span>`
      ).join('\n      ')}
    </div>`
    : '';

  const pedir = (opciones) => {
    const foto = fotoDe(brief, opciones);
    if (foto) usadas.push(foto.archivo);
    return foto;
  };

  const etiqueta = (texto, numero) =>
    `<div class="celda-etiqueta-c">${
      numero ? `<span class="celda-etiqueta-c__num">${esc(numero)}</span>` : ''
    }<span class="celda-etiqueta-c__texto">${esc(texto || '')}</span></div>`;

  // --- heroe ---------------------------------------------------------------

  const fotoHeroe = pedir({ seccion: 'hero' });
  const titular = propuesta.titular || negocio.nombre;
  const boton = accion.texto
    ? `<a class="boton-c" href="${esc(accion.destino)}">${esc(accion.texto)}</a>`
    : '';

  const heroe = `<section class="hero-c" data-seccion="heroe">
    <div class="hero-c__texto">
      <p class="rotulo-c">${esc([negocio.tipo, negocio.ciudad].filter(Boolean).join(' · '))}</p>
      <h1 class="titular-bloque">${esc(titular)}</h1>
      ${propuesta.entradilla ? `<p class="hero-c__entradilla">${esc(propuesta.entradilla)}</p>` : ''}
      ${boton}
      ${propuesta.nota ? `<p class="hero-c__nota">${esc(propuesta.nota)}</p>` : ''}
    </div>
    ${
      fotoHeroe
        ? `<figure class="hero-c__foto">${imagen(fotoHeroe, { dimensiones })}</figure>`
        : ''
    }
  </section>`;

  // --- índice --------------------------------------------------------------

  const filasIndice = [
    ...areas.map((area, i) => ({ href: `#${area.id}`, texto: area.titulo, numero: dosDigitos(i + 1) })),
    proceso ? { href: '#proceso', texto: proceso.titulo, numero: dosDigitos(areas.length + 2) } : null,
    consulta ? { href: '#consulta', texto: consulta.titulo || 'Consulta', numero: dosDigitos(areas.length + 3) } : null,
    alcance ? { href: '#alcance', texto: alcance.titulo || 'Alcance', numero: dosDigitos(areas.length + 4) } : null,
  ].filter(Boolean);

  // Un índice de una sola línea no es un índice: si el brief no da secciones
  // suficientes, no se imprime.
  const indice =
    filasIndice.length < 2
      ? ''
      : `<section class="seccion-c" id="indice" data-seccion="indice">
    ${etiqueta('En esta página', '00')}
    <div class="seccion-c__cuerpo">
      <h2 class="titular-bloque titular-bloque--2">Lo que hay, en orden.</h2>
      <ol class="indice-c">
        ${filasIndice
          .map(
            (fila) => `<li>
          <a href="${esc(fila.href)}">
            <span class="indice-c__num">${esc(fila.numero)}</span>
            <span class="indice-c__texto">${esc(fila.texto)}</span>
          </a>
        </li>`
          )
          .join('\n        ')}
      </ol>
    </div>
  </section>`;

  // --- áreas ---------------------------------------------------------------

  const seccionDeArea = (area, indiceArea) => {
    const clave = indiceArea === 0 ? 'area:primera' : indiceArea === 1 ? 'area:segunda' : `area:${area.id}`;
    const puntos = area.puntos || [];
    const hayTitulos = puntos.some((p) => p.titulo);

    const puntosHtml = !puntos.length
      ? ''
      : hayTitulos
        ? `<ol class="filas-c">${puntos
            .map(
              (punto, i) => `<li>
            <span class="filas-c__num">${dosDigitos(i + 1)}</span>
            <div class="filas-c__texto">
              ${punto.titulo ? `<span class="filas-c__icono" aria-hidden="true">${ICONO_CHECK}</span><h3 class="filas-c__titulo">${esc(punto.titulo)}</h3>` : ''}
              ${punto.texto ? `<p>${esc(punto.texto)}</p>` : ''}
            </div>
          </li>`
            )
            .join('\n          ')}</ol>`
        : `<ul class="filas-c filas-c--simple">${puntos
            .map(
              (punto, i) => `<li>
            <span class="filas-c__num">${dosDigitos(i + 1)}</span>
            <div class="filas-c__texto"><p>${esc(punto.texto || punto.titulo)}</p></div>
          </li>`
            )
            .join('\n          ')}</ul>`;

    // La foto del área comercial entra como bloque con borde dentro del cuerpo.
    const fotoArea =
      indiceArea === 1 ? pedir({ seccion: 'comercial', etiqueta: 'comercial' }) : null;

    return `<section class="seccion-c" id="${esc(area.id)}" data-seccion="${clave}">
    ${etiqueta(area.rotulo || area.titulo, dosDigitos(indiceArea + 1))}
    <div class="seccion-c__cuerpo">
      <h2 class="titular-bloque titular-bloque--2">${esc(area.titulo)}</h2>
      ${area.problema ? `<p class="entrada-c">${esc(area.problema)}</p>` : ''}
      ${puntosHtml}
      ${
        fotoArea
          ? `<figure class="bloque-foto-c bloque-foto-c--ancha">${imagen(fotoArea, { dimensiones })}</figure>`
          : ''
      }
    </div>
  </section>`;
  };

  const areasHtml = areas.map((area, i) => seccionDeArea(area, i)).join('\n\n  ');

  // --- reseñas -------------------------------------------------------------
  //
  // Tres voces de cliente en su propia sección de la rejilla: la prueba social
  // que faltaba. Sin testimonios del cliente son de ejemplo, y hablan de cómo
  // los atendieron, no de resultados medibles.
  const testimonios = brief.testimonios || [];
  const seccionResenas = testimonios.length
    ? `<section class="seccion-c resenas" id="resenas">
    ${etiqueta('Lo que cuentan', dosDigitos(areas.length + 1))}
    <div class="seccion-c__cuerpo">
      <h2 class="titular-bloque titular-bloque--2">Los que ya vinieron.</h2>
      <ul class="resenas__lista">
        ${testimonios
          .map(
            (t) => `<li class="resenas__voz">
          <blockquote class="resenas__texto"><p>${esc(t.texto)}</p></blockquote>
          <p class="resenas__autor">${esc(t.autor)}</p>
          <p class="resenas__detalle">${esc(t.detalle)}</p>
        </li>`
          )
          .join('\n        ')}
      </ul>
    </div>
  </section>`
    : '';

  // --- proceso -------------------------------------------------------------

  const fotoProceso = proceso ? pedir({ seccion: 'proceso', etiqueta: 'reunión' }) : null;
  const seccionProceso = proceso
    ? `<section class="seccion-c" id="proceso" data-seccion="proceso">
    ${etiqueta(proceso.rotulo || 'Cómo trabajamos', dosDigitos(areas.length + 2))}
    <div class="seccion-c__cuerpo">
      <h2 class="titular-bloque titular-bloque--2">${esc(proceso.titulo)}</h2>
      <ol class="filas-c">
        ${proceso.pasos
          .map(
            (paso, i) => `<li>
          <span class="filas-c__num">${dosDigitos(i + 1)}</span>
          <div class="filas-c__texto">
            <span class="filas-c__icono" aria-hidden="true">${ICONO_PASO(i + 1)}</span>
            <h3 class="filas-c__titulo">${esc(paso.titulo)}</h3>
            <p>${esc(paso.texto)}</p>
          </div>
        </li>`
          )
          .join('\n        ')}
      </ol>
      ${
        fotoProceso
          ? `<figure class="bloque-foto-c">${imagen(fotoProceso, { dimensiones })}</figure>`
          : ''
      }
    </div>
  </section>`
    : '';

  // --- consulta ------------------------------------------------------------

  const numeroWaC = contacto.whatsapp_visible || contacto.whatsapp;
  const lineaWaC = numeroWaC
    ? contacto.origen?.whatsapp === 'dicho'
      ? `<p class="consulta-c__tel"><a href="https://wa.me/${esc(soloDigitos(contacto.whatsapp))}" rel="noopener noreferrer">WhatsApp ${esc(numeroWaC)}</a></p>`
      : `<p class="consulta-c__tel">WhatsApp ${esc(numeroWaC)}</p>`
    : '';

  const seccionConsulta = consulta
    ? `<section class="seccion-c seccion-c--consulta" id="consulta" data-seccion="consulta">
    ${etiqueta(consulta.rotulo || 'Consulta', dosDigitos(areas.length + 3))}
    <div class="seccion-c__cuerpo seccion-c__cuerpo--partido">
      <div class="consulta-c__texto">
        <h2 class="titular-bloque titular-bloque--2">${esc(consulta.titulo || '')}</h2>
        ${consulta.bajada ? `<p class="entrada-c">${esc(consulta.bajada)}</p>` : ''}
        ${lineaWaC}
        ${
          contacto.telefono && contacto.telefono_enlace
            ? contacto.origen?.telefono === 'dicho'
              ? `<p class="consulta-c__tel"><a href="tel:${esc(valorTelefono(contacto.telefono_enlace))}">${esc(contacto.telefono_visible || contacto.telefono)}</a></p>`
              : `<p class="consulta-c__tel">${esc(contacto.telefono_visible || contacto.telefono)}</p>`
            : ''
        }
        ${contacto.horario ? `<p class="entrada-c">Horario: ${esc(contacto.horario)}</p>` : ''}
      </div>
      <form class="form-c" action="#consulta" method="post">
        <div class="campo-c">
          <label for="c-nombre">Nombre</label>
          <input id="c-nombre" name="nombre" type="text" autocomplete="name" required>
        </div>
        <div class="campo-c">
          <label for="c-telefono">WhatsApp</label>
          <input id="c-telefono" name="telefono" type="tel" autocomplete="tel" inputmode="tel" required>
        </div>
        ${
          consulta.opciones.length
            ? `<div class="campo-c">
          <label for="c-tema">${esc(consulta.pregunta || '¿De qué se trata?')}</label>
          <select id="c-tema" name="tema">
            ${consulta.opciones.map((o) => `<option>${esc(o)}</option>`).join('\n            ')}
          </select>
        </div>`
            : ''
        }
        <div class="campo-c">
          <label for="c-caso">${esc(consulta.etiqueta_mensaje || 'Qué está pasando')}</label>
          <textarea id="c-caso" name="mensaje" rows="4"></textarea>
        </div>
        <button class="boton-c" type="submit">${esc(consulta.boton || 'Enviar la consulta')}</button>
      </form>
    </div>
  </section>`
    : '';

  // --- alcance -------------------------------------------------------------

  const fotoCiudad = alcance ? pedir({ seccion: 'ciudad', etiqueta: 'ciudad' }) : null;
  const seccionAlcance = alcance
    ? `<section class="seccion-c" id="alcance" data-seccion="alcance">
    ${etiqueta(alcance.rotulo || 'Dónde atendemos', dosDigitos(areas.length + 4))}
    <div class="seccion-c__cuerpo">
      <h2 class="titular-bloque titular-bloque--2">${esc(alcance.titulo || '')}</h2>
      ${alcance.parrafo ? `<p class="entrada-c">${esc(alcance.parrafo)}</p>` : ''}
    </div>
  </section>`
    : '';

  // La foto de la ciudad no se queda dentro de la celda: sale a sangre, de borde
  // a borde, como una franja más de la rejilla.
  const franjaCiudad = fotoCiudad
    ? `<figure class="franja-foto-c" data-seccion="foto:ciudad">
    ${imagen(fotoCiudad, { dimensiones })}
  </figure>`
    : '';

  // --- aviso ---------------------------------------------------------------

  const seccionAviso = aviso
    ? `<section class="seccion-c seccion-c--aviso" id="aviso-legal" data-seccion="aviso">
    ${etiqueta(aviso.rotulo || 'Aviso legal', '')}
    <div class="seccion-c__cuerpo">
      <h2 class="titular-bloque titular-bloque--3">${esc(aviso.titulo || '')}</h2>
      ${aviso.parrafo ? `<p class="entrada-c">${esc(aviso.parrafo)}</p>` : ''}
    </div>
  </section>`
    : '';

  // --- cabecera y pie ------------------------------------------------------

  const enlaces = [
    areas[0] ? { href: `#${areas[0].id}`, texto: areas[0].menu || areas[0].rotulo || areas[0].titulo } : null,
    areas[1] ? { href: `#${areas[1].id}`, texto: areas[1].menu || areas[1].rotulo || areas[1].titulo } : null,
    proceso ? { href: '#proceso', texto: proceso.menu || 'Cómo trabajamos' } : null,
    consulta ? { href: '#consulta', texto: consulta.menu || 'Consulta' } : null,
  ].filter(Boolean);

  // Una sola página no lleva menú: con `sin_menu` solo quedan la marca y el
  // botón de contacto.
  const sinMenu = brief.navegacion === 'sin_menu';
  const accionDeCabecera = `<a class="boton-c barra__accion" href="${esc(accion.destino || '#consulta')}">${esc(
    accion.texto || 'Contacto'
  )}</a>`;

  const cabecera = `<header class="barra-c">
    <a class="marca-c" href="#inicio">${esc(negocio.nombre)}</a>
    ${
      sinMenu
        ? accionDeCabecera
        : `<nav class="menu-c" aria-label="Secciones del sitio">
      <ul>
        ${enlaces.map((e) => `<li><a href="${esc(e.href)}">${esc(e.texto)}</a></li>`).join('\n        ')}
      </ul>
    </nav>`
    }
  </header>`;

  // La atribución que exige la licencia va en un comentario: el visitante no
  // tiene por qué leer que la foto es de banco de imágenes.
  const atribucion = atribucionTexto(brief, usadas);

  // Cada dato del pie se imprime solo si el brief lo trae: nada de <p> vacíos.
  const dato = (contenido) =>
    contenido ? `<p class="pie-c__dato">${contenido}</p>` : '';

  const sitio = [contacto.ciudad, negocio.pais].filter(Boolean).join(', ');

  const pie = `<footer class="pie-c">
    <div class="pie-c__fila">
      <p class="pie-c__marca">${esc(negocio.nombre)}</p>
      ${dato(
        contacto.direccion
          ? contacto.maps && contacto.origen?.maps === 'dicho'
            ? `<a href="${esc(contacto.maps)}">${esc(contacto.direccion)}</a>`
            : esc(contacto.direccion)
          : ''
      )}
      ${dato(contacto.horario ? `Horario: ${esc(contacto.horario)}` : '')}
      ${dato(sitio ? esc(sitio) : '')}
      ${dato(
        contacto.telefono
          ? contacto.origen?.telefono === 'dicho'
            ? `<a href="tel:${esc(valorTelefono(contacto.telefono_enlace))}">${esc(contacto.telefono_visible || contacto.telefono)}</a>`
            : esc(contacto.telefono_visible || contacto.telefono)
          : ''
      )}
      ${dato(
        contacto.email
          ? contacto.origen?.email === 'dicho'
            ? `<a href="mailto:${esc(sinPrefijo(contacto.email, 'mailto:'))}">${esc(sinPrefijo(contacto.email, 'mailto:'))}</a>`
            : esc(sinPrefijo(contacto.email, 'mailto:'))
          : ''
      )}
      ${dato(
        contacto.whatsapp
          ? contacto.origen?.whatsapp === 'dicho'
            ? `<a href="https://wa.me/${esc(soloDigitos(contacto.whatsapp))}" rel="noopener noreferrer">WhatsApp ${esc(contacto.whatsapp_visible || contacto.whatsapp)}</a>`
            : `WhatsApp ${esc(contacto.whatsapp_visible || contacto.whatsapp)}`
          : ''
      )}
      ${redesHtml}
    </div>
    <div class="pie-c__fila pie-c__fila--legal">
      ${aviso ? `<p class="pie-c__dato"><a href="#aviso-legal">Aviso legal y privacidad</a></p>` : ''}
      ${consulta ? `<p class="pie-c__dato"><a href="#consulta">Consulta</a></p>` : ''}
      ${atribucion ? enComentario(`Fotografías: ${atribucion}.`) : ''}
    </div>
  </footer>`;

  const cuerpo = `${cabecera}

  <main id="inicio">

  ${[franjaProof, heroe, indice, areasHtml, seccionResenas, seccionProceso, seccionConsulta, seccionAlcance, franjaCiudad, seccionAviso]
    .filter(Boolean)
    .join('\n\n  ')}

  </main>

  ${pie}

  ${botonWa}`;

  const orden = clavesDeSeccion(cuerpo);

  return { cuerpo, archivos: Array.from(new Set(usadas)), orden };
}
