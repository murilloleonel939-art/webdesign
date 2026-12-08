// Fixture mínima con formulario, para la regla del formulario.
//
// La página real que se guardó como fixture no trae formulario: cotiza por
// WhatsApp. Esta página recoge el caso contrario, que sí aparece en el sector:
// un formulario de contacto que envía a un endpoint ajeno. Es reducida a
// propósito; no sustituye a la fixture de la página real.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HTML_CON_FORMULARIO = `<!doctype html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Contacto | Taller de ejemplo</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, sans-serif; color: #14181f; background: #ffffff; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 1.25rem 2rem; border-bottom: 1px solid #d8dde5; }
  header nav { display: flex; gap: 1.5rem; font-size: 0.8rem; letter-spacing: .08em; text-transform: uppercase; }
  main { max-width: 68rem; margin: 0 auto; padding: 3rem 2rem; display: grid; grid-template-columns: 1fr 1fr; gap: 2.5rem; }
  h1 { font-size: 2.4rem; margin: 0 0 1rem; }
  h2 { font-size: 1.5rem; margin: 0 0 .75rem; }
  form { display: grid; gap: .75rem; }
  input, textarea, button { font: inherit; padding: .6rem .7rem; border: 1px solid #c6ccd6; border-radius: .35rem; }
  button { background: #14181f; color: #ffffff; border: 0; }
  footer { border-top: 1px solid #d8dde5; padding: 2rem; font-size: .85rem; color: #5b6472; }
</style>
</head>
<body>
<header>
  <a href="/"><img src="https://taller-de-ejemplo.test/logo.png" alt="Logo Tenza Motos" style="height:36px"></a>
  <nav><a href="/">Inicio</a><a href="/servicios">Servicios</a><a href="/contacto">Contacto</a></nav>
  <a href="tel:+573001112233">300 111 2233</a>
</header>
<main>
  <section>
    <h1>Hablemos de tu moto</h1>
    <p>Escríbenos y te respondemos el mismo día. Atendemos en el sur de la ciudad.</p>
    <h2>Dónde estamos</h2>
    <p>Calle 9 # 12-40, Barrio Colombia</p>
    <p>Lun a Vie 8:00 am - 6:00 pm</p>
  </section>
  <section>
    <form action="https://formsubmit.example.com/f/tenza" method="post">
      <input type="text" name="nombre" placeholder="Nombre" required>
      <input type="email" name="correo" placeholder="Correo" required>
      <textarea name="mensaje" rows="4" placeholder="Mensaje"></textarea>
      <button type="submit">Enviar</button>
    </form>
  </section>
</main>
<footer>Tenza Motos © 2026 · Todos los derechos reservados</footer>
<script src="https://taller-de-ejemplo.test/app.js"></script>
</body>
</html>
`;

export function escribirFixtureConFormulario(directorio = os.tmpdir()) {
  const ruta = path.join(directorio, 'pagina-con-formulario.html');
  fs.writeFileSync(ruta, HTML_CON_FORMULARIO, 'utf8');
  return ruta;
}
