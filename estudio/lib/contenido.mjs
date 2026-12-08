// El brief de la página: la segunda llamada al modelo.
//
// El turno de conversación produce el encargo (qué negocio, qué áreas, a quién).
// Esta llamada escribe el contenido que la página necesita, con un límite duro:
// solo puede usar lo que consta en el encargo. El validador es el del generador
// (`lib/brief.mjs`), importado, no reescrito; y antes de devolver nada se audita
// que no haya cifras, años ni testimonios inventados.

import fs from 'node:fs';
import path from 'node:path';

import { auditarContenido } from './auditoria.mjs';
import { completarContacto, extraerTelefono } from './contacto.mjs';
import { navegacionPedida } from './estructura.mjs';
import { primerJson } from './util.mjs';

export const ESQUEMA_CONTENIDO = `La página se construye con este JSON exacto (los campos que no apliques se omiten):
{
  "idioma": "es-CO",
  "negocio": { "nombre": "...", "tipo": "...", "ciudad": "...", "pais": "...", "alcance": "local|nacional|internacional" },
  "vende_a": "personas|empresas|ambas",
  "seo": { "titulo": "máximo 60 caracteres", "descripcion": "máximo 155 caracteres" },
  "accion": { "texto": "verbo concreto", "destino": "#consulta" },
  "propuesta": { "titular": "...", "entradilla": "...", "nota": "..." },
  "pruebas": [
    { "cifra": "7 años", "etiqueta": "trabajando con pymes" },
    { "cifra": "120", "etiqueta": "proyectos entregados" }
  ],
  "testimonios": [
    { "texto": "una o dos frases, en la voz de un cliente", "autor": "Nombre y una inicial: Marcela R.", "detalle": "el servicio o el barrio: Mantenimiento de flotilla, Laureles", "origen": "dicho | ejemplo" }
  ],
  "areas": [
    {
      "id": "slug",
      "rotulo": "etiqueta corta",
      "menu": "texto del menú, una o dos palabras",
      "titulo": "titular del área",
      "problema": "un párrafo de dos o tres frases",
      "puntos": [ { "titulo": "...", "texto": "..." } ]
    }
  ],
  "proceso": { "rotulo": "...", "menu": "...", "titulo": "...", "pasos": [ { "titulo": "...", "texto": "..." } ] },
  "alcance": { "rotulo": "...", "menu": "...", "titulo": "...", "parrafo": "..." },
  "consulta": { "rotulo": "...", "menu": "...", "titulo": "...", "bajada": "...", "boton": "...", "opciones": ["..."] },
  "contacto": {
    "telefono": "número como lo dio el cliente", "email": "solo la dirección, sin mailto:",
    "whatsapp": "solo dígitos con indicativo de país, sin +, espacios, guiones ni enlace",
    "direccion": "calle, número y barrio de la ciudad del negocio", "ciudad": "...",
    "maps": "URL del mapa, no la dirección",
    "origen": {
      "telefono": "dicho|inventado", "whatsapp": "dicho|inventado",
      "email": "dicho|inventado", "maps": "dicho|inventado"
    },
    "redes": [
      { "red": "instagram|facebook|linkedin|tiktok|x|youtube", "url": "https://...", "origen": "dicho|inventado" }
    ]
  },
  "aviso": { "rotulo": "...", "titulo": "...", "parrafo": "..." },
  "direccion_diseno": { "frase": "...", "por_que": "..." }
}

"testimonios" son exactamente 3, ni dos ni cuatro: cada uno con "texto", "autor", "detalle" y "origen" ("dicho" si el cliente los dictó, "ejemplo" si los escribes tú).`;

