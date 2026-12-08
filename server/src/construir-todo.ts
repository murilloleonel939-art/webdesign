/**
 * Construye los 50 temas del catálogo y reporta, por tema, lo que dijo `sloplint --render`.
 *
 * Uso:
 *   npm run construir:todo              # los 50, respetando la caché de templates/
 *   npm run construir:todo -- kiln      # solo los slugs que se nombren
 *   npm run construir:todo -- --force   # reconstruye aunque la página exista
 *
 * Sale con código 1 si algún tema queda con FAIL: la puerta no se maquilla.
 */
import path from 'node:path';
import { catalogo } from './engine/catalogo.ts';
import { construirTema } from './engine/construir.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TEMPLATES_DIR = process.env.WEBDESIGN_TEMPLATES_DIR || path.join(ROOT, 'templates');

const args = process.argv.slice(2);
const force = args.includes('--force');
const pedidos = args.filter((a) => !a.startsWith('--'));

const temas = await catalogo();
const lista = pedidos.length ? temas.filter((t) => pedidos.includes(t.slug)) : temas;
if (!lista.length) {
  console.error(`no hay temas que construir: ${pedidos.join(', ')}`);
  process.exit(2);
}

const arranque = Date.now();
let fallos = 0;
const filas: string[] = [];

for (const [i, tema] of lista.entries()) {
  const n = temas.indexOf(tema) + 1;
  const etiqueta = `${String(n).padStart(2)}/${temas.length} ${tema.slug}`;
  try {
    const r = await construirTema(tema.slug, {
      templatesDir: TEMPLATES_DIR,
      force,
      n,
      total: temas.length,
    });
    const l = r.lint;
    const marca = l.fails === 0 ? 'ok ' : 'FAIL';
    const linea =
      `${etiqueta.padEnd(18)} ${tema.genero.padEnd(15)} ${r.oficio.padEnd(9)} ` +
      `${marca} ${l.fails} FAIL ${l.reflex} REFLEX ${l.warns} WARN ` +
      `${l.waived} WAIVED ${l.dismissed} DISMISSED · ${r.estado.padEnd(10)} ` +
      `· ${(r.ms / 1000).toFixed(1).padStart(5)}s` +
      (r.notas.length ? ` · ${r.notas.join('; ')}` : '');
    console.log(linea);
    filas.push(linea);
    if (l.fails > 0) fallos += 1;
  } catch (error) {
    fallos += 1;
    const mensaje = error instanceof Error ? error.message : String(error);
    console.error(`${etiqueta.padEnd(18)} ERROR ${mensaje}`);
    filas.push(`${etiqueta} ERROR ${mensaje.split('\n')[0]}`);
  }
}

const segundos = ((Date.now() - arranque) / 1000).toFixed(1);
const limpios = filas.filter((f) => /\sok\s+0 FAIL\s/.test(f)).length;
console.log('');
console.log(`total: ${lista.length} temas en ${segundos}s · ${limpios} en 0 FAIL · ${fallos} con problema`);
if (fallos) {
  console.error(`\n${fallos} tema(s) fuera del piso de calidad`);
  process.exit(1);
}
