import type { Propuesta as PropuestaTipo, Traduccion } from '../api.ts';

type Props = {
  propuesta: PropuestaTipo;
  onElegir: (p: PropuestaTipo) => void;
  construyendo: string | null;
};

/** Una de las 4 propuestas: miniatura del tema, nombre, material en una línea, motivo y estado. */
export function Propuesta({ propuesta, onElegir, construyendo }: Props) {
  const listo = propuesta.estado === 'listo';
  return (
    <article className={`propuesta${listo ? ' propuesta--construida' : ''}`}>
      <div className="propuesta__marco">
        {propuesta.tiene_miniatura ? (
          <img
            className="propuesta__img"
            src={propuesta.miniatura}
            alt={`Referencia del tema ${propuesta.nombre}`}
            loading="lazy"
            width={640}
            height={480}
          />
        ) : (
          <p className="propuesta__sin-imagen">sin miniatura copiada</p>
        )}
      </div>

      <div className="propuesta__pie">
        <p className="propuesta__kicker">
          <span className="propuesta__nombre">{propuesta.nombre}</span>
          <span className={`chip ${listo ? 'chip--hoy' : 'chip--construir'}`}>
            {listo ? 'listo' : 'por construir'}
          </span>
        </p>

        <p className="propuesta__material" title={propuesta.material}>
          {propuesta.material}
        </p>

        <p className="propuesta__motivo">{propuesta.motivo}</p>

        <p className="propuesta__acciones">
          <button
            type="button"
            className="boton"
            onClick={() => onElegir(propuesta)}
            disabled={construyendo !== null}
            aria-describedby={`estado-${propuesta.slug}`}
          >
            {construyendo === propuesta.slug ? 'Construyendo…' : 'Elegir este'}
          </button>
          <span className="visually-hidden" id={`estado-${propuesta.slug}`}>
            {listo ? 'tema ya construido' : 'tema por construir'}
          </span>
        </p>
      </div>
    </article>
  );
}

/** El reparto tal como se hizo: qué conceptos se reconocieron y qué prompt se puntuó. */
export function ComoSeLeyo({ conceptos, evaluados }: { conceptos: Traduccion; evaluados: number }) {
  const claves = conceptos.coincidencias.map((c) => `${c.clave} → ${c.terminos.join(', ')}`);
  return (
    <div className="lectura">
      <p className="lectura__linea">
        Analizamos los <strong>{evaluados}</strong> temas del catálogo y devolvemos 4.
      </p>
      {claves.length ? (
        <p className="lectura__conceptos">
          Del brief se reconocieron: <code>{claves.join(' · ')}</code>
        </p>
      ) : null}
      {conceptos.aviso ? (
        <p className="lectura__aviso" role="status">
          {conceptos.aviso}
        </p>
      ) : null}
    </div>
  );
}
