// El almacén en disco: un JSON por plan, escritura atómica y lectura tolerante.
// Lo que se prueba aquí es lo que un `Map` en memoria no podía dar: que el plan
// siga ahí después de cerrar la instancia, y que un fichero roto no tumbe nada.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DATOS_POR_DEFECTO, ID_PLAN, crearAlmacen } from "../src/almacen/planes.ts";
import { PLAN_DEMO } from "../src/demo.ts";

function directorio(): string {
  return mkdtempSync(join(tmpdir(), "atelier-almacen-"));
}

/** Nombres de fichero del directorio, sin el ruido de los temporales. */
function ficheros(dir: string): string[] {
  return readdirSync(dir).filter((nombre) => !nombre.startsWith(".")).sort();
}

test("guardar y leer: el plan vuelve igual y queda un fichero con su id", () => {
  const dir = directorio();
  const almacen = crearAlmacen(dir);

  assert.equal(almacen.existe(PLAN_DEMO.id), false, "el directorio vacío ya tiene el plan");
  assert.equal(almacen.leer(PLAN_DEMO.id), null, "leer lo que no está no da null");

  almacen.guardar(PLAN_DEMO.id, PLAN_DEMO);

  assert.equal(almacen.existe(PLAN_DEMO.id), true, "guardar no deja el plan en el almacén");
  assert.deepEqual(almacen.leer(PLAN_DEMO.id)?.plan, PLAN_DEMO, "el plan leído no es el guardado");
  assert.deepEqual(ficheros(dir), [`${PLAN_DEMO.id}.json`], "no hay un JSON por plan");
  assert.ok((almacen.leer(PLAN_DEMO.id)?.bytes ?? 0) > 0, "el plan guardado no ocupa bytes");
  assert.equal(almacen.tamano(), 1);
  assert.ok(almacen.bytes() > 0, "el total de bytes no cuenta el plan");

  // Guardar otra vez el mismo id lo pisa; no deja un segundo fichero.
  almacen.guardar(PLAN_DEMO.id, { ...PLAN_DEMO, oficio: "panadería" });
  assert.equal(almacen.tamano(), 1, "republicar el mismo id duplica el plan");
  assert.equal(almacen.leer(PLAN_DEMO.id)?.plan.oficio, "panadería", "republicar no pisa el plan");
  assert.deepEqual(ficheros(dir), [`${PLAN_DEMO.id}.json`]);

  rmSync(dir, { recursive: true, force: true });
});

test("una segunda instancia lee lo que escribió la primera: reinicio", () => {
  const dir = directorio();
  const antes = crearAlmacen(dir);
  antes.guardar("cafe-matamba", PLAN_DEMO);
  antes.guardar(PLAN_DEMO.id, PLAN_DEMO);
  // Dos ficheros escritos en el mismo milisegundo no dan un orden fiable: se fija.
  utimesSync(join(dir, "cafe-matamba.json"), new Date(1_600_000_000_000), new Date(1_600_000_000_000));
  utimesSync(join(dir, `${PLAN_DEMO.id}.json`), new Date(1_700_000_000_000), new Date(1_700_000_000_000));

  // Otra instancia sobre el mismo directorio es lo que ve el proceso al arrancar.
  const despues = crearAlmacen(dir);
  assert.equal(despues.tamano(), 2, "el reinicio pierde los planes");
  assert.deepEqual(despues.leer("cafe-matamba")?.plan, PLAN_DEMO, "el plan no sobrevive al reinicio");
  assert.equal(despues.existe(PLAN_DEMO.id), true, "el plan de ejemplo no sobrevive al reinicio");
  // La antigüedad se siembra del disco: primero el viejo, después el nuevo.
  assert.deepEqual(despues.claves(), ["cafe-matamba", PLAN_DEMO.id], "el orden de antigüedad se pierde");
  assert.equal(despues.bytes(), antes.bytes(), "el total de bytes no sobrevive al reinicio");

  rmSync(dir, { recursive: true, force: true });
});

