// Copy en español para ESE negocio, no para una plantilla.
// La cafetería (`tostado`) va escrita a mano; el resto, en una línea base honesta.
import { normalizar } from "./sectores.ts";
import type { CopyNegocio, DatosNegocio, SectorId } from "./tipos.ts";

type Base = { titular: string; entradilla: string; parrafos: string[] };

const BASE: Record<SectorId, Base> = {
  cafeteria: {
    titular: "Café tostado en la Sierra, servido en Barranquilla",
    entradilla: "Abrimos a las seis y media. Tostamos los martes y el café se muele cuando lo pides.",
    parrafos: [
      "La barra es de mármol y el molino está a la vista: si el café se muele en otro sitio, aquí no entra.",
      "Servimos tueste de la Sierra Nevada, comprado por saco a tres familias caficultoras del Caribe. La repostería sale de la misma cocina, todas las mañanas.",
    ],
  },
  panaderia: {
    titular: "Pan de masa madre, horneado todas las mañanas",
    entradilla: "La primera tanda sale a las cinco. A las nueve ya no queda pan campesino.",
    parrafos: [
      "Fermentamos en frío dieciocho horas y horneamos en horno de piedra, en tandas pequeñas.",
      "Si vienes por una torta para una fecha, pídela con dos días y la tenemos lista a la hora que digas.",
    ],
  },
  restaurante: {
    titular: "Cocina del Caribe, sin atajos y sin prisa",
    entradilla: "Pescado del día, guandú los martes y una mesa que no se comparte.",
    parrafos: [
      "Compramos en el mercado todas las mañanas; por eso el menú del día cambia y la carta no promete lo que no hay.",
      "El salón es pequeño a propósito. Si vienes en grupo, avisa con tiempo y te guardamos la mesa del fondo.",
    ],
  },
  taller: {
    titular: "Mecánica de confianza para tu carro, con cita previa",
    entradilla: "Diagnóstico primero, presupuesto después. No tocamos nada sin decírtelo.",
    parrafos: [
      "Trabajamos con repuestos originales o con la alternativa que tú elijas; en la factura queda escrito.",
      "El carro sale con la revisión hecha y una nota de lo que conviene mirar en los próximos meses.",
    ],
  },
  obra: {
    titular: "Remodelaciones que terminan el día que dijimos",
    entradilla: "Un maestro por obra, un cronograma escrito y fotos cada semana.",
    parrafos: [
      "Antes de mover un ladrillo medimos y cotizamos. Lo que no está en la cotización no se cobra después.",
      "Trabajamos por etapas: si algo se atrasa, te enteras el mismo día, no al final.",
    ],
  },
  "servicio-tecnico": {
    titular: "Reparamos lo que otros dieron por perdido",
    entradilla: "Revisión en el taller o en tu casa. Te decimos si vale la pena antes de cobrar.",
    parrafos: [
      "Cada equipo entra con número de orden y sale con la prueba hecha delante de ti.",
      "Si la reparación no vale lo que cuesta el repuesto, te lo decimos y no se cobra la revisión.",
    ],
  },
  belleza: {
    titular: "Color, corte y una mano que no improvisa",
    entradilla: "Cita previa, tiempo de sobra y un espejo donde te ves antes de salir.",
    parrafos: [
      "Escuchamos primero qué quieres y qué has hecho antes con tu pelo; después proponemos.",
      "Trabajamos con marcas que podemos nombrar, y te decimos qué llevas puesto y cómo mantenerlo en casa.",
    ],
  },
  clinica: {
    titular: "Consultas sin afán y con la historia clínica en orden",
    entradilla: "Agenda por WhatsApp. Te atendemos a la hora que quedamos, no dos horas después.",
    parrafos: [
      "Cada consulta incluye revisión, explicación y plan por escrito: qué hacer, cuándo volver y qué vigilar.",
      "Si tu caso necesita otro especialista, te remitimos con nombre y te acompañamos en el trámite.",
    ],
  },
  bienestar: {
    titular: "Una hora a la semana para volver a tu cuerpo",
    entradilla: "Grupos de ocho, sin espejos y con una rutina que puedas repetir en casa.",
    parrafos: [
      "Empezamos midiendo cómo estás, no cómo deberías estar. La progresión se escribe, no se improvisa.",
      "Si vienes con una molestia, lo hablamos antes: aquí no se fuerza nada para cumplir una clase.",
    ],
  },
  artesania: {
    titular: "Piezas hechas a mano, una por una",
    entradilla: "Barro, fibra y madera del Caribe. Cada pieza sale distinta y así se queda.",
    parrafos: [
      "El taller está abierto: puedes venir a ver cómo se hace y encargar la pieza a tu medida.",
      "Trabajamos con artesanos del departamento y ponemos su nombre en cada ficha.",
    ],
  },
  "negocio-local": {
    titular: "Un negocio de barrio que atiende de verdad",
    entradilla: "Escríbenos y te decimos horario, precios y cómo llegar.",
    parrafos: [
      "Atendemos con cita: acuerdas la hora, llegas y te atendemos sin fila.",
      "Lo que ves en esta página es lo que hay. Si algo cambia, te lo decimos antes de empezar.",
    ],
  },
  despacho: {
    titular: "Un despacho que explica el caso antes de cobrar",
    entradilla: "Primera consulta para oír el caso y decirte si tenemos algo que hacer.",
    parrafos: [
      "Cada asunto entra con el nombre de quien lo lleva y una fecha: sabes a quién llamar y cuándo esperar respuesta.",
      "Los honorarios se acuerdan por escrito, con lo que incluye y lo que no, antes de radicar nada.",
    ],
  },
  contaduria: {
    titular: "Contabilidad al día y sin sorpresas en la declaración",
    entradilla: "Libros, nómina e impuestos con fechas claras y un responsable con nombre.",
    parrafos: [
      "Cerramos cada mes con los soportes revisados, no con la carrera del último día hábil.",
      "Antes de cada vencimiento te decimos cuánto hay que pagar y de dónde sale la cifra.",
    ],
  },
  inmobiliaria: {
    titular: "Casas y locales con los papeles revisados antes de mostrarlos",
    entradilla: "Te decimos qué hay libre, qué precio tiene y qué le falta al inmueble.",
    parrafos: [
      "Antes de la visita verificamos linderos, certificado y quién puede firmar el arriendo o la venta.",
      "Si el inmueble no sirve para lo que buscas, lo decimos en la primera llamada y no te hacemos perder la tarde.",
    ],
  },
  educacion: {
    titular: "Un grupo pequeño y un plan de estudio que se puede revisar",
    entradilla: "Matrícula abierta con cupos por grupo y horarios que caben en tu semana.",
    parrafos: [
      "Cada periodo se entrega el programa con los temas, los trabajos y cómo se evalúa; nada se improvisa.",
      "Si un estudiante no llega al nivel, se avisa a la familia a tiempo y se acuerda qué hacer.",
    ],
  },
  veterinaria: {
    titular: "Consulta veterinaria con diagnóstico explicado y precio antes",
    entradilla: "Atendemos con cita y con el dueño delante, para que entienda qué tiene su animal.",
    parrafos: [
      "Cada consulta termina con el plan escrito: qué se da, cada cuánto y cuándo hay que volver.",
      "Si hace falta cirugía o examen, te decimos el costo y las alternativas antes de tocar al animal.",
    ],
  },
  hoteleria: {
    titular: "Habitaciones limpias y una recepción que contesta a cualquier hora",
    entradilla: "Reserva directa, con el precio cerrado y sin cargos que aparezcan al llegar.",
    parrafos: [
      "La reserva queda por escrito con la hora de entrada, la de salida y lo que incluye el desayuno.",
      "Si el viaje cambia, se avisa por WhatsApp y se mueve la fecha según lo que haya libre ese día.",
    ],
  },
  tecnologia: {
    titular: "Software que se entrega por partes y se puede probar",
    entradilla: "Alcance escrito, entregas cada dos semanas y el código en tu cuenta desde el primer día.",
    parrafos: [
      "Empezamos con un alcance corto que resuelve algo real, y se amplía con lo que ya está funcionando.",
      "Cada entrega se prueba con datos del cliente, no con una demo preparada para la reunión.",
    ],
  },
  "salud-mental": {
    titular: "Un espacio reservado y una hora que se respeta",
    entradilla: "Cita previa, consulta completa y lo que se habla ahí se queda ahí.",
    parrafos: [
      "La primera sesión sirve para entender qué te trae y acordar si este es el sitio; si no lo es, te decimos adónde ir.",
      "El trabajo se revisa con el tiempo que necesita: ni altas apuradas ni sesiones que se estiran sin motivo.",
    ],
  },
};

