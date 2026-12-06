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
