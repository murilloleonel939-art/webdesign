// JSON-LD LegalService construido solo con lo que trae el brief.
//
// Lo que el brief no trae no aparece: nada de horarios, precios ni valoraciones
// inventadas. El orden de claves es fijo para que la salida sea byte a byte igual
// en cada corrida.

export function construirJsonLd(brief) {
  const { negocio, contacto, areas, seo } = brief;

  const datos = {
    '@context': 'https://schema.org',
    '@type': 'LegalService',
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