test("la escritura es atómica: no quedan temporales y un corte no rompe el plan anterior", () => {
  const dir = directorio();
  const almacen = crearAlmacen(dir);
  almacen.guardar(PLAN_DEMO.id, PLAN_DEMO);
  assert.deepEqual(readdirSync(dir), [`${PLAN_DEMO.id}.json`], "guardar deja un temporal detrás");

  // Un corte entre el `write` del temporal y el `rename` deja esto: el plan
  // anterior tiene que seguir leyéndose y el temporal no puede contar como plan.
  writeFileSync(join(dir, `.${PLAN_DEMO.id}.abc123.tmp`), '{"id":"corte"', "utf8");
  const reiniciado = crearAlmacen(dir);
  assert.deepEqual(reiniciado.claves(), [PLAN_DEMO.id], "un temporal entró como plan");
  assert.deepEqual(reiniciado.leer(PLAN_DEMO.id)?.plan, PLAN_DEMO, "el plan anterior se perdió");
  assert.equal(reiniciado.ignorados(), 0, "un temporal se contó como plan corrupto");

  rmSync(dir, { recursive: true, force: true });
});

test("el orden de expulsión tras reiniciar sale del mtime, no del listado", () => {
  const dir = directorio();
  const almacen = crearAlmacen(dir);
  almacen.guardar("plan-viejo", PLAN_DEMO);
  almacen.guardar("plan-nuevo", PLAN_DEMO);
  // El sistema de ficheros no garantiza reordenar dentro del mismo segundo.
  utimesSync(join(dir, "plan-viejo.json"), new Date(1_600_000_000_000), new Date(1_600_000_000_000));
  utimesSync(join(dir, "plan-nuevo.json"), new Date(1_700_000_000_000), new Date(1_700_000_000_000));

  const reiniciado = crearAlmacen(dir);
  assert.deepEqual(reiniciado.claves(), ["plan-viejo", "plan-nuevo"], "la cola no sigue el mtime");

  reiniciado.purgar(reiniciado.claves()[0] ?? "");
  assert.deepEqual(reiniciado.claves(), ["plan-nuevo"], "purgar no quita el plan de la cola");
  assert.equal(existsSync(join(dir, "plan-viejo.json")), false, "purgar no borra el fichero");

  rmSync(dir, { recursive: true, force: true });
});

test("un JSON corrupto se ignora y se cuenta, y no tumba la lectura de los demás", () => {
  const dir = directorio();
  const almacen = crearAlmacen(dir);
  almacen.guardar(PLAN_DEMO.id, PLAN_DEMO);
  writeFileSync(join(dir, "plan-roto.json"), '{"id":"plan-roto","datos":', "utf8");
  writeFileSync(join(dir, "plan-lista.json"), "[1,2,3]", "utf8");

  assert.equal(almacen.leer("plan-roto"), null, "un JSON corrupto se devuelve como plan");
  assert.equal(almacen.ignorados(), 1, "el JSON corrupto no se cuenta");
  assert.deepEqual(almacen.leer(PLAN_DEMO.id)?.plan, PLAN_DEMO, "el plan bueno se pierde al lado de uno roto");
  assert.equal(almacen.ignorados(), 1, "leer un plan bueno suma un ignorado");

  assert.equal(almacen.leer("plan-lista"), null, "un JSON que no es un objeto se devuelve como plan");
  assert.equal(almacen.ignorados(), 2, "el JSON que no es objeto no se cuenta");

  // Un fichero ilegible que ni siquiera es JSON tampoco rompe: se cuenta al leerlo.
  writeFileSync(join(dir, "plan-vacio.json"), "", "utf8");
  assert.equal(almacen.leer("plan-vacio"), null, "un fichero vacío se devuelve como plan");
  assert.equal(almacen.ignorados(), 3, "el fichero vacío no se cuenta");

  rmSync(dir, { recursive: true, force: true });
});

