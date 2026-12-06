// Fotos del plan y su biblioteca: solo las que existen de verdad en `public/fotos/`,
// con su alt y su uso. Sin marcadores ni cajas de relleno: si un oficio no tiene foto
// verificada, el plan no lleva foto y el lienzo no pinta el hueco. Los créditos viven en
// `public/fotos/CREDITOS.md`.
//
// Cada uso guarda TRES candidatas: la primera es la que el plan elige (regla 10 y la
// anatomía no cambian) y las otras dos son la biblioteca que el cliente abre en el
// popover de la foto. El orden es de mejor a peor encaje, no alfabético.
import type {
  Candidatas,
  Direccion,
  Foto,
  FotosDirector,
  SectorId,
  UsoFoto,
} from "./tipos.ts";

type FotoDeBanco = { archivo: string; alt: string };

/**
 * Banco verificado por oficio (docs/FOTOS.md). El `alt` se copia literal del manifiesto
 * de `deploy/photo-bank/unsplash/`: describir una foto que no has visto es inventarla.
 * `bienestar` no está y no es un olvido: no hay foto de spa ni de masaje en el banco, y
 * una barbería no es un centro de bienestar. Ese oficio trabaja con portada tipográfica.
 * Un mismo archivo puede servir a dos oficios cuando la foto encaja en los dos.
 *
 * UN OFICIO SIN BANCO NO HEREDA EL BANCO GENÉRICO, y esto es a propósito. Lo genérico
 * (`negocio-local`) no es «cualquier negocio»: es una tienda con estanterías y canastos
 * de mimbre, la foto que se tomó para el comercio de barrio. Un despacho de abogados o
 * una veterinaria con esa foto no quedan neutros: quedan mal, y el cliente lee en la
 * portada que no se entendió su negocio. Preferimos la página sin fotos —el motor ya
 * sabe pintarla en tipos y el gesto cae solo a `tipografica` (`plan.ts`)— a una foto que
 * miente sobre a qué se dedica. Por eso `candidatasPorUso` devuelve las tres listas
 * vacías, `elegirFotos` no devuelve nada y `validacion.ts` no acepta ningún archivo.
 *
 * PARA AÑADIR UN OFICIO CON FOTO no basta con sus palabras clave en `sectores.ts`:
 *   1. Traer tres fotos verificadas a `public/fotos/<oficio>-{portada,local,detalle}.jpg`
 *      (más las `-2` y `-3` si se quieren tres candidatas por uso), con su crédito en
 *      `public/fotos/CREDITOS.md`.
 *   2. Copiar el `alt` literal del manifiesto del banco, sin describir de memoria.
 *   3. Añadir el archivo a la lista blanca `ARCHIVO_FOTO` de `src/server.ts`, o la foto
 *      no se sirve.
 *   4. Añadir la entrada a esta tabla. Mientras no exista, el oficio va sin foto.
 */
