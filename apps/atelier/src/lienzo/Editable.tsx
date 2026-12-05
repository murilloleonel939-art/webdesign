// Edición en sitio: el texto se toca sobre la página y la foto se cambia desde
// su propio panel, anclado dentro del marco de la foto. Esc revierte, Enter y
// salir del campo confirman.
import { useId, useRef, useState } from "react";
import type { KeyboardEvent, FocusEvent } from "react";
import { esVideo, urlMedioSegura } from "../motor/index.ts";
import type { Candidata, Medio } from "../motor/tipos.ts";
import { IconoCerrar, IconoMarca } from "./iconos.tsx";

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
  /** El `src` de la foto que el medio ya tiene: su ficha va marcada. */
  elegida?: string;
  onMedio: (uso: string, medio: Medio | null) => void;
};

/**
 * Las fichas «De la biblioteca»: una por candidata del uso, 4:3, borde de tinta
 * y, la que ya está puesta, borde de acento y su marca. Al pulsar una, la foto
 * entra en el lienzo como imagen de ese uso; el alt viaja con ella.
 */
export function FilaBiblioteca({ uso, candidatas, elegida = "", onMedio }: PropsBiblioteca) {
  return (
    <div className="a-biblioteca">
      <span className="a-popover__rotulo">De la biblioteca</span>
      <div className="a-biblioteca__fila">
        {candidatas.map((candidata) => {
          const puesta = candidata.src === elegida;
          return (
            <button
              key={candidata.src}
              type="button"
              className="a-biblioteca__miniatura"
              aria-label={candidata.alt}
              aria-pressed={puesta}
              title={candidata.alt}
              onClick={() =>
                onMedio(uso, { tipo: "imagen", src: candidata.src, poster: "", alt: candidata.alt })
              }
            >
              <img src={candidata.src} alt={candidata.alt} />
              {puesta && (
                <span className="a-biblioteca__marca" aria-hidden="true">
                  <IconoMarca />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type PropsUrl = {
  valor: string;
  poster: string;
  video: boolean;
  onUrl: (valor: string) => void;
  onPoster: (valor: string) => void;
  onUsar: () => void;
};

/** El campo de URL: nuestro, en Work Sans, y con «Usar» solo si la URL es un medio. */
export function CampoUrl({ valor, poster, video, onUrl, onPoster, onUsar }: PropsUrl) {
  const idUrl = useId();
  const idPoster = useId();
  const valida = urlMedioSegura(valor);

  return (
    <div className="a-popover__bloque a-medio__url">
      <label className="a-popover__rotulo" htmlFor={idUrl}>
        o pega una URL
      </label>
      <div className="a-medio__url-fila">
        <input
          id={idUrl}
          className="a-medio__campo"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={valor}
          placeholder="https://… o /fotos/…"
          onChange={(evento) => onUrl(evento.currentTarget.value)}
        />
        <button type="button" className="a-medio__usar" disabled={!valida} onClick={onUsar}>
          Usar
        </button>
      </div>
      {video && (
        <>
          <label className="a-popover__rotulo" htmlFor={idPoster}>
            Imagen del póster
          </label>
          <input
            id={idPoster}
            className="a-medio__campo"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={poster}
            placeholder="https://… (opcional)"
            onChange={(evento) => onPoster(evento.currentTarget.value)}
          />
        </>
      )}
    </div>
  );
}

type PropsPanel = {
  uso: string;
  deBiblioteca: Candidata[];
  /** El `src` de la foto que se está editando, para marcar su ficha. */
  elegida: string;
  url: string;
  poster: string;
  nombreArchivo: string;
  aviso: string;
  onUrl: (valor: string) => void;
  onPoster: (valor: string) => void;
  onUsar: () => void;
  onSubir: (archivo: File | undefined) => void;
  onElegir: (uso: string, medio: Medio | null) => void;
  onQuitar: () => void;
  onCerrar: () => void;
};

/**
 * El panel de cambiar foto, sin estado: la biblioteca manda, la URL y el archivo
 * son las otras dos salidas y quitar la foto es una línea de texto al pie.
 * Ningún control nativo a la vista: el `input[type=file]` va oculto tras un botón.
 */
export function PanelMedio({
  uso,
  deBiblioteca,
  elegida,
  url,
  poster,
  nombreArchivo,
  aviso,
  onUrl,
  onPoster,
  onUsar,
  onSubir,
  onElegir,
  onQuitar,
  onCerrar,
}: PropsPanel) {
  const entrada = useRef<HTMLInputElement>(null);
  const video = esVideo(url);

  return (
    <div
      className="a-popover"
      role="dialog"
      aria-label="Cambiar foto"
      onKeyDown={(evento) => {
        if (evento.key === "Escape") {
          evento.preventDefault();
          onCerrar();
        }
      }}
    >
      <div className="a-popover__cabecera">
        <h2 className="a-popover__titulo">Cambiar foto</h2>
        <button type="button" className="a-popover__cerrar" aria-label="Cerrar" onClick={onCerrar}>
          <IconoCerrar />
        </button>
      </div>

      {deBiblioteca.length > 0 && (
        <FilaBiblioteca uso={uso} candidatas={deBiblioteca} elegida={elegida} onMedio={onElegir} />
      )}

      <CampoUrl valor={url} poster={poster} video={video} onUrl={onUrl} onPoster={onPoster} onUsar={onUsar} />

      <div className="a-popover__bloque a-medio__subir">
        <button
          type="button"
          className="a-medio__subir-boton"
          onClick={() => entrada.current?.click()}
        >
          Subir una foto
        </button>
        <input
          ref={entrada}
          className="a-medio__archivo"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
          hidden
          tabIndex={-1}
          onChange={(evento) => onSubir(evento.currentTarget.files?.[0])}
        />
        {nombreArchivo !== "" && <span className="a-medio__nombre">{nombreArchivo}</span>}
      </div>

      <p className="a-popover__aviso" role="status">
        {aviso}
      </p>

      <button type="button" className="a-medio__quitar" onClick={onQuitar}>
        Quitar la foto
      </button>
    </div>
  );
}

type PropsMedio = {
  uso: string;
  /** La biblioteca del plan: tres fotos por uso. Sin candidatas, la fila no aparece. */
  candidatas: Record<string, Candidata[] | undefined>;
  /** La foto que el uso tiene ahora, para marcar su ficha como puesta. */
  actual?: string;
  onMedio: (uso: string, medio: Medio | null) => void;
};

/**
 * Las salidas de un medio: la biblioteca, pegar una URL, subir una foto o
 * quitarla. El panel nace dentro del marco de la foto; a 560 px o menos es hoja.
 */
export function PopoverMedio({ uso, actual = "", candidatas, onMedio }: PropsMedio) {
  const [abierto, setAbierto] = useState(false);
  const [url, setUrl] = useState("");
  const [poster, setPoster] = useState("");
  const [aviso, setAviso] = useState("");
  const [nombreArchivo, setNombreArchivo] = useState("");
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

  /** Elegir de la biblioteca cierra el panel, como cualquier otra salida del medio. */
  function elegirDeBiblioteca(_uso: string, medio: Medio | null) {
    if (medio === null) return;
    soltar(medio);
  }

  function usarUrl() {
    soltar({ tipo: esVideo(url) ? "video" : "imagen", src: url.trim(), poster: urlMedioSegura(poster) ? poster.trim() : "", alt: "" });
  }

  function quitarFoto() {
    setNombreArchivo("");
    onMedio(uso, null);
    cerrar();
  }

  function subirArchivo(archivo: File | undefined) {
    if (archivo === undefined) return;
    setNombreArchivo(archivo.name);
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

  return (
    <>
      <div className={`a-medio__capa${abierto ? " a-medio__capa--abierta" : ""}`}>
        <button
          type="button"
          className="a-medio__boton"
          aria-haspopup="dialog"
          aria-expanded={abierto}
          onClick={() => (abierto ? cerrar() : setAbierto(true))}
        >
          Cambiar foto
        </button>
      </div>
      {abierto && (
        <PanelMedio
          uso={uso}
          deBiblioteca={deBiblioteca}
          elegida={actual}
          url={url}
          poster={poster}
          nombreArchivo={nombreArchivo}
          aviso={aviso}
          onUrl={setUrl}
          onPoster={setPoster}
          onUsar={usarUrl}
          onSubir={subirArchivo}
          onElegir={elegirDeBiblioteca}
          onQuitar={quitarFoto}
          onCerrar={cerrar}
        />
      )}
    </>
  );
}
