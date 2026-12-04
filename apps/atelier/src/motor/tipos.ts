// Tipos del motor. Todo dato puro: sin DOM, sin React, sin red.

export type DireccionId = "tostado" | "acero" | "sala";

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
  | "cierre";

/** Fondo de la sección: papel (claro), tinta (banda oscura) o foto. */
export type Variante = "papel" | "tinta";

export type Seccion = { id: SeccionId; titulo: string; variante: Variante };
export type SeccionOmitida = { id: SeccionId; motivo: string };

export type Plan = {
  id: string;
  frase: string;
  sector: SectorId;
  oficio: string;
  direccion: Direccion;
  datos: DatosNegocio;
  carta: Carta;
  copy: CopyNegocio;
  fotos: Foto[];
  secciones: Seccion[];
  omitidas: SeccionOmitida[];
  /** Columnas de la barra. La retícula no deja tarjetas huérfanas (§5 de la carta). */
  reticulaCarta: number;
};

/** Un medio puesto por el cliente: una imagen o un vídeo con su `poster`. */
export type Medio = { tipo: "imagen" | "video"; src: string; poster: string };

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
