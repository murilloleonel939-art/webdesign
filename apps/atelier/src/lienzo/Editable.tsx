// Edición en sitio: el texto se toca sobre la página y la foto se cambia desde
// su propio popover. Esc revierte, Enter y salir del campo confirman.
import { useRef, useState } from "react";
import type { KeyboardEvent, FocusEvent } from "react";
import { esVideo, urlMedioSegura } from "../motor/index.ts";
import type { Candidata, Medio } from "../motor/tipos.ts";

type Etiqueta = "h1" | "h2" | "h3" | "p" | "span" | "dt" | "dd";

type PropsTexto = {
  clave: string;
  valor: string;
  onEditar: (clave: string, valor: string) => void;
  como?: Etiqueta;
  className?: string | undefined;
};

/** El texto editable en sitio. La clave viaja en `data-ed` y en el parche. */
export function Editable({ clave, valor, onEditar, como = "span", className }: PropsTexto) {
  const Etiqueta = como;
  const [editando, setEditando] = useState(false);
  const cancelado = useRef(false);

  function alTeclear(evento: KeyboardEvent<HTMLElement>) {
    if (evento.key === "Escape") {
      evento.preventDefault();
      const nodo = evento.currentTarget;
      nodo.textContent = valor;
      cancelado.current = true;
      nodo.blur();
      return;
    }
    if (evento.key === "Enter") {
      evento.preventDefault();
      evento.currentTarget.blur();
    }
  }

  function alSalir(evento: FocusEvent<HTMLElement>) {
    const nodo = evento.currentTarget;
    setEditando(false);
    if (cancelado.current) {
      cancelado.current = false;
      nodo.textContent = valor;
      return;
    }
    const texto = (nodo.textContent ?? "").replace(/\s+/g, " ").trim();
    if (texto === "" || texto === valor) {
      nodo.textContent = valor;
      return;
    }
    onEditar(clave, texto);
  }

  return (
    <Etiqueta
      className={`a-editable ${className ?? ""}`.trim()}
      contentEditable={true}
      suppressContentEditableWarning={true}
      spellCheck={false}
      role="textbox"
      tabIndex={0}
      data-ed={clave}
      data-editando={editando ? "si" : undefined}
      onFocus={() => setEditando(true)}
      onBlur={alSalir}
      onKeyDown={alTeclear}
    >
      {valor}
    </Etiqueta>
  );
}

type PropsBiblioteca = {
  uso: string;
  candidatas: Candidata[];
  onMedio: (uso: string, medio: Medio | null) => void;
};

/**
 * La fila «De la biblioteca»: las fotos del banco para ese uso, en miniatura.
 * Al pulsar una, la foto entra en el lienzo como imagen de ese uso; el alt viaja con ella.
 */
export function FilaBiblioteca({ uso, candidatas, onMedio }: PropsBiblioteca) {
  return (
    <div className="a-biblioteca">
      <span className="a-popover__rotulo">De la biblioteca</span>
      <div className="a-biblioteca__fila">
        {candidatas.map((candidata) => (
          <button
            key={candidata.src}
            type="button"
            className="a-biblioteca__miniatura"
            onClick={() =>
              onMedio(uso, { tipo: "imagen", src: candidata.src, poster: "", alt: candidata.alt })
            }
          >
            <img src={candidata.src} alt={candidata.alt} />
          </button>
        ))}
      </div>
    </div>
  );
}

type PropsMedio = {
  uso: string;
  /** La biblioteca del plan: tres fotos por uso. Sin candidatas, la fila no aparece. */
  candidatas: Record<string, Candidata[] | undefined>;
  onMedio: (uso: string, medio: Medio | null) => void;
};

/** Las salidas de un medio: la biblioteca, subir un archivo, pegar una URL o quitarlo. */
export function PopoverMedio({ uso, candidatas, onMedio }: PropsMedio) {
  const [abierto, setAbierto] = useState(false);
  const [url, setUrl] = useState("");
  const [poster, setPoster] = useState("");
  const [aviso, setAviso] = useState("");
  const deBiblioteca = candidatas[uso] ?? [];

  function cerrar() {
    setAbierto(false);
    setAviso("");
  }

  function soltar(medio: Medio) {
    onMedio(uso, medio);
    setUrl("");
    setPoster("");
    cerrar();
  }

  /** Elegir de la biblioteca cierra el popover, como cualquier otra salida del medio. */
  function elegirDeBiblioteca(_uso: string, medio: Medio | null) {
    if (medio === null) return;
    soltar(medio);
  }

  function subirArchivo(archivo: File | undefined) {
    if (archivo === undefined) return;
    const lector = new FileReader();
    lector.onload = () => {
      const src = String(lector.result ?? "");
      if (!urlMedioSegura(src)) {
        setAviso("Ese archivo no es una imagen ni un vídeo que se pueda usar.");
        return;
      }
      // Un archivo subido no trae alt: el motor pone «Foto de <nombre>».
      soltar({ tipo: archivo.type.startsWith("video/") ? "video" : "imagen", src, poster: "", alt: "" });
    };
    lector.onerror = () => setAviso("No se pudo leer el archivo.");
    lector.readAsDataURL(archivo);
  }

  const urlValida = urlMedioSegura(url);
  const video = esVideo(url);

  return (
    <div className="a-medio__capa">
      <button
        type="button"
        className="a-medio__boton"
        aria-expanded={abierto}
        onClick={() => (abierto ? cerrar() : setAbierto(true))}
      >
        Cambiar foto
      </button>
      {abierto && (
        <div className="a-popover" role="dialog" aria-label="Cambiar la foto">
          <label className="a-popover__campo">
            <span className="a-popover__rotulo">Subir archivo</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
              onChange={(evento) => subirArchivo(evento.currentTarget.files?.[0])}
            />
          </label>
          <label className="a-popover__campo">
            <span className="a-popover__rotulo">Pegar URL</span>
            <input
              type="url"
              value={url}
              placeholder="https://… o /fotos/…"
              onChange={(evento) => setUrl(evento.currentTarget.value)}
            />
          </label>
          {video && (
            <label className="a-popover__campo">
              <span className="a-popover__rotulo">Imagen del póster</span>
              <input
                type="url"
                value={poster}
                placeholder="https://… (opcional)"
                onChange={(evento) => setPoster(evento.currentTarget.value)}
              />
            </label>
          )}
          {deBiblioteca.length > 0 && (
            <FilaBiblioteca uso={uso} candidatas={deBiblioteca} onMedio={elegirDeBiblioteca} />
          )}
          <p className="a-popover__aviso" role="status">
            {aviso}
          </p>
          <div className="a-popover__acciones">
            <button
              type="button"
              className="a-popover__usar"
              disabled={!urlValida}
              onClick={() =>
                soltar({
                  tipo: video ? "video" : "imagen",
                  src: url.trim(),
                  poster: urlMedioSegura(poster) ? poster.trim() : "",
                  alt: "",
                })
              }
            >
              Usar esta URL
            </button>
            <button type="button" className="a-popover__quitar" onClick={() => onMedio(uso, null)}>
              Quitar
            </button>
            <button type="button" className="a-popover__cerrar" onClick={cerrar}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
