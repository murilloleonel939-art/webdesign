# La tríada ancla — 3 temas de Hallmark

> Los "3 templates" son 3 temas del catálogo de Hallmark, uno por arquetipo de cliente. No
> inventamos paletas ni tipografías: cada tema es un archivo de `references/themes/` con sus
> tokens, rangos de secciones, controles, movimiento, voz y *do-nots*.
> Datos tomados de los archivos reales del skill (verificados, no de memoria).

## Arquetipo 1 · Autoridad — `editorial`

**Para quién:** despachos, consultoras, clínicas, estudios de arquitectura, despachos jurídicos.
**Job del visitante:** contratar / consultar. **Postura:** `restrained`.

**Material:** papel blanco cálido sin estucar, tinta negra impresa con un sesgo frío, Bricolage
Grotesque condensada en 800 sobre Source Serif 4, esquinas rectas, filete grueso de tinta sobre
hairlines de 1px, un verde de imprenta.

**Rasgos que hay que respetar (no negociables del tema):**
- La display siempre con `"wdth" 75`; sin eso se pierde la proporción de revista.
- La serif nunca hace de titular: es texto, antetítulo y cita. Sin cursiva en los heads.
- Verde bajo el 5% de la pantalla: hover, una etiqueta, el anillo de foco.
- Sin radios, sin pastillas, sin sombras, sin filete verde.
- Nunca dos secciones seguidas con foto; alternar con filas, antetítulo o cifras.
- Movimiento: solo estado. Nada al scroll.

**Slots mínimos que el build debe marcar:** `headline`, `standfirst`, `cta_primary`,
`service_item` (×4), `figure` (×3), `quote`, `byline`, `email`, `phone`.

**Riesgo si se usa fuera de sitio:** parece lento y caro para un negocio de barrio.

## Arquetipo 2 · Producto — `dusk`

**Para quién:** SaaS, fintech, software a medida, herramientas B2B, agencias digitales.
**Job del visitante:** probar / suscribirse. **Postura:** `committed`.

**Material:** una fotografía real de paisaje al cambio de luz detrás del hero, pizarra debajo,
el producto en vidrio ahumado con borde iluminado, Wix Madefor Display 500 sobre Wix Madefor
Text, pozos color hueso para superficies claras, una señal periwinkle y una albérchigo.

**Rasgos que hay que respetar:**
- El tema tiene **3 diales** que se declaran en el stamp: hora (`fog`/`shore`/`ridge`), señales
  (`periwinkle-apricot`/`sage-apricot`) y superficie del producto (`glass`/`well`). Dos páginas
  iguales en un mismo run deben diferir en dos.
- Vidrio sobre pizarra, nunca vidrio sobre vidrio, nunca glow detrás del vidrio, siempre con su
  borde iluminado.
- Periwinkle = hecho/coincide/activo; albérchigo = abierto/pendiente/debido. Ninguno es relleno
  grande.
- Sin degradados en botones, sin tercera señal, sin débito en rojo, sin rejilla de tarjetas de
  estadística (las cifras van en filas y listas).
- El hero respira: la foto deriva 6% en 48s; con `prefers-reduced-motion`, quieto.

**Slots mínimos:** `headline`, `sub`, `cta_primary`, `cta_secondary`, `product_shot`,
`feature_item` (×6), `metric` (×3), `step` (×3), `plan` (×3), `faq_item` (×5).

**Riesgo si se usa fuera de sitio:** parece una startup genérica para un servicio local.

## Arquetipo 3 · Negocio local — `pasteup`

**Para quién:** restaurantes, talleres, ferreterías, gimnasios, ferias, inmobiliarias de barrio.
**Job del visitante:** visitar / escribir / comprar. **Postura:** comunitaria, de calle.

**Material:** cartón kraft, veladura de fibra, tóner casi negro, League Gothic en capitales sobre
una galera Newsreader, papel bond blanco sobre relieves de papel, offsets de tinta duros, una
hoja de amarillo fluorescente.

**Rasgos que hay que respetar:**
- Capitales condensadas como voz principal; el cuerpo en serif de lectura.
- Un solo amarillo fluorescente, como hoja pegada; nunca dos acentos compitiendo.
- Offsets duros en vez de sombras difusas; nada de degradados.
- El precio y el horario son contenido de primera, no letra pequeña.
- El CTA es de contacto (WhatsApp/teléfono), visible también en móvil.

**Slots mínimos:** `business_name`, `claim`, `cta_whatsapp`, `cta_call`, `hours_today`,
`address`, `service_item` (×6) con `price_from`, `photo` (×6), `review` (×3, solo reales),
`map`, `legal_name`, `tax_id`.

**Riesgo si se usa fuera de sitio:** un despacho legal parecería una feria.

## Cómo se distinguen

| | `editorial` | `dusk` | `pasteup` |
|---|---|---|---|
| Papel | blanco cálido 97 | pizarra 17.5 | kraft 73 |
| Display | Bricolage 800 condensada | Wix Madefor 500 | League Gothic caps |
| Serif/cuerpo | Source Serif 4 | Wix Madefor Text | Newsreader |
| Acento | verde imprenta 152 | periwinkle 274 + albérchigo | amarillo fluorescente |
| Movimiento | solo estado | deriva de foto + entradas | solo estado |
| Prueba social | cifras y cita | logos y métricas de producto | reseñas y horarios |

## Alternativas del catálogo (para "ver otros temas")

Autoridad: `grid`, `newsprint`, `terrazzo`. Producto: `cobalt`, `terminal`, `blueprint`.
Local: `carnival`, `hedgerow`, `market`-afines como `pasteup`. Se sirven por `theme.mjs deal`,
nunca a mano.

## Lo que falta decidir

1. **Tríada ancla fija vs. `deal` puro** (recomiendo ancla fija + escape).
2. Si el arquetipo lo elige el cliente en el brief o lo infiere el sistema del sector. Recomiendo
   que lo infiera y que el cliente pueda cambiarlo en la tríada.
