// El lienzo: pinta el plan como página real. Sin panel de bloques, sin cromo.
// La anatomía sale del plan; una sección omitida no se pinta. Cuando llega
// `edicion`, cada texto y cada foto llevan su clave para tocarlos en sitio.
import type { CSSProperties } from "react";
import type { Candidatas, Foto, Idioma, Medio, Plan } from "../motor/tipos.ts";
import { fotoPorUso } from "../motor/fotos.ts";
import { formatearPrecio } from "../motor/carta.ts";
import { normalizar } from "../motor/sectores.ts";
import { planEnIdioma } from "../motor/idioma.ts";
import { textosInterfaz } from "../motor/interfaz.ts";
import { Editable, PopoverMedio } from "./Editable.tsx";
import { IconoFlecha, IconoTelefono, IconoWhatsApp } from "./iconos.tsx";

/** Lo que la app presta al lienzo para que se pueda editar en sitio. */
export type Edicion = {
  texto: (clave: string, valor: string) => void;
  medio: (uso: string, medio: Medio | null) => void;
};

/**
 * El enlace al otro idioma de la página publicada: lo arma el servidor al
 * publicar, porque es el único que conoce la URL del sitio. En el estudio no se
 * pasa: ahí el cambio de idioma ya es el selector ES/EN de la cabecera.
 */
export type CambioDeIdioma = {
  /** La URL de la misma página en el otro idioma: `/p/<id>` o `/p/<id>/en`. */
  href: string;
  /** Lo que se lee: «English» en la española, «Español» en la inglesa. */
  etiqueta: string;
  /** El idioma al que lleva, que es el del `hreflang` y el del `lang`. */
  idioma: Idioma;
  /** El nombre del enlace para quien no ve el texto, en el idioma de la página. */
  aria: string;
};

/**
 * Lo que recibe cada sección. `prefijo` antepone los ids: la tira de propuestas
 * pinta tres páginas dentro del mismo documento y los ids no pueden repetirse.
 */
type PropsSeccion = {
  plan: Plan;
  edicion: Edicion | undefined;
  prefijo: string;
  /** El idioma de la página: los rótulos del lienzo se piden con él. */
  idioma: Idioma;
};

type Como = "h1" | "h2" | "h3" | "p" | "span" | "dt" | "dd";

type PropsTexto = {
  clave: string;
  valor: string;
  edicion: Edicion | undefined;
  como?: Como;
  className?: string;
};

/** Un texto del plan: editable si hay edición, texto llano si no (la publicada). */
function Texto({ clave, valor, edicion, como = "span", className }: PropsTexto) {
  if (edicion === undefined) {
    // La publicada no edita, pero guarda la clave: su script repinta con ella.
    const Etiqueta = como;
    return (
      <Etiqueta className={className} data-ed={clave}>
        {valor}
      </Etiqueta>
    );
  }
  return (
    <Editable clave={clave} valor={valor} como={como} className={className} onEditar={edicion.texto} />
  );
}

type PropsFoto = {
  uso: string;
  foto: Foto;
  edicion: Edicion | undefined;
  /** La biblioteca del plan, para el popover: tres fotos por uso. */
  candidatas: Candidatas;
  className: string;
};

/** Una foto del plan: imagen o vídeo con su póster, y su popover si hay edición. */
function FotoDelPlan({ uso, foto, edicion, candidatas, className }: PropsFoto) {
  return (
    <figure className={`${className} a-medio`} data-ed-medio={uso}>
      {foto.video === true ? (
        <video
          src={foto.src}
          autoPlay
          muted
          loop
          playsInline
          aria-label={foto.alt}
          {...(foto.poster === undefined ? {} : { poster: foto.poster })}
        />
      ) : (
        <img src={foto.src} alt={foto.alt} />
      )}
      {edicion !== undefined && (
        <PopoverMedio
          uso={uso}
          actual={foto.src}
          candidatas={candidatas}
          onMedio={edicion.medio}
        />
      )}
    </figure>
  );
}