const BANCO: Partial<Record<SectorId, Record<UsoFoto, FotoDeBanco[]>>> = {
  cafeteria: {
    portada: [
      {
        archivo: "hero-01.jpg",
        alt: "Interior de un café con suelo ajedrezado, barra y taburetes",
      },
      {
        archivo: "restaurante-portada.jpg",
        alt: "Comedor de restaurante con mesas de madera y lámparas colgantes",
      },
      {
        archivo: "cafeteria-portada-3.jpg",
        alt: "Interior de restaurante con mesas de madera y sillas oscuras",
      },
    ],
    local: [
      { archivo: "gallery-02.jpg", alt: "Café luminoso con mesas, sillas y cuadros en la pared" },
      { archivo: "cafeteria-local-2.jpg", alt: "Rincón de café con plantas y muebles de madera" },
      {
        archivo: "cafeteria-local-3.jpg",
        alt: "Rincón de cafetería con planta y mesa alta junto a la pared",
      },
    ],
    detalle: [
      { archivo: "hero-03.jpg", alt: "Sala de restaurante con techo de paneles y mesas de madera" },
      { archivo: "cafeteria-detalle-2.jpg", alt: "Barra de bar con copas de vino preparadas" },
      { archivo: "cafeteria-detalle-3.jpg", alt: "Mesa larga con copas de vino alineadas" },
    ],
  },
  restaurante: {
    portada: [
      {
        archivo: "restaurante-portada.jpg",
        alt: "Comedor de restaurante con mesas de madera y lámparas colgantes",
      },
      {
        archivo: "restaurante-portada-2.jpg",
        alt: "Comedor con mesas redondas preparadas para el servicio",
      },
      {
        archivo: "cafeteria-portada-3.jpg",
        alt: "Interior de restaurante con mesas de madera y sillas oscuras",
      },
    ],
    local: [
      { archivo: "restaurante-local.jpg", alt: "Mesa de restaurante con copas de vino y carta" },
      {
        archivo: "restaurante-local-2.jpg",
        alt: "Comedor de restaurante en penumbra con lámparas esféricas",
      },
      {
        archivo: "cafeteria-local-3.jpg",
        alt: "Rincón de cafetería con planta y mesa alta junto a la pared",
      },
    ],
    detalle: [
      {
        archivo: "restaurante-detalle.jpg",
        alt: "Mesa puesta con plato blanco y cubiertos sobre madera",
      },
      { archivo: "cafeteria-detalle-2.jpg", alt: "Barra de bar con copas de vino preparadas" },
      { archivo: "cafeteria-detalle-3.jpg", alt: "Mesa larga con copas de vino alineadas" },
    ],
  },
  panaderia: {
    portada: [
      {
        archivo: "panaderia-portada.jpg",
        alt: "Interior de un café con suelo ajedrezado, barra y taburetes",
      },
      {
        archivo: "restaurante-portada.jpg",
        alt: "Comedor de restaurante con mesas de madera y lámparas colgantes",
      },
      {
        archivo: "cafeteria-portada-3.jpg",
        alt: "Interior de restaurante con mesas de madera y sillas oscuras",
      },
    ],
    local: [
      { archivo: "panaderia-local.jpg", alt: "Hogaza de pan recién hecha sobre una rejilla" },
      { archivo: "cafeteria-local-2.jpg", alt: "Rincón de café con plantas y muebles de madera" },
      {
        archivo: "negocio-local-local.jpg",
        alt: "Estanterías y expositores en el interior de una tienda",
      },
    ],
    detalle: [
      {
        archivo: "panaderia-detalle.jpg",
        alt: "Mesa puesta con plato blanco y cubiertos sobre madera",
      },
      { archivo: "cafeteria-detalle-2.jpg", alt: "Barra de bar con copas de vino preparadas" },
      { archivo: "cafeteria-detalle-3.jpg", alt: "Mesa larga con copas de vino alineadas" },
    ],
  },
  artesania: {
    portada: [
      { archivo: "artesania-portada.jpg", alt: "Banco de carpintero con herramientas y virutas" },
      { archivo: "taller-portada-2.jpg", alt: "Panel de taller con herramientas colgadas" },
      {
        archivo: "taller-portada-3.jpg",
        alt: "Estantería de madera con formones y herramientas de mano",
      },
    ],
    local: [
      { archivo: "artesania-local.jpg", alt: "Juego de gubias de talla sobre la mesa" },
      { archivo: "taller-local.jpg", alt: "Mesa de taller cubierta de herramientas y piezas" },
      {
        archivo: "servicio-tecnico-local.jpg",
        alt: "Herramientas y llaves sobre la mesa del taller",
      },
    ],
    detalle: [
      {
        archivo: "artesania-detalle.jpg",
        alt: "Herramientas de carpintero colgadas en un tablero",
      },
      { archivo: "taller-detalle.jpg", alt: "Herramientas de mano colgadas en un panel de madera" },
      {
        archivo: "obra-detalle.jpg",
        alt: "Alicates y llaves apilados en el interior de un taller",
      },
    ],
  },
  taller: {
    portada: [
      {
        archivo: "taller-portada.jpg",
        alt: "Taladros y herramientas eléctricas colgadas en la pared",
      },
      {
        archivo: "obra-portada.jpg",
        alt: "Taller de carpintería con bancos de trabajo y herramientas",
      },
      {
        archivo: "servicio-tecnico-portada.jpg",
        alt: "Panel perforado con herramientas colgadas y ordenadas",
      },
    ],
    local: [
      { archivo: "taller-local.jpg", alt: "Mesa de taller cubierta de herramientas y piezas" },
      { archivo: "artesania-local.jpg", alt: "Juego de gubias de talla sobre la mesa" },
      {
        archivo: "servicio-tecnico-local.jpg",
        alt: "Herramientas y llaves sobre la mesa del taller",
      },
    ],
    detalle: [
      { archivo: "taller-detalle.jpg", alt: "Herramientas de mano colgadas en un panel de madera" },
      {
        archivo: "artesania-detalle.jpg",
        alt: "Herramientas de carpintero colgadas en un tablero",
      },
      {
        archivo: "servicio-tecnico-detalle.jpg",
        alt: "Herramientas de mano ordenadas por colores",
      },
    ],
  },
  obra: {
    portada: [
      {
        archivo: "obra-portada.jpg",
        alt: "Taller de carpintería con bancos de trabajo y herramientas",
      },
      {
        archivo: "taller-portada.jpg",
        alt: "Taladros y herramientas eléctricas colgadas en la pared",
      },
      {
        archivo: "servicio-tecnico-portada.jpg",
        alt: "Panel perforado con herramientas colgadas y ordenadas",
      },
    ],
    local: [
      { archivo: "obra-local.jpg", alt: "Pared de taller con herramientas y niveles colgados" },
      { archivo: "taller-local.jpg", alt: "Mesa de taller cubierta de herramientas y piezas" },
      { archivo: "artesania-local.jpg", alt: "Juego de gubias de talla sobre la mesa" },
    ],
    detalle: [
      {
        archivo: "obra-detalle.jpg",
        alt: "Alicates y llaves apilados en el interior de un taller",
      },
      { archivo: "taller-detalle.jpg", alt: "Herramientas de mano colgadas en un panel de madera" },
      {
        archivo: "servicio-tecnico-detalle.jpg",
        alt: "Herramientas de mano ordenadas por colores",
      },
    ],
  },
  "servicio-tecnico": {
    portada: [
      {
        archivo: "servicio-tecnico-portada.jpg",
        alt: "Panel perforado con herramientas colgadas y ordenadas",
      },
      { archivo: "taller-portada-2.jpg", alt: "Panel de taller con herramientas colgadas" },
      {
        archivo: "taller-portada-3.jpg",
        alt: "Estantería de madera con formones y herramientas de mano",
      },
    ],
    local: [
      {
        archivo: "servicio-tecnico-local.jpg",
        alt: "Herramientas y llaves sobre la mesa del taller",
      },
      { archivo: "taller-local.jpg", alt: "Mesa de taller cubierta de herramientas y piezas" },
      { archivo: "obra-local.jpg", alt: "Pared de taller con herramientas y niveles colgados" },
    ],
    detalle: [
      {
        archivo: "servicio-tecnico-detalle.jpg",
        alt: "Herramientas de mano ordenadas por colores",
      },
      { archivo: "taller-detalle.jpg", alt: "Herramientas de mano colgadas en un panel de madera" },
      {
        archivo: "artesania-detalle.jpg",
        alt: "Herramientas de carpintero colgadas en un tablero",
      },
    ],
  },
  belleza: {
    portada: [
      {
        archivo: "belleza-portada.jpg",
        alt: "Interior de una peluquería con sillones alineados y mostrador",
      },
      {
        archivo: "belleza-portada-2.jpg",
        alt: "Peluquería con sillones y espejos sobre suelo de mármol",
      },
      { archivo: "belleza-portada-3.jpg", alt: "Sillón de barbería de piel junto al ventanal" },
    ],
    local: [
      {
        archivo: "belleza-local.jpg",
        alt: "Peluquería con espejos y sillones sobre suelo de mármol",
      },
      {
        archivo: "belleza-local-2.jpg",
        alt: "Rincón de un salón con sillón, mesa auxiliar y un cuadro",
      },
      { archivo: "belleza-local-3.jpg", alt: "Sala de peluquería con varios sillones y espejos" },
    ],
    detalle: [
      {
        archivo: "belleza-detalle.jpg",
        alt: "Sillón de barbero de piel negra con detalles de acero",
      },
      {
        archivo: "belleza-detalle-2.jpg",
        alt: "Barbería con sillones dorados, plantas y espejo de arco",
      },
      { archivo: "belleza-detalle-3.jpg", alt: "Peluquería con espejos y letreros de neón" },
    ],
  },
  clinica: {
    portada: [
      {
        archivo: "clinica-portada.jpg",
        alt: "Gabinete dental con sillón y equipo de odontología",
      },
      {
        archivo: "clinica-portada-2.jpg",
        alt: "Gabinete dental con sillón y muebles blancos junto a la ventana",
      },
      {
        archivo: "clinica-portada-3.jpg",
        alt: "Sala de dentista con sillón naranja y armarios de pared",
      },
    ],
    local: [
      {
        archivo: "clinica-local.jpg",
        alt: "Sala de espera de clínica con butacas y cartel en la pared",
      },
      { archivo: "clinica-local-2.jpg", alt: "Camilla de exploración en una consulta" },
      { archivo: "clinica-local-3.jpg", alt: "Sillón dental rojo en un gabinete" },
    ],
    detalle: [
      { archivo: "clinica-detalle.jpg", alt: "Sala de tratamiento con sillón y equipo médico" },
      {
        archivo: "clinica-detalle-2.jpg",
        alt: "Manos con guantes señalando una radiografía dental en una pantalla",
      },
      {
        archivo: "clinica-detalle-3.jpg",
        alt: "Maqueta de una pieza dental con implante sobre fondo oscuro",
      },
    ],
  },
  "negocio-local": {
    portada: [
      {
        archivo: "negocio-local-portada.jpg",
        alt: "Interior de tienda con lámparas de mimbre y estanterías",
      },
      {
        archivo: "negocio-local-portada-2.jpg",
        alt: "Interior de joyería con vitrinas de exposición iluminadas",
      },
      {
        archivo: "negocio-local-portada-3.jpg",
        alt: "Tienda de ropa con perchas y focos de luz cálida",
      },
    ],
    local: [
      {
        archivo: "negocio-local-local.jpg",
        alt: "Estanterías y expositores en el interior de una tienda",
      },
      {
        archivo: "negocio-local-local-2.jpg",
        alt: "Perchas con ropa junto al ventanal de una tienda",
      },
      {
        archivo: "negocio-local-local-3.jpg",
        alt: "Rincón de tienda con ropa colgada, bolsos y complementos",
      },
    ],
    detalle: [
      {
        archivo: "negocio-local-detalle.jpg",
        alt: "Estanterías blancas con jarrones y cerámica en una tienda",
      },
      {
        archivo: "negocio-local-detalle-2.jpg",
        alt: "Maniquíes dorados con vestidos en un escaparate",
      },
      {
        archivo: "negocio-local-detalle-3.jpg",
        alt: "Expositor de flores con macetas en una floristería",
      },
    ],
  },
};

