// JSON-LD construido solo con lo que trae el brief.
//
// Lo que el brief no trae no aparece: nada de horarios, precios ni valoraciones
// inventadas. El orden de claves es fijo para que la salida sea byte a byte igual
// en cada corrida.

// Tipo de schema.org según lo que el cliente dijo que es su negocio. El mapa es
// corto y explícito: cubre los sectores que tienen un tipo propio en schema.org
// (un bufete es LegalService, una clínica dental es Dentist) y deja el resto en
// ProfessionalService, que es la categoría honesta para "servicios" sin meter al
// negocio en una caja que no es la suya.
//
// El orden importa: "despacho contable" tiene que caer en contabilidad antes de
// que la palabra "despacho" lo mande a LegalService.
const TIPOS_DE_ESQUEMA = [
  [/\b(abogad|bufete|jur[ií]dic|legal|litigio|notar[ií])/i, 'LegalService'],
  [/\b(odontolog|dental|dentista|ortodonc)/i, 'Dentist'],
  [/\b(cl[ií]nic|m[eé]dic|salud|hospital|terapi|psicolog|fisioterap|nutricion)/i, 'MedicalClinic'],
  [/\b(contab|contador|tributar|auditor)/i, 'AccountingService'],
  [/\b(despacho)/i, 'LegalService'],
  [/\b(restaurant|comida|caf[eé]|panader|cervecer|bar\b|pizzer)/i, 'Restaurant'],
  [/\b(peluquer|barber|est[eé]tic|belleza|manicur|spa\b)/i, 'BeautySalon'],
  [/\b(gimnasio|fitness|entrenamiento|yoga|pilates)/i, 'HealthClub'],
  [/\b(inmobiliar|arriendo|propiedad|bienes ra[ií]ces)/i, 'RealEstateAgent'],
  [/\b(constructor|construcci|arquitect|remodela|ferreter)/i, 'HomeAndConstructionBusiness'],
  // "taller" a secas no dice nada: un taller de bicicletas no es AutoRepair.
  [/\b(mec[aá]nica automotriz|automotriz|concesionario|auto ?repair)/i, 'AutoRepair'],
  [/\b(hotel|hostal|alojamiento|caba[ñn])/i, 'Hotel'],
  [/\b(tienda|almac[eé]n|boutique|distribuidor)/i, 'Store'],
];

export const TIPO_POR_DEFECTO = 'ProfessionalService';

// Lo que dice el brief manda: `negocio.tipo_esquema` se usa tal cual si parece un
// tipo de schema.org. Si no viene, se deriva de `negocio.tipo` y del nombre.
export function tipoDeEsquema(negocio = {}) {
  const pedido = typeof negocio.tipo_esquema === 'string' ? negocio.tipo_esquema.trim() : '';
  if (/^[A-Z][A-Za-z0-9]{1,40}$/.test(pedido)) return pedido;
  const dicho = `${negocio.tipo || ''} ${negocio.nombre || ''}`.trim();
  if (!dicho) return TIPO_POR_DEFECTO;
  for (const [patron, tipo] of TIPOS_DE_ESQUEMA) {
    if (patron.test(dicho)) return tipo;
  }
  return TIPO_POR_DEFECTO;
}

export function construirJsonLd(brief) {
  const { negocio, contacto, areas, seo } = brief;

  const datos = {
    '@context': 'https://schema.org',
    '@type': tipoDeEsquema(negocio),
    name: negocio.nombre,
  };

  const descripcion = seo.descripcion;
  if (descripcion) datos.description = descripcion;
  if (seo.url) datos.url = seo.url;

  if (contacto.telefono) datos.telephone = contacto.telefono;
  if (contacto.email) datos.email = contacto.email;

  if (contacto.direccion) {
    const direccion = {
      '@type': 'PostalAddress',
      streetAddress: contacto.direccion,
    };
    const localidad = contacto.ciudad || negocio.ciudad;
    if (localidad) direccion.addressLocality = localidad;
    if (negocio.region) direccion.addressRegion = negocio.region;
    if (negocio.codigo_postal) direccion.postalCode = negocio.codigo_postal;
    if (negocio.codigo_pais) direccion.addressCountry = negocio.codigo_pais;
    datos.address = direccion;
  }

  // El horario solo se declara si se puede leer sin adivinar: si no, se omite.
  const horario = horasDeApertura(contacto.horario);
  if (horario) datos.openingHours = horario;

  if (negocio.alcance === 'nacional' && negocio.pais) {
    datos.areaServed = { '@type': 'Country', name: negocio.pais };
  } else if (negocio.ciudad) {
    datos.areaServed = { '@type': 'City', name: negocio.ciudad };
  }

  if (areas.length) {
    datos.knowsAbout = areas.map((area) => area.titulo);
    datos.serviceType = areas.map((area) => area.titulo);
  }

  return datos;
}

