/**
 * `npm run dev`: levanta la API en :3000 y Vite en :5173.
 * Vite hace de proxy de /api, /previews, /clientes y /temas, así que la app se abre en
 * http://localhost:5173 y las páginas de los previews las sirve el backend.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { buildServer } from './index.ts';

const PORT = Number(process.env.WEBDESIGN_PORT || 3000);
const WEB = path.resolve(import.meta.dirname, '../../web');

const app = buildServer({ logger: true });
await app.listen({ port: PORT, host: '0.0.0.0' });
console.log(`api en http://localhost:${PORT}`);

const vite = spawn('npm', ['--prefix', WEB, 'run', 'dev'], { stdio: 'inherit', env: process.env });

const cerrar = async () => {
  vite.kill('SIGTERM');
  await app.close();
  process.exit(0);
};
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
