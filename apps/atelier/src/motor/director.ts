// El Director: una llamada al modelo que devuelve decisiones, no código.
// El motor las valida (`validacion.ts`) y las ejecuta; si no sirven, cae al plan
// determinista. Atelier no se queda en blanco porque un modelo no conteste.
import { cartaPorSector, formatearPrecio, platosDe } from "./carta.ts";
import { normalizarDatos } from "./datos.ts";
import { DIRECCIONES, direccionPara } from "./direcciones.ts";
import {
  PROPORCION_POR_USO,
  archivoDe,
  candidatasPorUso,
  fotosElegidas,
  tieneBanco,
} from "./fotos.ts";
import { IDENTIDAD } from "./identidad.ts";
import { anguloDeHueco, anclaDe, anatomiaDe, crearPlan, imponerAsignacion } from "./plan.ts";
import {
  ciudadDe,
  detectarArquetipo,
  detectarSector,
  esCiudadGenerica,
  oficioDeFrase,
} from "./sectores.ts";
import { primerIncumplimiento, terminosProhibidos, validarSalida } from "./validacion.ts";
import type { ContextoValidacion, Incumplimiento } from "./validacion.ts";
import type {
  Asignacion,
  EntradaNegocio,
  OfertaPlan,
  OrigenPlan,
  Plan,
  Prohibicion,
  SalidaDirector,
  TransporteDirector,
  UsoFoto,
} from "./tipos.ts";

/**
 * Tope de salida. El JSON del contrato clásico son ~450 tokens, pero el esquema
 * de la oferta pide de golpe tres títulos, de tres a seis entregables, la cifra
 * con su condición y hasta cuatro pares de pregunta y respuesta: bastante más
 * texto que antes. Con 2.000 el corte por longitud (`finishReason=length`) podía
 * matar una respuesta que iba bien y la página caía al motor sin decir por qué.
 * 6.000 dejó ese esquema dentro, pero el modelo razona de verdad: el log da 6.000
 * tokens para 2.220 caracteres de JSON, así que el presupuesto va a 8.000.
 */
const MAX_SALIDA = 8000;

/** Sin respuesta en dos minutos veinte, la página se queda con el motor.
 *  Medido con razonamiento: el presupuesto de 8.000 tokens se gasta razonando, y
 *  el transporte corta a los 150 s; este plazo deja margen dentro del suyo. */
const TIMEOUT_MS = 140_000;

const USOS: UsoFoto[] = ["portada", "local", "detalle"];

/** Transporte del modo sin gateway: no hay con quién hablar, y lo dice con "". */
export const TRANSPORTE_NULO: TransporteDirector = {
  completo: () => Promise.resolve(""),
};

export type OpcionesDirector = { timeoutMs?: number };

export type ResultadoDirector = {
  plan: Plan;
  origen: OrigenPlan;
  /** Las decisiones del modelo, ya validadas. `null` si se cayó al motor. */
  salida: SalidaDirector | null;
  /** Lo que rompió el último intento, para poder enseñarlo. */
  incumplimientos: Incumplimiento[];
  /** Llamadas al transporte: una si salió bien, dos si hubo reintento. */
  llamadas: number;
};

export type Director = {
  /**
   * Con asignación, la dirección y el gesto vienen impuestos: el modelo escribe
   * el copy y elige fotos dentro de ellos, y lo que diga de más se sobrescribe.
   */
  pensar(entrada: EntradaNegocio, asignacion?: Asignacion): Promise<ResultadoDirector>;
};

/**
 * El bloque de la oferta dentro del esquema. Solo viaja cuando la página es una
 * oferta: pedirle «qué incluye» y «cuánto cuesta» a una barbería es pedirle datos
 * que esa página no tiene, y el modelo los inventaría.
 */
const ESQUEMA_OFERTA = `  "oferta": {
    "tituloIncluye": "2–80 caracteres, el título de «qué incluye»",
    "incluye": ["3–6 frases de 20–90 caracteres, sin repetir"],
    "rotuloPrecio": "2–40 caracteres: el rótulo pequeño del precio",
    "cifra": "2–24 caracteres, con su moneda",
    "condicion": "20–140 caracteres: qué entra y qué no en ese precio",
    "tituloObjeciones": "2–80 caracteres, el título de las objeciones",
    "objeciones": [{ "pregunta": "10–60, termina en «?»", "respuesta": "40–160" }]
  },
`;

