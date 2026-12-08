import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DICCIONARIO, promptDe, traducirBrief, traducirConceptos } from '../src/conceptos.ts';

/** Los `keywords` reales de los 50 temas, leídos del catálogo (solo lectura). */
const CATALOGO = JSON.parse(
  readFileSync('/root/.agents/skills/hallmark/references/themes/index.json', 'utf8'),
) as { themes: { slug: string; keywords: string[] }[] };
const KEYWORDS = new Set(CATALOGO.themes.flatMap((t) => t.keywords.map((k) => k.toLowerCase())));

const CERAMICA = {
  negocio: 'Barro Vivo',
  sector: 'taller de cerámica artesanal',
  ciudad: 'Medellín',
  oferta: 'clases semanales, venta de piezas hechas a mano',
  tono: 'soft' as const,
  cta: 'Reservar',
  material: 'Fotos del taller',
};

/**
 * Los mapeos que el arquitecto dejó como obligatorios, con el vocabulario **real** del catálogo:
 * el despacho y el restaurante pedían `hire`, `legal`, `menu`, `kitchen` y `visit`, que ningún
 * tema declara, así que el reparto no podía puntuar. Ahora piden palabras que sí existen.
 */
const OBLIGATORIOS: [string, string[]][] = [
  ['cerámica', ['ceramics', 'pottery']],
  ['abogado', ['family', 'practice', 'trust']],
  ['restaurante', ['food', 'wine', 'bar']],
  ['taller', ['workshop', 'handmade']],
  ['gimnasio', ['gym', 'training', 'fitness']],
];

test('los cinco conceptos obligatorios traducen al vocabulario del catálogo', () => {
  for (const [origen, esperados] of OBLIGATORIOS) {
    const { terminos } = traducirConceptos(origen);
    for (const t of esperados) {
      assert.ok(terminos.includes(t), `«${origen}» tiene que producir «${t}», produjo: ${terminos.join(', ') || 'nada'}`);
    }
  }
});

test('la traducción de cerámica no puede perder ceramics ni pottery', () => {
  const { terminos } = traducirConceptos('taller de cerámica artesanal, clases semanales');
  assert.ok(terminos.includes('ceramics'), `falta ceramics: ${terminos.join(', ')}`);
  assert.ok(terminos.includes('pottery'), `falta pottery: ${terminos.join(', ')}`);
});

test('la normalización ignora mayúsculas, acentos y plurales', () => {
  const base = traducirConceptos('cerámica').terminos;
  assert.deepEqual(traducirConceptos('CERÁMICA').terminos, base);
  assert.deepEqual(traducirConceptos('ceramica').terminos, base);
  assert.deepEqual(traducirConceptos('cerámicas').terminos, base);
  assert.deepEqual(traducirConceptos('  Cerámica  ').terminos, base);
});

test('un concepto con tilde y su forma sin tilde producen lo mismo', () => {
  assert.deepEqual(traducirConceptos('gimnasio').terminos, traducirConceptos('GIMNASIO').terminos);
  assert.deepEqual(traducirConceptos('odontología').terminos, traducirConceptos('odontologia').terminos);
  assert.ok(traducirConceptos('odontología').terminos.includes('clinic'));
});

test('el brief de cerámica produce un prompt en inglés, sin una sola palabra en español', () => {
  const traduccion = traducirBrief(CERAMICA);
  assert.equal(traduccion.reconocido, true);
  assert.equal(traduccion.aviso, null);
  assert.match(traduccion.prompt, /ceramics/);
  assert.match(traduccion.prompt, /pottery/);
  assert.doesNotMatch(traduccion.prompt, /[áéíóúñ]/i, 'el prompt no puede llevar acentos');
  assert.doesNotMatch(traduccion.prompt, /cer[aá]mica|taller|clases|piezas|artesanal|semanales/i);
  assert.match(traduccion.prompt, /^[a-z0-9 -]+$/, 'solo vocabulario del catálogo, en minúsculas');
});

test('el prompt no repite términos y respeta el orden en que aparecen', () => {
  const { prompt, terminos } = traducirBrief(CERAMICA);
  assert.equal(new Set(terminos).size, terminos.length, 'sin duplicados');
  assert.equal(prompt, terminos.join(' '));
  assert.ok(prompt.indexOf('workshop') >= 0);
});