test("ids fuera del patrón: ni leen, ni escriben, ni borran, y nunca salen del directorio", () => {
  const dir = directorio();
  const almacen = crearAlmacen(dir);

  assert.match("a", ID_PLAN, "el patrón no acepta un id mínimo");
  assert.match(`a${"z".repeat(59)}`, ID_PLAN, "el patrón no acepta 60 caracteres");
  assert.doesNotMatch(`a${"z".repeat(60)}`, ID_PLAN, "el patrón acepta 61 caracteres");

  almacen.guardar("sitio-limpio", PLAN_DEMO);
  writeFileSync(join(dir, "plan-a-borrar.json"), "{}", "utf8");
  assert.deepEqual(ficheros(dir), ["plan-a-borrar.json", "sitio-limpio.json"], "el id válido no acaba en su fichero");

  const hostiles = [
    "../fuera",
    "../../etc/passwd",
    "con/barra",
    "con%2fbarra",
    "%2e%2e",
    "..%2f..%2fpackage",
    "MAYUSCULAS",
    "-empieza-por-guion",
    "con.punto",
    "con espacio",
    "",
    "x".repeat(200),
    "y".repeat(61),
  ];
  for (const id of hostiles) {
    almacen.guardar(id, PLAN_DEMO);
    assert.equal(almacen.leer(id), null, `el id ${id} se puede leer`);
    assert.equal(almacen.existe(id), false, `el id ${id} existe`);
    assert.doesNotThrow(() => almacen.purgar(id), `purgar ${id} revienta`);
  }

  // Nada se escribió, nada se borró y nadie salió del directorio.
  assert.deepEqual(
    ficheros(dir),
    ["plan-a-borrar.json", "sitio-limpio.json"],
    "un id hostil escribió o borró en disco",
  );
  assert.equal(existsSync(join(dir, "plan-a-borrar.json")), true, "un id hostil borró el fichero de otro");
  assert.equal(existsSync(join(dir, "..", "fuera.json")), false, "../ escribió fuera del directorio");
  assert.equal(almacen.tamano(), 1, "un id hostil entró en la cola");
  assert.deepEqual(almacen.claves(), ["sitio-limpio"], "un id hostil entró en la cola");

  rmSync(dir, { recursive: true, force: true });
});

test("el JSON en disco es el plan, sin envoltorio: lo puede leer otra herramienta", () => {
  const dir = directorio();
  crearAlmacen(dir).guardar(PLAN_DEMO.id, PLAN_DEMO);
  const crudo = JSON.parse(readFileSync(join(dir, `${PLAN_DEMO.id}.json`), "utf8")) as { id?: string };
  assert.equal(crudo.id, PLAN_DEMO.id, "el fichero no lleva el plan tal cual");
  rmSync(dir, { recursive: true, force: true });
});

test("sin argumento, el almacén usa ATELIER_DATA; si no está, ./.datos", () => {
  const datos = directorio();
  const anterior = process.env.ATELIER_DATA;
  process.env.ATELIER_DATA = datos;
  try {
    assert.equal(crearAlmacen().directorio, datos, "el almacén no lee ATELIER_DATA");
  } finally {
    if (anterior === undefined) delete process.env.ATELIER_DATA;
    else process.env.ATELIER_DATA = anterior;
    rmSync(datos, { recursive: true, force: true });
  }
  // El valor por defecto: en producción lo pisa `ATELIER_DATA=/data` del compose.
  assert.equal(DATOS_POR_DEFECTO, "./.datos", "el directorio por defecto no es ./.datos");
});

test("un enlace simbólico plantado en el directorio no se lee: solo ficheros regulares", () => {
  const dir = directorio();
  const fuera = mkdtempSync(join(tmpdir(), "atelier-fuera-"));
  // Un plan válido fuera del directorio de datos: si el enlace se sigue, se sirve.
  const ajeno = join(fuera, "ajeno.json");
  const planAjeno = { ...PLAN_DEMO, oficio: "fuera del directorio" };
  writeFileSync(ajeno, JSON.stringify(planAjeno), "utf8");
  symlinkSync(ajeno, join(dir, "enlace-ajeno.json"));
  // Un enlace a un directorio y otro colgando: tampoco son planes.
  symlinkSync(fuera, join(dir, "carpeta-ajena.json"));
  symlinkSync(join(fuera, "no-existe.json"), join(dir, "enlace-roto.json"));

  const almacen = crearAlmacen(dir);

  assert.equal(almacen.leer("enlace-ajeno"), null, "el enlace simbólico se leyó como plan");
  assert.equal(almacen.existe("enlace-ajeno"), false, "el enlace simbólico cuenta como plan");
  assert.equal(almacen.leer("carpeta-ajena"), null, "un enlace a un directorio se leyó como plan");
  assert.equal(almacen.leer("enlace-roto"), null, "un enlace colgante se leyó como plan");
  assert.deepEqual(almacen.claves(), [], "un enlace entró en la cola de expulsión");
  assert.equal(almacen.ignorados(), 0, "un enlace se contó como plan corrupto");

  // Guardar sí puede: `rename` sustituye el enlace, no escribe a través de él.
  almacen.guardar("enlace-ajeno", PLAN_DEMO);
  assert.deepEqual(almacen.leer("enlace-ajeno")?.plan, PLAN_DEMO, "el enlace no se pudo sustituir");
  assert.equal(
    (JSON.parse(readFileSync(ajeno, "utf8")) as { oficio: string }).oficio,
    "fuera del directorio",
    "guardar escribió a través del enlace, fuera del directorio",
  );

  rmSync(dir, { recursive: true, force: true });
  rmSync(fuera, { recursive: true, force: true });
});