/** El esquema de salida, literal: es lo que el modelo tiene que devolver. */
function esquema(oferta: boolean): string {
  return `{
  "direccion": "tostado" | "acero" | "sala",
  "paleta": { "papel": "#RRGGBB", "tinta": "#RRGGBB", "acento": "#RRGGBB" },
  "titular": "24–68 caracteres, sin punto final",
  "entradilla": "40–140 caracteres",
  "parrafos": ["1–3 párrafos de 80–260 caracteres cada uno"],
  "gesto": "foto-completa" | "partida" | "tipografica",
  "fotos": {
    "portada": "archivo de una candidata de portada",
    "local": "archivo de una candidata de local",
    "detalle": "archivo de una candidata de detalle"
  },
  "columnas": 2 | 3,
  "secciones": ["entre 4 y 8 de las secciones permitidas, sin repetir"],
${oferta ? ESQUEMA_OFERTA : ""}  "defensa": "20–140 caracteres: por qué esta página es de este negocio",
  "excepcion": "solo si cambias la dirección que impone el oficio, 20–120 caracteres"
}`;
}

/**
 * El material que se le manda al modelo. Sin esto el prompt está vacío aunque
 * parezca largo: nombre, oficio, ciudad, precios reales y cada foto con su línea.
 */
export function construirMaterial(entrada: EntradaNegocio, asignacion?: Asignacion): string {
  const frase = entrada.frase.trim();
  const sector = detectarSector(frase);
  const oficio = oficioDeFrase(frase);
  const ciudad = ciudadDe(frase);
  const direccion = direccionPara(sector);
  const datos = normalizarDatos(entrada, oficio, ciudad);
  // Una oferta no tiene carta ni banco: ni se le mandan platos que no existen ni
  // fotos de un oficio que no es el suyo.
  const oferta = detectarArquetipo(frase) === "oferta";
  const carta = oferta ? { familias: [] } : (entrada.carta ?? cartaPorSector(sector));
  const platos = platosDe(carta);
  const candidatas = oferta ? { portada: [], local: [], detalle: [] } : candidatasPorUso(sector);
  const hayBanco = !oferta && tieneBanco(sector);

  const lineas: string[] = [];
  lineas.push("NEGOCIO PARA EL QUE DECIDES");
  lineas.push(`Nombre: ${datos.nombre}`);
  lineas.push(`Oficio: ${oficio}`);
  lineas.push(`Ciudad: ${ciudad}`);
  lineas.push(`Apertura: ${datos.apertura === null ? "no la dio" : String(datos.apertura)}`);
  lineas.push(`Dirección: ${datos.direccion === "" ? "no la dio" : datos.direccion}`);
  lineas.push(`Teléfono: ${datos.telefonoTexto === "" ? "no lo dio" : datos.telefonoTexto}`);
  lineas.push(`WhatsApp: ${datos.whatsapp === "" ? "no lo dio" : datos.whatsapp}`);
  lineas.push(`Mesas: ${datos.mesas === null ? "no las dio" : String(datos.mesas)}`);
  if (datos.horario.length > 0) {
    lineas.push("Horario:");
    for (const tramo of datos.horario) lineas.push(`- ${tramo.dia}: ${tramo.horas}`);
  } else {
    lineas.push("Horario: no lo dio");
  }
  if (datos.testimonio !== null) {
    lineas.push(`Lo que dijo un cliente: «${datos.testimonio.texto}» — ${datos.testimonio.autor}`);
  }
  lineas.push(`Frase con la que llegó el encargo: «${frase}»`);

  lineas.push("");
  lineas.push("LO QUE OFRECE, CON SUS PRECIOS REALES");
  if (platos.length === 0) {
    lineas.push("No hay carta ni precios en los datos: no escribas precios ni servicios que no estén aquí.");
  } else {
    for (const familia of carta.familias) {
      lineas.push(familia.nombre);
      for (const plato of familia.platos) {
        const precio = plato.precio === null ? "sin precio" : formatearPrecio(plato.precio);
        lineas.push(`- ${plato.nombre} — ${precio} — ${plato.descripcion}`);
      }
    }
  }

  lineas.push("");
  lineas.push(
    "FOTOS DISPONIBLES (nueve candidatas: tres por uso; `fotos` lleva el nombre de archivo exacto de cada uso)",
  );
  if (!hayBanco) {
    lineas.push("No hay fotos verificadas de este oficio: deja `fotos` con los tres nombres vacíos.");
    lineas.push("Sin foto de portada, el gesto `foto-completa` no existe: quedan `partida` y `tipografica`.");
  } else {
    for (const uso of USOS) {
      lineas.push(`${uso}:`);
      for (const candidata of candidatas[uso]) {
        lineas.push(`- ${archivoDe(candidata.src)} — ${PROPORCION_POR_USO[uso]} — ${candidata.alt}`);
      }
    }
    lineas.push("`tipografica` pinta la portada sin foto: si lo eliges, `fotos.portada` va vacía.");
  }

  lineas.push("");
  lineas.push(
    `COLUMNAS: ${platos} platos en la carta. Dos columnas siempre; tres solo con seis platos o más.`,
  );

  lineas.push("");
  lineas.push(`DIRECCIÓN DE ARTE QUE IMPONE EL OFICIO: ${direccion.id} (${direccion.etiqueta}) — ${direccion.usos}`);
  lineas.push(`papel ${direccion.papel} / tinta ${direccion.tinta} / acento ${direccion.acento}`);
  lineas.push("Puedes cambiarla solo con `excepcion` escrita de 20–120 caracteres.");

  lineas.push("");
  lineas.push("SECCIONES PERMITIDAS (elige entre 4 y 8, sin repetir; el orden lo pone el motor)");
  // La anatomía la manda el arquetipo: pedirle «barra» o «horario» a una oferta
  // es pedirle secciones que esa página no tiene.
  lineas.push(anatomiaDe(detectarArquetipo(frase)).join(", "));

  // El bloque de la oferta solo en una oferta: es lo que la distingue de
  // cualquier otra página. Sin él, todas salen con el mismo relleno del motor.
  if (oferta) {
    lineas.push("");
    lineas.push("LO QUE VENDE ESTE ENCARGO (bloque `oferta`, obligatorio aquí)");
    lineas.push(
      "Nombra este encargo concreto —qué se entrega, en qué plazo y con qué condiciones—, no la categoría de negocio.",
    );
    lineas.push(
      "Prohibidas las frases que valdrían para cualquier negocio: si cambias el oficio y la frase sigue encajando, no sirve y la página se queda con la del motor.",
    );
    lineas.push(
      "No escribas del proceso interno del estudio ni del código de la página: el cliente compra el resultado, no cómo lo montas.",
    );
    lineas.push("`incluye`: 3–6 frases de 20–90 caracteres, cada una un entregable o una condición real de este encargo.");
    lineas.push("`cifra`: 2–24 caracteres con su moneda. `condicion`: 20–140, qué entra y qué no en ese precio.");
    lineas.push(
      "`objeciones`: 2–4 pares; la pregunta de 10–60 y terminada en «?», la respuesta de 40–160, las dos sobre este encargo y sin repetir ninguna frase.",
    );
  }

  lineas.push("");
  lineas.push("CONTRATO DE SALIDA (un solo objeto JSON, sin markdown y sin nada alrededor)");
  lineas.push(esquema(oferta));

  lineas.push("");
  lineas.push("COLOR QUE SE COMPRUEBA");
  lineas.push("papel↔tinta con contraste 7.0:1 o más (WCAG AAA). acento↔papel con 3.2:1 o más.");
  lineas.push("El acento no puede ser el papel ni la tinta, ni caer en el morado (matiz 250–320° con saturación alta).");

  lineas.push("");
  lineas.push(
    "RESPUESTA: solo el objeto JSON, compacto y en una línea, sin markdown, sin comentarios y sin repetir este material.",
  );

  // Con asignación, el hueco manda: el modelo no elige dirección ni gesto. Va al
  // final a propósito, que es lo último que se lee antes de contestar.
  if (asignacion !== undefined) {
    // El ángulo es lo único que separa a las tres propuestas: salen en paralelo y
    // no se ven entre sí. Sin esto, los tres huecos escriben el mismo dato. En una
    // oferta el ángulo es el suyo: el de la puerta pide «el pan de la esquina».
    const angulo = anguloDeHueco(asignacion, oferta ? "oferta" : "local").trim();
    if (angulo !== "") {
      lineas.push("");
      lineas.push(`ÁNGULO DE ESTE HUECO: «${angulo}»`);
      lineas.push(
        "Las otras dos propuestas se escriben a la vez desde otro ángulo y tú no ves lo suyo: este hueco es solo el tuyo.",
      );
      lineas.push(
        "Escribe desde este ángulo y desde ninguno más: no te apoyes en un dato que no sea el de este ángulo, y no escribas la propuesta que escribiría otro hueco.",
      );
    }
    // El ángulo es un tema y un tema compartido no separa nada: medido en producción,
    // dos huecos titulaban lo mismo con las comas cambiadas. Esto es la prohibición
    // explícita del material que este hueco no puede nombrar en su titular.
    //
    // En una oferta no se veta nada: lo que la prohibición protege es que los tres
    // huecos no cuenten el mismo dato de un negocio con puerta, y ahí el titular ni
    // siquiera se reescribe por ángulo. Vetar solo rechazaría («no nombres el oficio»
    // en una página que vende páginas web deja el titular sin qué decir).
    const vetos = oferta ? [] : lineasDeProhibicion(asignacion.prohibe, oficio, ciudad);
    if (vetos.length > 0) {
      lineas.push("");
      lineas.push(...vetos);
    }
    lineas.push("");
    // El gesto tipográfico es el único que se contradice con una foto de portada.
    // Sin esta orden el modelo obedece el gesto y, aun así, elige portada: la
    // respuesta se caía por una decisión que la tanda ya había tomado.
    if (asignacion.gesto === "tipografica") {
      lineas.push("PORTADA DE ESTE HUECO");
      lineas.push(
        "El gesto impuesto es `tipografica`: `fotos.portada` va vacía (\"\") en este hueco, aunque el banco tenga portadas. La foto de portada no se pinta aquí: elige solo `fotos.local` y `fotos.detalle`.",
      );
      lineas.push("");
    }
    lineas.push(
      `Esta propuesta va en la dirección ${asignacion.direccion}, gesto ${asignacion.gesto}; respétalos.`,
    );
  }

  return lineas.join("\n");
}