function Cabecera({
  plan,
  edicion,
  idioma,
  cambioDeIdioma,
}: {
  plan: Plan;
  edicion: Edicion | undefined;
  idioma: Idioma;
  cambioDeIdioma: CambioDeIdioma | undefined;
}) {
  const { datos, copy } = plan;
  return (
    <header className="a-cabecera" data-seccion="cabecera">
      <a className="a-marca" href="#portada">
        <Texto clave="datos.nombre" valor={datos.nombre} edicion={edicion} />
      </a>
      <DatosCabecera plan={plan} />
      <nav className="a-nav" aria-label={textosInterfaz(idioma).secciones}>
        {copy.navegacion.map((enlace) => (
          <a key={enlace.ancla} className="a-nav__enlace" href={enlace.ancla}>
            {enlace.etiqueta}
          </a>
        ))}
      </nav>
      {/* El cambio de idioma del visitante, antes del botón: un enlace de texto y
          no un segundo botón sólido. Los `hreflang` del documento son para el
          buscador; esto es para quien está leyendo y no puede volver sin escribir
          la URL. */}
      {cambioDeIdioma !== undefined && (
        <a
          className="a-idioma"
          href={cambioDeIdioma.href}
          // `hrefLang` es el nombre de React: en el documento sale `hreflang`,
          // que en HTML no distingue mayúsculas. Es el mismo del `<link
          // rel="alternate">` del `head`, pero este lo pulsa una persona.
          hrefLang={cambioDeIdioma.idioma}
          lang={cambioDeIdioma.idioma}
          aria-label={cambioDeIdioma.aria}
        >
          {cambioDeIdioma.etiqueta}
        </a>
      )}
      {/* Un solo camino al teléfono: el botón sólido de WhatsApp, en el borde
          derecho. En escritorio lleva el número; en móvil, solo el glifo. */}
      {datos.whatsapp !== "" && (
        <a
          className="a-wa"
          href={datos.whatsapp}
          rel="noreferrer"
          aria-label={datos.telefonoTexto === "" ? "WhatsApp" : `WhatsApp ${datos.telefonoTexto}`}
        >
          <IconoWhatsApp />
          {datos.telefonoTexto !== "" && (
            <Texto
              clave="datos.telefonoTexto"
              valor={datos.telefonoTexto}
              edicion={edicion}
              className="a-wa__texto"
            />
          )}
        </a>
      )}
    </header>
  );
}

/**
 * Los dos botones de la portada: el del plan, nunca un «Contáctanos» genérico.
 * En una oferta no hay carta a la que bajar: el botón sólido lleva al precio, que
 * es lo que se mira antes de escribir. Es la llamada que el cierre repite.
 */
function Acciones({ plan }: { plan: Plan }) {
  const hayCarta = plan.secciones.some((seccion) => seccion.id === "barra");
  const hayPrecio = plan.secciones.some((seccion) => seccion.id === "precio");
  const primera = hayCarta
    ? { href: "#carta", texto: plan.copy.llamadaPrimaria }
    : plan.arquetipo === "oferta" && hayPrecio
      ? { href: "#precio", texto: plan.copy.llamadaPrimaria }
      : null;
  const secundaria =
    plan.datos.whatsapp !== ""
      ? { href: plan.datos.whatsapp, texto: plan.copy.llamadaSecundaria }
      : plan.datos.telefonoEnlace !== ""
        ? { href: plan.datos.telefonoEnlace, texto: plan.copy.llamadaSecundaria }
        : null;
  if (primera === null && secundaria === null) return null;
  return (
    <p className="a-acciones">
      {primera !== null && (
        <a className="a-accion a-accion--primaria" href={primera.href}>
          {primera.texto}
        </a>
      )}
      {secundaria !== null && (
        <a className="a-accion a-accion--texto" href={secundaria.href} rel="noreferrer">
          {secundaria.texto}
          <IconoFlecha />
        </a>
      )}
    </p>
  );
}

/** El primer tramo de horario, o cadena vacía: es lo que cabe en una línea. */
function primerTramo(plan: Plan): string {
  const tramo = plan.datos.horario[0];
  return tramo === undefined ? "" : `${tramo.dia} · ${tramo.horas}`;
}

/**
 * ¿El nombre del negocio ya dice la ciudad? Así la cabecera no la repite:
 * «Barbería en Manizales» no necesita «· Manizales» detrás. Se compara sin
 * acentos ni mayúsculas y por palabra completa: «Cali» no está dentro de
 * «Calidad» y «Bogotá» sí está en «Bogota Barber Shop».
 */
