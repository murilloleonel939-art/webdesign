// Tipos del motor. Todo dato puro: sin DOM, sin React, sin red.

export type DireccionId = "tostado" | "acero" | "sala";

/**
 * Qué es la página. `local` es un negocio con puerta, horario y carta; `oferta`
 * es algo que se vende sin local: una landing, un servicio, un curso. El oficio
 * no decide esto —una barbería y una agencia pueden vender igual—, lo decide la
 * intención con la que llega la frase (`sectores.ts`).
 */
export type Arquetipo = "local" | "oferta";

export type SectorId =
  | "cafeteria"
  | "restaurante"
  | "panaderia"
  | "artesania"
  | "taller"
  | "obra"
  | "servicio-tecnico"
  | "belleza"
  | "clinica"
  | "bienestar"
  | "despacho"
  | "contaduria"
  | "inmobiliaria"
  | "educacion"
  | "veterinaria"
  | "hoteleria"
  | "tecnologia"
  | "salud-mental"
  | "negocio-local";

/** Una familia tipográfica con su pila de respaldo. */
export type Familia = { nombre: string; respaldo: string };

/** Dirección de arte: material, no plantilla. Fija tipos, color y tratamiento. */
export type Direccion = {
  id: DireccionId;
  etiqueta: string;
  usos: string;
  papel: string;
  tinta: string;
  acento: string;
  display: Familia;
  texto: Familia;
  datos: Familia;
};

export type Plato = { nombre: string; descripcion: string; precio: number | null };
export type FamiliaCarta = { nombre: string; platos: Plato[] };
export type Carta = { familias: FamiliaCarta[] };

/**
 * Un plato ya traducido. Solo viaja lo que se lee del plato: el precio es una
 * cifra y se reutiliza del español, así que no tiene hueco aquí.
 */
export type PlatoEn = { nombre: string; descripcion: string };
export type FamiliaCartaEn = { nombre: string; platos: PlatoEn[] };

export type TramoHorario = { dia: string; horas: string };
export type Testimonio = { texto: string; autor: string };

/** Datos ya normalizados para pintar: teléfonos con enlace, mapa, slug. */
export type DatosNegocio = {
  nombre: string;
  ciudad: string;
  telefono: string;
  telefonoTexto: string;
  telefonoEnlace: string;
  whatsapp: string;
  direccion: string;
  mapa: string;
  horario: TramoHorario[];
  mesas: number | null;
  apertura: number | null;
  testimonio: Testimonio | null;
  slug: string;
};

/** Lo que llega del cliente. `null` = no lo dio, y entonces no se pinta. */
export type EntradaNegocio = {
  frase: string;
  nombre: string | null;
  telefono: string | null;
  whatsapp: string | null;
  direccion: string | null;
  horario: TramoHorario[] | null;
  mesas: number | null;
  apertura: number | null;
  testimonio: Testimonio | null;
  carta: Carta | null;
};

export type UsoFoto = "portada" | "local" | "detalle";

/** Una foto del banco tal como la ofrece la biblioteca: su archivo y su alt literal. */
export type Candidata = { src: string; alt: string };

/** Las tres candidatas de cada uso. Sin banco, las tres listas van vacías. */
export type Candidatas = Record<UsoFoto, Candidata[]>;

export type Foto = {
  clave: string;
  alt: string;
  src: string;
  proporcion: "7/5" | "1/1" | "4/3";
  uso: UsoFoto;
  /** Vídeo puesto por el cliente: se pinta como `<video>` con su `poster`. */
  video?: boolean;
  poster?: string;
};

export type CopyNegocio = {
  titular: string;
  entradilla: string;
  llamadaPrimaria: string;
  llamadaSecundaria: string;
  navegacion: { etiqueta: string; ancla: string }[];
  cartaTitulo: string;
  cartaNota: string;
  localTitulo: string;
  localParrafos: string[];
  horarioTitulo: string;
  horarioNota: string;
  testimonioTitulo: string;
  cierre: { titulo: string; texto: string; accion: string };
  pie: string;
};