export const REGLAS_CONTENIDO = `Escribe el contenido de la página con estas reglas, en este orden:

1. Lo que consta, tal cual. Nada de cifras, años, porcentajes, número de casos, clientes, premios, nombres de socios ni horarios. Los números escritos con letra ("cuatro frentes", "quince minutos") también están prohibidos si el cliente no los dijo.
1 ter. Testimonios: escribe exactamente 3, siempre, aunque el cliente no los haya dado. Van en "testimonios", cada uno con "texto" (una o dos frases, en la voz de un cliente), "autor" (nombre de pila y una inicial: "Marcela R.") y "detalle" (el servicio o el barrio). Si el cliente no los dijo, "origen": "ejemplo"; si los dictó, "origen": "dicho". Un testimonio de ejemplo habla de la experiencia —cómo lo atendieron, qué le dijeron, si le explicaron antes de cobrar— y nunca de resultados: ni cifras, ni años, ni porcentajes, ni precios, ni "el mejor", ni "más rápido", ni nada que suene a métrica.
1 bis. Nombre del negocio: si el cliente no lo dio, escribe un nombre descriptivo de lo que hace y dónde ("Taller de bicicletas en Bogotá", "Clínica dental en Medellín") y dilo en el aviso como provisional. Jamás inventes una marca, un apellido ni un "& Asociados".
2. Las áreas son exactamente las que declaró el cliente, ni una más. Si una está inferida, se conserva pero no se amplía a otras que no dijo.
3. El texto vende criterio, no promesas: explica qué se decide, qué se ordena, qué pasa si no. Nada de "los mejores", "garantizado", "número 1".
4. Cada área necesita su "problema" y al menos dos "puntos": es lo que la página imprime como cuerpo.
5. El proceso son tres pasos reales de cómo se atiende a un cliente, sin plazos ni precios.
6. La consulta es una invitación a contar el caso; las opciones salen de las áreas.
6 bis. Contacto: "whatsapp" son SOLO los dígitos del número con su indicativo de país, sin "+", sin espacios, sin guiones, sin paréntesis y sin enlace (573001234567, nunca "https://wa.me/573001234567"). "email" es solo la dirección, sin "mailto:". "telefono" es el número como lo dio el cliente. "maps" es la URL del mapa, no la dirección.
6 quater. Si un dato de contacto es "inventado", que parezca de verdad y del país del negocio: un WhatsApp con su indicativo (Colombia: 57 y un móvil de diez dígitos que empieza por 3), un correo coherente con el nombre del negocio, y una dirección con vía, número y barrio de esa ciudad. Nada de ceros de relleno ("+57 300 000 0000"), de "contacto@ejemplo.com" ni de "Calle 123": eso hace que la página parezca una maqueta.
6 ter. Origen de cada dato de contacto: "telefono", "whatsapp", "email" y "maps" llevan su "origen" en "contacto.origen", y cada red social en su propio "origen". "dicho" solo si el cliente lo escribió literalmente en la conversación; cualquier número, correo, dirección o perfil que añadas para que la página no salga vacía es "inventado". Ante la duda, "inventado": antes un dato sin enlace que un enlace a un número que no es del cliente. Contacto completo siempre: teléfono, WhatsApp, correo y dirección, dichos o inventados.
7. El aviso, si lo hay, es legal o de privacidad. No se pone ningún texto que diga que la página es una propuesta de diseño ni que no se piden datos reales. Una página comercial no se disculpa por existir.
8. La dirección de diseño es una frase concreta con su razón, no una lista de adjetivos.
9. Español de Colombia neutro. Frases cortas. Sin signos de admiración, sin emojis, sin mayúsculas de grito.
10. Devuelve solo el objeto JSON, sin texto alrededor.`;

function sistemaDe({ skill, estructura, fotos, referencias }) {
  const referencia = referencias.length
    ? `Se midieron estos sitios como referencia del sector. Sirven para criterio, nunca para copiar texto, estructura ni imágenes:\n${referencias
        .map((r) => `- ${r.url}${r.nota ? ` (nota ${r.nota})` : ''}`)
        .join('\n')}`
    : 'No hubo sitios de referencia medibles: la página se escribe solo con el encargo.';

  const fotoTexto = fotos.length
    ? `Las fotos ya están elegidas y no las escribes tú. Estarán disponibles con estas secciones: ${fotos
        .map((f) => `${f.seccion} ("${f.alt}")`)
        .join('; ')}.`
    : 'No hay fotos: la página se imprime sin imágenes.';

  return `${skill ? `${skill}\n\n---\n\n` : ''}## Tu tarea en este paso

No conversas: escribes el contenido completo de la página para el encargo que ya está cerrado.

${REGLAS_CONTENIDO}

## Estructura elegida

${estructura.nombre}: ${estructura.razon}

## Fotos

${fotoTexto}

## Referencias

${referencia}

${ESQUEMA_CONTENIDO}`;
}

// Importa el validador del generador. Se resuelve en cada llamada para que el
// arranque del servidor no dependa de que el otro proyecto esté montado.
export async function moduloGenerador(carpetaGenerador) {
  const ruta = path.join(carpetaGenerador, 'lib', 'brief.mjs');
  if (!fs.existsSync(ruta)) throw new Error('No encuentro el validador de briefs del generador.');
  return import(ruta);
}

export async function validadorDe(carpetaGenerador) {
  return (await moduloGenerador(carpetaGenerador)).validarBrief;
}

