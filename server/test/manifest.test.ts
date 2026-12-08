import test from 'node:test';
import assert from 'node:assert/strict';
import { replaceText, scanPage, setSlot } from '../src/manifest.ts';

const PAGINA = `<!doctype html>
<html lang="es"><body>
<main>
<section data-block="hero" data-block-id="b1">
<h1 data-field="headline" data-field-type="text" data-field-max="70" data-demo="true">Abogados en Medellín</h1>
<a href="#cita" data-field="cta_primary" data-field-type="cta" data-demo="true">Pedir cita</a>
</section>
<section data-block="contacto" data-block-id="b7">
<a href="mailto:x@example.com" data-field="email" data-field-type="text" data-required="email" data-demo="true">x@example.com</a>
<dd data-required="address" data-demo="true">Calle 1</dd>
</section>
</main></body></html>`;

test('el scan lista bloques y slots con su tipo y su límite', () => {
  const scan = scanPage(PAGINA);
  assert.deepEqual(scan.bloques.map((b) => b.nombre), ['hero', 'contacto']);
  assert.deepEqual(scan.bloques[0]?.slots, ['headline', 'cta_primary']);
  const h1 = scan.slots.find((s) => s.slot === 'headline');
  assert.equal(h1?.tipo, 'text');
  assert.equal(h1?.max, 70);
  assert.equal(h1?.texto, 'Abogados en Medellín');
  assert.equal(h1?.bloque, 'b1');
});

test('todo dato de ejemplo queda en demo[] con su bloque y su valor', () => {
  const scan = scanPage(PAGINA);
  assert.equal(scan.demo.length, 4);
  const headline = scan.demo.find((d) => d.slot === 'headline');
  assert.equal(headline?.bloque, 'b1');
  assert.equal(headline?.valor, 'Abogados en Medellín');
  assert.equal(headline?.motivo, 'contenido de ejemplo');
});

test('los data-required salen como faltantes, una vez por campo', () => {
  const scan = scanPage(PAGINA);
  assert.deepEqual(scan.faltantes.map((f) => f.campo).sort(), ['address', 'email']);
  const email = scan.faltantes.find((f) => f.campo === 'email');
  assert.equal(email?.slot, 'email');
  assert.equal(email?.bloque, 'b7');
});

test('un campo faltante repetido se declara una sola vez', () => {
  const doble = PAGINA.replace('</main>', '<p data-required="email">otro</p></main>');
  const scan = scanPage(doble);
  assert.equal(scan.faltantes.filter((f) => f.campo === 'email').length, 1);
});

test('setSlot cambia el texto, quita la marca de demo y no toca el resto', () => {
  const res = setSlot(PAGINA, 'headline', 'Abogados de familia en Cali');
  assert.equal(res.cambios, 1);
  assert.match(res.html, /<h1 data-field="headline" data-field-type="text" data-field-max="70">Abogados de familia en Cali<\/h1>/);
  assert.doesNotMatch(res.html, /data-field="headline"[^>]*data-demo/);
  // el otro slot conserva su marca
  assert.match(res.html, /data-field="cta_primary"[^>]*data-demo="true"/);
});

test('setSlot con un slot que no existe no modifica nada', () => {
  const res = setSlot(PAGINA, 'no-existe', 'texto');
  assert.equal(res.cambios, 0);
  assert.equal(res.html, PAGINA);
});

test('setSlot no se come los slots hermanos', () => {
  const res = setSlot(PAGINA, 'cta_primary', 'Reservar');
  assert.match(res.html, />Reservar<\/a>/);
  assert.match(res.html, /data-field="headline"/);
  assert.match(res.html, /data-field="email"/);
});

test('replaceText reemplaza todas las apariciones', () => {
  const html = '<p>Medellín</p><p>Medellín</p>';
  assert.equal(replaceText(html, 'Medellín', 'Cali'), '<p>Cali</p><p>Cali</p>');
  assert.equal(replaceText(html, '', 'Cali'), html);
  assert.equal(replaceText(html, 'Bogotá', 'Cali'), html);
});