export type SeccionId =
  | "cabecera"
  | "portada"
  | "barra"
  | "local"
  | "horario"
  | "frase"
  | "cierre"
  /** Anatomía del arquetipo `oferta`: qué incluye, prueba, precio y objeciones. */
  | "incluye"
  | "prueba"
  | "precio"
  | "objeciones";

/** Fondo de la sección: papel (claro), tinta (banda oscura) o foto. */
export type Variante = "papel" | "tinta";

export type Seccion = { id: SeccionId; titulo: string; variante: Variante };
export type SeccionOmitida = { id: SeccionId; motivo: string };

/** Una objeción real del que compra: la pregunta que se hace y su respuesta. */
export type Objecion = { pregunta: string; respuesta: string };

/**
 * La página en inglés, cuando la hay. No es una segunda redacción: es la
 * traducción del español ya terminado, con las mismas claves y los mismos
 * elementos en el mismo orden. Solo viaja el texto que se ve y los metadatos;
 * el ancla de un enlace, la foto o la cifra del precio no se traducen, se
 * reutilizan del plan en español.
 */
export type TextosEn = {
  titular: string;
  entradilla: string;
  /** Los dos botones de la portada: el sólido y el que va al lado. */
  llamadaPrimaria: string;
  llamadaSecundaria: string;
  parrafos: string[];
  /**
   * El mismo número de enlaces que el plan en español y en el mismo orden. La
   * etiqueta que falte no se rellena con la española: la navegación en inglés la
   * resuelve `idioma.ts` por el ancla, que sí es fija.
   */
  navegacion: { etiqueta: string }[];
  /** Los títulos de sección del local y las dos notas del plan. */
  cartaTitulo: string;
  cartaNota: string;
  /**
   * La carta: las mismas familias y los mismos platos, en el mismo orden. De cada
   * plato se traduce lo que se lee —nombre y descripción—; el precio no, y por eso
   * `planEnIdioma` lo vuelve a poner desde el español.
   */
  carta: { familias: FamiliaCartaEn[] };
  localTitulo: string;
  horarioTitulo: string;
  horarioNota: string;
  testimonioTitulo: string;
  /**
   * Lo que dice el cliente, en inglés, o `null` cuando el español no tiene
   * testimonio. El autor no viaja: es un nombre propio y `planEnIdioma` lo
   * reutiliza del español tal cual, sin pedírselo al traductor.
   */
  testimonio: { texto: string } | null;
  cierre: { titulo: string; texto: string; accion: string };
  /**
   * Solo si el plan en español es una oferta: la misma forma, en inglés. La cifra
   * no viaja, porque es un dato y no texto: `planEnIdioma` la reutiliza del
   * español carácter a carácter, sin reformatearla.
   */
  oferta?: OfertaEn;
  fotos: { alt: string }[];
  /** Metadatos de la página: no vienen del español, los escribe la traducción. */
  metaTitulo: string;
  metaDescripcion: string;
};

/**
 * Lo que una oferta dice de sí misma y no se puede sacar de ningún otro sitio:
 * qué incluye, cuánto cuesta y qué se pregunta uno antes de escribir. Lo escribe
 * el Director para ESTE encargo (`docs/DIRECTOR.md`, regla 16) y el motor lo
 * valida; sin él, el plan cae al respaldo de `redactarCopyOferta`.
 *
 * Solo lo lleva el arquetipo `oferta`: un negocio con puerta tiene carta, local
 * y horario, y nada de esto.
 */
export type OfertaPlan = {
  /** Título de la sección «qué incluye». */
  tituloIncluye: string;
  /** De 3 a 6 frases: cada una un entregable o una condición de este encargo. */
  incluye: string[];
  /** Rótulo pequeño del precio («Precio cerrado»). */
  rotuloPrecio: string;
  /** La cifra con su moneda («2.400.000 COP»). */
  cifra: string;
  /** Qué entra y qué no en esa cifra. */
  condicion: string;
  /** Título de la sección de objeciones. */
  tituloObjeciones: string;
  /** De 2 a 4 preguntas con su respuesta. */
  objeciones: Objecion[];
};

