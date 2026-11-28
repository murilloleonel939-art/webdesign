import type { Sector } from "./sector.js";

// Datos de EJEMPLO de las tres secciones de negocio (criterio del 28-nov).
//
// POR QUÉ EXISTEN: antes estas secciones solo se emitían con datos del dueño, y
// una página sin precios, equipo ni horario se le entregaba a medias. El dueño
// quiere ver la página terminada y cambiar después las filas en el panel. Lo que
// se publica es una tabla FIJA por sector: determinista, sin modelo y sin azar,
// así que dos sitios del mismo sector pueden coincidir.
//
// LO QUE NO PUEDE APARECER AQUÍ NUNCA (lo comprueba sample-sections.test.mjs):
//   - marcas ni nombres comerciales reales;
//   - nombres de personas reales (solo nombres de pila castellanos y variados);
//   - titulaciones sanitarias o profesionales concretas ni colegiaciones;
//   - premios, certificaciones, garantías ni cifras de clientes;
//   - direcciones, correos ni teléfonos.
//
// Cada sección que salga de esta tabla lleva `sample: true` en el documento, y
// el panel la señala como «ejemplo, revísalo». El texto NO se marca en la
// página: el visitante no tiene por qué leer que los precios son de ejemplo.

/** Una fila de la carta de precios de ejemplo. */
export interface SamplePricingItem {
  name: string;
  description: string;
  price: string;
  duration: string;
}

/** Una ficha del equipo de ejemplo. */
export interface SamplePerson {
  name: string;
  role: string;
  bio: string;
}

/** Una fila de horario e información práctica de ejemplo. */
export interface SampleHoursRow {
  label: string;
  value: string;
}

/** Las tres secciones de ejemplo, ya con su encabezado. */
export interface SampleBusiness {
  pricing: { heading: string; items: SamplePricingItem[] };
  team: { heading: string; people: SamplePerson[] };
  hours: { heading: string; items: SampleHoursRow[] };
}

/**
 * Tabla por sector. Lista cerrada (las mismas claves que `SECTORS`): un sector
 * nuevo sin filas no compila, en vez de publicar una sección vacía.
 */