/**
 * La llamada de la portada para los oficios que no piden «cita» ni venden carta.
 * Una cafetería no se reserva y un hotel no se cita: el verbo sale de la tabla.
 */
const LLAMADA_PRIMARIA: Partial<Record<SectorId, string>> = {
  hoteleria: "Reservar",
  inmobiliaria: "Ver inmuebles",
  educacion: "Pedir informes",
  tecnologia: "Hablemos",
  despacho: "Agendar consulta",
  contaduria: "Agendar consulta",
};

export function redactarCopy(sector: SectorId, datos: DatosNegocio): CopyNegocio {
  const base = BASE[sector];
  const cocina = sector === "cafeteria" || sector === "restaurante" || sector === "panaderia";

  return {
    titular: base.titular,
    entradilla: base.entradilla,
    llamadaPrimaria: cocina ? "Ver la carta" : (LLAMADA_PRIMARIA[sector] ?? "Pedir cita"),
    llamadaSecundaria: datos.whatsapp !== "" ? "Escríbenos por WhatsApp" : "Llámanos",
    navegacion: [
      ...(cocina ? [{ etiqueta: "Carta", ancla: "#carta" }] : []),
      { etiqueta: "El local", ancla: "#local" },
      { etiqueta: "Horario", ancla: "#horario" },
    ],
    cartaTitulo: "La barra",
    cartaNota: "Precios en pesos colombianos. IVA incluido.",
    localTitulo: "El local",
    localParrafos: base.parrafos,
    horarioTitulo: "Horario y sitio",
    horarioNota: "Si vienes en grupo, avísanos antes por WhatsApp.",
    testimonioTitulo: "Lo que dice la gente",
    cierre: {
      titulo: cocina ? "El café ya está listo, la mesa también" : "Escríbenos y cuadramos la hora",
      texto:
        datos.whatsapp !== ""
          ? "Por WhatsApp respondemos rápido. Si prefieres, llama y te contesta alguien del local."
          : "Llama y te contesta alguien del local.",
      accion: datos.whatsapp !== "" ? "Escríbenos por WhatsApp" : "Llamar ahora",
    },
    pie: `© ${datos.nombre}`,
  };
}