function nombreDiceCiudad(nombre: string, ciudad: string): boolean {
  const buscada = normalizar(ciudad);
  if (buscada === "") return false;
  const escapada = buscada.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escapada}([^a-z0-9]|$)`, "u").test(normalizar(nombre));
}

/**
 * Los datos comprobables, en una sola línea de la cabecera y en la tipografía de
 * texto. El teléfono no se repite: ya vive en el botón de WhatsApp y en la llamada.
 */
function DatosCabecera({ plan }: { plan: Plan }) {
  // La ciudad que el nombre ya dice no se repite debajo del nombre.
  const ciudad = nombreDiceCiudad(plan.datos.nombre, plan.datos.ciudad) ? "" : plan.datos.ciudad;
  const piezas = [ciudad, plan.datos.direccion, primerTramo(plan)].filter(
    (pieza) => pieza !== "",
  );
  if (piezas.length === 0) return null;
  return <p className="a-cabecera__linea">{piezas.join(" · ")}</p>;
}

/**
 * La portada, según el gesto que decidió el plan. Tres anatomías distintas, no
 * tres capas de la misma: la foto manda, o manda la retícula, o mandan los tipos.
 */
function Portada({ plan, edicion, prefijo }: PropsSeccion) {
  const { gesto } = plan;
  // El gesto tipográfico no lleva foto: es la página sin imagen, no sin diseño.
  const foto: Foto | null = gesto === "tipografica" ? null : fotoPorUso(plan.fotos, "portada");
  const titular = (
    <Texto clave="copy.titular" valor={plan.copy.titular} edicion={edicion} como="h1" className="a-titular" />
  );
  const entradilla = (
    <Texto
      clave="copy.entradilla"
      valor={plan.copy.entradilla}
      edicion={edicion}
      como="p"
      className="a-entradilla"
    />
  );
  const fotoPortada = foto !== null && (
    <FotoDelPlan
      uso="portada"
      foto={foto}
      edicion={edicion}
      candidatas={plan.candidatas}
      className="a-portada__foto"
    />
  );
  const clases = `a-portada${foto === null && gesto === "partida" ? " a-portada--sin-foto" : ""}`;

  if (gesto === "tipografica") {
    return (
      <section className={clases} id={`${prefijo}portada`} data-seccion="portada" data-gesto={gesto}>
        <div className="a-portada__texto">
          <span className="a-portada__filete" aria-hidden="true" />
          {titular}
          {entradilla}
          <Acciones plan={plan} />
        </div>
      </section>
    );
  }

  if (gesto === "partida") {
    return (
      <section className={clases} id={`${prefijo}portada`} data-seccion="portada" data-gesto={gesto}>
        <div className="a-portada__texto">
          {titular}
          {entradilla}
          <Acciones plan={plan} />
        </div>
        {fotoPortada}
      </section>
    );
  }

  if (gesto === "foto-completa") {
    return (
      <section className={clases} id={`${prefijo}portada`} data-seccion="portada" data-gesto={gesto}>
        {fotoPortada}
        <div className="a-portada__texto">
          {titular}
          {entradilla}
          <Acciones plan={plan} />
        </div>
      </section>
    );
  }

  // El contrato solo tiene tres gestos: lo que no sea uno de ellos no pinta portada.
  return null;
}

/**
 * Las columnas que pinta la carta: la decisión del plan (2 o 3) y, encima, la
 * retícula que el cliente haya tocado. El motor deja `reticulaCarta` en su base
 * (2) mientras nadie la edite en el popover de sugerencias.
 */
function columnasDe(plan: Plan): number {
  return plan.reticulaCarta === 2 ? plan.columnas : plan.reticulaCarta;
}

function Barra({ plan, edicion, prefijo }: PropsSeccion) {
  const columnas = columnasDe(plan);
  const estilo = { "--columnas": String(columnas) } as unknown as CSSProperties;
  return (
    <section className="a-seccion a-ancho" id={`${prefijo}carta`} data-seccion="barra">
      <Texto
        clave="copy.cartaTitulo"
        valor={plan.copy.cartaTitulo}
        edicion={edicion}
        como="h2"
        className="a-seccion__titulo"
      />
      <div className="a-carta" data-reticula={plan.reticulaCarta} data-columnas={columnas} style={estilo}>
        {plan.carta.familias.map((familia, f) => (
          <div className="a-familia" key={`${familia.nombre}-${f}`}>
            <h3 className="a-familia__titulo">{familia.nombre}</h3>
            <ul className="a-familia__lista">
              {familia.platos.map((plato, p) => (
                <li className="a-plato" key={`${plato.nombre}-${p}`}>
                  <Texto
                    clave={`carta.familias.${f}.platos.${p}.nombre`}
                    valor={plato.nombre}
                    edicion={edicion}
                    className="a-plato__nombre"
                  />
                  <span className="a-plato__guia" aria-hidden="true" />
                  <Texto
                    clave={`carta.familias.${f}.platos.${p}.precio`}
                    valor={plato.precio === null ? "—" : formatearPrecio(plato.precio)}
                    edicion={edicion}
                    className="a-plato__precio"
                  />
                  {plato.descripcion !== "" && (
                    <Texto
                      clave={`carta.familias.${f}.platos.${p}.descripcion`}
                      valor={plato.descripcion}
                      edicion={edicion}
                      className="a-plato__detalle"
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <Texto
        clave="copy.cartaNota"
        valor={plan.copy.cartaNota}
        edicion={edicion}
        como="p"
        className="a-seccion__nota"
      />
    </section>
  );
}

function Local({ plan, edicion, prefijo, idioma }: PropsSeccion) {
  const foto = fotoPorUso(plan.fotos, "local");
  const detalle = fotoPorUso(plan.fotos, "detalle");
  const t = textosInterfaz(idioma);
  const datos: string[] = [];
  if (plan.datos.mesas !== null) datos.push(t.mesas(plan.datos.mesas));
  if (plan.datos.apertura !== null) datos.push(t.abiertoDesde(plan.datos.apertura));

  return (
    <section className="a-seccion a-ancho a-local" id={`${prefijo}local`} data-seccion="local">
      <div className="a-local__pareja">
        {foto !== null && (
          <FotoDelPlan
            uso="local"
            foto={foto}
            edicion={edicion}
            candidatas={plan.candidatas}
            className="a-local__foto"
          />
        )}
        {detalle !== null && (
          <FotoDelPlan
            uso="detalle"
            foto={detalle}
            edicion={edicion}
            candidatas={plan.candidatas}
            className="a-local__detalle"
          />
        )}
      </div>
      <div className="a-local__texto">
        <Texto
          clave="copy.localTitulo"
          valor={plan.copy.localTitulo}
          edicion={edicion}
          como="h2"
          className="a-seccion__titulo"
        />
        {plan.copy.localParrafos.map((parrafo, indice) => (
          <Texto
            key={`${parrafo}-${indice}`}
            clave={`copy.localParrafos.${indice}`}
            valor={parrafo}
            edicion={edicion}
            como="p"
            className="a-parrafo"
          />
        ))}
        {datos.length > 0 && <p className="a-datos">{datos.join(" · ")}</p>}
      </div>
    </section>
  );
}

function Horario({ plan, edicion, prefijo, idioma }: PropsSeccion) {
  const { datos } = plan;
  const t = textosInterfaz(idioma);
  return (
    <section className="a-horario" id={`${prefijo}horario`} data-seccion="horario">
      <div className="a-ancho a-horario__cuerpo">
        <div className="a-horario__dias">
          <Texto
            clave="copy.horarioTitulo"
            valor={plan.copy.horarioTitulo}
            edicion={edicion}
            como="h2"
            className="a-seccion__titulo a-seccion__titulo--papel"
          />
          <dl className="a-tramos">
            {datos.horario.map((tramo, indice) => (
              <div className="a-tramo" key={`${tramo.dia}-${tramo.horas}-${indice}`}>
                <Texto
                  clave={`datos.horario.${indice}.dia`}
                  valor={tramo.dia}
                  edicion={edicion}
                  como="dt"
                  className="a-tramo__dia"
                />
                <Texto
                  clave={`datos.horario.${indice}.horas`}
                  valor={tramo.horas}
                  edicion={edicion}
                  como="dd"
                  className="a-tramo__horas"
                />
              </div>
            ))}
          </dl>
          {datos.horario.length === 0 && <p className="a-parrafo">{t.llamaAntes}</p>}
        </div>
        <div className="a-horario__sitio">
          <h2 className="a-seccion__titulo a-seccion__titulo--papel">{t.dondeEstamos}</h2>
          {datos.direccion !== "" && (
            <Texto
              clave="datos.direccion"
              valor={datos.direccion}
              edicion={edicion}
              como="p"
              className="a-parrafo"
            />
          )}
          {datos.direccion !== "" && (
            <Texto
              clave="datos.ciudad"
              valor={datos.ciudad}
              edicion={edicion}
              como="p"
              className="a-parrafo a-parrafo--suave"
            />
          )}
          <p className="a-acciones">
            {datos.mapa !== "" && (
              <a className="a-accion a-accion--primaria a-accion--sobre-tinta" href={datos.mapa} rel="noreferrer">
                {t.verEnMapa}
                <IconoFlecha />
              </a>
            )}
            {datos.telefonoEnlace !== "" && (
              <a className="a-accion a-accion--texto" href={datos.telefonoEnlace}>
                <IconoTelefono />
                {datos.telefonoTexto}
              </a>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}

function Frase({ plan, edicion, prefijo }: PropsSeccion) {
  const testimonio = plan.datos.testimonio;
  if (testimonio === null) return null;
  return (
    <section className="a-seccion a-ancho a-frase" id={`${prefijo}frase`} data-seccion="frase">
      <Texto
        clave="copy.testimonioTitulo"
        valor={plan.copy.testimonioTitulo}
        edicion={edicion}
        como="h2"
        className="a-seccion__titulo"
      />
      <blockquote className="a-frase__cita">
        <Texto
          clave="datos.testimonio.texto"
          valor={testimonio.texto}
          edicion={edicion}
          como="p"
        />
        <footer className="a-frase__autor">
          <Texto clave="datos.testimonio.autor" valor={testimonio.autor} edicion={edicion} />
        </footer>
      </blockquote>
    </section>
  );
}

/**
 * Qué incluye: una lista de filas con filete, no una rejilla de tarjetas. Las
 * filas son lo que la oferta dice que incluye (`oferta.incluye`), una por fila y
 * retocables en sitio. Sin bloque `oferta` —planes ya en disco— se pinta como
 * siempre, con el título y los párrafos del arquetipo local.
 */
function Incluye({ plan, edicion, prefijo }: PropsSeccion) {
  const oferta = plan.oferta;
  const filas =
    oferta === undefined
      ? plan.copy.localParrafos.map((texto, indice) => ({ texto, clave: `copy.localParrafos.${indice}` }))
      : oferta.incluye.map((texto, indice) => ({ texto, clave: `oferta.incluye.${indice}` }));
  return (
    <section className="a-seccion a-ancho a-incluye" id={`${prefijo}incluye`} data-seccion="incluye">
      {oferta === undefined ? (
        <Texto
          clave="copy.localTitulo"
          valor={plan.copy.localTitulo}
          edicion={edicion}
          como="h2"
          className="a-seccion__titulo"
        />
      ) : (
        <Texto
          clave="oferta.tituloIncluye"
          valor={oferta.tituloIncluye}
          edicion={edicion}
          como="h2"
          className="a-seccion__titulo"
        />
      )}
      <ul className="a-incluye__lista">
        {filas.map(({ texto, clave }) =>
          texto.trim() === "" ? null : (
            <li className="a-incluye__fila" key={clave}>
              <Texto
                clave={clave}
                valor={texto}
                edicion={edicion}
                como="p"
                className="a-incluye__texto"
              />
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

/**
 * La prueba: la cita de un cliente, a tamaño de declaración. Corta se pinta en
 * la display mayor; larga, en la misma display al tamaño de texto, porque cuatro
 * renglones a 76 px dejan de ser una prueba y pasan a ser un muro.
 */
function Prueba({ plan, edicion, prefijo }: PropsSeccion) {
  const testimonio = plan.datos.testimonio;
  if (testimonio === null) return null;
  const larga = testimonio.texto.length > 90;
  return (
    <section className="a-seccion a-ancho a-prueba" id={`${prefijo}prueba`} data-seccion="prueba">
      <Texto
        clave="copy.testimonioTitulo"
        valor={plan.copy.testimonioTitulo}
        edicion={edicion}
        como="h2"
        className="a-seccion__titulo"
      />
      <blockquote className="a-prueba__cita">
        <Texto
          clave="datos.testimonio.texto"
          valor={testimonio.texto}
          edicion={edicion}
          como="p"
          className={larga ? "a-prueba__texto a-prueba__texto--larga" : "a-prueba__texto"}
        />
        <footer className="a-prueba__autor">
          <Texto clave="datos.testimonio.autor" valor={testimonio.autor} edicion={edicion} />
        </footer>
      </blockquote>
    </section>
  );
}

/**
 * El precio, en banda de tinta: el rótulo pequeño arriba, la cifra a tamaño de
 * titular en la display y la condición debajo, en texto pequeño y color suave.
 * Nada de la banda compite con la cifra: el rótulo y la condición son los dos
 * menores. Sin bloque `oferta` la banda se pinta como siempre, con el rótulo y
 * la nota de la carta en los dos puestos.
 *
 * Cuando la cifra empieza por la misma palabra del rótulo («Precio cerrado»),
 * repetirla en pequeño y en grande no dice nada: el rótulo solo se pinta cuando
 * la cifra no la dice ya.
 */
function Precio({ plan, edicion, prefijo }: PropsSeccion) {
  const oferta = plan.oferta;
  const rotulo = oferta === undefined ? plan.copy.cartaTitulo : oferta.rotuloPrecio;
  const cifra = oferta === undefined ? plan.copy.cartaNota : oferta.cifra;
  const claveRotulo = oferta === undefined ? "copy.cartaTitulo" : "oferta.rotuloPrecio";
  const claveCifra = oferta === undefined ? "copy.cartaNota" : "oferta.cifra";
  const repite = rotulo.trim() !== "" && normalizar(cifra).startsWith(normalizar(rotulo));
  return (
    <section className="a-precio" id={`${prefijo}precio`} data-seccion="precio">
      <div className="a-ancho a-precio__cuerpo">
        {!repite && (
          <Texto
            clave={claveRotulo}
            valor={rotulo}
            edicion={edicion}
            como="h2"
            className="a-precio__rotulo"
          />
        )}
        <Texto
          clave={claveCifra}
          valor={cifra}
          edicion={edicion}
          como="p"
          className="a-precio__cifra"
        />
        {oferta !== undefined && oferta.condicion.trim() !== "" && (
          <Texto
            clave="oferta.condicion"
            valor={oferta.condicion}
            edicion={edicion}
            como="p"
            className="a-precio__condicion"
          />
        )}
      </div>
    </section>
  );
}

/**
 * Lo que se pregunta uno antes de escribir: cada objeción con la pregunta en la
 * display, a tamaño medio, y la respuesta en texto corrido debajo. Sin cajas,
 * sin acordeón y sin una fila de iconos. Sin bloque `oferta`, el título y la
 * nota de siempre.
 */
function Objeciones({ plan, edicion, prefijo }: PropsSeccion) {
  const oferta = plan.oferta;
  if (oferta === undefined) {
    return (
      <section className="a-seccion a-ancho a-objeciones" id={`${prefijo}objeciones`} data-seccion="objeciones">
        <Texto
          clave="copy.horarioTitulo"
          valor={plan.copy.horarioTitulo}
          edicion={edicion}
          como="h2"
          className="a-seccion__titulo"
        />
        <Texto
          clave="copy.horarioNota"
          valor={plan.copy.horarioNota}
          edicion={edicion}
          como="p"
          className="a-objeciones__texto"
        />
      </section>
    );
  }
  return (
    <section className="a-seccion a-ancho a-objeciones" id={`${prefijo}objeciones`} data-seccion="objeciones">
      <Texto
        clave="oferta.tituloObjeciones"
        valor={oferta.tituloObjeciones}
        edicion={edicion}
        como="h2"
        className="a-seccion__titulo"
      />
      <div className="a-objeciones__pares">
        {oferta.objeciones.map((par, indice) => (
          <div className="a-objeciones__par" key={`${par.pregunta}-${indice}`}>
            <Texto
              clave={`oferta.objeciones.${indice}.pregunta`}
              valor={par.pregunta}
              edicion={edicion}
              como="h3"
              className="a-objeciones__pregunta"
            />
            <Texto
              clave={`oferta.objeciones.${indice}.respuesta`}
              valor={par.respuesta}
              edicion={edicion}
              como="p"
              className="a-objeciones__texto"
            />
          </div>
        ))}
      </div>
    </section>
  );
}

function Cierre({ plan, edicion, prefijo }: PropsSeccion) {
  const { datos, copy } = plan;
  const contacto = datos.whatsapp !== "" ? datos.whatsapp : datos.telefonoEnlace;
  // Sin teléfono ni WhatsApp no se deja el cierre sin botón: en una oferta se
  // repite la llamada del encabezado, que lleva al precio.
  const hayPrecio = plan.secciones.some((seccion) => seccion.id === "precio");
  const accion =
    contacto !== "" ? contacto : plan.arquetipo === "oferta" && hayPrecio ? "#precio" : "";
  const etiqueta = contacto !== "" ? copy.cierre.accion : copy.llamadaPrimaria;
  return (
    <section className="a-cierre" id={`${prefijo}cierre`} data-seccion="cierre">
      <div className="a-ancho">
        <Texto
          clave="copy.cierre.titulo"
          valor={copy.cierre.titulo}
          edicion={edicion}
          como="h2"
          className="a-cierre__titulo"
        />
        <Texto
          clave="copy.cierre.texto"
          valor={copy.cierre.texto}
          edicion={edicion}
          como="p"
          className="a-parrafo a-parrafo--suave"
        />
        {accion !== "" && (
          <p className="a-acciones">
            <a className="a-accion a-accion--primaria a-accion--sobre-tinta" href={accion} rel="noreferrer">
              {etiqueta}
            </a>
          </p>
        )}
        <footer className="a-pie">
          <span>{datos.nombre}</span>
          {datos.direccion !== "" && <span>{datos.direccion}</span>}
          {datos.telefonoTexto !== "" && <span>{datos.telefonoTexto}</span>}
          <span>{copy.pie}</span>
        </footer>
      </div>
    </section>
  );
}

export function Pagina({
  plan: base,
  edicion,
  prefijo = "",
  idioma = "es",
  cambioDeIdioma,
}: {
  plan: Plan;
  edicion?: Edicion;
  /** Prefijo de los ids de sección: vacío en el lienzo, único en cada miniatura. */
  prefijo?: string;
  /** El idioma en que se pinta: el español del plan o su traducción validada. */
  idioma?: Idioma;
  /** El enlace al otro idioma de la publicada. Sin él no se pinta nada. */
  cambioDeIdioma?: CambioDeIdioma;
}) {
  // El inglés no cambia la anatomía, solo el texto: el mismo lienzo pinta el plan
  // traducido y todo lo de abajo sigue valiendo sin saber en qué idioma está.
  const plan = planEnIdioma(base, idioma);
  // Sin traducción no hay página en inglés: pedirla deja el español de siempre.
  const enIngles = idioma === "en" && base.en !== undefined;
  // En inglés es una vista previa: ni realces, ni campos, ni el popover de la foto.
  const editar = enIngles ? undefined : edicion;
  const visible = (id: string): boolean =>
    plan.secciones.some((seccion) => seccion.id === id);
  // La anatomía de la oferta es otra: sus secciones no existen en un negocio con
  // puerta y `visible` basta, pero el arquetipo se comprueba para que ninguna
  // página local pinte un precio por un plan mal formado.
  const oferta = plan.arquetipo === "oferta";

  return (
    <div className={`a-pagina a-pagina--${plan.direccion.id}`} lang={enIngles ? "en" : undefined}>
      <Cabecera plan={plan} edicion={editar} idioma={idioma} cambioDeIdioma={cambioDeIdioma} />
      <main>
        {visible("portada") && <Portada plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />}
        {visible("barra") && <Barra plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />}
        {visible("local") && <Local plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />}
        {visible("horario") && <Horario plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />}
        {visible("frase") && <Frase plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />}
        {oferta && visible("incluye") && (
          <Incluye plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />
        )}
        {oferta && visible("prueba") && (
          <Prueba plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />
        )}
        {oferta && visible("precio") && (
          <Precio plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />
        )}
        {oferta && visible("objeciones") && (
          <Objeciones plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />
        )}
      </main>
      {visible("cierre") && <Cierre plan={plan} edicion={editar} prefijo={prefijo} idioma={idioma} />}
    </div>
  );
}