test("el directorio de datos se crea con 0700, igual que los ficheros con 0600", () => {
  const raiz = directorio();
  const dir = join(raiz, "datos");
  const almacen = crearAlmacen(dir);

  assert.equal((statSync(dir).mode & 0o777).toString(8), "700", "el directorio no se crea con 0700");

  almacen.guardar(PLAN_DEMO.id, PLAN_DEMO);
  assert.equal(
    (statSync(join(dir, `${PLAN_DEMO.id}.json`)).mode & 0o777).toString(8),
    "600",
    "el fichero del plan no se crea con 0600",
  );

  // Un directorio que ya existe no se toca: cambiar sus permisos no es tarea del almacén.
  mkdirSync(join(raiz, "hecho"), { mode: 0o755 });
  crearAlmacen(join(raiz, "hecho"));
  assert.equal(
    (statSync(join(raiz, "hecho")).mode & 0o777).toString(8),
    "755",
    "abrir el almacén cambia los permisos de un directorio existente",
  );

  rmSync(raiz, { recursive: true, force: true });
});

test("sin directorio escribible el almacén abre en lectura: no revienta y guardar avisa", () => {
  const raiz = directorio();
  // Un fichero donde debería ir el directorio: `mkdir` falla con ENOTDIR, con
  // permisos o sin ellos (con root un chmod 0555 no bloquea nada).
  const estorbo = join(raiz, "estorbo");
  writeFileSync(estorbo, "no soy un directorio", "utf8");
  const datos = join(estorbo, "datos");

  const almacen = crearAlmacen(datos); // no lanza: es lo que mantiene vivo al proceso

  assert.equal(almacen.escribible, false, "el almacén se cree escribible sin serlo");
  assert.equal(almacen.directorio, datos, "el almacén no recuerda su directorio");
  assert.deepEqual(almacen.claves(), [], "un directorio inaccesible sembró planes");
  assert.equal(almacen.tamano(), 0);
  assert.equal(almacen.leer("sitio"), null, "leer sin directorio devuelve un plan");
  assert.equal(almacen.existe("sitio"), false, "existe sin directorio dice que sí");
  assert.doesNotThrow(() => almacen.purgar("sitio"), "purgar revienta sin directorio");
  assert.throws(() => almacen.guardar("sitio", PLAN_DEMO), /escribible/, "guardar sin directorio no avisa");

  // Ni un temporal ni nada nuevo: el fallo no deja basura al lado.
  assert.deepEqual(readdirSync(raiz), ["estorbo"], "quedó algo escrito al abrir el almacén");

  rmSync(raiz, { recursive: true, force: true });
});

test("si el rename falla, guardar avisa y no deja el temporal huérfano", () => {
  const dir = directorio();
  const almacen = crearAlmacen(dir);
  // El destino no es un fichero: el `write` del temporal pasa y el `rename` no.
  mkdirSync(join(dir, "sitio.json"));

  assert.throws(() => almacen.guardar("sitio", PLAN_DEMO), "guardar sobre un directorio no avisa");
  assert.deepEqual(
    readdirSync(dir).filter((nombre) => nombre.endsWith(".tmp")),
    [],
    "el temporal del guardado fallido se quedó en el directorio",
  );

  rmSync(dir, { recursive: true, force: true });
});

