// Elección de estructura: una regla explícita, escrita aquí, con su razón.
//
// No se elige al azar ni por gusto. Se elige por a quién le vende el negocio, que
// es el dato que más cambia cómo se lee una página: una persona que llega con un
// problema concreto necesita una página que se lea como un texto; una empresa que
// compara proveedores necesita bloques que se puedan escanear; quien atiende a
// los dos necesita que la foto haga el trabajo de separar los dos públicos.

export class ErrorDeEstructura extends Error {}

export const REGLA = {
  id: 'vende_a-define-estructura',
  enunciado:
    'La estructura la decide el público, no el sector: personas → editorial-asimetrica; empresas → bloques-duros; ambos → banda-fotografica.',
};

const RAZONES = {
  personas:
    'El cliente vende a personas: venden una decisión que se toma leyendo, no comparando fichas. La columna estrecha contra la fotografía grande deja el texto en primer plano y evita el aspecto de catálogo.',
  empresas:
    'El cliente vende a empresas: quien compara proveedores escanea, no lee de corrido. La rejilla visible con reglas y las listas en fila dejan las áreas y las condiciones a la vista sin scroll.',
  ambas:
    'El cliente atiende a personas y a empresas: la banda fotográfica separa los dos públicos con la imagen y permite que cada uno entre por su lado sin que la página cambie de tono a mitad de camino.',
};

const NOMBRES = ['editorial-asimetrica', 'bloques-duros', 'banda-fotografica'];

export function elegirEstructura(encargo) {
  const vendeA = encargo?.vende_a;
  const nombre =
    vendeA === 'personas' || vendeA === 'empresas' || vendeA === 'ambas'
      ? { personas: 'editorial-asimetrica', empresas: 'bloques-duros', ambas: 'banda-fotografica' }[vendeA]
      : 'editorial-asimetrica';

  const razon = RAZONES[vendeA] || RAZONES.personas;
  const nota =
    vendeA === 'personas' || vendeA === 'empresas' || vendeA === 'ambas'
      ? null
      : 'El brief no declara a quién vende: se usa la estructura que menos promete, la editorial, y se dice en el informe.';

  if (!NOMBRES.includes(nombre)) throw new ErrorDeEstructura(`estructura desconocida: ${nombre}`);

  return {
    nombre,
    razon,
    nota,
    regla: REGLA.enunciado,
    base: vendeA || null,
  };
}

// --- Menú o no menú ---------------------------------------------------------
//
// El estudio le dice al cliente «una sola página, no una web con menú y secciones
// sueltas» y luego las tres propuestas salían con barra de navegación. La
// contradicción se resuelve con lo que pidió el cliente: si dice landing, una
// sola página o equivalente, la cabecera no lleva menú.

const SIN_MENU =
  /\b(landing(?: ?page)?|una sola p[aá]gina|solo una p[aá]gina|s[oó]lo una p[aá]gina|[uú]nica p[aá]gina|p[aá]gina [uú]nica|one ?page|sin men[uú]|sin navegaci[oó]n)\b/i;

export function navegacionPedida(mensajes) {
  const textos = (Array.isArray(mensajes) ? mensajes : [])
    .map((mensaje) => (typeof mensaje === 'string' ? mensaje : mensaje?.texto))
    .filter((texto) => typeof texto === 'string');
  return textos.some((texto) => SIN_MENU.test(texto)) ? 'sin_menu' : 'con_menu';
}