/**
 * La oferta en inglés. Todo lo que se lee se traduce; la cifra («2.400.000 COP»)
 * es un dato comprobable y no tiene hueco aquí: pedírsela al traductor dejaba
 * pasar un «2.4 million COP» que solo se medía por longitud.
 */
export type OfertaEn = Omit<OfertaPlan, "cifra">;

/** De dónde salieron las decisiones de la página: del Director o del motor determinista. */
export type OrigenPlan = "director" | "motor";

/**
 * Los dos idiomas en los que se puede ver una página. `es` es el original y el
 * que se valida; `en` es su traducción y solo existe si `Plan.en` está.
 */
export type Idioma = "es" | "en";

export type Plan = {
  id: string;
  frase: string;
  /**
   * El idioma en el que está escrito el plan. Siempre `es`: el español es el
   * original y lo que se valida. El inglés de `en` es su traducción.
   */
  idioma: "es";
  /**
   * El arquetipo decide la anatomía, el banco de fotos y el gesto de portada.
   * La interfaz y el Director lo leen para no pedirle horario a una landing.
   */
  arquetipo: Arquetipo;
  sector: SectorId;
  oficio: string;
  direccion: Direccion;
  datos: DatosNegocio;
  carta: Carta;
  copy: CopyNegocio;
  fotos: Foto[];
  /** La biblioteca del popover: tres fotos por uso, la primera es la del plan. */
  candidatas: Candidatas;
  secciones: Seccion[];
  omitidas: SeccionOmitida[];
  /** Gesto de portada decidido: foto a sangre, partida o solo tipos. */
  gesto: GestoPortada;
  /** La línea de argumento: por qué esta página es de este negocio y de ningún otro. */
  defensa: string;
  /**
   * Columnas de la carta decididas: 2 por defecto y 3 solo con seis platos o más.
   * `reticulaCarta` sigue siendo lo que pinta el lienzo mientras el CSS no lea esto.
   */
  columnas: ColumnasCarta;
  /** Columnas de la barra. La retícula no deja tarjetas huérfanas (§5 de la carta). */
  reticulaCarta: number;
  /** `director` si la pensó el modelo; `motor` si cayó al determinista. */
  origen: OrigenPlan;
  /**
   * El bloque propio de la oferta. Opcional porque el arquetipo `local` no lo
   * tiene: en una oferta siempre está, escrito por el modelo o por el respaldo.
   */
  oferta?: OfertaPlan;
  /**
   * La página en inglés, ya traducida y validada. `undefined` significa que no
   * hay inglés: o no había transporte, o la traducción falló o vino incompleta.
   * Nunca se guarda a medias —una página medio en inglés no se publica—, así que
   * la página queda solo en español.
   */
  en?: TextosEn;
};

/**
 * Un medio puesto por el cliente: una imagen o un vídeo con su `poster`.
 * `alt` viaja con el medio —el de la candidata de la biblioteca o vacío— y nunca
 * se hereda de la foto que estaba antes: vacío significa «no se sabe».
 */
export type Medio = { tipo: "imagen" | "video"; src: string; poster: string; alt: string };

/**
 * Todo lo que el cliente ha tocado, en un solo documento serializable. El plan no se
 * guarda: se recalcula desde aquí, así el lienzo y `/p/:id` cuentan lo mismo.
 */
export type Ediciones = {
  parches: Record<string, string>;
  medios: Record<string, Medio | null>;
  /** Enlaces añadidos a la navegación de la cabecera, con su ancla real. */
  enlaces: { etiqueta: string; ancla: string }[];
  retiradas: SeccionId[];
  columnas: number | null;
  fotosCompletas: boolean;
};

export type CampoDato = "horario" | "direccion" | "telefono";

