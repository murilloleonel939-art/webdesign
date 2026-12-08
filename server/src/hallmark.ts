import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/** Rutas absolutas del skill instalado. No se adivinan: se declaran aquí y solo aquí. */
export const HALLMARK = {
  dir: '/root/.agents/skills/hallmark',
  theme: '/root/.agents/skills/hallmark/scripts/theme.mjs',
  lint: '/root/.agents/skills/hallmark/scripts/sloplint.mjs',
} as const;

/**
 * El tier `--render` de sloplint necesita Chromium y puppeteer-core.
 * Como corremos como root, Chromium exige --no-sandbox: lo pone el envoltorio
 * /root/.local/bin/chrome-nosandbox, así el skill se puede actualizar sin parches.
 */
export const RENDER_ENV = {
  CHROME_PATH: '/root/.local/bin/chrome-nosandbox',
  HALLMARK_PUPPETEER: '/root/.npm-global/lib/node_modules/puppeteer-core',
} as const;

const TIMEOUT_MS = 120_000;

export type RunResult = {
  stdout: string;
  stderr: string;
  code: number;
};

export function renderEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...process.env, ...RENDER_ENV, ...extra };
}

function run(
  script: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [script, ...args],
      {
        cwd: opts.cwd,
        env: renderEnv(opts.env),
        timeout: TIMEOUT_MS,
        maxBuffer: 24 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        // exit code 1 con hallazgos de lint no es un fallo del proceso: lo parsea el llamador
        if (error && typeof error.code === 'string') {
          reject(new Error(`no se pudo ejecutar ${path.basename(script)}: ${error.message}`));
          return;
        }
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
        resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), code });
      },
    );
  });
}

/* ------------------------------------------------------------------ theme.mjs */

export type DealtTheme = {
  name: string;
  slug: string;
  genre: string;
  posture: string;
  paper: { band: string; L: number; hue: number };
  display: { class: string; face: string };
  accent: { band: string; hue: number };
  keywords: string[];
  material: string;
  file: string;
  photo: string;
  pictured: string;
  picture: string;
  fit: number;
  hits: string[];
};

export type Deal = {
  seed: string;
  genre: string;
  deal: DealtTheme[];
  avoided: string[];
};

/** `theme.mjs deal`: reparte 3 temas del catálogo para un género y un prompt. */
export async function deal(genre: string, prompt: string, opts: { n?: number } = {}): Promise<Deal> {
  const args = ['deal', '--genre', genre, '--prompt', prompt, '--json'];
  if (opts.n) args.push('--n', String(opts.n));
  const { stdout, stderr } = await run(HALLMARK.theme, args);
  try {
    return JSON.parse(stdout) as Deal;
  } catch {
    throw new Error(`theme.mjs deal devolvió algo que no es JSON: ${stdout.slice(0, 200)}${stderr ? ` / ${stderr.slice(0, 200)}` : ''}`);
  }
}

export type Draw = {
  seed: string;
  material: string;
  job: string;
  shapes: string[];
  hero: string;
  nav: string;
  footer: string;
  opener: string;
  skip: string[];
  lead: string;
  action: string;
  native: string[];
  close: string;
};

/** `theme.mjs draw`: reparte la anatomía (forma, hero, nav, pie) y evita que dos builds converjan. */
export async function draw(
  material: 'photo' | 'product' | 'words',
  job: string,
  themeSlug: string,
  opts: { seed?: string } = {},
): Promise<Draw> {
  const args = [
    'draw',
    '--material', material,
    '--job', job,
    '--theme', themeSlug,
    '--json',
  ];
  // el mismo seed devuelve la misma anatomía: el motor es reproducible
  if (opts.seed) args.push('--seed', opts.seed);
  const { stdout } = await run(HALLMARK.theme, args);
  try {
    return JSON.parse(stdout) as Draw;
  } catch {
    throw new Error(`theme.mjs draw devolvió algo que no es JSON: ${stdout.slice(0, 200)}`);
  }
}

/** `theme.mjs scaffold`: escribe tokens.css y base.css del tema en `dir`. */
export async function scaffold(themeSlug: string, dir: string, dealt?: string): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const args = ['scaffold', themeSlug];
  if (dealt) args.push('--dealt', dealt);
  const { stdout } = await run(HALLMARK.theme, args, { cwd: dir });
  const made = ['tokens.css', 'base.css'].map((f) => path.join(dir, f));
  for (const f of made) if (!existsSync(f)) throw new Error(`scaffold no escribió ${f}: ${stdout.slice(0, 200)}`);
  return made;
}

/** `theme.mjs photos`: elige (y opcionalmente descarga) fotos con licencia y crédito. */
export async function photos(
  subjects: string[],
  opts: { theme?: string; n?: number; orient?: 'landscape' | 'portrait' | 'square'; save?: string } = {},
): Promise<unknown> {
  const args = ['photos', ...subjects, '--json'];
  if (opts.theme) args.push('--theme', opts.theme);
  if (opts.n) args.push('--n', String(opts.n));
  if (opts.orient) args.push('--orient', opts.orient);
  if (opts.save) args.push('--save', opts.save);
  const { stdout } = await run(HALLMARK.theme, args);
  return JSON.parse(stdout);
}