/**
 * Los títulos del bloque `oferta` tal como los escribe el motor. Son los mismos
 * que pinta `redactarCopyOferta` y los que usa `ofertaDeRespaldo`, así que un
 * bloque al que le falte un rótulo —o lo mande ilegible— se queda con estos y
 * el hueco sigue: el título no es la oferta.
 */
export const TITULOS_OFERTA = {
  tituloIncluye: "Qué incluye",
  rotuloPrecio: "Precio",
  tituloObjeciones: "Lo que se pregunta antes",
} as const;

/**
 * El copy del arquetipo `oferta`: una página que vende algo que no está en una
 * vitrina. No habla de barra, de local ni de horario porque esas secciones no
 * existen en su anatomía; habla de qué incluye, qué cuesta y qué se pregunta uno
 * antes de escribir. El cuerpo de «qué incluye» viaja en `localParrafos` para no
 * inventar campos que el lienzo todavía no pinta: la anatomía ya es la suya, el
 * cuerpo llegará cuando el lienzo la pinte.
 */
export function redactarCopyOferta(datos: DatosNegocio): CopyNegocio {
  const escribe = datos.whatsapp !== "" ? "Escríbenos por WhatsApp" : "Llámanos";

  return {
    titular: "Tu oferta, explicada en una página que se entiende",
    entradilla:
      "Qué es, qué incluye y cuánto cuesta, sin rodeos y sin formularios que nadie llena.",
    llamadaPrimaria: "Ver el precio",
    llamadaSecundaria: escribe,
    navegacion: [
      { etiqueta: "Qué incluye", ancla: "#incluye" },
      { etiqueta: "Precio", ancla: "#precio" },
      { etiqueta: "Escribir", ancla: "#cierre" },
    ],
    // Una oferta no tiene barra ni horario, pero el lienzo lee los títulos de
    // sección en estos campos: aquí llevan el precio y las objeciones, que es lo
    // que ocupa su sitio en la anatomía.
    cartaTitulo: TITULOS_OFERTA.rotuloPrecio,
    cartaNota:
      "Precio cerrado antes de empezar: lo que no está en la lista no se cobra después.",
    localTitulo: TITULOS_OFERTA.tituloIncluye,
    localParrafos: [
      "Qué entra en el precio y qué no, con la lista cerrada antes de firmar.",
      "Cómo se trabaja, en qué orden y cuánto tarda cada parte.",
      "Qué necesitas de tu lado para que esto arranque.",
    ],
    horarioTitulo: TITULOS_OFERTA.tituloObjeciones,
    horarioNota: "Se pregunta sin compromiso y la respuesta no se cobra.",
    testimonioTitulo: "Resultados",
    cierre: {
      titulo: "Si te encaja, empieza por una llamada",
      texto:
        "Escríbenos y te contestamos con un precio y un plazo, no con un formulario.",
      accion: escribe,
    },
    pie: `© ${datos.nombre}`,
  };
}

