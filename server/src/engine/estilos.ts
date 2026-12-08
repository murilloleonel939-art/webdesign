/**
 * El CSS del motor. Un solo sistema, escrito con los tokens del tema: nada de colores,
 * tamaños ni tipografías literales, para que los 50 temas se vean distintos sin que el
 * motor sepa de ninguno.
 *
 * Reglas duras que respeta (Floor + gates de Hallmark):
 * - sólo `var(--token)`: ningún color ni familia literal, ningún `1px` suelto (`--rule-hair`);
 * - sin `transition: all`, sin `100vh`, sin degradados, sin versalitas espaciadas, sin emoji;
 * - el contenedor está topado por `--container` y las columnas usan `minmax(0, 1fr)`;
 * - el foco es visible en todo lo interactivo (lo pone `base.css`).
 */
export function cssDelMotor(): string {
  return `@import url("./tokens.css");
@import url("./base.css");

:root { --nav-h: 80px; --panel-row: 44px; --close-gap: var(--space-lg); }

/* ---------------------------------------------------------------- piezas comunes */

.btn {
  display: inline-flex; align-items: center; gap: var(--space-xs);
  min-height: 48px; padding-inline: var(--space-lg); max-width: 100%;
  border: var(--rule-hair) solid transparent; border-radius: var(--radius-pill);
  font-family: var(--font-body); font-size: var(--text-md); font-weight: 500;
  text-decoration: none; cursor: pointer;
}
.btn--primary { background: var(--color-accent); color: var(--color-accent-ink); }
.btn--ghost { border-color: var(--color-rule); color: var(--color-ink); background: none; }
.btn--ghost:hover { border-color: var(--color-ink-2); }
.btn:active { transform: translateY(1px); }
.btn:disabled, .btn[aria-disabled="true"] { opacity: 0.55; cursor: not-allowed; }
input:disabled, select:disabled, textarea:disabled { color: var(--color-muted); cursor: not-allowed; }
.btn--ghost:active { border-color: var(--color-ink); }
a:active { text-decoration-thickness: 2px; }

.link-quiet { color: var(--color-ink-2); text-decoration: underline; text-decoration-color: var(--color-rule); }
.link-quiet:hover { color: var(--color-ink); }

.skip {
  position: absolute; left: var(--space-md); top: var(--space-md); z-index: var(--z-modal);
  padding: var(--space-xs) var(--space-md); background: var(--color-paper-2, var(--color-paper));
  color: var(--color-ink); border-radius: var(--radius-pill); text-decoration: none;
  transform: translateY(-200%);
}
.skip:focus-visible { transform: none; }

.sec__head { display: grid; gap: var(--space-xs); margin-bottom: var(--space-xl); }
.sec__line { color: var(--color-ink-2); max-width: 46ch; }

/* ---------------------------------------------------------------- nav (6 formas) */

.nav { border-bottom: var(--rule-hair) solid var(--color-rule); background: var(--color-paper); }
.nav__row {
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-lg);
  row-gap: var(--space-xs); min-height: var(--nav-h);
}
.nav__mark { font-family: var(--font-display); font-size: var(--text-lg); letter-spacing: var(--tracking-display); margin: 0; max-width: 100%; min-width: 0; }
.nav__mark a { text-decoration: none; white-space: nowrap; display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }
.nav__links { display: flex; flex-wrap: wrap; gap: var(--space-lg); margin-left: auto; }
.nav__links a { text-decoration: none; color: var(--color-ink-2); font-size: var(--text-sm); white-space: nowrap; }
.nav__links a:hover { color: var(--color-ink); }
.nav__cta { min-height: 40px; padding-inline: var(--space-md); font-size: var(--text-sm); white-space: nowrap; }
.nav__search {
  display: flex; align-items: center; gap: var(--space-xs);
  border-bottom: var(--rule-hair) solid var(--color-ink-2); padding-block: var(--space-2xs);
}
.nav__input {
  border: 0; background: none; color: var(--color-ink); font: inherit;
  min-width: 14rem; padding: var(--space-2xs);
}
.nav__banner {
  display: block; padding-block: var(--space-2xs); text-align: center;
  background: var(--color-paper-2, var(--color-paper)); color: var(--color-ink-2);
  font-size: var(--text-xs); border-bottom: var(--rule-hair) solid var(--color-rule);
}

.nav--edge-aligned .nav__mark { margin-right: auto; }
.nav--floating-pill .nav__row {
  border: var(--rule-hair) solid var(--color-rule); border-radius: var(--radius-pill);
  padding-inline: var(--space-lg); margin-block: var(--space-sm); min-height: 56px;
}
.nav--masthead { flex-direction: column; }
.nav--masthead .nav__row { flex-direction: column; gap: var(--space-xs); padding-block: var(--space-md); min-height: 0; }
.nav--masthead .nav__links { margin-left: 0; }
.nav--masthead .nav__mark { font-size: var(--text-2xl); }
.nav--slab { background: var(--color-paper-2, var(--color-paper)); border-bottom-color: transparent; }
.nav--slab .nav__row { min-height: var(--nav-h); }
.nav--slab .nav__cta { background: none; border-color: var(--color-rule); color: var(--color-ink); }
.nav--search-led .nav__search { margin-right: auto; }
.nav--search-led .nav__links { margin-left: 0; }
.nav--banner .nav__row { flex-wrap: wrap; }

/* ---------------------------------------------------------------- hero (8 posturas) */

.hero { padding-block: var(--space-xl) var(--space-lg); }
.hero__in { align-content: space-between; }
/* Poster, Ledge y Banner son "campo libre": no se les exige llenar la pantalla. Las demás
   sí, y su contenido se reparte entre el borde de arriba y el de abajo: el titular arriba, el
   tablero de datos abajo, sin un hueco muerto en medio (gates 44c, 44a y 79). */
/* el contenedor se estira con el hero, y su contenido se reparte arriba y abajo: el titular
   pegado al borde de arriba y el tablero al de abajo, sin un hueco muerto en medio */
.hero--stage, .hero--settled, .hero--corridor, .hero--counter, .hero--index {
  min-block-size: 45rem; display: grid;
}
.hero__in { display: grid; gap: var(--space-xl); grid-template-columns: minmax(0, 1fr); align-items: end; }
.hero__text { display: grid; gap: var(--space-md); }
.hero__line { color: var(--color-ink-2); font-size: var(--text-lead); max-width: 46ch; }
.hero__actions { display: flex; flex-wrap: wrap; gap: var(--space-md); align-items: center; }
.hero h1 { font-size: var(--text-display-s); }

.hero__panel {
  border: var(--rule-hair) solid var(--color-rule); border-radius: var(--radius-card);
  padding: var(--space-lg); background: var(--color-paper-2, var(--color-paper));
  color: var(--color-ink);
  display: grid; gap: 0; align-content: start;
  min-height: 22rem;
}
.hero__facts { list-style: none; margin: 0; padding: 0; }
.hero__facts li {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-sm);
  align-items: baseline; min-height: var(--panel-row); align-content: center;
  border-bottom: var(--rule-hair) solid var(--color-rule); padding-block: var(--space-xs);
  font-size: var(--text-sm);
}
.hero__facts li:last-child { border-bottom: 0; }
.hero__facts .k { color: var(--color-ink-2); }
.hero__facts .v { color: var(--color-ink); text-align: right; }

.hero--poster .hero__in { align-content: center; }
.hero--stage .hero__in { align-content: space-between; }
.hero--poster h1 { font-size: var(--text-display); }
/* la columna del texto se mide por su contenido: el titular llena su columna y el tablero
   queda a la distancia del hueco, no a media pantalla (gate 44c) */
.hero--stage .hero__in { align-content: space-between; }
.hero--ledge { padding-block: var(--space-4xl) var(--space-2xl); }
.hero--ledge .hero__in { align-items: end; }
.hero--ledge h1 { font-size: var(--text-display); }
.hero--settled .hero__text {
  grid-template-columns: minmax(0, 1fr) auto; align-items: end;
  grid-template-areas: "head act" "line act";
}
.hero--settled h1 { grid-area: head; }
.hero--settled .hero__line { grid-area: line; }
.hero--settled .hero__actions { grid-area: act; align-self: end; justify-content: flex-end; }
.hero--banner .hero__in { padding-block: var(--space-xl); }
.hero--banner {
  background: var(--color-paper-2, var(--color-paper)); color: var(--color-ink);
  border-block: var(--rule-hair) solid var(--color-rule);
  padding-block: var(--space-2xl);
}
.hero--corridor .hero__in { justify-items: center; text-align: left; }
.hero--corridor .hero__text { max-width: 30rem; }
.hero--counter .hero__in { align-content: space-between; }
.hero--counter h1, .hero--index h1, .hero--stage h1 {
  font-size: var(--text-display-s); max-width: none; font-variant-numeric: tabular-nums;
}
.hero--counter .hero__line, .hero--index .hero__line, .hero--stage .hero__line { max-width: 100%; }
.hero--counter .hero__text, .hero--index .hero__text, .hero--stage .hero__text { max-width: 100%; }
.hero--counter .hero__facts, .hero--index .hero__facts, .hero--poster .hero__facts { grid-auto-flow: row; }
/* el tablero de Counter va en fila de tres: es su forma, no un adorno */
.hero--counter .hero__facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 var(--space-lg); }
.hero--counter .hero__facts li { grid-template-columns: minmax(0, 1fr); border-bottom: 0; border-top: var(--rule-hair) solid var(--color-rule); }
.hero--counter .hero__facts li:first-child { border-top: 0; }
.hero--counter .hero__facts .v { text-align: left; font-family: var(--font-display); font-size: var(--text-lg); }
.hero--index .hero__in { align-content: space-between; }
.hero--poster h1 { max-width: none; }

/* ---------------------------------------------------------------- secciones y comps */

.sec { padding-block: var(--section-gap-s); }
/* cinco ritmos distintos: dos secciones seguidas nunca dejan el mismo aire (gate 59) */
.sec--g1 { padding-block: var(--space-3xl) var(--space-2xl); }
.sec--g2 { padding-block: var(--section-gap-s) var(--space-3xl); }
.sec--g3 { padding-block: var(--section-gap) var(--space-2xl); }
.sec--g4 { padding-block: var(--section-gap-s) var(--section-gap-s); }
.sec--g5 { padding-block: var(--space-3xl) var(--section-gap); }
.sec--tint { background: var(--color-paper-2, var(--color-paper)); }

.board {
  border: var(--rule-hair) solid var(--color-rule); border-radius: var(--radius-card);
  background: var(--color-paper-2, var(--color-paper)); color: var(--color-ink);
  padding: var(--space-lg);
  min-height: 16rem; width: 100%;
  display: block;
}
.board--flush { padding: 0; overflow: hidden; }
.stmt { padding: var(--space-xl) var(--space-lg); }

.rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; }
.row {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr); gap: var(--space-lg);
  padding-block: var(--space-md); border-top: var(--rule-hair) solid var(--color-rule);
  align-items: baseline;
}
.rows .row:first-child, .sched li:first-child, .idx li:first-child { border-top: 0; }
.row:last-child { border-bottom: var(--rule-hair) solid var(--color-rule); }
.row h3 { font-size: var(--text-title); }
.row p { color: var(--color-ink-2); }

.cards { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--gap-columns); grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); }
.card {
  border: var(--rule-hair) solid var(--color-rule); border-radius: var(--radius-card);
  padding: var(--space-lg); display: grid; gap: var(--space-xs); align-content: start;
  background: var(--color-paper-2, var(--color-paper)); color: var(--color-ink);
}
.card h3 { font-size: var(--text-title); }
.card p { color: var(--color-ink-2); font-size: var(--text-sm); }

.tbl { width: 100%; border-collapse: collapse; table-layout: fixed; }
.tbl th, .tbl td { overflow-wrap: anywhere; }
.tbl caption { text-align: left; color: var(--color-muted); font-size: var(--text-xs); padding-bottom: var(--space-sm); }
.tbl th, .tbl td { text-align: left; padding: var(--space-sm) var(--space-md) var(--space-sm) 0; border-bottom: var(--rule-hair) solid var(--color-rule); }
.tbl thead th { color: var(--color-muted); font-family: var(--font-body); font-weight: 400; font-size: var(--text-xs); }
.tbl tbody th { font-family: var(--font-display); font-weight: var(--display-weight, 600); }

.steps { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-lg); counter-reset: paso; }
.steps li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-md); }
.steps li::before {
  counter-increment: paso; content: counter(paso) ".";
  font-family: var(--font-outlier); font-size: var(--text-sm); color: var(--color-muted);
  padding-top: 0.35em;
}
.steps h3 { font-size: var(--text-title); }
.steps p { color: var(--color-ink-2); }

.sched { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; }
.sched li {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: var(--space-lg);
  padding-block: var(--space-sm); border-top: var(--rule-hair) solid var(--color-rule);
  align-items: baseline;
}
.sched li:last-child { border-bottom: var(--rule-hair) solid var(--color-rule); }
.sched .when { color: var(--color-ink); font-family: var(--font-outlier); font-size: var(--text-sm); }
.sched .what { color: var(--color-ink-2); }

.idx { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; }
.idx li {
  display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr) auto; gap: var(--space-lg);
  padding-block: var(--space-md); border-top: var(--rule-hair) solid var(--color-rule);
  align-items: baseline;
}
.idx li:last-child { border-bottom: var(--rule-hair) solid var(--color-rule); }
.idx .t { font-family: var(--font-display); font-size: var(--text-title); }
.idx .d { color: var(--color-ink-2); font-size: var(--text-sm); }
.idx .m { color: var(--color-muted); font-family: var(--font-outlier); font-size: var(--text-sm); }

.split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-md); }
.split--three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.split__col {
  background: var(--color-paper); color: var(--color-ink);
  border: var(--rule-hair) solid var(--color-rule); border-radius: var(--radius-well, var(--radius-card));
  padding: var(--space-lg); min-height: 11rem;
}
.split__col { display: grid; gap: var(--space-xs); align-content: start; }
.split__col h3 { font-size: var(--text-title); }
.split__col p { color: var(--color-ink-2); }

.stmt { font-family: var(--font-display); font-size: var(--text-section); line-height: 1.12; max-width: 48ch; }
.stmt__by { color: var(--color-muted); font-size: var(--text-sm); margin-top: var(--space-md); }

/* ---------------------------------------------------------------- cierre */

.close { padding-block: var(--section-gap) var(--section-gap-s); }
.close .board { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: var(--gap-columns); align-items: start; }
.close__in { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: var(--gap-columns); align-items: start; }
.close__text { display: grid; gap: var(--space-md); }
.close__line { color: var(--color-ink-2); }
.close__facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-md); margin: 0; }
.close__facts div { display: grid; gap: var(--space-2xs); }
.close__facts dt { color: var(--color-muted); font-size: var(--text-xs); }
.close__facts dd { margin: 0; }
.close__facts a { text-decoration: none; border-bottom: var(--rule-hair) solid var(--color-rule); }

/* ---------------------------------------------------------------- pie (6 formas) */

.foot { padding-block: var(--section-gap-s); border-top: var(--rule-hair) solid var(--color-rule); }
.foot__in { display: grid; gap: var(--space-lg); grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); align-items: start; }
.foot__mark { font-family: var(--font-display); font-size: var(--text-xl); margin: 0; }
.foot__line { color: var(--color-ink-2); max-width: 40ch; }
.foot__links { display: grid; gap: var(--space-2xs); justify-items: start; }
.foot__links a { text-decoration: none; color: var(--color-ink-2); font-size: var(--text-sm); }
.foot__links a:hover { color: var(--color-ink); }
.foot__legal { color: var(--color-muted); font-size: var(--text-xs); grid-column: 1 / -1; max-width: 70ch; }

.foot--mast .foot__mark { font-size: var(--text-section); }
.foot--statement .foot__line { font-family: var(--font-display); font-size: var(--text-lg); color: var(--color-ink); max-width: 30ch; }
.foot--colophon .foot__in { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr); }
.foot--letter { background: var(--color-paper-2, var(--color-paper)); }
.foot--letter .foot__in { grid-template-columns: minmax(0, 1fr); max-width: 34rem; }
.foot--columns .foot__in { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.foot--newsletter .foot__in { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.foot__field { display: flex; gap: var(--space-sm); align-items: center; border-bottom: var(--rule-hair) solid var(--color-ink-2); }
.foot__input { border: 0; background: none; color: var(--color-ink); font: inherit; padding: var(--space-xs) 0; min-width: 0; flex: 1; }

/* ---------------------------------------------------------------- estrechos */

@media (max-width: 60rem) {
  .close .board { grid-template-columns: minmax(0, 1fr); }
  .close__facts { grid-template-columns: minmax(0, 1fr); }
  .hero--poster .hero__in,
  .hero--stage .hero__in,
  .hero--counter .hero__in,
  .hero--index .hero__in,
  .close__in,
  .foot__in,
  .foot--colophon .foot__in,
  .foot--columns .foot__in { grid-template-columns: minmax(0, 1fr); }
  .split, .split--three { grid-template-columns: minmax(0, 1fr); }
  .row, .sched li, .idx li { grid-template-columns: minmax(0, 1fr); gap: var(--space-2xs); }
  .nav__links { gap: var(--space-md); }
  /* en el teléfono los enlaces bajan a su propia línea: nada se sale del ancho (gate 34) */
  .nav__links { order: 3; width: 100%; margin-left: 0; }
  .nav__mark { margin-right: auto; }
  .nav__cta { order: 2; }
  .nav--search-led .nav__search { order: 3; width: 100%; margin-right: 0; }
  .nav__input { min-width: 0; width: 100%; }
}
@media (max-width: 40rem) {
  .nav--masthead .nav__mark { font-size: var(--text-xl); }
  .hero--ledge { padding-block: var(--space-3xl) var(--space-2xl); }
}
`;
}
