// El chat del estudio: la frase del cliente, lo que se ha montado y las
// sugerencias del motor como lista numerada que se aplica en el momento.
// En móvil es una hoja inferior que arranca cerrada: solo se ve el tirador.
import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import { aplicarSugerencia, sugerencias } from "../motor/index.ts";
import type { DireccionId, Ediciones, Idioma, Plan } from "../motor/tipos.ts";

type Props = {
  plan: Plan;
  ediciones: Ediciones;
  /** Actualizador, no valor: dos «Aplicar» seguidos no se pisan entre sí. */
  onEdiciones: (actualizar: (previas: Ediciones) => Ediciones) => void;
  /** La hoja está desplegada (solo manda en móvil; en escritorio siempre se ve). */
  abierta: boolean;
  /** Abre o cierra la hoja: lo usan el toque, el deslizamiento y la página. */
  onHoja: (abierta: boolean) => void;
  /** El idioma que se está viendo: en inglés no hay nada que cambiar. */
  idioma?: Idioma;
};

/** Lo que hay que mover el dedo para que un roce no cuente como deslizamiento. */
const DESLIZ = 20;

/**
 * Lo que el estudio dice de la propuesta que se está viendo: qué dirección lleva,
 * desde qué ángulo se escribió y en qué se separa de las otras dos. Cada propuesta
 * trae una dirección distinta —la impone la asignación—, así que el panel nunca
 * repite la misma frase: si se cambia de propuesta, cambia lo que se lee.
 * Se habla de la marca del cliente, nunca de la mecánica de esta herramienta.
 */
const LECTURA: Record<DireccionId, (nombre: string) => string> = {
  tostado: (nombre) =>
    `Para ${nombre} el estudio eligió Tostado: papel cálido, serif de libro y la marca sostenida en la palabra. ` +
    "Esta es la propuesta del oficio y el origen, la de cómo se hace lo que se sirve y de dónde viene; " +
    "las otras dos miran al lugar y su gente, y al ritual y la hora.",
  acero: (nombre) =>
    `Para ${nombre} el estudio eligió Acero: fondo oscuro, señalética y una retícula que aguanta el pulso de la calle. ` +
    "Esta es la propuesta del lugar y la gente que lo sostiene, la de la puerta abierta y quien está detrás; " +
    "las otras dos miran al oficio y el origen, y al ritual y la hora.",
  sala: (nombre) =>
    `Para ${nombre} el estudio eligió Sala: papel claro, serif de lectura y aire alrededor de cada línea. ` +
    "Esta es la propuesta del ritual y la hora, la de la visita contada de principio a fin; " +
    "las otras dos miran al oficio y el origen, y al lugar y su gente.",
};

export function Chat({ plan, ediciones, onEdiciones, abierta, onHoja, idioma = "es" }: Props) {
  const [respuestas, setRespuestas] = useState<Record<string, string>>({});
  const desde = useRef<number | null>(null);
  const lista = sugerencias(plan);

  function aplicar(id: string, sugerencia: (typeof lista)[number]) {
    const respuesta = respuestas[id] ?? "";
    onEdiciones((previas) => aplicarSugerencia(plan, previas, sugerencia, respuesta));
  }

  function alBajarDedo(evento: PointerEvent<HTMLButtonElement>) {
    desde.current = evento.clientY;
  }

  function alLevantarDedo(evento: PointerEvent<HTMLButtonElement>) {
    const inicio = desde.current;
    desde.current = null;
    if (inicio === null) return;
    const recorrido = evento.clientY - inicio;
    if (Math.abs(recorrido) < DESLIZ) return; // un toque lo resuelve el clic
    onHoja(recorrido < 0);
  }

  return (
    <aside className="a-chat" id="chat-estudio" aria-label="Chat del estudio" data-hoja={abierta ? "abierta" : "cerrada"}>
      <button
        type="button"
        className="a-chat__tirador"
        aria-expanded={abierta}
        aria-controls="chat-estudio"
        onClick={() => onHoja(!abierta)}
        onPointerDown={alBajarDedo}
        onPointerUp={alLevantarDedo}
      >
        <span className="a-chat__asa" aria-hidden="true" />
        <span className="a-chat__tirador-texto">¿Qué cambiamos?</span>
      </button>
      <p className="a-chat__dicho">«{plan.frase}»</p>
      {/* En inglés la página es vista previa: se lee, no se toca. Se dice aquí, en
          español, en una línea y sin dar instrucciones de herramienta. */}
      {idioma === "en" && (
        <p className="a-chat__aviso">
          La página se lee en inglés como vista previa: aquí no se cambia nada. Vuelve a ES para
          editar el texto.
        </p>
      )}
      <p className="a-chat__estudio">{LECTURA[plan.direccion.id](plan.datos.nombre)}</p>
      {/* El argumento de la página, en una línea y como un mensaje más del chat.
          Solo lo dice el Director: el motor ya escribe el suyo sin presumir. */}
      {plan.origen === "director" && (
        <p className="a-chat__defensa">{plan.defensa}</p>
      )}
      {/* En inglés no se ofrece ningún cambio: la lista de sugerencias es edición,
          y aquí no la hay. */}
      {idioma !== "en" && (
        <ol className="a-chat__sugerencias">
          {lista.map((sugerencia) => {
            const pideDato = sugerencia.accion.tipo === "pedir-dato";
            const respuesta = respuestas[sugerencia.id] ?? "";
            return (
              <li key={sugerencia.id} className="a-chat__sugerencia" data-regla={sugerencia.regla}>
                <p className="a-chat__texto">{sugerencia.texto}</p>
                {sugerencia.accion.tipo === "pedir-dato" && (
                  <input
                    className="a-chat__dato"
                    value={respuesta}
                    placeholder={sugerencia.accion.pregunta}
                    aria-label={sugerencia.accion.pregunta}
                    onChange={(evento) =>
                      setRespuestas({ ...respuestas, [sugerencia.id]: evento.currentTarget.value })
                    }
                  />
                )}
                <button
                  type="button"
                  className="a-chat__aplicar"
                  disabled={pideDato && respuesta.trim() === ""}
                  onClick={() => aplicar(sugerencia.id, sugerencia)}
                >
                  Aplicar
                </button>
              </li>
            );
          })}
          {lista.length === 0 && (
            <li className="a-chat__sugerencia a-chat__sugerencia--vacia">
              <p className="a-chat__texto">No queda nada pendiente: la página está como debe estar.</p>
            </li>
          )}
        </ol>
      )}
    </aside>
  );
}