/**
 * La prohibición del hueco, escrita como prohibición: «no nombres» y la
 * consecuencia si la incumple. Un «conviene no hablar de» es un consejo y el
 * modelo lo ignora; esto es material del encargo, y la regla 15 lo comprueba.
 *
 * La ciudad solo entra si la frase nombró una: con el relleno «Colombia» no hay
 * nada que prohibir y la línea sobra (el modelo acabaría evitando una palabra
 * que el cliente nunca dijo).
 */
function lineasDeProhibicion(prohibe: Prohibicion, oficio: string, ciudad: string): string[] {
  const vetos: string[] = [];
  if (prohibe.ciudad === true && !esCiudadGenerica(ciudad)) {
    vetos.push(`- no nombres la ciudad «${ciudad}»`);
  }
  if (prohibe.horario === true) vetos.push("- no nombres el horario");
  if (prohibe.oficio === true) vetos.push(`- no nombres el oficio «${oficio}»`);
  if (vetos.length === 0) return [];
  return [
    "PROHIBIDO EN EL TITULAR DE ESTE HUECO",
    ...vetos,
    "No es una sugerencia: si el titular nombra algo de esta lista, la propuesta se rechaza.",
  ];
}

/** Primer objeto JSON del texto, aguantando cercas de markdown y charla alrededor. */
export function extraerJson(crudo: string): unknown {
  for (const candidato of candidatos(crudo)) {
    try {
      return JSON.parse(candidato);
    } catch {
      // Siguiente candidato: el modelo a veces deja una llave suelta antes del objeto.
    }
  }
  return null;
}

