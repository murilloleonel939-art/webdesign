import assert from 'node:assert/strict';
import test from 'node:test';

import { auditarContenido, numerosDichos, textosDelBrief } from '../lib/auditoria.mjs';

const limpio = {
  propuesta: {
    titular: 'Piensas en divorciarte. Lo que decidas ahora pesa.',
    entradilla: 'Un divorcio se decide en varios frentes. Si llegas al juzgado sin saber qué quieres, el proceso decide por ti.',
  },
  areas: [
    {
      titulo: 'Y si el lío es de la empresa.',
      problema: 'Revisamos lo que vas a firmar antes de que lo firmes.',
      puntos: [{ titulo: 'Los bienes', texto: 'Qué entra y qué no entra en la sociedad conyugal.' }],
    },
  ],
  proceso: { titulo: 'Cómo trabajamos', pasos: [{ titulo: 'La conversación', texto: 'Se cuenta qué está pasando.' }] },
  aviso: { titulo: 'Aviso', parrafo: 'Esta página es una propuesta de diseño.' },
  seo: { titulo: 'Divorcios en Bogotá', descripcion: 'Un despacho que trabaja familia y comercial.' },
  fotos: [{ alt: 'Mujer sentada en el alféizar de una ventana' }],
};

test('un contenido sin datos inventados pasa', () => {
  const r = auditarContenido(limpio, { mensajesCliente: ['tengo un buffet de abogados'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.motivos, []);
});

test('una cifra inventada se detecta y se señala con su ruta', () => {
  const conCifra = structuredClone(limpio);
  conCifra.propuesta.entradilla = 'Atendemos más de 500 casos al año en Bogotá.';
  const r = auditarContenido(conCifra, { mensajesCliente: ['tengo un buffet de abogados'] });
  // Con la nueva regla, cifras no-dichas van a relleno (no bloquean).
  assert.equal(r.ok, true, 'cifra no-dicha pasa como relleno');
  assert.ok(r.relleno.some((m) => m.ruta === 'propuesta.entradilla'), JSON.stringify(r.relleno));
  assert.ok(r.relleno.some((m) => /500/.test(m.motivo)), JSON.stringify(r.relleno));
});

test('las cifras con unidad se detectan en cualquier sector', () => {
  const clinica = {
    propuesta: { titular: 'Tu primera cita', entradilla: 'Llevamos 250 casos de ortodoncia.' },
    areas: [{ titulo: 'Ortodoncia', problema: 'El 90 por ciento de nuestros clientes vuelve cada año.' }],
    seo: { titulo: 'Clínica dental', descripcion: 'Un consultorio en Medellín.' },
    fotos: [{ alt: 'Silla de odontología junto a una ventana' }],
  };
  const r = auditarContenido(clinica, { mensajesCliente: [] });
  // Cifras con unidad no-dichas → relleno, no motivo de bloqueo.
  assert.equal(r.ok, true, 'cifra con unidad no-dicha pasa como relleno');
  assert.ok(
    r.relleno.some((m) => m.motivo === 'cifra con unidad: no consta'),
    JSON.stringify(r.relleno)
  );
});

test('una cifra que el cliente dijo sí se puede imprimir', () => {
  const conCifra = structuredClone(limpio);
  conCifra.proceso.pasos[0].texto = 'La oficina 402 está en el tercer piso.';
  const r = auditarContenido(conCifra, { mensajesCliente: ['estamos en la oficina 402'] });
  assert.equal(r.ok, true, JSON.stringify(r.motivos));
});

test('una cifra dicha por el cliente en otro campo tampoco se rechaza', () => {
  const conCifra = structuredClone(limpio);
  conCifra.seo.titulo = 'Divorcios en Bogotá, calle 93';
  const r = auditarContenido(conCifra, { mensajesCliente: [], numerosPermitidos: ['93'] });
  assert.equal(r.ok, true);
});

test('un testimonio inventado se detecta', () => {
  const conTestimonio = structuredClone(limpio);
  conTestimonio.areas[0].problema = 'Una clienta dice que el proceso fue claro.';
  const r = auditarContenido(conTestimonio, { mensajesCliente: [] });
  assert.equal(r.ok, false);
  assert.ok(r.motivos.some((m) => /testimonio/.test(m.motivo)));
});

test('los años de experiencia inventados se detectan', () => {
  const conAnios = structuredClone(limpio);
  conAnios.propuesta.titular = 'Veinte años de experiencia en familia';
  const r = auditarContenido(conAnios, { mensajesCliente: [] });
  // Trayectoria no-dicha → relleno.
  assert.equal(r.ok, true, 'trayectoria no-dicha pasa como relleno');
  assert.ok(r.relleno.some((m) => /años o trayectoria/.test(m.motivo)), JSON.stringify(r.relleno));
});

test('una promesa de resultado se detecta', () => {
  const conPromesa = structuredClone(limpio);
  conPromesa.aviso.parrafo = 'Garantizamos el mejor resultado posible.';
  const r = auditarContenido(conPromesa, { mensajesCliente: [] });
  assert.equal(r.ok, false);
  assert.ok(r.motivos.some((m) => /promesa/.test(m.motivo)));
});

test('el año suelto en el título también es una cifra inventada', () => {
  const conAnio = structuredClone(limpio);
  conAnio.seo.descripcion = 'Despacho fundado en 1998.';
  const r = auditarContenido(conAnio, { mensajesCliente: [] });
  // Año no-dicho → relleno, no bloqueo.
  assert.equal(r.ok, true, '1998 no-dicho pasa como relleno');
  assert.ok(r.relleno.some((m) => /1998/.test(m.motivo) || /cifra/.test(m.motivo)), JSON.stringify(r.relleno));
});

test('los números del cliente se recogen de todos sus mensajes', () => {
  const numeros = numerosDichos(['estamos en la carrera 11', { texto: 'oficina 403' }]);
  assert.deepEqual([...numeros].sort(), ['11', '403']);
});

test('textosDelBrief recorre las áreas y las fotos', () => {
  const rutas = textosDelBrief(limpio).map((t) => t.ruta);
  assert.ok(rutas.includes('areas[0].problema'));
  assert.ok(rutas.includes('areas[0].puntos[0].texto'));
  assert.ok(rutas.includes('fotos[0].alt'));
  assert.ok(rutas.includes('seo.titulo'));
});

test('un brief vacío no produce motivos', () => {
  const r = auditarContenido({}, { mensajesCliente: [] });
  assert.equal(r.ok, true);
});

// --- lo que el cliente dijo sí se imprime -----------------------------------
//
// Una corrida real con un estudio de diseño web abortó porque el cliente había
// dado "3–8M COP" y "2 personas" y el brief los escribió con palabras. El rechazo
// miraba la unidad, no si la cifra constaba: cualquier número con unidad caía.

const clienteEstudio = ['somos un estudio pequeño de Bogotá', 'cobramos 3–8M COP', 'somos 2 personas'];

const briefDeEstudio = () => ({
  propuesta: {
    titular: 'Una página que enseña el trabajo antes de la reunión.',
    entradilla: 'Trabajamos entre 3 y 8 millones según el alcance, con un equipo de 2 personas.',
  },
  areas: [{ titulo: 'Identidad', problema: 'La marca se queda corta cuando el negocio crece.' }],
  seo: { titulo: 'Estudio de diseño web en Bogotá', descripcion: 'Un estudio pequeño en Bogotá.' },
  fotos: [{ alt: 'Mesa de trabajo con bocetos de logotipos' }],
});

test('una cifra con unidad que el cliente dijo no se rechaza', () => {
  const r = auditarContenido(briefDeEstudio(), { mensajesCliente: clienteEstudio });
  assert.equal(r.ok, true, JSON.stringify(r.motivos));
});

test('una cifra con unidad que el cliente no dio se registra como relleno y dice cuál', () => {
  const brief = briefDeEstudio();
  brief.propuesta.entradilla = 'Llevamos más de 40 proyectos entregados.';
  const r = auditarContenido(brief, { mensajesCliente: clienteEstudio });
  // 40 no-dicho → relleno, no bloqueo.
  assert.equal(r.ok, true, 'cifra no-dicha pasa como relleno');
  assert.ok(
    r.relleno.some((m) => /40/.test(m.motivo)),
    JSON.stringify(r.relleno)
  );
});

test('una trayectoria que el cliente dijo se puede imprimir', () => {
  const brief = briefDeEstudio();
  brief.propuesta.nota = 'En el mercado desde 2019, con el mismo equipo.';
  const r = auditarContenido(brief, { mensajesCliente: [...clienteEstudio, 'trabajamos desde 2019'] });
  assert.equal(r.ok, true, JSON.stringify(r.motivos));
});

test('la misma trayectoria sin haberla dicho va a relleno', () => {
  const brief = briefDeEstudio();
  brief.propuesta.nota = 'En el mercado desde 2019, con el mismo equipo.';
  const r = auditarContenido(brief, { mensajesCliente: clienteEstudio });
  // Trayectoria no-dicha → relleno.
  assert.equal(r.ok, true);
  assert.ok(
    r.relleno.some((m) => m.ruta === 'propuesta.nota' && /2019/.test(m.motivo)),
    JSON.stringify(r.relleno)
  );
});

test('permitir las cifras del cliente no deja pasar un testimonio inventado', () => {
  const brief = briefDeEstudio();
  brief.areas[0].problema = 'Una clienta dice que el proceso fue claro.';
  const r = auditarContenido(brief, { mensajesCliente: clienteEstudio });
  assert.equal(r.ok, false);
  assert.ok(r.motivos.some((m) => /testimonio/.test(m.motivo)));
});

test('los años de experiencia que el cliente dijo también se imprimen', () => {
  const brief = briefDeEstudio();
  brief.propuesta.nota = 'Llevamos 20 años de experiencia con negocios pequeños.';
  const dicho = auditarContenido(brief, { mensajesCliente: [...clienteEstudio, 'llevo 20 años con el estudio'] });
  assert.equal(dicho.ok, true, JSON.stringify(dicho.motivos));

  const sinDecirlo = auditarContenido(brief, { mensajesCliente: clienteEstudio });
  // 20 no-dicho → relleno, no bloqueo.
  assert.equal(sinDecirlo.ok, true);
  assert.ok(
    sinDecirlo.relleno.some((m) => m.ruta === 'propuesta.nota' && /20/.test(m.motivo)),
    JSON.stringify(sinDecirlo.relleno)
  );
});
