// La app del estudio: chat de 380 px a la izquierda y la página a la derecha.
// Todo lo que se toca vive en `ediciones`, se guarda en este navegador y se
// recalcula con el motor: el lienzo y `/p/:id` cuentan lo mismo.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import {
  EDICIONES_VACIAS,
  aplicarEdiciones,
  conMedio,
  conParche,
  guardarEdiciones,
  indiceActivo,
  leerEdiciones,
  metadatosDe,
} from "../motor/index.ts";
import type { Ediciones, Idioma, Medio, OrigenPlan, Plan } from "../motor/tipos.ts";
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

/**
 * Los pasos del estudio, en el orden en que pasan de verdad: el cliente lee la
 * frase, elige una dirección, escribe el titular y maqueta. La petición trae los
 * cuatro hechos de golpe, así que no hay respuesta intermedia que los vaya
 * confirmando: se enseña el primero, que sí consta, y los demás quedan por venir.
 */
const PASOS = ["Leyendo tu negocio", "Eligiendo dirección", "Escribiendo el titular", "Maquetando"];

/** Cuánto se espera antes de decir que el estudio sigue trabajando. */
const PACIENCIA_MS = 6000;

/** Lo que devuelve `/api/generar`, ya comprobado, o `null` si no se puede pintar. */
function leerTanda(cuerpo: string): PropuestaVista[] | null {
  let crudo: unknown;
  try {
    crudo = JSON.parse(cuerpo);
  } catch {
    return null;
  }
  if (typeof crudo !== "object" || crudo === null) return null;
  const lista = (crudo as { propuestas?: unknown }).propuestas;
  if (!Array.isArray(lista) || lista.length === 0) return null;
  const vistas: PropuestaVista[] = [];
  for (const item of lista) {
    if (typeof item !== "object" || item === null) return null;
    const { etiqueta, direccion, origen, plan } = item as Record<string, unknown>;
    if (typeof etiqueta !== "string" || typeof direccion !== "string") return null;
    if (typeof plan !== "object" || plan === null) return null;
    if (typeof (plan as { datos?: unknown }).datos !== "object") return null;
    vistas.push({ etiqueta, direccion, origen: origen === "director" ? "director" : "motor", plan: plan as Plan });
  }
  return vistas;
}

/**
 * El motivo de un «no», con lo que dijo el servidor por delante. Un 400 trae el
 * motivo exacto (frase corta, frase con HTML); un 429 trae `retry-after` y se
 * dice cuánto falta. Si el servidor no explicó nada, se dice eso y el código.
 */
function motivoDe(estado: number, cuerpo: string, retry: string | null): string {
  const dicho = cuerpo.trim();
  if (estado === 429) {
    const segundos = Number.parseInt(retry ?? "", 10);
    const espera =
      Number.isFinite(segundos) && segundos > 0
        ? `Espera ${segundos} s y vuelve a pedirlas.`
        : "Espera un poco y vuelve a pedirlas.";
    // El servidor ya dice cuánto falta en su mensaje: no se repite dos veces.
    if (/espera/i.test(dicho)) return dicho;
    return dicho === "" ? espera : `${dicho} ${espera}`;
  }
  if (dicho !== "") return dicho;
  if (estado === 400) return "El estudio no aceptó la frase y no dejó motivo.";
  return `El estudio respondió ${estado} sin decir por qué: vuelve a intentarlo.`;
}

/**
 * La pantalla de entrada: sin propuestas no hay lienzo que enseñar, hay un
 * encargo que pedir. Un titular que pregunta por el negocio, un campo grande y
 * un botón sólido: nada más, porque no hay nada más que decidir todavía.
 */
