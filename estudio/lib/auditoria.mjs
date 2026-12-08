// Auditoría de invención.
//
// La regla del proyecto es una: lo que el brief no trae, no se imprime. Esta
// comprobación es la que la hace cumplir. No juzga estilo; busca exactamente lo
// que se inventa cuando un modelo escribe una landing: cifras, años, testimonios
// y promesas.

// Campos que se imprimen como prosa. Los datos de contacto no entran: no los
// escribe el modelo.
const CAMPOS_DE_TEXTO = [
  'propuesta.titular',
  'propuesta.entradilla',
  'propuesta.nota',
  'areas[].titulo',
  'areas[].problema',
  'areas[].puntos[].titulo',
  'areas[].puntos[].texto',
  'proceso.titulo',
  'proceso.pasos[].titulo',
  'proceso.pasos[].texto',
  'alcance.titulo',
  'alcance.parrafo',
  'consulta.titulo',
  'consulta.bajada',
  'aviso.titulo',
  'aviso.parrafo',
  'seo.titulo',
  'seo.descripcion',
  'direccion_diseno.frase',
  'direccion_diseno.por_que',
  'fotos[].alt',
  'fotos[].pie',
];

const TESTIMONIO =
  /\b(dice que|dijo que|nos recomiendan?|testimonio|opini[oó]n de|clientes satisfechos|rese[ñn]as?|valoraci[oó]n de|★|excelente servicio|nos eligieron)\b/i;
const PROMESA = /\b(garantizamos|garantizado|el mejor del|n[uú]mero 1|primero en|100 ?%|resultados asegurados)\b/i;
// La cifra va dentro de la coincidencia cuando la hay ("20 años de
// experiencia", "desde 2019", "más de 3 clientes"): así se puede comparar con lo
// que dijo el cliente. "años de experiencia" sin número —o con el número escrito
// con letra— no tiene nada que comparar y se rechaza.
const EXPERIENCIA = /\b(\d+\s*a[ñn]os de experiencia|a[ñn]os de experiencia|desde \d{4}|m[aá]s de \d+ (casos|clientes|a[ñn]os))\b/i;
// Unidades generales: sirven para cualquier sector. Antes la lista incluía
// "expedientes" y "abogados", que solo tienen sentido en un despacho y dejaban
// pasar una cifra inventada en cualquier otro negocio.
const CIFRA_CON_UNIDAD = /\b\d+\s*(%|por ciento|a[ñn]os?|casos?|clientes?|millones?|mil)\b/i;

// Un testimonio de ejemplo es prosa de un cliente, no un eslogan. Solo se marca
// lo que de verdad es una afirmación medible: dígitos (años, porcentajes,
// precios) y superlativos comerciales explícitos. «Aguantaban mejor esos días»,
// «lo mejor fue» y «me trataron mejor» son habla normal y no se tocan; tratar
// «mejor» como superlativo tumbó una landing entera en producción.
const METRICA_EN_TESTIMONIO =
  /\d|%|€|\$|\b(el mejor del|n[uú]mero 1|garantizad[oa]s?|resultados asegurados|premios?)\b/i;

// Números que el cliente dio con sus propias palabras: la única fuente legítima
// de una cifra en la página.
export function numerosDichos(mensajes) {
  const numeros = new Set();
  for (const mensaje of mensajes) {
    const texto = typeof mensaje === 'string' ? mensaje : mensaje?.texto;
    for (const encontrado of String(texto || '').match(/\d+/g) || []) numeros.add(encontrado);
  }
  return numeros;
}

// Recorre el brief y devuelve todas las cadenas que se imprimen.
export function textosDelBrief(brief) {
  const salida = [];
  const empujar = (ruta, valor) => {
    if (typeof valor === 'string' && valor.trim()) salida.push({ ruta, texto: valor });
  };

  empujar('propuesta.titular', brief?.propuesta?.titular);
  empujar('propuesta.entradilla', brief?.propuesta?.entradilla);
  empujar('propuesta.nota', brief?.propuesta?.nota);
  for (const [i, area] of (brief?.areas || []).entries()) {
    empujar(`areas[${i}].titulo`, area.titulo);
    empujar(`areas[${i}].problema`, area.problema);
    for (const [j, punto] of (area.puntos || []).entries()) {
      empujar(`areas[${i}].puntos[${j}].titulo`, punto.titulo);
      empujar(`areas[${i}].puntos[${j}].texto`, punto.texto);
    }
  }
  empujar('proceso.titulo', brief?.proceso?.titulo);
  for (const [i, paso] of (brief?.proceso?.pasos || []).entries()) {
    empujar(`proceso.pasos[${i}].titulo`, paso.titulo);
    empujar(`proceso.pasos[${i}].texto`, paso.texto);
  }
  empujar('alcance.titulo', brief?.alcance?.titulo);
  empujar('alcance.parrafo', brief?.alcance?.parrafo);
  empujar('consulta.titulo', brief?.consulta?.titulo);
  empujar('consulta.bajada', brief?.consulta?.bajada);
  empujar('aviso.titulo', brief?.aviso?.titulo);
  empujar('aviso.parrafo', brief?.aviso?.parrafo);
  empujar('seo.titulo', brief?.seo?.titulo);
  empujar('seo.descripcion', brief?.seo?.descripcion);
  empujar('direccion_diseno.frase', brief?.direccion_diseno?.frase);
  empujar('direccion_diseno.por_que', brief?.direccion_diseno?.por_que);
  for (const [i, foto] of (brief?.fotos || []).entries()) {
    empujar(`fotos[${i}].alt`, foto.alt);
    empujar(`fotos[${i}].pie`, foto.pie);
  }

  return salida;
}

