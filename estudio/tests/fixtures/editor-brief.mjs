// Brief y fotos de prueba del editor, compartidos por las dos suites.
//
// Un brief completo de los que acepta el generador: dos áreas con sus puntos,
// tres pasos, tres testimonios y una foto por cada sección con foto.

// Un JPEG de 1×1 de verdad: el generador lee sus dimensiones al componer.
export const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64'
);
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

export const BRIEF = {
  idioma: 'es-CO',
  negocio: { nombre: 'Taller El Progreso', tipo: 'taller mecánico', ciudad: 'Medellín', pais: 'Colombia' },
  seo: { titulo: 'Taller mecánico en Medellín', descripcion: 'Carros y motos, revisados antes de tocar.' },
  accion: { texto: 'Contar el caso', destino: '#consulta' },
  propuesta: { titular: 'Su carro, revisado antes de tocar', entradilla: 'Se dice qué tiene y qué cuesta antes de empezar.', nota: 'Cita el mismo día.' },
  pruebas: [{ cifra: '7 años', etiqueta: 'en el barrio' }],
  testimonios: [
    { texto: 'Me explicaron antes de cobrar.', autor: 'Marcela R.', detalle: 'Mantenimiento, Laureles', origen: 'ejemplo' },
    { texto: 'Dejaron el carro andando el mismo día.', autor: 'Julián P.', detalle: 'Frenos, Belén', origen: 'ejemplo' },
    { texto: 'Me dijeron qué no hacía falta cambiar.', autor: 'Sara M.', detalle: 'Revisión, Envigado', origen: 'ejemplo' },
  ],
  areas: [
    {
      id: 'carros',
      rotulo: 'Carros',
      menu: 'Carros',
      titulo: 'Carros que vuelven a andar',
      problema: 'Un carro que no se revisa a tiempo termina costando el doble.',
      puntos: [
        { titulo: 'Diagnóstico primero', texto: 'Se mide antes de cambiar nada.' },
        { titulo: 'Sin sorpresas', texto: 'El presupuesto se dice antes de empezar.' },
      ],
    },
    {
      id: 'motos',
      rotulo: 'Motos',
      menu: 'Motos',
      titulo: 'Motos de todo el día',
      problema: 'Una moto parada es un día perdido.',
      puntos: [{ titulo: 'Revisión corta', texto: 'Se entrega el mismo día.' }],
    },
  ],
  proceso: {
    rotulo: 'Cómo se trabaja',
    menu: 'Proceso',
    titulo: 'Tres pasos, sin vueltas',
    pasos: [
      { titulo: 'Se cuenta el caso', texto: 'Por WhatsApp o en el taller.' },
      { titulo: 'Se revisa', texto: 'Con el carro en el taller.' },
      { titulo: 'Se entrega', texto: 'Con lo que se hizo por escrito.' },
    ],
  },
  alcance: { rotulo: 'Dónde', menu: 'Alcance', titulo: 'Medellín y el área', parrafo: 'Se atiende en todo el valle de Aburrá.' },
  consulta: {
    rotulo: 'Consulta',
    menu: 'Consulta',
    titulo: 'Cuente qué le pasa al carro',
    bajada: 'Se responde con lo que se puede hacer.',
    boton: 'Enviar',
    opciones: ['Carros', 'Motos'],
  },
  contacto: {
    telefono: '+57 300 214 5566',
    telefono_visible: '+57 300 214 5566',
    telefono_enlace: '+573002145566',
    whatsapp: '573002145566',
    whatsapp_visible: '+57 300 214 5566',
    email: 'taller@elprogreso.co',
    direccion: 'Calle 45 # 12-30, Laureles',
    ciudad: 'Medellín',
    origen: { telefono: 'dicho', whatsapp: 'dicho', email: 'dicho', maps: 'inventado', redes: 'inventado' },
    redes: [],
  },
  fotos: [
    { archivo: 'hero-taller.jpg', seccion: 'hero', alt: 'Un carro en el taller', etiquetas: ['taller'] },
    { archivo: 'familia-taller.jpg', seccion: 'familia', alt: 'Una familia con su carro', etiquetas: ['familia'] },
    { archivo: 'comercial-taller.jpg', seccion: 'comercial', alt: 'El mostrador', etiquetas: ['comercial'] },
    { archivo: 'proceso-taller.jpg', seccion: 'proceso', alt: 'Dos mecánicos', etiquetas: ['reunión'] },
    { archivo: 'ciudad-taller.jpg', seccion: 'ciudad', alt: 'Medellín', etiquetas: ['ciudad'] },
  ],
};

export const brief = () => structuredClone(BRIEF);
