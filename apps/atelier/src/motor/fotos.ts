// Fotos del plan: solo las que existen de verdad en `public/fotos/`, con su alt y su uso.
// Sin marcadores ni cajas de relleno: si un oficio no tiene foto verificada, el plan no
// lleva foto y el lienzo no pinta el hueco. Los créditos viven en `public/fotos/CREDITOS.md`.
import type { Direccion, Foto, SectorId, UsoFoto } from "./tipos.ts";

type FotoDeBanco = { archivo: string; alt: string };

/** Banco verificado. Los oficios que no están aquí no tienen foto todavía. */
const BANCO: Partial<Record<SectorId, Partial<Record<UsoFoto, FotoDeBanco>>>> = {
  cafeteria: {
    portada: {
      archivo: "hero-01.jpg",
      alt: "Interior de un café con suelo ajedrezado, barra y taburetes",
    },
    local: {
      archivo: "gallery-02.jpg",
      alt: "Café luminoso con mesas, sillas y cuadros en la pared",
    },
    detalle: {
      archivo: "hero-03.jpg",
      alt: "Sala de restaurante con techo de paneles y mesas de madera",
    },
  },
};

const PROPORCIONES: { uso: UsoFoto; proporcion: Foto["proporcion"] }[] = [
  { uso: "portada", proporcion: "7/5" },
  { uso: "local", proporcion: "1/1" },
  { uso: "detalle", proporcion: "4/3" },
];

/** Tres fotos como mucho, y solo las que están en el banco. */
export function elegirFotos(sector: SectorId, direccion: Direccion): Foto[] {
  const banco = BANCO[sector] ?? {};
  const fotos: Foto[] = [];
  for (const { uso, proporcion } of PROPORCIONES) {
    const foto = banco[uso];
    if (foto === undefined) continue;
    fotos.push({
      clave: `${direccion.id}-${uso}`,
      alt: foto.alt,
      src: `/fotos/${foto.archivo}`,
      proporcion,
      uso,
    });
  }
  return fotos;
}

export function fotoPorUso(fotos: Foto[], uso: Foto["uso"]): Foto | null {
  return fotos.find((foto) => foto.uso === uso) ?? null;
}