// Registro de contenido. Esta función ya NO decide si se publica: informa. El
// dueño del producto lo dejó claro —la página es un modelo de cómo sería, y los
// datos inventados se usan para que se vea atractiva—, así que todo lo que se
// encuentra sale como aviso con su ruta y su texto, y la página se publica igual.
// «ok» se conserva por compatibilidad con quien lea el resultado, pero ya nadie
// lo consulta para vetar.
export function auditarContenido(brief, { mensajesCliente = [], numerosPermitidos = [] } = {}) {
  const permitidos = new Set([...numerosDichos(mensajesCliente), ...numerosPermitidos.map(String)]);
  const motivos = [];
  const relleno = [];

  for (const { ruta, texto } of textosDelBrief(brief)) {
    if (TESTIMONIO.test(texto)) {
      motivos.push({ ruta, motivo: 'testimonio o recomendación: no consta', texto });
    }

    // Una cifra con unidad y una trayectoria no se rechazan por su forma: se
    // registran como relleno si el número no está en lo que dijo el cliente.
    const noConsta = (m) => {
      const cifras = cifrasDe(m[0]);
      return !cifras.length || !cifras.every((c) => permitidos.has(c));
    };

    const trayectoria = coincidencias(EXPERIENCIA, texto);
    if (trayectoria.some(noConsta)) {
      relleno.push({ ruta, motivo: 'años o trayectoria: no consta', texto });
    }

    if (PROMESA.test(texto)) {
      motivos.push({ ruta, motivo: 'promesa de resultado', texto });
    }

    const conUnidad = coincidencias(CIFRA_CON_UNIDAD, texto);
    if (conUnidad.some(noConsta)) {
      relleno.push({ ruta, motivo: 'cifra con unidad: no consta', texto });
    }

    for (const cifra of cifrasDe(texto)) {
      if (!permitidos.has(cifra)) {
        relleno.push({ ruta, motivo: `la cifra ${cifra} no está en lo que dijo el cliente`, texto });
      }
    }
  }

  // Testimonios: se aceptan los de ejemplo, con su marca, y se rechaza el que no
  // la declara o el que lleva una métrica dentro.
  for (const [i, testimonio] of (brief?.testimonios || []).entries()) {
    const ruta = `testimonios[${i}]`;
    const texto = [testimonio?.texto, testimonio?.autor, testimonio?.detalle]
      .filter(Boolean)
      .join(' ');
    if (testimonio?.origen !== 'ejemplo' && testimonio?.origen !== 'dicho') {
      motivos.push({
        ruta,
        motivo: 'testimonio sin origen: tiene que declarar "ejemplo" o "dicho"',
        texto: testimonio?.texto,
      });
      continue;
    }
    // «Dicho» significa que lo escribió el cliente: si no está en su
    // conversación, el modelo lo está declarando suyo sin serlo.
    if (testimonio.origen === 'dicho' && !loDijoElCliente(mensajesCliente, testimonio.texto)) {
      motivos.push({
        ruta,
        motivo: 'testimonio marcado "dicho" que el cliente no escribió',
        texto: testimonio?.texto,
      });
      continue;
    }
    // Un testimonio dictado por el cliente puede llevar sus propias cifras; uno
    // de ejemplo, no: sería una métrica inventada con voz de cliente.
    if (testimonio.origen === 'dicho') continue;
    if (METRICA_EN_TESTIMONIO.test(texto)) {
      motivos.push({
        ruta,
        motivo: 'testimonio con cifra, año, precio o superlativo: no puede sonar a métrica',
        texto: testimonio?.texto,
      });
    }
  }

  // Los avisos son la revisión entera —lo que antes vetaba y el relleno—, en una
  // sola lista con ruta y texto, que es lo que se guarda en informe.json.
  const avisos = [
    ...motivos.map((m) => ({ ...m, clase: 'revision' })),
    ...relleno.map((m) => ({ ...m, clase: 'relleno' })),
  ];

  return { ok: motivos.length === 0, motivos, relleno, avisos, numerosPermitidos: [...permitidos] };
}

const sinTildes = (valor) =>
  String(valor ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const loDijoElCliente = (mensajes, texto) => {
  const buscado = sinTildes(texto);
  if (!buscado) return false;
  return (mensajes || []).some((mensaje) => {
    const suyo = sinTildes(typeof mensaje === 'string' ? mensaje : mensaje?.texto);
    return suyo.includes(buscado);
  });
};

// Todas las apariciones de un patrón, sin arrastrar estado entre llamadas: los
// patrones de arriba se usan con .test() y no pueden quedarse con `lastIndex`.
function coincidencias(patron, texto) {
  return [...String(texto ?? '').matchAll(new RegExp(patron.source, 'gi'))];
}

const cifrasDe = (texto) => String(texto ?? '').match(/\d+/g) || [];

export { CAMPOS_DE_TEXTO, METRICA_EN_TESTIMONIO };