const SAMPLES: Record<Sector, SampleBusiness> = {
  despacho: {
    pricing: {
      heading: "Servicios y honorarios",
      items: [
        { name: "Primera consulta", description: "Explicación del caso y de los pasos que seguirían.", price: "60 €", duration: "45 min" },
        { name: "Revisión de contrato", description: "Lectura completa y notas de lo que conviene cambiar.", price: "90 €", duration: "2 días" },
        { name: "Gestión mensual", description: "Presentación de impuestos y avisos de vencimientos.", price: "120 €", duration: "Al mes" },
      ],
    },
    team: {
      heading: "Quién te atiende",
      people: [
        { name: "Marta", role: "Dirección", bio: "Lleva los asuntos de empresa y las consultas previas." },
        { name: "Javier", role: "Especialista", bio: "Prepara la documentación y revisa los contratos." },
        { name: "Lucía", role: "Recepción", bio: "Gestiona las citas y responde a las dudas del día a día." },
      ],
    },
    hours: {
      heading: "Antes de venir",
      items: [
        { label: "Cuándo", value: "Lunes a viernes, de 9:00 a 19:00" },
        { label: "Dónde", value: "En el despacho; la cita se confirma al reservar" },
        { label: "Qué traer", value: "La documentación del asunto y tu documento de identidad" },
      ],
    },
  },
  hosteleria: {
    pricing: {
      heading: "Carta y precios",
      items: [
        { name: "Menú del día", description: "Primero, segundo, pan, bebida y postre.", price: "14,50 €", duration: "Mediodía" },
        { name: "Media ración", description: "Para picar entre dos o acompañar la bebida.", price: "7 €", duration: "Todo el día" },
        { name: "Menú de grupo", description: "Varios platos al centro, avisando con antelación.", price: "28 €", duration: "Por persona" },
      ],
    },
    team: {
      heading: "Quién te atiende",
      people: [
        { name: "Andrés", role: "Cocina", bio: "Prepara la carta del día y los platos de temporada." },
        { name: "Paula", role: "Sala", bio: "Toma la comanda y recomienda qué pedir." },
        { name: "Diego", role: "Recepción", bio: "Organiza las mesas y las reservas." },
      ],
    },
    hours: {
      heading: "Horario y reservas",
      items: [
        { label: "Cuándo", value: "De martes a domingo, comidas y cenas" },
        { label: "Cocina", value: "Cerrada los lunes" },
        { label: "Reservas", value: "Se recomienda reservar el fin de semana" },
        { label: "Qué traer", value: "Solo avísanos de las alergias al reservar" },
      ],
    },
  },
  comercio: {
    pricing: {
      heading: "Servicios y precios",
      items: [
        { name: "Arreglo de prenda", description: "Bajos, cintura o cremallera, en el mismo día.", price: "12 €", duration: "24 h" },
        { name: "Envío a domicilio", description: "A cualquier punto de la península.", price: "4,95 €", duration: "2 a 4 días" },
        { name: "Recogida en tienda", description: "Se prepara y se avisa cuando está listo.", price: "Gratis", duration: "24 h" },
      ],
    },
    team: {
      heading: "Quién te atiende",
      people: [
        { name: "Carmen", role: "Dirección", bio: "Elige la selección de cada temporada." },
        { name: "Álvaro", role: "Especialista", bio: "Ayuda con tallas, tejidos y encargos." },
        { name: "Nuria", role: "Recepción", bio: "Atiende el mostrador y prepara los pedidos." },
      ],
    },
    hours: {
      heading: "Horario y recogidas",
      items: [
        { label: "Cuándo", value: "Lunes a sábado, de 10:00 a 20:00" },
        { label: "Dónde", value: "En la tienda; los pedidos se recogen en el mostrador" },
        { label: "Devoluciones", value: "Con el ticket, dentro de los primeros días" },
        { label: "Qué traer", value: "El correo de confirmación del pedido" },
      ],
    },
  },
  salud: {
    pricing: {
      heading: "Visitas y precios",
      items: [
        { name: "Primera visita", description: "Valoración inicial y explicación del plan.", price: "50 €", duration: "30 min" },
        { name: "Revisión", description: "Seguimiento de lo acordado en la primera visita.", price: "35 €", duration: "20 min" },
        { name: "Sesión de seguimiento", description: "Trabajo de lo tratado en la consulta.", price: "40 €", duration: "45 min" },
      ],
    },
    team: {
      heading: "Quién te atiende",
      people: [
        { name: "Elena", role: "Dirección", bio: "Coordina las visitas y los planes de seguimiento." },
        { name: "Raúl", role: "Especialista", bio: "Atiende en consulta y explica cada paso antes de hacerlo." },
        { name: "Sofía", role: "Recepción", bio: "Gestiona las citas y las dudas por anticipado." },
      ],
    },
    hours: {
      heading: "Antes de la cita",
      items: [
        { label: "Cuándo", value: "Lunes a viernes, de 9:00 a 20:00" },
        { label: "Dónde", value: "En la consulta; se entra con cita previa" },
        { label: "Qué traer", value: "Tu documento de identidad y las pruebas que tengas" },
        { label: "Avisos", value: "Si no puedes venir, avísanos con tiempo" },
      ],
    },
  },
  taller: {
    pricing: {
      heading: "Servicios y precios",
      items: [
        { name: "Cambio de aceite", description: "Aceite y filtro, con revisión de niveles.", price: "45 €", duration: "30 min" },
        { name: "Revisión de frenos", description: "Pastillas, discos y líquido.", price: "60 €", duration: "45 min" },
        { name: "Diagnóstico", description: "Lectura de la centralita y explicación de la avería.", price: "30 €", duration: "20 min" },
      ],
    },
    team: {
      heading: "Quién te atiende",
      people: [
        { name: "Manuel", role: "Taller", bio: "Se encarga de las reparaciones y las revisiones." },
        { name: "Irene", role: "Recepción", bio: "Recibe el vehículo y explica el presupuesto." },
        { name: "Pablo", role: "Especialista", bio: "Hace los diagnósticos y las pruebas en carretera." },
      ],
    },
    hours: {
      heading: "Horario y entrega",
      items: [
        { label: "Cuándo", value: "Lunes a viernes, de 8:00 a 18:00" },
        { label: "Dónde", value: "En el taller; el vehículo se deja en la puerta" },
        { label: "Recogida", value: "Avisamos por teléfono o correo cuando está listo" },
        { label: "Qué traer", value: "La documentación del vehículo y la llave" },
      ],
    },
  },
  belleza: {
    pricing: {
      heading: "Servicios y precios",
      items: [
        { name: "Corte y peinado", description: "Corte a tijera, lavado y secado.", price: "22 €", duration: "45 min" },
        { name: "Manicura", description: "Limado, cutícula y esmalte al gusto.", price: "18 €", duration: "40 min" },
        { name: "Tratamiento facial", description: "Limpieza y masaje de hidratación.", price: "35 €", duration: "60 min" },
      ],
    },
    team: {
      heading: "Quién te atiende",
      people: [
        { name: "Rocío", role: "Dirección", bio: "Lleva el salón y organiza la agenda del equipo." },
        { name: "Vega", role: "Especialista", bio: "Se encarga del color y de los tratamientos." },
        { name: "Hugo", role: "Recepción", bio: "Toma las citas y aconseja qué servicio pedir." },
      ],
    },
    hours: {
      heading: "Horario y citas",
      items: [
        { label: "Cuándo", value: "De martes a sábado, de 10:00 a 20:00" },
        { label: "Dónde", value: "En el salón; se atiende con cita previa" },
        { label: "Cancelaciones", value: "Avísanos el mismo día si no puedes venir" },
        { label: "Qué traer", value: "Si tienes una referencia del corte, tráela en el móvil" },
      ],
    },
  },
  neutro: {
    pricing: {
      heading: "Servicios y precios",
      items: [
        { name: "Servicio básico", description: "Lo esencial, con explicación al terminar.", price: "45 €", duration: "30 min" },
        { name: "Servicio completo", description: "El trabajo entero, de principio a fin.", price: "90 €", duration: "1 h" },
        { name: "Visita previa", description: "Se valora el caso y se prepara el presupuesto.", price: "25 €", duration: "20 min" },
      ],
    },
    team: {
      heading: "Quién te atiende",
      people: [
        { name: "Ana", role: "Dirección", bio: "Coordina el trabajo y atiende las consultas previas." },
        { name: "Sergio", role: "Especialista", bio: "Hace el trabajo y explica cada paso." },
        { name: "Inés", role: "Recepción", bio: "Gestiona las citas y los avisos." },
      ],
    },
    hours: {
      heading: "Horario y citas",
      items: [
        { label: "Cuándo", value: "Lunes a viernes, de 9:00 a 18:00" },
        { label: "Dónde", value: "En el local; se atiende con cita previa" },
        { label: "Avisos", value: "Si no puedes venir, avísanos con tiempo" },
        { label: "Qué traer", value: "Tu documento de identidad" },
      ],
    },
  },
};

/** Las tres secciones de ejemplo del sector, tal cual. Nunca se rellenan solas. */
export function sampleSectionsFor(sector: Sector): SampleBusiness {
  return SAMPLES[sector];
}