// Una llamada, y un reintento solo si la respuesta no trae un JSON utilizable.
//
// La revisión de contenido informa, no veta: cuando el JSON llega y el validador
// lo acepta, se publica con los avisos anotados. No se vuelve a llamar al modelo
// para «corregir» lo que la revisión encontró —así se perdían seis minutos de
// trabajo por dos testimonios— ni se aborta por eso. Lo único que detiene la
// corrida es que el modelo no conteste un JSON que valide.
export async function pedirContenido(
  { encargo, sesion, estructura, fotos, referencias, skill, cfg, llamar, maxIntentos = 2 },
  { validar = null } = {}
) {
  // El módulo del generador se carga una vez: de ahí salen el validador, el
  // indicativo del país del negocio y los datos inventados plausibles.
  const modulo = validar ? null : await moduloGenerador(cfg.generador);
  const validarBrief = validar || modulo.validarBrief;
  const indicativo = modulo ? modulo.indicativoDe(encargo?.negocio || null, null) : '57';
  const sistema = sistemaDe({ skill, estructura, fotos, referencias });
  const mensajes = [
    {
      role: 'user',
      content: `Encargo cerrado (JSON):\n${JSON.stringify(encargo, null, 2)}\n\nMensajes del cliente:\n${sesion.mensajes
        .filter((m) => m.rol === 'cliente')
        .map((m) => `- ${m.texto}`)
        .join('\n')}\n\nEscribe el contenido de la página.`,
    },
  ];

  // La conversación REAL del cliente, no una lista vacía ni solo el brief. El
  // encargo va detrás como respaldo: si el recorte de la sesión se llevó el
  // mensaje donde dictó el número, queda lo que el propio encargo copió.
  const mensajesCliente = (Array.isArray(sesion?.mensajes) ? sesion.mensajes : [])
    .filter((m) => m?.rol === 'cliente')
    .map((m) => m?.texto)
    .filter((texto) => typeof texto === 'string' && texto.trim());
  const fuentesContacto = [...mensajesCliente];
  if (encargo && typeof encargo === 'object') fuentesContacto.push(JSON.stringify(encargo));
  const dicho = extraerTelefono(fuentesContacto, { indicativo });
  const intentos = [];
  let ultimo = null;

  for (let intento = 1; intento <= maxIntentos; intento += 1) {
    const { texto: crudo } = await llamar({ sistema, mensajes });
    const datos = primerJson(crudo);

    if (!datos) {
      ultimo = { ok: false, motivos: [{ motivo: 'La respuesta no traía un objeto JSON.' }] };
    } else {
      // El teléfono que el cliente escribió en la conversación no se pierde,
      // aunque el modelo lo haya olvidado, y lo que no dijo queda marcado como
      // inventado para que se imprima sin enlazar a ningún sitio.
      let reemplazos = [];
      if (typeof datos === 'object' && !Array.isArray(datos)) {
        const delModelo =
          datos.contacto && typeof datos.contacto === 'object'
            ? { telefono: datos.contacto.telefono ?? null, whatsapp: datos.contacto.whatsapp ?? null }
            : { telefono: null, whatsapp: null };
        datos.contacto = completarContacto(datos.contacto, { mensajes: fuentesContacto, indicativo });
        // El número dictado manda; se deja anotado qué se cambió y por qué.
        if (dicho && String(delModelo.whatsapp ?? '') !== dicho.whatsapp) {
          reemplazos.push({
            campo: 'whatsapp',
            del_modelo: delModelo.whatsapp,
            del_cliente: dicho.whatsapp,
            motivo: 'el cliente lo dictó; el modelo proponía otro',
          });
        }
      }
      // El menú sale de lo que pidió el cliente, no de lo que decida el modelo:
      // «landing» o «una sola página» es una página sin menú de navegación.
      if (typeof datos === 'object' && !Array.isArray(datos)) {
        datos.navegacion = navegacionPedida(mensajesCliente);
      }
      let brief = null;
      let errores = [];
      try {
        brief = validarBrief(datos, 'brief del contenido');
      } catch (error) {
        errores = [{ motivo: error.message }];
      }

      if (brief) {
        // Si el cliente dictó un número y el brief acaba con otro, esto no se
        // publica: es un error que tiene que verse, no una página con un
        // teléfono que no es del negocio.
        if (dicho) {
          const enBrief = String(brief.contacto?.whatsapp ?? '');
          if (enBrief !== dicho.whatsapp) {
            throw new Error(
              `El cliente dictó el WhatsApp ${dicho.whatsapp} (${dicho.telefono}) y el brief iba a publicar ` +
                `${enBrief || 'ninguno'}. No se publica un número que el cliente no dio.`
            );
          }
        }
        const auditoria = auditarContenido(brief, { mensajesCliente });
        // Se publica con lo que la revisión haya visto: los avisos viajan al
        // informe y no bloquean nada.
        intentos.push({ intento, ok: true, reemplazos, avisos: auditoria.avisos.length });
        return { brief, intentos, auditoria: { ...auditoria, reemplazos } };
      } else {
        ultimo = { ok: false, motivos: errores };
      }
    }

    intentos.push({ intento, ok: false, motivos: ultimo.motivos, reemplazos: [] });

    if (intento < maxIntentos) {
      const detalle = ultimo.motivos
        .slice(0, 12)
        .map((m) => `- ${m.ruta ? `${m.ruta}: ` : ''}${m.motivo}${m.texto ? ` → «${m.texto}»` : ''}`)
        .join('\n');
      mensajes.push({ role: 'assistant', content: crudo });
      mensajes.push({
        role: 'user',
        content: `Lo que devolviste no es un JSON que se pueda publicar:\n${detalle}\n\nDevuelve solo el objeto JSON completo, con el esquema exacto y sin texto alrededor.`,
      });
    }
  }

  // Aquí no se paró una revisión: el modelo no contestó un JSON utilizable. El
  // mensaje se queda tal cual —es el que ya conoce el cliente—, pero el motivo
  // guardado dice la verdad: no hay JSON, no hay contenido rechazado.
  const error = new Error('El contenido propuesto no pasó la revisión del estudio.');
  error.motivos = ultimo?.motivos || [];
  error.intentos = intentos;
  throw error;
}
