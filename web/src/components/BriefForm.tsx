import { useState } from 'react';
import { CAMPOS, EJEMPLOS, TONOS } from '../lib/brief.ts';
import type { Brief, Campo } from '../lib/brief.ts';

type Props = {
  brief: Brief;
  onChange: (brief: Brief) => void;
  onPedir: () => void;
  cargando: boolean;
  error: string | null;
  faltan: { campo: Campo; label: string }[];
};

const LARGOS: Campo[] = ['oferta', 'material'];

export function BriefForm({ brief, onChange, onPedir, cargando, error, faltan }: Props) {
  const [ejemploAbierto, setEjemploAbierto] = useState(false);

  const set = (campo: Campo, valor: string) => onChange({ ...brief, [campo]: valor });
  const faltantesDe = new Set(faltan.map((f) => f.campo));

  return (
    <section className="panel" aria-labelledby="brief-titulo">
      <div className="panel__head">
        <div>
          <h2 id="brief-titulo" className="panel__titulo">El brief</h2>
          <p className="panel__sub">Siete campos. Con esto el sistema traduce los conceptos y reparte cuatro propuestas.</p>
        </div>
        <button
          type="button"
          className="boton boton--tenue"
          aria-expanded={ejemploAbierto}
          onClick={() => setEjemploAbierto((v) => !v)}
        >
          Usar un ejemplo
        </button>
      </div>

      {ejemploAbierto ? (
        <ul className="ejemplos">
          {EJEMPLOS.map((e) => (
            <li key={e.nombre}>
              <button type="button" className="boton boton--tenue" onClick={() => onChange(e.brief)}>
                {e.nombre}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <form
        className="campos"
        onSubmit={(event) => {
          event.preventDefault();
          onPedir();
        }}
      >
        {CAMPOS.map(({ campo, label, ayuda, max }) => {
          const id = `campo-${campo}`;
          const falta = faltantesDe.has(campo);
          return (
            <p key={campo} className={`campo${LARGOS.includes(campo) ? ' campo--ancho' : ''}`}>
              <label htmlFor={id}>{label}</label>
              {campo === 'tono' ? (
                <select id={id} value={brief.tono} onChange={(e) => set(campo, e.target.value)}>
                  {TONOS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              ) : LARGOS.includes(campo) ? (
                <textarea
                  id={id}
                  value={brief[campo]}
                  maxLength={max}
                  rows={campo === 'material' ? 2 : 3}
                  aria-invalid={falta || undefined}
                  onChange={(e) => set(campo, e.target.value)}
                />
              ) : (
                <input
                  id={id}
                  type="text"
                  value={brief[campo]}
                  maxLength={max}
                  aria-invalid={falta || undefined}
                  onChange={(e) => set(campo, e.target.value)}
                />
              )}
              <span className="campo__ayuda">{ayuda}</span>
            </p>
          );
        })}

        <p className="campos__acciones">
          <button type="submit" className="boton boton--fuerte" disabled={cargando}>
            {cargando ? 'Leyendo el brief…' : 'Ver las cuatro propuestas'}
          </button>
          {faltan.length ? (
            <span className="aviso">{faltan.length} campo(s) por completar: {faltan.map((f) => f.label).join(', ')}</span>
          ) : null}
        </p>
      </form>

      {error ? <p className="error" role="alert">{error}</p> : null}
    </section>
  );
}
