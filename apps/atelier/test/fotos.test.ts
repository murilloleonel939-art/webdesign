// Pruebas del banco de fotos por oficio (docs/FOTOS.md). La tabla del doc es la orden:
// todo oficio con banco tiene sus tres fotos en el disco, ninguna se inventa el alt,
// y todo archivo que un plan pueda servir está en la lista blanca `ARCHIVO_FOTO`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import {
  DIRECCIONES,
  candidatasPorUso,
  direccionPara,
  elegirFotos,
  nombreDeArchivo,
} from "../src/motor/index.ts";
import type { SectorId } from "../src/motor/index.ts";

/** La tabla de docs/FOTOS.md, en su orden. `bienestar` no está: va sin foto a propósito. */
const CON_BANCO: SectorId[] = [
  "cafeteria",
  "restaurante",
  "panaderia",
  "artesania",
  "taller",
  "obra",
  "servicio-tecnico",
  "belleza",
  "clinica",
  "negocio-local",
];

const SERVIDOR = new URL("../src/server.ts", import.meta.url);

/** Los nombres que declara `ARCHIVO_FOTO` en `src/server.ts`, leídos del fuente. */
function archivosEnListaBlanca(): string[] {
  const fuente = readFileSync(SERVIDOR, "utf8");
  const inicio = fuente.indexOf("const ARCHIVO_FOTO");
  assert.ok(inicio >= 0, "server.ts declara ARCHIVO_FOTO");
  const bloque = fuente.slice(inicio, fuente.indexOf("]);", inicio));
  return [...bloque.matchAll(/"([^"]+)"/g)].map((coincidencia) => coincidencia[1] ?? "");
}

/** Origen de cada archivo servido (tabla de docs/FOTOS.md y fase 1c de la biblioteca). */
const ORIGEN: Record<string, string> = {
  "hero-01.jpg": "hosteleria/hero-01.jpg",
  "gallery-02.jpg": "hosteleria/gallery-02.jpg",
  "hero-03.jpg": "hosteleria/hero-03.jpg",
  "restaurante-portada.jpg": "hosteleria/hero-02.jpg",
  "restaurante-local.jpg": "hosteleria/gallery-05.jpg",
  "restaurante-detalle.jpg": "hosteleria/gallery-06.jpg",
  "panaderia-portada.jpg": "hosteleria/hero-01.jpg",
  "panaderia-local.jpg": "comercio/gallery-03.jpg",
  "panaderia-detalle.jpg": "hosteleria/gallery-06.jpg",
  "artesania-portada.jpg": "taller/hero-07.jpg",
  "artesania-local.jpg": "taller/gallery-08.jpg",
  "artesania-detalle.jpg": "taller/gallery-05.jpg",
  "taller-portada.jpg": "taller/hero-05.jpg",
  "taller-local.jpg": "taller/gallery-09.jpg",
  "taller-detalle.jpg": "taller/gallery-01.jpg",
  "obra-portada.jpg": "taller/hero-01.jpg",
  "obra-local.jpg": "taller/gallery-02.jpg",
  "obra-detalle.jpg": "taller/gallery-03.jpg",
  "servicio-tecnico-portada.jpg": "taller/hero-02.jpg",
  "servicio-tecnico-local.jpg": "taller/gallery-06.jpg",
  "servicio-tecnico-detalle.jpg": "taller/gallery-07.jpg",
  "belleza-portada.jpg": "belleza/hero-01.jpg",
  "belleza-local.jpg": "belleza/gallery-05.jpg",
  "belleza-detalle.jpg": "belleza/gallery-07.jpg",
  "clinica-portada.jpg": "salud/hero-04.jpg",
  "clinica-local.jpg": "salud/gallery-05.jpg",
  "clinica-detalle.jpg": "salud/gallery-09.jpg",
  "negocio-local-portada.jpg": "comercio/hero-06.jpg",
  "negocio-local-local.jpg": "comercio/gallery-02.jpg",
  "negocio-local-detalle.jpg": "comercio/gallery-08.jpg",
  "cafeteria-portada-3.jpg": "hosteleria/hero-06.jpg",
  "cafeteria-local-2.jpg": "hosteleria/gallery-01.jpg",
  "cafeteria-local-3.jpg": "hosteleria/gallery-03.jpg",
  "cafeteria-detalle-2.jpg": "hosteleria/gallery-07.jpg",
  "cafeteria-detalle-3.jpg": "hosteleria/gallery-08.jpg",
  "restaurante-portada-2.jpg": "hosteleria/hero-05.jpg",
  "restaurante-local-2.jpg": "hosteleria/gallery-04.jpg",
  "belleza-portada-2.jpg": "belleza/hero-04.jpg",
  "belleza-portada-3.jpg": "belleza/hero-05.jpg",
  "belleza-local-2.jpg": "belleza/gallery-01.jpg",
  "belleza-local-3.jpg": "belleza/gallery-09.jpg",
  "belleza-detalle-2.jpg": "belleza/gallery-08.jpg",
  "belleza-detalle-3.jpg": "belleza/gallery-06.jpg",
  "clinica-portada-2.jpg": "salud/hero-01.jpg",
  "clinica-portada-3.jpg": "salud/hero-02.jpg",
  "clinica-local-2.jpg": "salud/gallery-08.jpg",
  "clinica-local-3.jpg": "salud/gallery-07.jpg",
  "clinica-detalle-2.jpg": "salud/gallery-01.jpg",
  "clinica-detalle-3.jpg": "salud/gallery-02.jpg",
  "negocio-local-portada-2.jpg": "comercio/hero-07.jpg",
  "negocio-local-portada-3.jpg": "comercio/hero-04.jpg",
  "negocio-local-local-2.jpg": "comercio/gallery-07.jpg",
  "negocio-local-local-3.jpg": "comercio/gallery-01.jpg",
  "negocio-local-detalle-2.jpg": "comercio/gallery-09.jpg",
  "negocio-local-detalle-3.jpg": "comercio/gallery-05.jpg",
  "taller-portada-2.jpg": "taller/hero-04.jpg",
  "taller-portada-3.jpg": "taller/hero-06.jpg",
};

