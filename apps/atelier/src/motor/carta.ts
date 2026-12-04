// La carta del negocio: familias con sus platos y precios en pesos.
// La barra se pinta como lista de precios, nunca como tarjetas.
import type { Carta, Plato, SectorId } from "./tipos.ts";

const formateador = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/** 6000 → «6.000». Punto de miles colombiano, sin decimales. */
export function formatearPrecio(precio: number): string {
  return formateador.format(precio);
}

const CARTA_CAFETERIA: Carta = {
  familias: [
    {
      nombre: "Espresso",
      platos: [
        { nombre: "Espresso solo", descripcion: "Tueste de la casa, 30 ml", precio: 6000 },
        { nombre: "Cortado", descripcion: "Espresso con un dedo de leche", precio: 7000 },
      ],
    },
    {
      nombre: "Con leche",
      platos: [
        { nombre: "Capuchino", descripcion: "160 ml, espuma fina", precio: 9000 },
        { nombre: "Latte de panela", descripcion: "Leche entera y panela raspada", precio: 10000 },
      ],
    },
    {
      nombre: "Frío",
      platos: [
        { nombre: "Cold brew", descripcion: "Dieciocho horas en frío", precio: 11000 },
        { nombre: "Limonada de café", descripcion: "Con cáscara de limón", precio: 12000 },
      ],
    },
    {
      nombre: "Del horno",
      platos: [
        { nombre: "Croissant de mantequilla", descripcion: "Sale del horno a las 7", precio: 8000 },
        { nombre: "Pan de bono", descripcion: "Queso costeño", precio: 3500 },
      ],
    },
  ],
};

const CARTA_PANADERIA: Carta = {
  familias: [
    {
      nombre: "Del horno",
      platos: [
        { nombre: "Pan campesino", descripcion: "Masa madre, 900 g", precio: 12000 },
        { nombre: "Pan de yuca", descripcion: "Recién horneado", precio: 3000 },
      ],
    },
    {
      nombre: "Dulce",
      platos: [
        { nombre: "Torta de zanahoria", descripcion: "Porción", precio: 7000 },
        { nombre: "Buñuelo", descripcion: "Con queso costeño", precio: 2500 },
      ],
    },
  ],
};

const CARTA_RESTAURANTE: Carta = {
  familias: [
    {
      nombre: "Para empezar",
      platos: [
        { nombre: "Patacón con hogao", descripcion: "Plátano verde", precio: 9000 },
        { nombre: "Sopa de guandú", descripcion: "Con costilla", precio: 14000 },
      ],
    },
    {
      nombre: "De la cocina",
      platos: [
        { nombre: "Arroz con camarón", descripcion: "Camarón del Caribe", precio: 38000 },
        { nombre: "Pargo frito", descripcion: "Con coco y patacón", precio: 42000 },
      ],
    },
  ],
};

/** Carta de ejemplo por sector. Cocina y panadería tienen carta; el resto no. */
export function cartaPorSector(sector: SectorId): Carta {
  if (sector === "cafeteria") return CARTA_CAFETERIA;
  if (sector === "panaderia") return CARTA_PANADERIA;
  if (sector === "restaurante") return CARTA_RESTAURANTE;
  return { familias: [] };
}

export function platosDe(carta: Carta): Plato[] {
  const platos: Plato[] = [];
  for (const familia of carta.familias) {
    for (const plato of familia.platos) {
      platos.push(plato);
    }
  }
  return platos;
}

export function totalPlatos(carta: Carta): number {
  return platosDe(carta).length;
}
