// Dos adaptadores de búsqueda con el mismo resultado normalizado.
//
// Serper primero (devuelve Google). Brave de respaldo. Si no hay clave o falla,
// se pasa al siguiente. Si fallan los dos, se dice: nunca se rellenan referencias
// de la nada.

export const RESULTADO_VACIO = { motor: null, resultados: [], error: null };

const limpiar = (valor) => String(valor ?? '').trim();

function normalizar(lista, campoUrl, campoTitulo) {
  const salida = [];
  for (const item of Array.isArray(lista) ? lista : []) {
    const url = limpiar(item?.[campoUrl]);
    if (!/^https?:\/\//i.test(url)) continue;
    salida.push({ url, titulo: limpiar(item?.[campoTitulo]) || url });
  }
  return salida;
}

export async function buscarSerper({ q, clave, num = 10, fetchImpl = fetch, timeoutMs = 15_000 }) {
  if (!clave) return { ...RESULTADO_VACIO, error: 'sin clave de Serper' };
  const respuesta = await fetchImpl('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': clave, 'content-type': 'application/json' },
    body: JSON.stringify({ q, num, gl: 'co', hl: 'es' }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!respuesta.ok) throw new Error(`Serper ${respuesta.status}`);
  const datos = await respuesta.json();
  return { motor: 'serper', resultados: normalizar(datos.organic, 'link', 'title'), error: null };
}

export async function buscarBrave({ q, clave, num = 10, fetchImpl = fetch, timeoutMs = 15_000 }) {
  if (!clave) return { ...RESULTADO_VACIO, error: 'sin clave de Brave' };
  const url = new URL('https://api.search.brave.com/res/v1/web/search');
  url.searchParams.set('q', q);
  url.searchParams.set('count', String(num));
  const respuesta = await fetchImpl(url.toString(), {
    headers: { 'X-Subscription-Token': clave, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!respuesta.ok) throw new Error(`Brave ${respuesta.status}`);
  const datos = await respuesta.json();
  return {
    motor: 'brave',
    resultados: normalizar(datos?.web?.results, 'url', 'title'),
    error: null,
  };
}

export async function buscar(
  { q, num = 10, claves = {}, fetchImpl = fetch, timeoutMs = 15_000 }
) {
  const fallos = [];

  if (claves.serper) {
    try {
      const r = await buscarSerper({ q, clave: claves.serper, num, fetchImpl, timeoutMs });
      if (r.resultados.length) return r;
      fallos.push('Serper devolvió cero resultados');
    } catch (error) {
      fallos.push(`Serper falló (${error.message})`);
    }
  } else {
    fallos.push('Serper sin clave');
  }

  if (claves.brave) {
    try {
      const r = await buscarBrave({ q, clave: claves.brave, num, fetchImpl, timeoutMs });
      if (r.resultados.length) return r;
      fallos.push('Brave devolvió cero resultados');
    } catch (error) {
      fallos.push(`Brave falló (${error.message})`);
    }
  } else {
    fallos.push('Brave sin clave');
  }

  return { motor: null, resultados: [], error: fallos.join(' · ') };
}
