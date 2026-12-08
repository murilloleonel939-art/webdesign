import { useState } from 'react';
import { construir, pedirPropuestas } from './api.ts';
import type { BuildResponse, Propuesta as PropuestaTipo, PropuestasResponse } from './api.ts';
import { BriefForm } from './components/BriefForm.tsx';
import { ComoSeLeyo, Propuesta } from './components/Propuesta.tsx';
import { Resultado } from './components/Resultado.tsx';
import { BRIEF_VACIO, etiquetaArquetipo, faltantes } from './lib/brief.ts';
import type { Brief } from './lib/brief.ts';

export default function App() {
  const [brief, setBrief] = useState<Brief>(BRIEF_VACIO);
  const [respuesta, setRespuesta] = useState<PropuestasResponse | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [construyendo, setConstruyendo] = useState<string | null>(null);
  const [build, setBuild] = useState<BuildResponse | null>(null);
  const [pendiente, setPendiente] = useState<PropuestaTipo | null>(null);

  const pedir = async () => {
    const faltan = faltantes(brief);
    if (faltan.length) {
      setError(`Faltan ${faltan.length} campos: ${faltan.map((f) => f.label).join(', ')}.`);
      return;
    }
    setError(null);
    setCargando(true);
    setBuild(null);
    setPendiente(null);
    try {
      setRespuesta(await pedirPropuestas(brief));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCargando(false);
    }
  };

  /**
   * Elegir un tema `listo` lo construye como en F1. Elegir uno `por_construir` no finge nada:
   * construir un tema nuevo necesita una pasada de agente y eso es F1.7.
   */
  const elegir = async (propuesta: PropuestaTipo) => {
    setError(null);
    setBuild(null);
    if (propuesta.estado !== 'listo') {
      setPendiente(propuesta);
      return;
    }
    setPendiente(null);
    setConstruyendo(propuesta.slug);
    try {
      setBuild(await construir(brief, propuesta.slug));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setConstruyendo(null);
    }
  };

  return (
    <div className="app">
      <header className="cabecera">
        <div>
          <p className="cabecera__marca">Estudio</p>
          <h1 className="cabecera__titulo">Cuatro propuestas de los cincuenta temas</h1>
        </div>
        <p className="cabecera__nota">
          Fase 1.5 · brief, conceptos, cuatro propuestas y build. Sin editor, sin chat, sin publicación.
        </p>
      </header>

      <BriefForm
        brief={brief}
        onChange={setBrief}
        onPedir={pedir}
        cargando={cargando}
        error={error}
        faltan={faltantes(brief)}
      />

      {respuesta ? (
        <section className="panel" aria-labelledby="propuestas-titulo">
          <div className="panel__head">
            <div>
              <h2 id="propuestas-titulo" className="panel__titulo">Las cuatro propuestas</h2>
              <p className="panel__sub">
                Arquetipo inferido del sector: <strong>{etiquetaArquetipo(respuesta.arquetipo)}</strong>. El brief se
                tradujo al vocabulario del catálogo antes de puntuar, por eso cada una dice qué encaja.
              </p>
            </div>
          </div>

          <ComoSeLeyo conceptos={respuesta.conceptos} evaluados={respuesta.evaluados} />

          <div className="propuestas">
            {respuesta.propuestas.map((p) => (
              <Propuesta
                key={p.slug}
                propuesta={p}
                onElegir={elegir}
                construyendo={construyendo}
              />
            ))}
          </div>

          <p className="panel__sub propuestas__nota">
            La semilla del reparto es <code>{respuesta.seed}</code>. El prompt puntuado:{' '}
            <code>{respuesta.prompt || '(vacío: no se reconoció ningún concepto)'}</code>.
          </p>
        </section>
      ) : null}

      {pendiente ? (
        <section className="panel panel--pendiente" aria-labelledby="pendiente-titulo">
          <h2 id="pendiente-titulo" className="panel__titulo">
            «{pendiente.nombre}» todavía no está construido
          </h2>
          <p className="panel__sub">
            Este tema se construye al elegir, tarda unos minutos. La página no existe en disco todavía: construirla es
            una pasada de agente que llega en F1.7, así que aquí no se simula.
          </p>
          <p className="panel__sub">
            Si querés ver una página terminada ahora, elegí una propuesta marcada <strong>listo</strong>.
          </p>
        </section>
      ) : null}

      {build ? <Resultado build={build} /> : null}

      <footer className="pie">
        <p>
          Motor de diseño: Hallmark v2.0.0. Cada preview se verifica con <code>sloplint --render</code>: 0 FAIL para
          publicarse, y cada renuncia queda escrita en el stamp del CSS.
        </p>
      </footer>
    </div>
  );
}
