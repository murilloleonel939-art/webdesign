// La app del estudio: chat de 380 px a la izquierda y la página a la derecha.
// Todo lo que se toca vive en `ediciones`, se guarda en este navegador y se
// recalcula con el motor: el lienzo y `/p/:id` cuentan lo mismo.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import {
  EDICIONES_VACIAS,
  aplicarEdiciones,
  conMedio,
  conParche,
  guardarEdiciones,
  indiceActivo,
  leerEdiciones,
} from "../motor/index.ts";
import type { Ediciones, Medio, OrigenPlan, Plan } from "../motor/tipos.ts";
import { Chat } from "./Chat.tsx";
import { IconoPanel } from "./iconos.tsx";
import { Pagina } from "./Pagina.tsx";

/** El almacén del navegador, tolerando que esté prohibido. */
function almacenDelNavegador(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** El id de publicación lo pone el servidor: viaja el plan sin él. */
function sinId(plan: Plan): Omit<Plan, "id"> {
  const { id, ...resto } = plan;
  void id;
  return resto;
}

/** Una propuesta tal como la deja el servidor en `datos-propuestas`. */
export type PropuestaVista = {
  etiqueta: string;
  direccion: string;
  /** `director` si la escribió el modelo; `motor` si ese hueco cayó a la plantilla. */
  origen: OrigenPlan;
  plan: Plan;
};

/**
 * El nombre de la propuesta, de una palabra: la etiqueta de su dirección
 * («Tostado», «Acero», «Sala»). Nunca se recorta: si no cabe, encoge la miniatura.
 */
function nombreDe(propuesta: PropuestaVista): string {
  const propia = propuesta.plan.direccion?.etiqueta ?? "";
  const fuente = propia.trim() !== "" ? propia : propuesta.etiqueta;
  return fuente.split(",")[0]!.trim().split(/\s+/)[0] ?? "";
}

/** El gesto de portada, dicho corto y en minúsculas, para la segunda línea. */
const GESTOS: Record<string, string> = {
  tipografica: "solo tipos",
  partida: "portada partida",
  "foto-completa": "foto a sangre",
};

function gestoDe(propuesta: PropuestaVista): string {
  const cola = propuesta.etiqueta.split(",")[1];
  if (cola !== undefined && cola.trim() !== "") return cola.trim().toLowerCase();
  return GESTOS[propuesta.plan.gesto] ?? "";
}

/** Lo que se lee y se anuncia cuando esa propuesta no la escribió el Director. */
function avisoDeMotor(propuesta: PropuestaVista): string {
  return `${nombreDe(propuesta)}: esta propuesta no la escribió el Director, sale del motor del estudio.`;
}

export function App({ plan: base, propuestas: tanda = [] }: { plan: Plan; propuestas?: PropuestaVista[] }) {
  /**
   * Las tres propuestas del estudio. Sin tanda —un HTML viejo o una prueba— queda
   * el plan de siempre como única propuesta: la app nunca se queda sin página.
   */
  const propuestas = useMemo<PropuestaVista[]>(
    () =>
      tanda.length > 0
        ? tanda
        : [{ etiqueta: base.datos.nombre, direccion: base.direccion.id, origen: base.origen, plan: base }],
    [tanda, base],
  );
  /**
   * Cuál de las tres se está mirando y se publica: la primera que escribió el
   * Director, como en el servidor. Abrir en la primera a ciegas enseñaba la
   * plantilla del motor como si fuera la propuesta buena.
   */
  const [activa, setActiva] = useState(() => indiceActivo(propuestas));
  const indice = Math.min(activa, propuestas.length - 1);
  const baseActiva = propuestas[indice]?.plan ?? base;

  const [ediciones, setEdiciones] = useState<Ediciones>(() => {
    const almacen = almacenDelNavegador();
    return almacen === null ? EDICIONES_VACIAS : leerEdiciones(almacen, base.id);
  });
  const [estado, setEstado] = useState("");
  /** El enlace que devolvió el servidor al publicar; vacío hasta publicar. */
  const [publicado, setPublicado] = useState("");
  /** En escritorio: el chat se oculta y la página llena el ancho. */
  const [chatVisible, setChatVisible] = useState(true);
  /** En móvil: la hoja del chat arranca cerrada para que se vea la portada. */
  const [hojaAbierta, setHojaAbierta] = useState(false);

  // Las ediciones son las mismas claves en las tres propuestas: se aplican a todas
  // para que la miniatura de la activa no se quede contando otra cosa.
  const vistas = useMemo(
    () => propuestas.map((propuesta) => aplicarEdiciones(propuesta.plan, ediciones)),
    [propuestas, ediciones],
  );
  const plan = vistas[indice] ?? aplicarEdiciones(baseActiva, ediciones);

  useEffect(() => {
    const almacen = almacenDelNavegador();
    if (almacen !== null) guardarEdiciones(almacen, base.id, ediciones);
  }, [base.id, ediciones]);

  const editarTexto = useCallback((clave: string, valor: string) => {
    setEdiciones((previas) => conParche(previas, clave, valor));
  }, []);

  const editarMedio = useCallback((uso: string, medio: Medio | null) => {
    setEdiciones((previas) => conMedio(previas, uso, medio));
  }, []);

  const edicion = useMemo(() => ({ texto: editarTexto, medio: editarMedio }), [editarTexto, editarMedio]);

  async function publicar() {
    try {
      const respuesta = await fetch("/api/publicar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sinId(plan)),
      });
      if (!respuesta.ok) {
        setEstado("No se pudo dejar el sitio en el servidor");
        return;
      }
      const cuerpo = (await respuesta.json()) as { id?: unknown };
      if (typeof cuerpo.id !== "string" || cuerpo.id === "") {
        setEstado("El servidor no devolvió el enlace");
        return;
      }
      const enlace = `${window.location.origin}/p/${cuerpo.id}`;
      setPublicado(enlace);
      try {
        await navigator.clipboard.writeText(enlace);
        setEstado("Enlace copiado");
      } catch {
        setEstado(enlace);
      }
    } catch {
      setEstado("No se pudo dejar el sitio en el servidor");
    }
  }

  const clases = [
    "a-shell",
    chatVisible ? "" : "a-shell--sin-chat",
    hojaAbierta ? "a-shell--hoja-abierta" : "",
  ]
    .filter((clase) => clase !== "")
    .join(" ");

  return (
    <div className={clases}>
      <header className="a-shell__cabecera">
        <span className="a-shell__marca">Atelier</span>
        <span className="a-shell__sitio">{plan.datos.nombre}</span>
        {publicado === "" ? (
          <span className="a-shell__estado" role="status">
            {estado}
          </span>
        ) : (
          <a className="a-shell__estado" role="status" href={publicado} target="_blank" rel="noreferrer">
            {estado}
          </a>
        )}
        <button
          type="button"
          className="a-shell__alternar"
          aria-expanded={chatVisible}
          aria-controls="chat-estudio"
          aria-label={chatVisible ? "Ocultar chat" : "Mostrar chat"}
          title={chatVisible ? "Ocultar chat" : "Mostrar chat"}
          onClick={() => setChatVisible((visible) => !visible)}
        >
          <IconoPanel />
        </button>
        <button type="button" className="a-shell__publicar" onClick={publicar}>
          Publicar
        </button>
        {/* Las tres propuestas, en pequeño y de verdad: cada una es la página
            renderizada y escalada, no una captura ni un cuadrado de color. */}
        <div className="a-propuestas" role="group" aria-label="Las tres propuestas del estudio">
          {propuestas.map((propuesta, posicion) => {
            // La que cayó al motor no se disimula: se dice en la etiqueta y se explica.
            const esDelMotor = propuesta.origen !== "director";
            const aviso = esDelMotor ? avisoDeMotor(propuesta) : undefined;
            return (
              <div
                key={`${propuesta.etiqueta}-${posicion}`}
                className={posicion === indice ? "a-propuesta a-propuesta--activa" : "a-propuesta"}
                style={{ "--filete": propuesta.plan.direccion?.acento ?? "#c07a4e" } as CSSProperties}
              >
                <button
                  type="button"
                  className="a-propuesta__boton"
                  aria-pressed={posicion === indice}
                  title={aviso}
                  aria-label={aviso}
                  onClick={() => setActiva(posicion)}
                >
                  {/* `inert`: la miniatura no se toca ni se anuncia; el botón manda. */}
                  <span className="a-propuesta__marco" inert>
                    <span className="a-propuesta__pliego">
                      <Pagina plan={vistas[posicion] ?? propuesta.plan} prefijo={`mini-${posicion}-`} />
                    </span>
                  </span>
                  {/* El filete del color de esa dirección: la elegida se ve sin preguntar. */}
                  <span className="a-propuesta__filete" aria-hidden="true" />
                  <span className="a-propuesta__etiqueta">
                    {nombreDe(propuesta)}
                    {esDelMotor ? <span className="a-propuesta__motor">del motor</span> : null}
                  </span>
                  <span className="a-propuesta__gesto">{gestoDe(propuesta)}</span>
                </button>
              </div>
            );
          })}
        </div>
      </header>
      <Chat
        plan={plan}
        ediciones={ediciones}
        onEdiciones={setEdiciones}
        abierta={hojaAbierta}
        onHoja={setHojaAbierta}
      />
      <div
        className="a-lienzo"
        onPointerDown={() => {
          // Tocar la página cierra la hoja del móvil; en escritorio no hace nada.
          if (window.matchMedia("(max-width: 900px)").matches) setHojaAbierta(false);
        }}
      >
        <Pagina plan={plan} edicion={edicion} />
      </div>
    </div>
  );
}