export function serializarJsonLd(datos) {
  // `</` dentro de un <script> cerraría la etiqueta.
  return JSON.stringify(datos, null, 2).replace(/<\//g, '<\\/');
}

// ── Horario ────────────────────────────────────────────────────────────────
//
// El cliente escribe el horario como lo dice en voz alta («lunes a viernes de
// 8:00 a 18:00»); schema.org lo quiere en su propia notación («Mo-Fr
// 08:00-18:00»). Se traduce solo lo que se entiende del todo: días con nombre y
// dos horas con minutos. Cualquier otra cosa —«con cita previa», «24 horas»— no
// se declara y se queda sin `openingHours`: un dato de menos es mejor que uno
// inventado.

const DIA_A_ESQUEMA = {
  lunes: 'Mo',
  martes: 'Tu',
  miercoles: 'We',
  jueves: 'Th',
  viernes: 'Fr',
  sabado: 'Sa',
  domingo: 'Su',
};

const ORDEN_DIAS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

const sinTildes = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const HORA = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;
const hora = (crudo) => (HORA.test(crudo) ? crudo.padStart(5, '0') : null);

// «lunes a viernes» → [Mo, Tu, We, Th, Fr]. «sabados» → [Sa].
function diasDe(texto) {
  const limpio = sinTildes(texto).replace(/\s+/g, ' ');
  // «lunes» ya es singular: se busca tal cual antes de quitarle la ese.
  const singular = (palabra) =>
    DIA_A_ESQUEMA[palabra] ? palabra : palabra.replace(/s$/, '');
  const rango = limpio.match(/^([a-z]+) a ([a-z]+)$/);
  if (rango) {
    const desde = DIA_A_ESQUEMA[singular(rango[1])];
    const hasta = DIA_A_ESQUEMA[singular(rango[2])];
    if (!desde || !hasta) return null;
    const i = ORDEN_DIAS.indexOf(desde);
    const j = ORDEN_DIAS.indexOf(hasta);
    return i <= j ? ORDEN_DIAS.slice(i, j + 1) : null;
  }
  const dias = limpio.split(/\s*(?:,|y)\s*/).filter(Boolean).map((d) => DIA_A_ESQUEMA[singular(d)] || null);
  if (!dias.length || dias.includes(null)) return null;
  return [...new Set(dias)].sort((a, b) => ORDEN_DIAS.indexOf(a) - ORDEN_DIAS.indexOf(b));
}

// Los días seguidos se escriben como intervalo: [Mo..Fr] → «Mo-Fr».
function comprimirDias(dias) {
  if (!dias.length) return null;
  const indices = dias.map((d) => ORDEN_DIAS.indexOf(d));
  if (indices.length === 1) return ORDEN_DIAS[indices[0]];
  const seguidos = indices.every((valor, k) => k === 0 || valor === indices[k - 1] + 1);
  if (seguidos) return `${ORDEN_DIAS[indices[0]]}-${ORDEN_DIAS[indices[indices.length - 1]]}`;
  return dias.join(',');
}

// Un tramo: «lunes a viernes de 8:00 a 18:00».
function tramoDe(texto) {
  const limpio = sinTildes(texto).replace(/\s+/g, ' ').trim();
  const partes = limpio.match(/^(.*?)\s*(?:de|desde)?\s*(\d{1,2}:\d{2})\s*(?:a|hasta|-)\s*(\d{1,2}:\d{2})$/);
  if (!partes) return null;
  const dias = diasDe(partes[1].replace(/\b(de|desde)$/, ''));
  const abre = hora(partes[2]);
  const cierra = hora(partes[3]);
  if (!dias || !abre || !cierra) return null;
  const diasTexto = comprimirDias(dias);
  return diasTexto ? `${diasTexto} ${abre}-${cierra}` : null;
}

export function horasDeApertura(horario) {
  if (typeof horario !== 'string' || !horario.trim()) return null;
  const tramos = horario
    .split(/[;.]/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map(tramoDe);
  if (!tramos.length || tramos.includes(null)) return null;
  return tramos.join(', ');
}
