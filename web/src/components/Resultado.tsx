import type { BuildResponse } from '../api.ts';
import { resumenDeBuild } from '../lib/brief.ts';

type Props = { build: BuildResponse };

export function Resultado({ build }: Props) {
  return (
    <section className="panel panel--resultado" aria-labelledby="resultado-titulo">
      <div className="panel__head">
        <div>
          <h2 id="resultado-titulo" className="panel__titulo">Construido</h2>
          <p className="panel__sub">{resumenDeBuild(build)}</p>
        </div>
        <a className="boton boton--tenue" href={build.ruta} target="_blank" rel="noreferrer">
          Abrir la página del cliente
        </a>
      </div>

      <dl className="resumen">
        <div>
          <dt>Tema</dt>
          <dd>{build.tema}</dd>
        </div>
        <div>
          <dt>Slug</dt>
          <dd><code>{build.slug}</code></dd>
        </div>
        <div>
          <dt>Campos del brief aplicados</dt>
          <dd>{build.aplicados.length ? build.aplicados.join(', ') : 'ninguno'}</dd>
        </div>
      </dl>

      <p className="stamp">{build.stamp}</p>

      <div className="columnas">
        <div>
          <h3 className="lista__titulo">Contenido de ejemplo ({build.demo.length})</h3>
          <ul className="lista">
            {build.demo.slice(0, 12).map((d, i) => (
              <li key={`${d.slot}-${i}`}>
                <code>{d.slot}</code> en {d.bloque}: «{d.valor.slice(0, 70)}»
              </li>
            ))}
            {build.demo.length > 12 ? <li>y {build.demo.length - 12} más, todos marcados en el HTML</li> : null}
          </ul>
        </div>
        <div>
          <h3 className="lista__titulo">Datos que el cliente tiene que dar ({build.faltantes.length})</h3>
          <ul className="lista">
            {build.faltantes.map((f) => (
              <li key={f.campo}>
                <code>{f.campo}</code> {f.slot ? `en el slot ${f.slot}` : 'en el bloque'} {f.bloque}
              </li>
            ))}
            {!build.faltantes.length ? <li>Ninguno pendiente.</li> : null}
          </ul>
        </div>
      </div>
      <p className="panel__sub">
        Nada de esto se publica en F1: el editor y el chat llegan en las fases siguientes.
      </p>
    </section>
  );
}