/** Cada sugerencia es un cambio aplicable: no hay consejo sin acción. */
export type AccionSugerencia =
  | { tipo: "pedir-dato"; campo: CampoDato; pregunta: string }
  | { tipo: "numerar-precios"; platos: string[] }
  | { tipo: "acortar-titular"; propuesta: string }
  | { tipo: "acortar-entradilla"; propuesta: string }
  | { tipo: "anadir-enlace"; etiqueta: string; ancla: string }
  | { tipo: "anadir-fotos"; claves: string[] }
  | { tipo: "retirar-seccion"; seccion: SeccionId }
  | { tipo: "reticula"; columnas: number };

export type Impacto = "alta" | "media" | "baja";

export type Sugerencia = {
  id: string;
  regla: string;
  texto: string;
  impacto: Impacto;
  accion: AccionSugerencia;
};

/** Variante de portada que elige el Director (docs/DIRECTOR.md). */
export type GestoPortada = "foto-completa" | "partida" | "tipografica";

/**
 * Lo que un hueco tiene prohibido nombrar en su titular: la otra mitad del
 * ángulo. El ángulo dice de qué habla la propuesta; esto dice de qué no, porque
 * un tema compartido no basta: dos huecos acaban diciendo el mismo dato con las
 * comas cambiadas.
 */
export type Prohibicion = {
  /** No puede nombrar el oficio del negocio. */
  oficio?: boolean;
  /** No puede nombrar la ciudad. */
  ciudad?: boolean;
  /** No puede nombrar el horario ni la hora. */
  horario?: boolean;
};

/**
 * Un hueco de la tanda de propuestas: la dirección y el gesto vienen impuestos
 * y el modelo no los elige, solo escribe el copy dentro de ellos. `etiqueta` es
 * lo que se le enseña al cliente para distinguir una propuesta de otra.
 */
export type Asignacion = {
  direccion: DireccionId;
  gesto: GestoPortada;
  etiqueta: string;
  /**
   * El enfoque editorial de este hueco: «el oficio y el origen», «el lugar y la
   * gente», «el ritual y la hora». Cada hueco escribe desde el suyo y no ve los
   * otros, para que las tres propuestas no digan lo mismo con otro color.
   */
  angulo: string;
  /**
   * El mismo enfoque cuando la página es una oferta. Una oferta no tiene oficio
   * ni puerta que contar —ese ángulo pide «el pan de la esquina» y «espacio de
   * trabajo»—, así que habla del precio, del plazo y de la prueba.
   */
  anguloOferta?: string;
  /**
   * El material que este hueco no puede nombrar. Es obligatorio declararlo —aunque
   * no prohíba nada— para que ningún hueco salga sin decidir de qué no habla.
   */
  prohibe: Prohibicion;
};

/** Columnas de la carta: dos, o tres cuando la carta tiene seis platos o más. */
export type ColumnasCarta = 2 | 3;

/**
 * Las tres fotos que elige el Director: el nombre de archivo de una candidata de
 * ese uso. La cadena vacía solo es legal cuando el oficio no tiene banco.
 */
export type FotosDirector = { portada: string; local: string; detalle: string };

/** Los tres colores de la página, en `#RRGGBB`. */
export type Paleta = { papel: string; tinta: string; acento: string };

/**
 * Lo que devuelve el Director: decisiones, nunca código. El motor las valida
 * (`validacion.ts`) y las ejecuta; una salida inválida no llega al plan.
 */
export type SalidaDirector = {
  direccion: DireccionId;
  paleta: Paleta;
  titular: string;
  entradilla: string;
  parrafos: string[];
  gesto: GestoPortada;
  fotos: FotosDirector;
  columnas: ColumnasCarta;
  secciones: SeccionId[];
  defensa: string;
  excepcion?: string;
  /** El bloque propio de la oferta (regla 16). Solo en el arquetipo `oferta`. */
  oferta?: OfertaPlan;
};

/** El único idioma que habla `director.ts`: mandar texto, recibir texto. */
export interface TransporteDirector {
  completo(entrada: { sistema: string; usuario: string; maxSalida: number }): Promise<string>;
}