/** Los usos en el orden en que se piden las fotos: portada, local y detalle. */
const USOS: { uso: UsoFoto; proporcion: Foto["proporcion"] }[] = [
  { uso: "portada", proporcion: "7/5" },
  { uso: "local", proporcion: "1/1" },
  { uso: "detalle", proporcion: "4/3" },
];

/** El tamaño con el que se pinta cada uso. */
export const PROPORCION_POR_USO: Record<UsoFoto, Foto["proporcion"]> = {
  portada: "7/5",
  local: "1/1",
  detalle: "4/3",
};

/** `/fotos/hero-01.jpg` → `hero-01.jpg`. Es el nombre con el que habla el Director. */
export function archivoDe(src: string): string {
  const partes = src.split("/");
  return partes[partes.length - 1] ?? "";
}

/** ¿El oficio tiene banco de fotos? Sin banco, la regla 10 prohíbe toda foto. */
export function tieneBanco(sector: SectorId): boolean {
  return BANCO[sector] !== undefined;
}

/**
 * La biblioteca del popover: las tres candidatas de cada uso, con su archivo y su alt.
 * Vacía para un oficio sin banco, para que el lienzo no invente una fila que no existe.
 */
export function candidatasPorUso(sector: SectorId): Candidatas {
  const candidatas: Candidatas = { portada: [], local: [], detalle: [] };
  const banco = BANCO[sector];
  if (banco === undefined) return candidatas;
  for (const { uso } of USOS) {
    candidatas[uso] = banco[uso].map((foto) => ({ src: `/fotos/${foto.archivo}`, alt: foto.alt }));
  }
  return candidatas;
}