/* ----------------------------------------------------------------- sloplint */

export type LintGrade = 'FAIL' | 'REFLEX' | 'WARN' | 'WAIVED' | 'DISMISSED' | 'ANSWERED' | 'NOTE' | 'WAIVER';

export type LintFinding = {
  grade: LintGrade;
  gate: string;
  file: string;
  line: number;
  evidence: string;
  fix: string;
};

export type LintReport = {
  file: string;
  findings: LintFinding[];
  fails: number;
  reflex: number;
  warns: number;
  waived: number;
  dismissed: number;
  render: string | null;
};

const FINDING = /^\s{2}(FAIL|REFLEX|WARN|WAIVED|DISMISSED|ANSWERED|NOTE|WAIVER)\s+([A-Za-z]?\d+[a-z]?)\s+:(\d+)\s?(.*)$/;

/** `sloplint.mjs --render`: 0 FAIL obligatorio, REFLEX se corrige o se renuncia por escrito. */
export async function lint(
  file: string,
  opts: { genre?: string; render?: boolean; stage?: 'hero' | 'page' } = {},
): Promise<LintReport> {
  const args = [file, '--json'];
  if (opts.genre) args.push('--genre', opts.genre);
  if (opts.render) args.push('--render');
  if (opts.stage) args.push('--stage', opts.stage);

  // --json existe en sloplint; si su forma cambia, caemos al parseo de texto
  const json = await run(HALLMARK.lint, args);
  const parsed = tryJsonReport(json.stdout);
  if (parsed) return parsed;

  const text = await run(HALLMARK.lint, args.filter((a) => a !== '--json'));
  return parseTextReport(text.stdout + text.stderr, file);
}

function tryJsonReport(stdout: string): LintReport | null {
  const start = stdout.indexOf('{');
  if (start < 0) return null;
  try {
    const data = JSON.parse(stdout.slice(start)) as {
      findings?: LintFinding[];
      files?: { file: string; findings?: LintFinding[] }[];
      results?: { file: string; findings?: LintFinding[] }[];
      summary?: Record<string, unknown>;
      render?: string;
    };

    // forma actual del skill: `findings` plano, con el archivo en cada hallazgo
    if (Array.isArray(data.findings)) {
      const findings = data.findings.map((f) => ({ ...f, file: f.file ?? '' }));
      const html = findings.find((f) => f.file.endsWith('.html'))?.file ?? findings[0]?.file ?? '';
      // `summary.render` trae el estado del tier ("ran"), no una ruta: se copia si es texto
      const render =
        typeof data.render === 'string'
          ? data.render
          : typeof data.summary?.['render'] === 'string'
            ? (data.summary['render'] as string)
            : null;
      return tally(findings, html, render);
    }

    const rows = data.files ?? data.results;
    if (!Array.isArray(rows)) return null;
    const findings = rows.flatMap((r) => (r.findings ?? []).map((f) => ({ ...f, file: r.file })));
    return tally(findings, rows[0]?.file ?? '', data.render ?? null);
  } catch {
    return null;
  }
}

export function parseTextReport(output: string, file: string): LintReport {
  const findings: LintFinding[] = [];
  let render: string | null = null;
  for (const line of output.split('\n')) {
    if (/^render tier:/.test(line.trim())) render = line.trim();
    const m = FINDING.exec(line);
    if (!m) continue;
    findings.push({
      grade: (m[1] ?? 'FAIL') as LintGrade,
      gate: m[2] ?? '',
      file,
      line: Number(m[3] ?? 0),
      evidence: (m[4] ?? '').trim(),
      fix: '',
    });
  }
  return tally(findings, file, render);
}

function tally(findings: LintFinding[], file: string, render: string | null): LintReport {
  const count = (g: LintGrade) => findings.filter((f) => f.grade === g).length;
  return {
    file,
    findings,
    fails: count('FAIL'),
    reflex: count('REFLEX'),
    warns: count('WARN'),
    waived: count('WAIVED'),
    dismissed: count('DISMISSED'),
    render,
  };
}

/** Devuelve el stamp (primer bloque `/* Hallmark ·`) tal como queda en el CSS. */
export async function readStamp(cssPath: string): Promise<string> {
  const css = await readFile(cssPath, 'utf8');
  const head = css.split('\n').slice(0, 40).join('\n');
  const lines = head.split('\n');
  const out: string[] = [];
  let started = false;
  for (const line of lines) {
    if (!started && /^\/\*\s*Hallmark\s*·/.test(line)) started = true;
    if (!started) continue;
    out.push(line.replace(/^\s*\/?\*+\s?/, '').replace(/\s*\*\/$/, '').trim());
    if (line.includes('*/')) break;
  }
  return out.join(' · ');
}
