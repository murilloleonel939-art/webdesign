// La app del estudio: chat de 380 px a la izquierda y la página a la derecha.
// Todo lo que se toca vive en `ediciones`, se guarda en este navegador y se
// recalcula con el motor: el lienzo y `/p/:id` cuentan lo mismo.
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  EDICIONES_VACIAS,
  aplicarEdiciones,
  conMedio,
  conParche,
  guardarEdiciones,
  leerEdiciones,
} from "../motor/index.ts";
import type { Ediciones, Medio, Plan } from "../motor/tipos.ts";
import { Chat } from "./Chat.tsx";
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

export function App({ plan: base }: { plan: Plan }) {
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

  const plan = useMemo(() => aplicarEdiciones(base, ediciones), [base, ediciones]);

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
          onClick={() => setChatVisible((visible) => !visible)}
        >
          {chatVisible ? "Ocultar chat" : "Mostrar chat"}
        </button>
        <button type="button" className="a-shell__publicar" onClick={publicar}>
          Publicar
        </button>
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