test("un temporal huérfano de un corte desaparece al crear el almacén", () => {
  const dir = directorio();
  const id = PLAN_DEMO.id;
  // El nombre exacto que deja `guardar`: `.` + id + `.` + 12 hex + `.tmp`.
  const huerfano = join(dir, `.${id}.0123456789ab.tmp`);
  writeFileSync(huerfano, '{"id":"corte"', "utf8");

  const almacen = crearAlmacen(dir);

  assert.equal(existsSync(huerfano), false, "el temporal huérfano sigue en el volumen");
  assert.deepEqual(readdirSync(dir), [], "el barrido dejó algo detrás");
  assert.equal(almacen.ignorados(), 0, "limpiar un temporal contó como fichero roto");
  assert.deepEqual(almacen.claves(), [], "limpiar un temporal lo sembró como plan");

  rmSync(dir, { recursive: true, force: true });
});

test("el barrido no toca ficheros ajenos, ni los cuenta, ni los expulsa", () => {
  const dir = directorio();
  const ajenos = ["notas.txt", ".env", "respaldo.tmp", `.${PLAN_DEMO.id}.abc123.tmp`];
  for (const nombre of ajenos) writeFileSync(join(dir, nombre), "ajeno", "utf8");
  const almacen = crearAlmacen(dir);
  almacen.guardar(PLAN_DEMO.id, PLAN_DEMO);

  assert.deepEqual(
    readdirSync(dir).filter((nombre) => !nombre.startsWith(`${PLAN_DEMO.id}.`)).sort(),
    [...ajenos].sort(),
    "el barrido se llevó por delante un fichero que no era suyo",
  );
  assert.equal(almacen.ignorados(), 0, "un fichero ajeno se contó como plan corrupto");
  assert.deepEqual(
    almacen.claves(),
    [PLAN_DEMO.id],
    "un fichero ajeno entró en la cola de expulsión",
  );
  assert.equal(almacen.tamano(), 1, "el recuento incluye ficheros ajenos");

  rmSync(dir, { recursive: true, force: true });
});

test("el barrido no rompe con el directorio vacío ni con el almacén no escribible", () => {
  const vacio = directorio();
  assert.doesNotThrow(() => crearAlmacen(vacio), "el barrido revienta con el directorio vacío");
  assert.deepEqual(readdirSync(vacio), [], "el barrido escribe algo en un directorio vacío");
  rmSync(vacio, { recursive: true, force: true });

  // No escribible de verdad (un fichero donde iría el directorio): listar y
  // borrar fallan y aun así el almacén tiene que abrir.
  const raiz = directorio();
  const estorbo = join(raiz, "estorbo");
  writeFileSync(estorbo, "no soy un directorio", "utf8");
  const almacen = crearAlmacen(join(estorbo, "datos"));

  assert.equal(almacen.escribible, false, "el almacén se cree escribible sin serlo");
  assert.deepEqual(almacen.claves(), [], "el barrido sembró planes sin poder listar");
  assert.deepEqual(readdirSync(raiz), ["estorbo"], "el barrido tocó algo fuera del almacén");

  rmSync(raiz, { recursive: true, force: true });
});

test("tras barrer los temporales un plan normal se sigue leyendo", () => {
  const dir = directorio();
  crearAlmacen(dir).guardar(PLAN_DEMO.id, PLAN_DEMO);
  // Un corte deja dos temporales de ids distintos junto al plan bueno.
  writeFileSync(join(dir, `.${PLAN_DEMO.id}.ffffffffffff.tmp`), "{", "utf8");
  writeFileSync(join(dir, ".otro-plan.000000000000.tmp"), "{", "utf8");

  const reiniciado = crearAlmacen(dir);

  assert.deepEqual(
    readdirSync(dir).filter((nombre) => nombre.endsWith(".tmp")),
    [],
    "quedó un temporal huérfano tras abrir el almacén",
  );
  assert.deepEqual(reiniciado.leer(PLAN_DEMO.id)?.plan, PLAN_DEMO, "el plan dejó de leerse");
  assert.deepEqual(reiniciado.claves(), [PLAN_DEMO.id], "el plan desapareció del orden");
  assert.equal(reiniciado.ignorados(), 0);

  rmSync(dir, { recursive: true, force: true });
});
