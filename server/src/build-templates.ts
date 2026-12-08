/**
 * Genera los `manifest.json` de los 3 previews ancla y verifica que cada uno siga en
 * 0 FAIL y 0 REFLEX con `sloplint --render`. Sale con código 1 si alguno deja de estar limpio.
 *
 * Uso: npm run templates
 */
import { verificarTemplate } from './build.ts';
import { TEMAS } from './templates.ts';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TEMPLATES_DIR = process.env.WEBDESIGN_TEMPLATES_DIR || path.join(ROOT, 'templates');

let fallos = 0;
for (const tema of TEMAS) {
  try {
    const { report, manifest } = await verificarTemplate(TEMPLATES_DIR, tema.slug, { render: true });
    const linea = [
      `${tema.slug}: ${report.fails} FAIL`,
      `${report.reflex} REFLEX`,
      `${report.warns} WARN`,
      `${report.waived} WAIVED`,
      `${report.dismissed} DISMISSED`,
      `· ${manifest.demo.length} datos de ejemplo`,
      `· ${manifest.faltantes.length} faltantes`,
    ].join(' ');
    console.log(linea);
  } catch (error) {
    fallos += 1;
    console.error(`${tema.slug}: ${error instanceof Error ? error.message : String(error)}`);
    const findings = (error as { findings?: { gate: string; line: number; evidence: string }[] }).findings ?? [];
    for (const f of findings) console.error(`  ${f.gate} :${f.line} ${f.evidence}`);
  }
}

if (fallos) {
  console.error(`\n${fallos} preview(s) ancla fuera del piso de calidad`);
  process.exit(1);
}
console.log('\nlos 3 previews ancla están limpios');
