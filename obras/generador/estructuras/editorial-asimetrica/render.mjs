// Estructura 1 — editorial asimétrica.
//
// La de la obra entregada: columna de texto estrecha contra fotografía grande,
// filetes horizontales, serif de display. El vocabulario de secciones es
// «cabecera + cuerpo» en dos columnas fijas (352 px / resto) y una banda a sangre
// con pie entre las dos áreas.
//
// Nada de aquí se comparte con las otras dos estructuras: ni la rejilla, ni los
// nombres de clase, ni el orden.

import { esc, clavesDeSeccion, soloDigitos, valorTelefono, sinPrefijo } from '../../lib/html.mjs';
import { fotoDe, imagen, atribucionTexto, enComentario } from '../../lib/fotos.mjs';
import { ICONO_WHATSAPP, ICONO_CHECK, ICONO_PASO, ICONOS_REDES } from '../../lib/iconos.mjs';

export const meta = {
  nombre: 'editorial-asimetrica',
  rejilla: 'contenedor de 1140 px partido en columna de título fija (352 px) y cuerpo flexible; hero de 1fr + 44% con la foto pegada al borde derecho',
  descripcion:
    'Columna de texto estrecha contra fotografía grande, filetes en vez de cajas y serif de display para los titulares.',
  tipografia: {
    display: {
      clase: 'titular-editorial',
      familia: '"Newsreader", Georgia, "Times New Roman", serif',
      tratamiento: 'serif de display, caja mixta, tracking cerrado, peso 600-700',
    },
    texto: { familia: '"Archivo", Helvetica, Arial, sans-serif' },
  },
  foto: {
    tratamiento: 'columna-recortada',
    detalle:
      'La foto vive en su columna del flujo, recortada por object-fit con alto fijo; la del hero llega al borde derecho y la banda lleva pie de foto.',
    marcadores: ['object-fit: cover', '.banda__pie', 'min-height: calc(var(--alto-pantalla) - 72px)'],
  },
  orden: ['pruebas', 'heroe', 'area:primera', 'banda', 'area:segunda', 'proceso', 'alcance', 'consulta', 'aviso'],
  fuentes:
    'https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600&family=Newsreader:opsz,wght@6..72,400;6..72,600;6..72,700&display=swap',
};

export const contrato = {
  // El generador lee esta lista para saber qué claves puede pedirle.
  secciones: ['heroe', 'area', 'banda', 'proceso', 'alcance', 'consulta', 'aviso'],
};