function candidatos(crudo: string): string[] {
  const sinCercas = crudo.replace(/```[A-Za-z]*/g, "\n");
  const lista: string[] = [];
  for (const base of [sinCercas, crudo]) {
    for (let indice = base.indexOf("{"); indice >= 0 && lista.length < 40; indice = base.indexOf("{", indice + 1)) {
      const recorte = recortarObjeto(base, indice);
      if (recorte !== null) lista.push(recorte);
    }
  }
  return lista;
}

/** Desde la primera llave, hasta la que cierra el objeto: respeta cadenas y escapes. */
function recortarObjeto(texto: string, inicio: number): string | null {
  let profundidad = 0;
  let enCadena = false;
  let escapado = false;
  for (let i = inicio; i < texto.length; i += 1) {
    const caracter = texto[i];
    if (enCadena) {
      if (escapado) escapado = false;
      else if (caracter === "\\") escapado = true;
      else if (caracter === '"') enCadena = false;
      continue;
    }
    if (caracter === '"') {
      enCadena = true;
      continue;
    }
    if (caracter === "{") profundidad += 1;
    if (caracter === "}") {
      profundidad -= 1;
      if (profundidad === 0) return texto.slice(inicio, i + 1);
    }
  }
  return null;
}

/** Una petición al transporte, con tope de tiempo y sin dejar que un fallo suba. */
async function pedir(
  transporte: TransporteDirector,
  usuario: string,
  timeoutMs: number,
): Promise<string> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const corte = new Promise<string>((resolver) => {
    temporizador = setTimeout(() => resolver(""), timeoutMs);
  });
  try {
    const respuesta = transporte
      .completo({ sistema: IDENTIDAD, usuario, maxSalida: MAX_SALIDA })
      .then((texto) => (typeof texto === "string" ? texto : ""))
      .catch(() => "");
    return await Promise.race([respuesta, corte]);
  } finally {
    if (temporizador !== undefined) clearTimeout(temporizador);
  }
}

/** El reintento: los incumplimientos concretos, tal cual, para que los corrija. */
function correccion(incumplimientos: Incumplimiento[]): string {
  const lineas = ["", "", "ESTO ES LO QUE ROMPISTE. CORRÍGELO Y DEVUELVE EL MISMO OBJETO JSON:"];
  if (incumplimientos.length === 0) {
    lineas.push("- La respuesta no traía un objeto JSON válido.");
  }
  for (const fallo of incumplimientos) {
    lineas.push(`- regla ${fallo.regla} (${fallo.campo}): ${fallo.motivo}`);
  }
  return lineas.join("\n");
}

/**
 * La línea de un intento fallido, en `console.warn`: una por intento y nada más.
 *
 * Sin esto el Director cae al motor en silencio y no hay manera de saber si
 * falló el transporte, si la respuesta llegó vacía o si rompió una regla
 * concreta. Se apunta el intento, el motivo —con la regla y el campo cuando es
 * de validación— y el largo del texto crudo: el largo basta para distinguir una
 * respuesta cortada de una que nunca llegó. El texto no se vuelca.
 */
function avisarIntento(intento: number, crudo: string, fallo: Incumplimiento | null): void {
  const detalle =
    crudo.trim() === ""
      ? "transporte: no devolvió texto (vacío, error o tiempo agotado)"
      : fallo === null
        ? "validación: la salida no pasó las reglas"
        : `regla ${fallo.regla} (${fallo.campo}): ${fallo.motivo}`;
  console.warn(
    `[director] intento ${intento} fallido · ${detalle} · crudo de ${[...crudo].length} caracteres`,
  );
}

/**
 * Ejecuta lo que el modelo decidió sobre el plan que el motor ya sabe hacer:
 * colores, titular, entradilla, párrafos, secciones, gesto, retícula y las tres fotos.
 */
export function aplicarSalida(base: Plan, salida: SalidaDirector): Plan {
  const direccion = { ...DIRECCIONES[salida.direccion], ...salida.paleta };
  const secciones = base.secciones.filter((seccion) => salida.secciones.includes(seccion.id));
  const anclas = new Set(secciones.map((seccion) => anclaDe(seccion.id)));
  const copy = {
    ...base.copy,
    titular: salida.titular,
    entradilla: salida.entradilla,
    localParrafos: salida.parrafos,
    navegacion: base.copy.navegacion.filter((enlace) => anclas.has(enlace.ancla)),
  };
  return {
    ...base,
    direccion,
    copy,
    // El bloque de la oferta que validó el motor manda; si el modelo no lo trajo,
    // se queda el respaldo que ya montó `planDeOferta`.
    ...(salida.oferta === undefined ? {} : { oferta: salida.oferta }),
    // En una oferta el gesto y las fotos los decide el motor, no el modelo: no
    // hay banco que ilustre lo que se vende y la portada va en tipos.
    fotos: base.arquetipo === "oferta" ? [] : fotosElegidas(base.sector, direccion, salida.fotos),
    gesto: base.arquetipo === "oferta" ? "tipografica" : salida.gesto,
    defensa: salida.defensa,
    columnas: salida.columnas,
    secciones,
    origen: "director",
  };
}

/**
 * Crea un Director sobre un transporte. Solo conoce la interfaz: en pruebas se
 * inyecta un transporte falso y la suite no toca la red.
 */
export function crearDirector(
  transporte: TransporteDirector,
  opciones: OpcionesDirector = {},
): Director {
  const timeoutMs = opciones.timeoutMs ?? TIMEOUT_MS;

  return {
    async pensar(entrada: EntradaNegocio, asignacion?: Asignacion): Promise<ResultadoDirector> {
      const base = crearPlan(entrada);
      const contexto: ContextoValidacion = {
        sector: base.sector,
        platos: platosDe(base.carta).length,
        // El arquetipo decide si el bloque `oferta` de la respuesta se juzga y se
        // monta: en un negocio con puerta no hay precio ni objeciones que mirar.
        arquetipo: base.arquetipo,
        // La regla 15 se juzga con los términos del hueco resueltos desde la
        // entrada: el oficio y la ciudad que se pintan en esta página. En una
        // oferta no se juzga: el motor no reescribe el titular por ángulo ahí, así
        // que prohibir no separa nada y solo rechaza titulares válidos.
        prohibido:
          asignacion === undefined || base.arquetipo === "oferta"
            ? []
            : terminosProhibidos(asignacion.prohibe, base.oficio, base.datos.ciudad),
        // El nombre propio queda exento: la regla 15 mira lo que el titular dice
        // por su cuenta, no cómo se llama el negocio.
        nombre: base.datos.nombre,
        // Con hueco asignado la dirección no se negocia: la pone la tanda y el
        // modelo solo escribe dentro de ella. En una oferta el gesto tampoco se
        // negocia aunque no haya hueco: sin banco, la portada va en tipos.
        ...(asignacion === undefined
          ? base.arquetipo === "oferta"
            ? { gestoImpuesto: "tipografica" as const }
            : {}
          : { direccionImpuesta: asignacion.direccion, gestoImpuesto: asignacion.gesto }),
      };
      const material = construirMaterial(entrada, asignacion);

      // El hueco de la propuesta es del encargo, no del modelo: se impone igual
      // cuando el Director acierta y cuando la página cae al plan del motor.
      const cerrar = (plan: Plan): Plan =>
        asignacion === undefined ? plan : imponerAsignacion(plan, asignacion);

      let llamadas = 0;
      /** Una llamada al transporte: se guarda el texto crudo para poder medirlo. */
      const consultar = async (usuario: string): Promise<{ crudo: string; salida: unknown }> => {
        llamadas += 1;
        const crudo = await pedir(transporte, usuario, timeoutMs);
        return { crudo, salida: extraerJson(crudo) };
      };

      const primeraCruda = await consultar(material);
      const primera = validarSalida(primeraCruda.salida, contexto);
      if (primera.salida !== null) {
        return {
          plan: cerrar(aplicarSalida(base, primera.salida)),
          origen: "director",
          salida: primera.salida,
          incumplimientos: [],
          llamadas,
        };
      }
      avisarIntento(1, primeraCruda.crudo, primerIncumplimiento(primera.incumplimientos));

      const segundaCruda = await consultar(material + correccion(primera.incumplimientos));
      const segunda = validarSalida(segundaCruda.salida, contexto);
      if (segunda.salida !== null) {
        return {
          plan: cerrar(aplicarSalida(base, segunda.salida)),
          origen: "director",
          salida: segunda.salida,
          incumplimientos: [],
          llamadas,
        };
      }
      avisarIntento(2, segundaCruda.crudo, primerIncumplimiento(segunda.incumplimientos));

      return {
        plan: cerrar(base),
        origen: "motor",
        salida: null,
        incumplimientos: segunda.incumplimientos,
        llamadas,
      };
    },
  };
}
