// Cierre de servidores de prueba con limite de tiempo.
//
// `server.close()` solo deja de aceptar conexiones nuevas: con las keep-alive
// que abre `fetch` la promesa puede no resolver nunca. Como la suite corre con
// `--test-concurrency=1`, un cierre que no llega congela la suite entera sin
// mensaje. Se cortan las conexiones, se espera el cierre real y, si a los 5 s no
// llego, se lanza un error para que la prueba se ponga roja. No se avisa por
// stderr ni se toca `exitCode`: un aviso dejaria la prueba verde y engañosa en CI,
// y un teardown que no cierra es un fallo real, no un ruido que se ignora.

export const CIERRE_TIMEOUT_MS = 5_000;

export async function cerrarServidor(server, { timeoutMs = CIERRE_TIMEOUT_MS } = {}) {
  if (!server || !server.listening) return;
  server.closeAllConnections();
  let temporizador;
  const vencido = new Promise((resolve) => {
    temporizador = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  try {
    const resultado = await Promise.race([
      new Promise((resolve) => server.close(() => resolve("cerrado"))),
      vencido,
    ]);
    if (resultado === "timeout") {
      throw new Error(
        `cerrarServidor: el servidor no cerró en ${timeoutMs / 1000} s — fallo de teardown`,
      );
    }
  } finally {
    clearTimeout(temporizador);
  }
}