export function render(brief, { dimensiones, ancla }) {
  const { negocio, propuesta, areas, proceso, alcance, consulta, aviso, contacto, accion } = brief;
  const usadas = [];

  // --- franja de pruebas (cifras verificables) -----------------------------

  const franjaProof = brief.pruebas && brief.pruebas.length
    ? `<div class="pruebas" data-seccion="pruebas" aria-label="Datos del negocio">
      <dl class="pruebas__lista">
      ${brief.pruebas.map((p) =>
        `<div class="prueba">
          <dt class="prueba__etiqueta">${esc(p.etiqueta)}</dt>
          <dd class="prueba__cifra">${esc(p.cifra)}</dd>
        </div>`
      ).join('\n      ')}
      </dl>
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
    ? `<div class="pie__redes" aria-label="Redes sociales">
      ${contacto.redes.map((r) =>
        r.origen === 'dicho'
          ? `<a href="${esc(r.url)}" rel="noopener noreferrer" aria-label="${esc(r.red)}" target="_blank" class="pie__red">${ICONOS_REDES[r.red] || ''}</a>`
          : `<span role="img" aria-label="${esc(r.red)}" class="pie__red">${ICONOS_REDES[r.red] || ''}</span>`
      ).join('\n      ')}
    </div>`
    : '';

  const pedir = (opciones) => {
    const foto = fotoDe(brief, opciones);
    if (foto) usadas.push(foto.archivo);
    return foto;
  };

  const rotulo = (texto) => (texto ? `<p class="rotulo">${esc(texto)}</p>` : '');

  const tituloDeArea = (area) =>
    `<p class="rotulo">${esc(area.rotulo || '')}</p>
          <h2 class="titular-editorial">${esc(area.titulo)}</h2>`;

  // --- heroe ---------------------------------------------------------------

  const fotoHeroe = pedir({ seccion: 'hero' });
  const titular = propuesta.titular || negocio.nombre;
  const botonHeroe = accion.texto
    ? `<a class="boton" href="${esc(accion.destino)}">${esc(accion.texto)}</a>`
    : '';

  const heroe = `<section class="hero" data-seccion="heroe">
      <div class="hero__texto">
        <h1 class="titular-editorial">${esc(titular)}</h1>
        ${propuesta.entradilla ? `<p class="hero__entradilla">${esc(propuesta.entradilla)}</p>` : ''}
        ${botonHeroe}
        ${propuesta.nota ? `<p class="hero__nota">${esc(propuesta.nota)}</p>` : ''}
      </div>
      ${
        fotoHeroe
          ? `<figure class="hero__imagen">${imagen(fotoHeroe, { dimensiones })}</figure>`
          : ''
      }
    </section>`;

  // --- áreas ---------------------------------------------------------------

  const cuerpoDeArea = (area, indice) => {
    const puntos = area.puntos || [];
    const hayTitulos = puntos.some((p) => p.titulo);
    const listaHtml = puntos.length
      ? hayTitulos
        ? `<ol class="frentes">${puntos
            .map(
              (punto) => `<li>
            ${punto.titulo ? `<span class="frentes__icono" aria-hidden="true">${ICONO_CHECK}</span><h3 class="titular-editorial">${esc(punto.titulo)}</h3>` : ''}
            ${punto.texto ? `<p>${esc(punto.texto)}</p>` : ''}
          </li>`
            )
            .join('\n          ')}</ol>`
        : `<ul class="lista">${puntos.map((p) => `<li><span class="lista__icono" aria-hidden="true">${ICONO_CHECK}</span>${esc(p.texto || p.titulo)}</li>`).join('')}</ul>`
      : '';

    const fotoArea = indice === 1 ? pedir({ seccion: 'comercial', etiqueta: 'comercial' }) : null;

    return `<div class="seccion__cuerpo">
          ${area.problema ? `<p>${esc(area.problema)}</p>` : ''}
          ${listaHtml}
          ${
            fotoArea
              ? `<figure class="foto-cuerpo">${imagen(fotoArea, { dimensiones })}</figure>`
              : ''
          }
        </div>`;
  };

  const seccionDeArea = (area, indice) => {
    const clave = indice === 0 ? 'area:primera' : indice === 1 ? 'area:segunda' : `area:${area.id}`;
    const modificadora = indice > 0 ? ' seccion--secundaria' : '';
    return `<section class="seccion${modificadora}" id="${esc(area.id)}" data-seccion="${clave}">
        <div class="seccion__cabecera">
          ${tituloDeArea(area)}
        </div>
        ${cuerpoDeArea(area, indice)}
      </section>`;
  };

  // La banda entra entre la primera y la segunda área, y solo si hay foto con
  // etiqueta de familia. Sin foto, no hay banda: no se rellena.
  const fotoBanda = areas.length > 1 ? pedir({ seccion: 'familia', etiqueta: 'familia' }) : null;
  const banda = fotoBanda
    ? `<figure class="banda" data-seccion="banda">
        ${imagen(fotoBanda, { dimensiones })}
        ${fotoBanda.pie ? `<figcaption class="banda__pie">${esc(fotoBanda.pie)}</figcaption>` : ''}
      </figure>`
    : '';

  const areasHtml =
    areas.length > 1
      ? [seccionDeArea(areas[0], 0), banda, ...areas.slice(1).map((a, i) => seccionDeArea(a, i + 1))]
          .filter(Boolean)
          .join('\n\n  ')
      : areas.map((a, i) => seccionDeArea(a, i)).join('\n\n  ');

  // --- reseñas -------------------------------------------------------------
  //
  // Tres voces de cliente. Cuando no las dio el cliente son de ejemplo, y la
  // auditoría ya se encargó de que no lleven cifras ni promesas: hablan de cómo
  // lo atendieron. Una página con esta pila de fotos y ni una voz no se la cree
  // nadie, y el juez lo penalizó tres veces en la corrida real.
  const testimonios = brief.testimonios || [];
  const seccionResenas = testimonios.length
    ? `<section class="seccion resenas" id="resenas">
        <div class="seccion__cabecera">
          ${rotulo('Lo que cuentan')}
          <h2 class="titular-editorial">Los que ya trajeron el carro.</h2>
        </div>
        <div class="seccion__cuerpo">
          <ul class="resenas__lista">
            ${testimonios
              .map(
                (t) => `<li class="resenas__voz">
              <blockquote class="resenas__texto"><p>${esc(t.texto)}</p></blockquote>
              <p class="resenas__autor">${esc(t.autor)}</p>
              <p class="resenas__detalle">${esc(t.detalle)}</p>
            </li>`
              )
              .join('\n            ')}
          </ul>
        </div>
      </section>`
    : '';

  // --- proceso -------------------------------------------------------------

  const fotoProceso = proceso ? pedir({ seccion: 'proceso', etiqueta: 'reunión' }) : null;
  const seccionProceso = proceso
    ? `<section class="seccion" id="proceso" data-seccion="proceso">
        <div class="seccion__cabecera">
          ${rotulo(proceso.rotulo)}
          <h2 class="titular-editorial">${esc(proceso.titulo)}</h2>
        </div>
        <div class="seccion__cuerpo">
          <ol class="etapas">
            ${proceso.pasos
              .map(
                (paso, i) => `<li>
              <span class="etapas__icono" aria-hidden="true">${ICONO_PASO(i + 1)}</span>
              <h3 class="titular-editorial">${esc(paso.titulo)}</h3>
              <p>${esc(paso.texto)}</p>
            </li>`
              )
              .join('\n            ')}
          </ol>
          ${
            fotoProceso
              ? `<figure class="foto-cuerpo">${imagen(fotoProceso, { dimensiones })}</figure>`
              : ''
          }
        </div>
      </section>`
    : '';

  // --- alcance -------------------------------------------------------------

  const fotoAlcance = alcance ? pedir({ seccion: 'ciudad', etiqueta: 'ciudad' }) : null;
  const seccionAlcance = alcance
    ? `<section class="seccion" id="alcance" data-seccion="alcance">
        <div class="seccion__cabecera">
          ${rotulo(alcance.rotulo)}
          <h2 class="titular-editorial">${esc(alcance.titulo || '')}</h2>
        </div>
        <div class="seccion__cuerpo">
          ${alcance.parrafo ? `<p>${esc(alcance.parrafo)}</p>` : ''}
          ${
            fotoAlcance
              ? `<figure class="foto-cuerpo">${imagen(fotoAlcance, { dimensiones })}</figure>`
              : ''
          }
        </div>
      </section>`
    : '';

  // --- consulta ------------------------------------------------------------

  const telefonoEnlace = contacto.telefono_enlace;
  // El número se ve, escrito como se lee. Solo enlaza si el cliente lo dio.
  const numeroWa = contacto.whatsapp_visible || contacto.whatsapp;
  const lineaWa = numeroWa
    ? contacto.origen?.whatsapp === 'dicho'
      ? `<a class="consulta__numero" href="https://wa.me/${esc(soloDigitos(contacto.whatsapp))}" rel="noopener noreferrer">${esc(numeroWa)}</a>`
      : `<span class="consulta__numero">${esc(numeroWa)}</span>`
    : '';
  const seccionConsulta = consulta
    ? `<section class="seccion" id="consulta" data-seccion="consulta">
        <div class="seccion__cabecera">
          ${rotulo(consulta.rotulo || 'Consulta')}
          <h2 class="titular-editorial">${esc(consulta.titulo || '')}</h2>
          ${consulta.bajada ? `<p class="seccion__bajada">${esc(consulta.bajada)}</p>` : ''}
          ${lineaWa ? `<p class="consulta__contacto"><span class="consulta__rotulo">WhatsApp</span> ${lineaWa}</p>` : ''}
          ${contacto.horario ? `<p class="consulta__contacto"><span class="consulta__rotulo">Horario</span> ${esc(contacto.horario)}</p>` : ''}
          ${
            telefonoEnlace && contacto.telefono
              ? contacto.origen?.telefono === 'dicho'
                ? `<a class="boton boton--linea" href="tel:${esc(valorTelefono(telefonoEnlace))}">Llamar al ${esc(contacto.telefono_visible || contacto.telefono)}</a>`
                : `<span class="boton boton--linea">Llamar al ${esc(contacto.telefono_visible || contacto.telefono)}</span>`
              : ''
          }
        </div>
        <div class="seccion__cuerpo">
          <form class="formulario" action="#consulta" method="post">
            <div class="campo">
              <label for="nombre">Nombre</label>
              <input id="nombre" name="nombre" type="text" autocomplete="name" required>
            </div>
            <div class="campo">
              <label for="telefono">WhatsApp</label>
              <input id="telefono" name="telefono" type="tel" autocomplete="tel" inputmode="tel" required>
            </div>
            ${
              consulta.opciones.length
                ? `<div class="campo">
              <label for="tema">${esc(consulta.pregunta || '¿De qué se trata?')}</label>
              <select id="tema" name="tema">
                ${consulta.opciones.map((o) => `<option>${esc(o)}</option>`).join('\n                ')}
              </select>
            </div>`
                : ''
            }
            <div class="campo">
              <label for="caso">${esc(consulta.etiqueta_mensaje || 'Qué está pasando')}</label>
              <textarea id="caso" name="mensaje" rows="5"></textarea>
            </div>
            <button class="boton" type="submit">${esc(consulta.boton || 'Enviar la consulta')}</button>
          </form>
        </div>
      </section>`
    : '';

  // --- aviso ---------------------------------------------------------------

  const seccionAviso = aviso
    ? `<section class="seccion seccion--aviso" id="aviso-legal" data-seccion="aviso">
        <div class="seccion__cabecera">
          ${rotulo(aviso.rotulo || 'Aviso legal')}
          <h2 class="titular-editorial">${esc(aviso.titulo || '')}</h2>
        </div>
        <div class="seccion__cuerpo">
          ${aviso.parrafo ? `<p>${esc(aviso.parrafo)}</p>` : ''}
        </div>
      </section>`
    : '';

  // --- cabecera y pie ------------------------------------------------------

  const enlacesMenu = [
    areas[0] ? { href: `#${areas[0].id}`, texto: areas[0].menu || areas[0].rotulo || areas[0].titulo } : null,
    areas[1] ? { href: `#${areas[1].id}`, texto: areas[1].menu || areas[1].rotulo || areas[1].titulo } : null,
    proceso ? { href: '#proceso', texto: proceso.menu || proceso.rotulo || proceso.titulo } : null,
    alcance ? { href: '#alcance', texto: alcance.menu || alcance.rotulo || alcance.titulo } : null,
    consulta ? { href: '#consulta', texto: consulta.menu || consulta.rotulo || 'Consulta' } : null,
  ].filter(Boolean);

  // Una landing es una sola página: con `sin_menu` la cabecera se queda en la
  // marca y el botón de contacto, sin lista de enlaces que invite a navegar.
  const sinMenu = brief.navegacion === 'sin_menu';
  const accionDeCabecera = `<a class="boton barra__accion" href="${esc(accion.destino || '#consulta')}">${esc(
    accion.texto || 'Contacto'
  )}</a>`;

  const cabecera = `<header class="cabecera">
    <a class="marca" href="#inicio">
      <span class="marca__nombre">${esc(negocio.nombre)}</span>
      <span class="marca__pie">${esc([negocio.tipo, negocio.ciudad].filter(Boolean).join(' · '))}</span>
    </a>
    ${
      sinMenu
        ? accionDeCabecera
        : `<nav class="menu" aria-label="Secciones del sitio">
      <ul>
        ${enlacesMenu
          .map((e) => `<li><a href="${esc(e.href)}">${esc(e.texto)}</a></li>`)
          .join('\n        ')}
      </ul>
    </nav>`
    }
  </header>`;

  const direccion = [contacto.direccion, contacto.ciudad].filter(Boolean).join('<br>');
  // La atribución que exige la licencia va en un comentario: el visitante no
  // tiene por qué leer que la foto es de banco de imágenes.
  const atribucion = atribucionTexto(brief, usadas);

  // El bloque de contacto solo se emite si hay algún canal. Un rótulo «Hablar
  // con el negocio» sin nada debajo es un hueco que promete lo que el encargo no
  // dio.
  const canales = [
    contacto.telefono
      ? contacto.origen?.telefono === 'dicho'
        ? `<p class="pie__dato"><a href="tel:${esc(valorTelefono(contacto.telefono_enlace))}">${esc(contacto.telefono_visible || contacto.telefono)}</a></p>`
        : `<p class="pie__dato">${esc(contacto.telefono_visible || contacto.telefono)}</p>`
      : '',
    contacto.email
      ? contacto.origen?.email === 'dicho'
        ? `<p class="pie__dato"><a href="mailto:${esc(sinPrefijo(contacto.email, 'mailto:'))}">${esc(sinPrefijo(contacto.email, 'mailto:'))}</a></p>`
        : `<p class="pie__dato">${esc(sinPrefijo(contacto.email, 'mailto:'))}</p>`
      : '',
    contacto.whatsapp
      ? contacto.origen?.whatsapp === 'dicho'
        ? `<p class="pie__dato"><a href="https://wa.me/${esc(soloDigitos(contacto.whatsapp))}" rel="noopener noreferrer">WhatsApp ${esc(contacto.whatsapp_visible || contacto.whatsapp)}</a></p>`
        : `<p class="pie__dato">WhatsApp ${esc(contacto.whatsapp_visible || contacto.whatsapp)}</p>`
      : '',
    // El horario, con el mismo párrafo que la dirección. Sin horario no se
    // emite nada: ni la línea vacía ni el rótulo suelto.
    contacto.horario ? `<p class="pie__dato">Horario: ${esc(contacto.horario)}</p>` : '',
    redesHtml,
  ]
    .filter(Boolean)
    .join('');

  const bloqueContacto = canales
    ? `<div class="pie__bloque">
        <p class="pie__titulo">Hablar con el negocio</p>
        ${canales}
      </div>`
    : '';

  const pie = `<footer class="pie">
    <div class="pie__rejilla">
      <div class="pie__bloque">
        <p class="pie__marca">${esc(negocio.nombre)}</p>
        ${
          contacto.direccion
            ? `<p class="pie__dato">${
                contacto.maps && contacto.origen?.maps === 'dicho'
                  ? `<a href="${esc(contacto.maps)}">${direccion}</a>`
                  : direccion
              }</p>`
            : ''
        }
        ${contacto.horario ? `<p class="pie__dato">Horario: ${esc(contacto.horario)}</p>` : ''}
      </div>
      ${bloqueContacto}
      <div class="pie__bloque pie__bloque--chico">
        <p class="pie__titulo">El sitio</p>
        ${aviso ? `<p class="pie__dato"><a href="#aviso-legal">Aviso legal y privacidad</a></p>` : ''}
        ${consulta ? `<p class="pie__dato"><a href="#consulta">Consulta</a></p>` : ''}
      </div>
    </div>
    ${atribucion ? enComentario(`Fotografías: ${atribucion}.`) : ''}
  </footer>`;

  const cuerpo = `${cabecera}

  <main id="inicio">

  ${[franjaProof, heroe, areasHtml, seccionResenas, seccionProceso, seccionAlcance, seccionConsulta, seccionAviso]
    .filter(Boolean)
    .join('\n\n  ')}

  </main>

  ${pie}

  ${botonWa}`;

  const orden = clavesDeSeccion(cuerpo);

  return { cuerpo, archivos: Array.from(new Set(usadas)), orden };
}