export function Entrada({ onListo }: { onListo: (propuestas: PropuestaVista[]) => void }) {
  const [frase, setFrase] = useState("");
  const [enviando, setEnviando] = useState(false);
  /** `-1` sin petición; `0` mientras el estudio lee la frase. Nunca pasa de ahí sola. */
  const [paso, setPaso] = useState(-1);
  /** La respuesta tarda: se dice que sigue trabajando, no se inventa un paso nuevo. */
  const [tarda, setTarda] = useState(false);
  const [aviso, setAviso] = useState("");
  /** El estado no llega al siguiente clic: dos toques seguidos no son dos tandas. */
  const enCurso = useRef(false);

  const texto = frase.trim();

  async function generar() {
    // Una petición a la vez: ni por doble clic ni por Enter con el botón apretado.
    if (enviando || enCurso.current) return;
    // Sin frase no se llama al estudio: se dice en la pantalla y no se gasta cupo.
    if (texto === "") {
      setAviso("Escribe el negocio en una frase: con eso ya puede empezar el estudio.");
      return;
    }
    enCurso.current = true;
    setEnviando(true);
    setAviso("");
    setTarda(false);
    // Lo único que consta al salir de aquí: la frase acaba de irse al estudio.
    setPaso(0);
    const reloj = setTimeout(() => setTarda(true), PACIENCIA_MS);
    try {
      const respuesta = await fetch("/api/generar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ frase: texto }),
      });
      const cuerpo = await respuesta.text();
      if (!respuesta.ok) {
        setAviso(motivoDe(respuesta.status, cuerpo, respuesta.headers.get("retry-after")));
        setPaso(-1);
        return;
      }
      const tanda = leerTanda(cuerpo);
      if (tanda === null) {
        setAviso("El estudio contestó con una tanda que no se puede pintar: vuelve a pedirla.");
        setPaso(-1);
        return;
      }
      onListo(tanda);
    } catch {
      setAviso("No se pudo hablar con el estudio: revisa la conexión y vuelve a pedirlo.");
      setPaso(-1);
    } finally {
      clearTimeout(reloj);
      enCurso.current = false;
      setEnviando(false);
    }
  }

  return (
    <div className="a-entrada">
      <div className="a-entrada__caja">
        <div className="a-entrada__dicho">
          <h1 className="a-entrada__pregunta" id="pregunta">
            ¿Qué negocio vamos a poner en pie?
          </h1>
          <p className="a-entrada__pie" id="pista">
            Cuéntalo en una frase: qué es, dónde está y a quién atiende. El estudio elige la dirección y
            devuelve tres páginas terminadas.
          </p>
        </div>
        <div className="a-entrada__formulario">
          {/* El único campo: el titular de arriba hace de etiqueta. */}
          <textarea
            className="a-entrada__campo"
            aria-labelledby="pregunta"
            aria-describedby="pista"
            rows={3}
            maxLength={400}
            value={frase}
            disabled={enviando}
            placeholder="Una panadería de masa madre en Pasto, con dos mesas y horno de leña."
            onChange={(evento) => setFrase(evento.currentTarget.value)}
            onKeyDown={(evento) => {
              // Enter pide la tanda; Mayús+Enter hace un salto de línea.
              if (evento.key === "Enter" && !evento.shiftKey) {
                evento.preventDefault();
                void generar();
              }
            }}
          />
          <button
            type="button"
            className="a-entrada__generar"
            disabled={enviando}
            aria-disabled={enviando}
            aria-busy={enviando}
            data-ocupado={enviando ? "true" : "false"}
            onClick={() => void generar()}
          >
            {enviando ? "Generando las tres propuestas" : "Generar tres propuestas"}
            {enviando && <span className="a-entrada__generar-pulso" aria-hidden="true" />}
          </button>
          {aviso !== "" && (
            <p className="a-entrada__aviso" role="alert">
              {aviso}
            </p>
          )}
        </div>
        {/* La otra mitad de la pantalla: lo que va a pasar al pulsar, dicho antes
            de pulsar. Ningún paso se marca hasta que la petición lo sostiene. */}
        <aside className="a-entrada__estudio" aria-labelledby="estudio">
          <h2 className="a-entrada__estudio-titulo" id="estudio">
            Lo que hace el estudio
          </h2>
          <ol className="a-pasos" aria-labelledby="estudio">
            {PASOS.map((nombre, posicion) => (
              <li
                key={nombre}
                className="a-pasos__paso"
                data-estado={posicion < paso ? "hecho" : posicion === paso ? "activo" : "espera"}
              >
                {nombre}
              </li>
            ))}
          </ol>
          {tarda && (
            <p className="a-pasos__aviso" role="status">
              Sigue trabajando: la tanda todavía no ha llegado y el paso no cambia hasta que acabe.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Lo que el estudio tiene en la mano: el plan de arranque y la tanda pedida. */
type Sesion = { plan: Plan; propuestas: PropuestaVista[] };

/**
 * Lo que monta el cliente: la entrada mientras no haya negocio y el lienzo en
 * cuanto llega la tanda. `/` ya no sirve un plan de ejemplo, así que el estado
 * inicial puede estar vacío sin que eso sea un error.
 */
export function Lienzo({ plan, propuestas }: { plan: Plan | null; propuestas: PropuestaVista[] }) {
  const [sesion, setSesion] = useState<Sesion | null>(() => {
    const inicial = plan ?? propuestas[0]?.plan ?? null;
    return inicial === null ? null : { plan: inicial, propuestas };
  });

  if (sesion === null) {
    return <Entrada onListo={(nuevas) => setSesion({ plan: nuevas[0]!.plan, propuestas: nuevas })} />;
  }
  return <App plan={sesion.plan} propuestas={sesion.propuestas} />;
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
  /** El idioma de la página: el español es el original y el inglés su traducción. */
  const [idioma, setIdioma] = useState<Idioma>("es");

  // Las ediciones son las mismas claves en las tres propuestas: se aplican a todas
  // para que la miniatura de la activa no se quede contando otra cosa.
  const vistas = useMemo(
    () => propuestas.map((propuesta) => aplicarEdiciones(propuesta.plan, ediciones)),
    [propuestas, ediciones],
  );
  const plan = vistas[indice] ?? aplicarEdiciones(baseActiva, ediciones);

  // Sin traducción no hay nada que elegir: no se pinta el control, ni deshabilitado.
  const hayIngles = plan.en !== undefined;

  useEffect(() => {
    const almacen = almacenDelNavegador();
    if (almacen !== null) guardarEdiciones(almacen, base.id, ediciones);
  }, [base.id, ediciones]);

  /**
   * Los metadatos de la página, en el título y la descripción del documento. En
   * español manda el estudio y sus metadatos no se tocan; en inglés manda la
   * página traducida, que es la que se está leyendo, y al volver se repone lo que
   * había. Los originales se guardan la primera vez que corre el efecto: al pintar
   * en el servidor no hay documento.
   */
  const originales = useRef<{ titulo: string; descripcion: string } | null>(null);
  useEffect(() => {
    const meta = document.querySelector('meta[name="description"]');
    originales.current ??= {
      titulo: document.title,
      descripcion: meta?.getAttribute("content") ?? "",
    };
    const enIngles = idioma === "en" && plan.en !== undefined;
    const metadatos = enIngles ? metadatosDe(plan, "en") : originales.current;
    document.title = metadatos.titulo;
    meta?.setAttribute("content", metadatos.descripcion);
  }, [idioma, plan]);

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
        {/* Los dos idiomas, dos botones de verdad: el elegido se ve apretado. */}
        {hayIngles && (
          <div className="a-idiomas" role="group" aria-label="Idioma de la página">
            {(["es", "en"] as const).map((codigo) => (
              <button
                key={codigo}
                type="button"
                className="a-idiomas__boton"
                aria-pressed={idioma === codigo}
                onClick={() => setIdioma(codigo)}
              >
                {codigo.toUpperCase()}
              </button>
            ))}
          </div>
        )}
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
                      <Pagina
                        plan={vistas[posicion] ?? propuesta.plan}
                        prefijo={`mini-${posicion}-`}
                        idioma={idioma}
                      />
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
        idioma={idioma}
      />
      <div
        className="a-lienzo"
        onPointerDown={() => {
          // Tocar la página cierra la hoja del móvil; en escritorio no hace nada.
          if (window.matchMedia("(max-width: 900px)").matches) setHojaAbierta(false);
        }}
      >
        <Pagina plan={plan} edicion={edicion} idioma={idioma} />
      </div>
    </div>
  );
}