test("todo oficio con banco tiene sus tres fotos en el disco", () => {
  for (const sector of CON_BANCO) {
    const fotos = elegirFotos(sector, direccionPara(sector));
    assert.deepEqual(
      fotos.map((foto) => foto.uso),
      ["portada", "local", "detalle"],
      `${sector} no trae portada, local y detalle`,
    );
    for (const foto of fotos) {
      assert.ok(foto.alt.length > 10, `${sector}: ${foto.src} sin alt del manifiesto`);
      assert.ok(
        existsSync(new URL(`../public${foto.src}`, import.meta.url)),
        `${sector}: ${foto.src} no está en public/fotos`,
      );
    }
  }
});

test("bienestar no tiene banco y no inventa fotos", () => {
  assert.deepEqual(elegirFotos("bienestar", DIRECCIONES.sala), []);
});

test("todo src de foto de un plan está en ARCHIVO_FOTO", () => {
  const listaBlanca = archivosEnListaBlanca();
  assert.ok(listaBlanca.length > 0, "la lista blanca no está vacía");
  for (const sector of CON_BANCO) {
    for (const foto of elegirFotos(sector, direccionPara(sector))) {
      assert.ok(
        listaBlanca.includes(nombreDeArchivo(foto.src)),
        `${sector}: ${nombreDeArchivo(foto.src)} no está en ARCHIVO_FOTO`,
      );
    }
  }
});

test("ARCHIVO_FOTO no sirve archivos que ningún plan usa", () => {
  const servidos = new Set<string>();
  for (const sector of [...CON_BANCO, "bienestar" as SectorId]) {
    for (const foto of elegirFotos(sector, direccionPara(sector))) {
      servidos.add(nombreDeArchivo(foto.src));
    }
    // La biblioteca del popover sirve las candidatas: también cuentan.
    for (const lista of Object.values(candidatasPorUso(sector))) {
      for (const candidata of lista) servidos.add(nombreDeArchivo(candidata.src));
    }
  }
  for (const archivo of archivosEnListaBlanca()) {
    assert.ok(servidos.has(archivo), `${archivo} está en ARCHIVO_FOTO y no lo usa nadie`);
  }
});

