// Copy en español para ESE negocio, no para una plantilla.
// La cafetería (`tostado`) va escrita a mano; el resto, en una línea base honesta.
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
};

export function redactarCopy(sector: SectorId, datos: DatosNegocio): CopyNegocio {
  const base = BASE[sector];
  const cocina = sector === "cafeteria" || sector === "restaurante" || sector === "panaderia";

  return {
    titular: base.titular,
    entradilla: base.entradilla,
    llamadaPrimaria: cocina ? "Ver la carta" : "Pedir cita",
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
