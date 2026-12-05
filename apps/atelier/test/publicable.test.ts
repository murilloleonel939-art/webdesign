// Validación del plan publicable, en funciones puras del motor. El servidor las usa
// para decidir el 400 de `/api/publicar`; aquí se prueban sin levantar el servidor.
import { test } from "node:test";
import assert from "node:assert/strict";

import { esFotoValida, sonCandidatasValidas, urlEnlaceSegura } from "../src/motor/index.ts";

function foto(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    clave: "tostado-portada",
    alt: "Fachada del local con toldo verde",
    src: "/fotos/hero-01.jpg",
    proporcion: "7/5",
    uso: "portada",
    ...extra,
  };
}

test("esFotoValida acepta una foto correcta y una sin src asignado", () => {
  assert.equal(esFotoValida(foto()), true);
  assert.equal(esFotoValida(foto({ src: "", video: true, poster: "" })), true, "sin src es válida");
  assert.equal(esFotoValida(foto({ video: true, poster: "/fotos/hero-01.jpg" })), true, "poster local");
});

test("esFotoValida rechaza src y poster que no pasan urlMedioSegura", () => {
  assert.equal(esFotoValida(foto({ src: "javascript:alert(1)" })), false, "src javascript:");
  assert.equal(esFotoValida(foto({ video: true, poster: "javascript:alert(1)" })), false, "poster javascript:");
  assert.equal(esFotoValida(foto({ poster: "/fotos/../package.json" })), false, "poster con ..");
  assert.equal(esFotoValida(foto({ src: "ftp://no-permitido.com/x.jpg" })), false, "src ftp: no permitida");
});

test("esFotoValida rechaza alt con controles o de más de 160 caracteres", () => {
  assert.equal(esFotoValida(foto({ alt: "normal\u0000con\u0007control" })), false, "alt con controles");
  assert.equal(esFotoValida(foto({ alt: "x".repeat(161) })), false, "alt de 161");
  assert.equal(esFotoValida(foto({ alt: "x".repeat(160) })), true, "alt de 160 justo pasa");
  assert.equal(esFotoValida(foto({ alt: 42 })), false, "alt que no es texto");
});

test("esFotoValida exige `video` booleano si viene", () => {
  assert.equal(esFotoValida(foto({ video: true })), true);
  assert.equal(esFotoValida(foto({ video: false })), true);
  assert.equal(esFotoValida(foto({ video: "sí" })), false, "video cadena");
  assert.equal(esFotoValida(foto({ video: 1 })), false, "video número");
});

test("esFotoValida rechaza lo que no es una foto", () => {
  assert.equal(esFotoValida(null), false);
  assert.equal(esFotoValida([]), false, "un array no es una foto");
  assert.equal(esFotoValida("foto"), false);
  assert.equal(esFotoValida({ clave: "x" }), false, "faltan campos");
});

test("sonCandidatasValidas acepta hasta 12 y rechaza 13", () => {
  assert.equal(sonCandidatasValidas([]), true, "sin candidatas es válido");
  assert.equal(sonCandidatasValidas([{ src: "/fotos/hero-01.jpg", alt: "fachada" }]), true);
  const doce = Array.from({ length: 12 }, () => ({ src: "/fotos/hero-01.jpg", alt: "" }));
  assert.equal(sonCandidatasValidas(doce), true, "12 candidatas pasan");
  const trece = Array.from({ length: 13 }, () => ({ src: "/fotos/hero-01.jpg", alt: "" }));
  assert.equal(sonCandidatasValidas(trece), false, "13 no");
});

test("sonCandidatasValidas rechaza src insegura y forma rara", () => {
  assert.equal(sonCandidatasValidas([{ src: "javascript:alert(1)", alt: "" }]), false, "src javascript:");
  assert.equal(sonCandidatasValidas([{ src: "/fotos/hero-01.jpg" }]), false, "sin alt");
  assert.equal(sonCandidatasValidas([null]), false, "null no es candidata");
  assert.equal(sonCandidatasValidas("nada"), false, "una cadena no es lista");
});

test("urlEnlaceSegura acepta https, tel, mailto y anclas reales", () => {
  assert.equal(urlEnlaceSegura("https://wa.me/573002147788"), true, "https de WhatsApp");
  assert.equal(urlEnlaceSegura("https://www.google.com/maps/search/?api=1&query=x"), true, "https del mapa");
  assert.equal(urlEnlaceSegura("tel:+573002147788"), true, "tel:");
  assert.equal(urlEnlaceSegura("mailto:hola@cafe.example"), true, "mailto:");
  for (const ancla of ["#carta", "#local", "#horario", "#frase", "#cierre"]) {
    assert.equal(urlEnlaceSegura(ancla), true, `el ancla real ${ancla} no pasa`);
  }
});

test("urlEnlaceSegura rechaza esquemas peligrosos, rutas y anclas inventadas", () => {
  assert.equal(urlEnlaceSegura("javascript:alert(1)"), false, "javascript:");
  assert.equal(urlEnlaceSegura("  JaVaScRiPt:alert(1)"), false, "javascript: con mayúsculas y espacios");
  assert.equal(urlEnlaceSegura("data:text/html;base64,PHNjcmlwdD4="), false, "data:");
  assert.equal(urlEnlaceSegura("//evil.com/x"), false, "//host es esquema relativo");
  assert.equal(urlEnlaceSegura("/p/otro-sitio"), false, "ruta relativa");
  assert.equal(urlEnlaceSegura("otro-sitio"), false, "ruta sin barra");
  assert.equal(urlEnlaceSegura(""), false, "vacía");
  assert.equal(urlEnlaceSegura("   "), false, "solo espacios");
  assert.equal(urlEnlaceSegura("#inventada"), false, "ancla que no existe en la página");
  assert.equal(urlEnlaceSegura("#"), false, "ancla sola");
  assert.equal(urlEnlaceSegura("ftp://no-permitido.example/x"), false, "ftp:");
  assert.equal(urlEnlaceSegura("http://sin-tls.example"), false, "http: sin TLS");
});