test("los alts son los del manifiesto, no una descripción de memoria", () => {
  const manifiesto = JSON.parse(
    readFileSync(new URL("../../../deploy/photo-bank/unsplash/manifest.json", import.meta.url), "utf8"),
  ) as { photos: { file: string; alt: string }[] };
  const porArchivo = new Map(manifiesto.photos.map((foto) => [foto.file, foto.alt]));


  for (const sector of CON_BANCO) {
    for (const foto of elegirFotos(sector, direccionPara(sector))) {
      const archivo = nombreDeArchivo(foto.src);
      const origen = ORIGEN[archivo];
      assert.ok(origen !== undefined, `${archivo} no está en la tabla de docs/FOTOS.md`);
      assert.equal(foto.alt, porArchivo.get(origen), `${archivo}: el alt no es el del manifiesto`);
    }
  }
});

const USOS_BANCO = ["portada", "local", "detalle"] as const;

test("cada uso tiene tres candidatas distintas, con fichero real y en ARCHIVO_FOTO", () => {
  const listaBlanca = archivosEnListaBlanca();
  for (const sector of CON_BANCO) {
    const candidatas = candidatasPorUso(sector);
    assert.deepEqual(Object.keys(candidatas).sort(), [...USOS_BANCO].sort());
    for (const uso of USOS_BANCO) {
      const lista = candidatas[uso];
      assert.equal(lista.length, 3, `${sector}/${uso}: la biblioteca ofrece tres fotos`);
      const srcs = lista.map((candidata) => candidata.src);
      assert.equal(new Set(srcs).size, 3, `${sector}/${uso}: hay candidatas repetidas`);
      for (const candidata of lista) {
        assert.ok(candidata.alt.length > 10, `${sector}/${uso}: ${candidata.src} sin alt`);
        assert.ok(
          listaBlanca.includes(nombreDeArchivo(candidata.src)),
          `${sector}/${uso}: ${nombreDeArchivo(candidata.src)} no está en ARCHIVO_FOTO`,
        );
        assert.ok(
          existsSync(new URL(`../public${candidata.src}`, import.meta.url)),
          `${sector}/${uso}: ${candidata.src} no está en public/fotos`,
        );
      }
    }
  }
});

test("bienestar no tiene candidatas: las tres listas salen vacías", () => {
  assert.deepEqual(candidatasPorUso("bienestar"), { portada: [], local: [], detalle: [] });
});

test("la primera candidata es exactamente la foto que el plan ya elige", () => {
  for (const sector of CON_BANCO) {
    const candidatas = candidatasPorUso(sector);
    for (const foto of elegirFotos(sector, direccionPara(sector))) {
      const primera = candidatas[foto.uso][0];
      assert.ok(primera !== undefined, `${sector}/${foto.uso}: la biblioteca no abre con la foto del plan`);
      assert.equal(primera.src, foto.src, `${sector}/${foto.uso}: cambió la foto del plan`);
      assert.equal(primera.alt, foto.alt, `${sector}/${foto.uso}: cambió el alt del plan`);
    }
  }
});

test("los alts de la biblioteca son los del manifiesto, no una descripción de memoria", () => {
  const manifiesto = JSON.parse(
    readFileSync(new URL("../../../deploy/photo-bank/unsplash/manifest.json", import.meta.url), "utf8"),
  ) as { photos: { file: string; alt: string }[] };
  const porArchivo = new Map(manifiesto.photos.map((foto) => [foto.file, foto.alt]));

  for (const sector of CON_BANCO) {
    for (const lista of Object.values(candidatasPorUso(sector))) {
      for (const candidata of lista) {
        const archivo = nombreDeArchivo(candidata.src);
        const origen = ORIGEN[archivo];
        assert.ok(origen !== undefined, `${archivo} no tiene origen en el manifiesto`);
        assert.equal(candidata.alt, porArchivo.get(origen), `${archivo}: el alt no es el del manifiesto`);
      }
    }
  }
});
