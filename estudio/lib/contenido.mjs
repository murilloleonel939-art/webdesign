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
    "direccion": "...", "maps": "URL del mapa, no la dirección",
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
}`;

export const REGLAS_CONTENIDO = `Escribe el contenido de la página con estas reglas, en este orden:

1. Solo lo que consta. Nada de cifras, años, porcentajes, número de casos, clientes, premios, testimonios, nombres de socios ni horarios. Si un dato no está en el encargo, no se escribe. Los números escritos con letra ("cuatro frentes", "quince minutos") también están prohibidos si el cliente no los dijo.
1 bis. Nombre del negocio: si el cliente no lo dio, escribe un nombre descriptivo de lo que hace y dónde ("Taller de bicicletas en Bogotá", "Clínica dental en Medellín") y dilo en el aviso como provisional. Jamás inventes una marca, un apellido ni un "& Asociados".
2. Las áreas son exactamente las que declaró el cliente, ni una más. Si una está inferida, se conserva pero no se amplía a otras que no dijo.
3. El texto vende criterio, no promesas: explica qué se decide, qué se ordena, qué pasa si no. Nada de "los mejores", "garantizado", "número 1".
4. Cada área necesita su "problema" y al menos dos "puntos": es lo que la página imprime como cuerpo.
5. El proceso son tres pasos reales de cómo se atiende a un cliente, sin plazos ni precios.
6. La consulta es una invitación a contar el caso; las opciones salen de las áreas.
6 bis. Contacto: "whatsapp" son SOLO los dígitos del número con su indicativo de país, sin "+", sin espacios, sin guiones, sin paréntesis y sin enlace (573001234567, nunca "https://wa.me/573001234567"). "email" es solo la dirección, sin "mailto:". "telefono" es el número como lo dio el cliente. "maps" es la URL del mapa, no la dirección.
6 ter. Origen de cada dato de contacto: "telefono", "whatsapp", "email" y "maps" llevan su "origen" en "contacto.origen", y cada red social en su propio "origen". "dicho" solo si el cliente lo escribió literalmente en la conversación; cualquier número, correo o perfil que añadas para que la página no salga vacía es "inventado". Ante la duda, "inventado": antes un dato sin enlace que un enlace a un número que no es del cliente.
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
export async function validadorDe(carpetaGenerador) {
  const ruta = path.join(carpetaGenerador, 'lib', 'brief.mjs');
  if (!fs.existsSync(ruta)) throw new Error('No encuentro el validador de briefs del generador.');
  const modulo = await import(ruta);
  return modulo.validarBrief;
}

// Una llamada, y un reintento con los motivos por delante. Nunca se publica algo
// que no haya pasado el validador y la auditoría.
export async function pedirContenido(
  { encargo, sesion, estructura, fotos, referencias, skill, cfg, llamar, maxIntentos = 2 },
  { validar = null } = {}
) {
  const validarBrief = validar || (await validadorDe(cfg.generador));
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

  const mensajesCliente = sesion.mensajes.filter((m) => m.rol === 'cliente').map((m) => m.texto);
  const intentos = [];
  let ultimo = null;

  for (let intento = 1; intento <= maxIntentos; intento += 1) {
    const { texto: crudo } = await llamar({ sistema, mensajes });
    const datos = primerJson(crudo);

    if (!datos) {
      ultimo = { ok: false, motivos: [{ motivo: 'La respuesta no traía un objeto JSON.' }] };
    } else {
      let brief = null;
      let errores = [];
      try {
        brief = validarBrief(datos, 'brief del contenido');
      } catch (error) {
        errores = [{ motivo: error.message }];
      }

      if (brief) {
        const auditoria = auditarContenido(brief, { mensajesCliente });
        if (auditoria.ok) {
          intentos.push({ intento, ok: true });
          return { brief, intentos, auditoria };
        }
        ultimo = { ok: false, motivos: auditoria.motivos };
      } else {
        ultimo = { ok: false, motivos: errores };
      }
    }

    intentos.push({ intento, ok: false, motivos: ultimo.motivos });

    if (intento < maxIntentos) {
      const detalle = ultimo.motivos
        .slice(0, 12)
        .map((m) => `- ${m.ruta ? `${m.ruta}: ` : ''}${m.motivo}${m.texto ? ` → «${m.texto}»` : ''}`)
        .join('\n');
      mensajes.push({ role: 'assistant', content: crudo });
      mensajes.push({
        role: 'user',
        content: `Ese contenido no se puede publicar:\n${detalle}\n\nCorrige esos puntos y devuelve solo el JSON completo. Lo que no consta se elimina, no se reformula.`,
      });
    }
  }

  const error = new Error('El contenido propuesto no pasó la revisión del estudio.');
  error.motivos = ultimo?.motivos || [];
  error.intentos = intentos;
  throw error;
}