/** El nombre que dio el cliente; `null` si el motor lo dedujo del oficio y la ciudad. */
function nombreDado(datos: DatosNegocio, oficio: string): string | null {
  const deducido = `${oficio.charAt(0).toUpperCase()}${oficio.slice(1)} en ${datos.ciudad}`;
  return normalizar(datos.nombre) === normalizar(deducido) ? null : datos.nombre;
}

/**
 * De qué habla un hueco. Los ángulos son los de `ASIGNACIONES`; se leen por
 * palabra para que un ángulo nuevo no obligue a tocar el respaldo.
 */
export type Enfoque = "oficio" | "lugar" | "ritual";

export function enfoqueDeAngulo(angulo: string): Enfoque {
  const texto = normalizar(angulo);
  if (texto === "") return "oficio";
  if (/origen|oficio|producto|trabajo|manos|hechura/.test(texto)) return "oficio";
  if (/lugar|gente|barrio|ciudad|calle|zona|vecino/.test(texto)) return "lugar";
  if (/ritual|hora|dia|tiempo|momento|costumbre|ritmo/.test(texto)) return "ritual";
  return "oficio";
}

/**
 * El titular del respaldo del motor, distinto por hueco. Sin Director, las tres
 * propuestas caían en el mismo titular y el cliente elegía entre tres copias con
 * otra paleta; aquí cada ángulo dice lo suyo con los datos que sí trae la entrada
 * (oficio, nombre, ciudad, apertura, horario) y con ninguno más.
 */
export function titularPorAngulo(
  angulo: string,
  oficio: string,
  datos: DatosNegocio,
  base: string,
): string {
  const enfoque = enfoqueDeAngulo(angulo);
  if (enfoque === "oficio") return base;

  const propio = nombreDado(datos, oficio);
  const sujeto = propio ?? `${oficio.charAt(0).toUpperCase()}${oficio.slice(1)}`;
  // Con nombre, el oficio va detrás; sin él, el sujeto ya es el oficio y la
  // ciudad cierra la frase sin repetirla dos veces. Y si el nombre ya dice el
  // oficio («Barbería El Cóndor»), no se repite: «Barbería El Cóndor, en Manizales».
  const presentacion =
    propio === null
      ? `${sujeto} en ${datos.ciudad}`
      : normalizar(propio).includes(normalizar(oficio))
        ? `${propio}, en ${datos.ciudad}`
        : `${propio}: ${oficio} en ${datos.ciudad}`;

  if (enfoque === "lugar") return `${presentacion}, con la puerta abierta`;

  const apertura = datos.apertura;
  if (apertura !== null) return `${presentacion} desde ${apertura}`;
  const tramo = datos.horario[0];
  if (tramo !== undefined) return `${sujeto} abre ${tramo.dia.toLowerCase()}: ${tramo.horas}`;
  return `${presentacion}, a la hora que se acuerde`;
}