/**
 * Las fotos del plan, elegidas por el Director: una candidata por uso, dicha por su
 * nombre de archivo. Un archivo que no esté en el banco de ese uso no produce foto.
 */
export function fotosElegidas(
  sector: SectorId,
  direccion: Direccion,
  archivos: FotosDirector,
): Foto[] {
  const candidatas = candidatasPorUso(sector);
  const fotos: Foto[] = [];
  for (const { uso } of USOS) {
    const archivo = archivos[uso];
    if (archivo === "") continue;
    const candidata = candidatas[uso].find((foto) => archivoDe(foto.src) === archivo);
    if (candidata === undefined) continue;
    fotos.push({
      clave: `${direccion.id}-${uso}`,
      alt: candidata.alt,
      src: candidata.src,
      proporcion: PROPORCION_POR_USO[uso],
      uso,
    });
  }
  return fotos;
}

/** Los nombres de la primera candidata de cada uso: la elección del motor sin Director. */
export function archivosPorDefecto(sector: SectorId): FotosDirector {
  const candidatas = candidatasPorUso(sector);
  const archivo = (uso: UsoFoto): string => {
    const primera = candidatas[uso][0];
    return primera === undefined ? "" : archivoDe(primera.src);
  };
  return { portada: archivo("portada"), local: archivo("local"), detalle: archivo("detalle") };
}

/** Tres fotos como mucho, y solo las que están en el banco: la primera de cada uso. */
export function elegirFotos(sector: SectorId, direccion: Direccion): Foto[] {
  return fotosElegidas(sector, direccion, archivosPorDefecto(sector));
}

export function fotoPorUso(fotos: Foto[], uso: Foto["uso"]): Foto | null {
  return fotos.find((foto) => foto.uso === uso) ?? null;
}