test('traducir dos veces el mismo brief da exactamente lo mismo', () => {
  const a = traducirBrief(CERAMICA);
  const b = traducirBrief({ ...CERAMICA });
  assert.deepEqual(a, b);
});

test('cada coincidencia declara su clave y sus términos', () => {
  const { coincidencias } = traducirBrief(CERAMICA);
  assert.ok(coincidencias.length >= 3, `se esperaban varias coincidencias, hubo ${coincidencias.length}`);
  const ceramica = coincidencias.find((c) => c.clave === 'ceramica');
  assert.ok(ceramica, 'la clave ceramica tiene que aparecer tal cual, sin tilde');
  assert.deepEqual(ceramica.terminos, ['ceramics', 'pottery', 'studio']);
});

test('si no reconoce nada lo dice, no devuelve un mapeo vacío y silencioso', () => {
  const traduccion = traducirBrief({
    negocio: 'Zzz',
    sector: 'qqq',
    ciudad: 'Cali',
    oferta: 'zzz www',
    tono: 'soft' as const,
    cta: 'Ir',
    material: 'nada',
  });
  assert.equal(traduccion.reconocido, false);
  assert.deepEqual(traduccion.terminos, []);
  assert.equal(traduccion.prompt, '');
  assert.ok(traduccion.aviso && traduccion.aviso.length > 20, 'el aviso tiene que explicar que no hubo coincidencias');
  assert.match(traduccion.aviso ?? '', /sector|coincidencia/i);
});

test('si el contexto no se reconoce pero el sector sí, usa los términos del sector y lo dice', () => {
  const traduccion = traducirBrief({
    negocio: 'Zzz',
    sector: 'gimnasio',
    ciudad: 'Cali',
    oferta: 'zzz www',
    tono: 'soft' as const,
    cta: 'Ir',
    material: 'nada',
  });
  assert.equal(traduccion.reconocido, true);
  assert.equal(traduccion.soloSector, true);
  for (const t of ['gym', 'training', 'fitness']) assert.ok(traduccion.terminos.includes(t));
  assert.ok(traduccion.aviso, 'tiene que avisar que solo reconoció el sector');
});

test('cada término del diccionario existe en los keywords reales del catálogo', () => {
  const inventados: string[] = [];
  for (const [clave, terminos] of Object.entries(DICCIONARIO)) {
    for (const t of terminos) {
      if (!KEYWORDS.has(t.toLowerCase())) inventados.push(`${clave} → ${t}`);
    }
  }
  assert.deepEqual(inventados, [], `términos que ningún tema declara: ${inventados.join(' · ')}`);
});

test('el despacho jurídico traduce a vocabulario que puntúa de verdad', () => {
  const { terminos } = traducirConceptos('despacho jurídico de familia, divorcios y custodia');
  for (const t of ['family', 'practice', 'trust']) {
    assert.ok(terminos.includes(t), `falta «${t}»: ${terminos.join(', ')}`);
  }
  // y todo lo que se manda a `deal` es vocabulario del catálogo
  for (const t of terminos) assert.ok(KEYWORDS.has(t), `«${t}» no está en el catálogo`);
});

test('el diccionario es editable y toda clave normaliza a minúsculas sin tilde', () => {
  const claves = Object.keys(DICCIONARIO);
  assert.ok(claves.length >= 40, `el diccionario tiene ${claves.length} claves, parece incompleto`);
  for (const clave of claves) {
    assert.equal(clave, clave.toLowerCase(), `la clave «${clave}» tiene que ir en minúsculas`);
    assert.doesNotMatch(clave, /[áéíóúñ]/, `la clave «${clave}» tiene que ir sin tildes`);
    assert.ok(DICCIONARIO[clave]!.length > 0, `la clave «${clave}» no puede quedar vacía`);
  }
});

test('promptDe limpia y une: nada de comas ni de espacios de más', () => {
  assert.equal(promptDe(['ceramics', 'pottery']), 'ceramics pottery');
  assert.equal(promptDe([]), '');
  assert.equal(promptDe(['studio', 'studio']), 'studio');
});
