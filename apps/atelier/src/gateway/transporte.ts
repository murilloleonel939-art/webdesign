// El transporte real del Director: habla con `llm-gateway`, que es el único que
// tiene claves de proveedor. Aquí no hay ninguna.
//
// Cada llamada abre una ejecución en `agent_runs` (metadatos y un hash del
// material, nunca el texto del cliente), emite un token corto en `agent_tokens`
// con scope `llm:complete`, llama al gateway con ese `jti` y cierra la ejecución.
// Las dos tablas llevan FORCE ROW LEVEL SECURITY y su política exige
// `app.user_id`, así que cada escritura va dentro de una transacción con
// `SET LOCAL app.user_id`: fuera de ella la fila no se vería.
//
// Nada de esto puede tumbar una página: cualquier fallo —sin variables, sin
// conexión, 4xx/5xx, plazo agotado, texto vacío— devuelve `""` y el Director cae
// al motor determinista. Pero el fallo no se calla: cada uno deja una línea en
// stderr con su motivo, los milisegundos y el `runId`, para no confundir un
// plazo agotado con un 401 o un 429.
import { createHash, randomUUID } from "node:crypto";
import type { TransporteDirector } from "../motor/tipos.ts";

/** Dueño de la ejecución cuando no se dice otro: el usuario de Atelier. */
export const USUARIO_POR_DEFECTO = "d5432d64-4323-4ade-a14e-d05af932dd48";

/** Tope de tokens de la ejecución: lo fija el arranque, no el modelo. */
export const TOKENS_MAX = 20_000;

/** Ciento cincuenta segundos: el modelo razona antes de contestar y el Director
 *  espera 140 s, así que el transporte corta después. Configurable con la variable
 *  de entorno `ATELIER_DIRECTOR_TIMEOUT_MS`, que sigue mandando. */
export const TIMEOUT_MS = 150_000;

/** El token corto vive quince minutos: una llamada, no una sesión. */
export const VIDA_TOKEN_MS = 15 * 60 * 1000;

/** Conexiones del Pool: dos bastan para el alta y el cierre de una ejecución. */
export const MAX_CONEXIONES = 2;

/** Llamadas al Director en vuelo a la vez: las demás esperan turno, no se pierden. */
export const MAX_LLAMADAS_EN_VUELO = 4;

/** El `app.user_id` va como literal en `SET LOCAL`, así que se valida antes. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lo mínimo de un cliente de `pg` que se usa aquí (el real encaja tal cual). */
export type ClienteBase = {
  query: (texto: string, valores?: unknown[]) => Promise<unknown>;
  release?: () => void;
};

/** Lo mínimo de un `pg.Pool`. */
export type PoolBase = { connect: () => Promise<ClienteBase> };

/** Un Pool ya construido: solo se le piden conexiones. */
export type InstanciaPool = { connect: () => Promise<ClienteBase> };

/** El constructor de `pg.Pool`, sin arrastrar el tipo del paquete. */
export type ConstructorPool = new (opciones: { connectionString: string; max: number }) => InstanciaPool;

export type OpcionesGateway = {
  /** Origen de `llm-gateway`, con o sin barra final. */
  gatewayUrl?: string;
  /** Cadena de conexión de Postgres. */
  databaseUrl?: string;
  /** Dueño de la ejecución: es contra quien evalúa la política RLS. */
  userId?: string;
  /** `fetch` inyectable: las pruebas no tocan la red. */
  fetchImpl?: typeof fetch;
  /** Fábrica de pool inyectable: las pruebas no tocan la base. */
  crearPool?: (cadena: string) => PoolBase;
  timeoutMs?: number;
  ahora?: () => Date;
  nuevoId?: () => string;
  /** Llamadas al Director en vuelo a la vez (por defecto, `MAX_LLAMADAS_EN_VUELO`). */
  maxEnVuelo?: number;
  /** Para leer el entorno en pruebas sin tocar `process.env`. */
  entorno?: Record<string, string | undefined>;
};

/**
 * Un Pool perezoso y compartido: se construye UNA vez, la primera vez que se pide
 * una conexión, y todas las llamadas toman conexiones de ese mismo Pool. Si la
 * carga o la construcción fallan, el siguiente intento lo vuelve a probar.
 */
export function poolCompartido(
  cadena: string,
  cargar: () => Promise<ConstructorPool>,
  max: number = MAX_CONEXIONES,
): PoolBase {
  let pool: Promise<InstanciaPool> | null = null;
  const elPool = (): Promise<InstanciaPool> => {
    pool ??= cargar()
      .then((Pool) => new Pool({ connectionString: cadena, max }))
      .catch((error: unknown) => {
        pool = null;
        throw error;
      });
    return pool;
  };
  return { connect: async () => (await elPool()).connect() };
}

/** Un Pool por cadena de conexión, para todo el proceso: nadie abre el suyo. */
const poolsPorCadena = new Map<string, PoolBase>();

/** El pool de verdad, cargado el paquete `pg` solo cuando hace falta (es grande). */
const poolPorDefecto = (cadena: string): PoolBase => {
  const existente = poolsPorCadena.get(cadena);
  if (existente !== undefined) return existente;
  const creado = poolCompartido(cadena, async () => {
    const pg = await import("pg");
    return pg.default.Pool as unknown as ConstructorPool;
  });
  poolsPorCadena.set(cadena, creado);
  return creado;
};

/**
 * Un semáforo: como mucho `max` tareas en vuelo. La que no cabe espera su turno
 * —nunca se rechaza— y arranca en cuanto una de las que están dentro termina.
 */
export function crearSemaforo(max: number): <T>(tarea: () => Promise<T>) => Promise<T> {
  const tope = Math.max(1, Math.trunc(max));
  let enVuelo = 0;
  const cola: (() => void)[] = [];
  const entrar = (): Promise<void> =>
    new Promise<void>((resolver) => {
      if (enVuelo < tope) {
        enVuelo += 1;
        resolver();
        return;
      }
      cola.push(() => {
        enVuelo += 1;
        resolver();
      });
    });
  const salir = (): void => {
    enVuelo -= 1;
    const siguiente = cola.shift();
    if (siguiente !== undefined) siguiente();
  };
  return async <T>(tarea: () => Promise<T>): Promise<T> => {
    await entrar();
    try {
      return await tarea();
    } finally {
      salir();
    }
  };
}

/** Hash del material: el `trace_id` correlaciona sin guardar lo que escribió el cliente. */
function hashDe(sistema: string, usuario: string): string {
  return createHash("sha256").update(`${sistema}\u0000${usuario}`).digest("hex");
}

/** Una transacción con la marca de usuario puesta, como exige la política. */
async function enTransaccion<T>(
  pool: PoolBase,
  userId: string,
  tarea: (cliente: ClienteBase) => Promise<T>,
): Promise<T> {
  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");
    // `SET` no admite parámetros; el valor ya está validado como UUID.
    await cliente.query(`SET LOCAL app.user_id = '${userId}'`);
    const salida = await tarea(cliente);
    await cliente.query("COMMIT");
    return salida;
  } catch (error) {
    try {
      await cliente.query("ROLLBACK");
    } catch {
      // Si la conexión ya no está, no hay nada que deshacer ni a quién avisar.
    }
    throw error;
  } finally {
    try {
      cliente.release?.();
    } catch {
      // Soltar la conexión no puede ser el error que se propaga.
    }
  }
}

/** Un UUID de verdad: si no, ni base ni red. */
function esUuid(valor: string | undefined): valor is string {
  return valor !== undefined && UUID.test(valor);
}

/**
 * El transporte del Director. Si falta alguna de las tres variables, el
 * transporte existe pero contesta `""` sin tocar la red ni la base.
 */
export function crearTransporteDirector(opciones: OpcionesGateway = {}): TransporteDirector {
  const entorno = opciones.entorno ?? process.env;
  const gatewayUrl = (opciones.gatewayUrl ?? entorno.LLM_GATEWAY_URL ?? "").trim().replace(/\/+$/, "");
  const databaseUrl = (opciones.databaseUrl ?? entorno.DATABASE_URL ?? "").trim();
  const userId = (opciones.userId ?? entorno.ATELIER_USER_ID ?? "").trim() || USUARIO_POR_DEFECTO;
  const fetchImpl = opciones.fetchImpl ?? fetch;
  const fabrica = opciones.crearPool ?? poolPorDefecto;
  const timeoutMs =
    opciones.timeoutMs ??
    (entorno.ATELIER_DIRECTOR_TIMEOUT_MS !== undefined
      ? Number(entorno.ATELIER_DIRECTOR_TIMEOUT_MS)
      : TIMEOUT_MS);
  const ahora = opciones.ahora ?? (() => new Date());
  const nuevoId = opciones.nuevoId ?? randomUUID;
  // El semáforo es del transporte, no de cada llamada: el tope es del proceso.
  const turno = crearSemaforo(opciones.maxEnVuelo ?? MAX_LLAMADAS_EN_VUELO);

  // El pool se crea una vez y se reutiliza; si se cae, el reintento es del motor.
  let pool: PoolBase | null = null;
  const elPool = (): PoolBase => {
    pool ??= fabrica(databaseUrl);
    return pool;
  };

  /** Una tanda del Director: la ejecución, la llamada y el cierre. */
  async function completo(entrada: {
    sistema: string;
    usuario: string;
    maxSalida: number;
  }): Promise<string> {
    const runId = nuevoId();
    const jti = nuevoId();
    const traceId = hashDe(entrada.sistema, entrada.usuario);
    const expira = new Date(ahora().getTime() + VIDA_TOKEN_MS);

    // 1) La ejecución y su token, en una transacción con el usuario puesto.
    try {
      await enTransaccion(elPool(), userId, async (cliente) => {
        await cliente.query(
          "INSERT INTO agent_runs (id, agent_id, user_id, site_id, status, model, prompt_tokens_max, trace_id) VALUES ($1, 'atelier', $2, NULL, 'running', 'design', $3, $4)",
          [runId, userId, TOKENS_MAX, traceId],
        );
        await cliente.query(
          "INSERT INTO agent_tokens (jti, run_id, scopes, site_id, expires_at) VALUES ($1, $2, ARRAY['llm:complete'], NULL, $3)",
          [jti, runId, expira.toISOString()],
        );
      });
    } catch {
      return "";
    }

    // 2) La llamada. El `jti` es el único secreto que viaja y dura un cuarto de hora.
    let texto = "";
    const inicioLlamada = Date.now();
    try {
      const respuesta = await llamar({
        gatewayUrl,
        fetchImpl,
        timeoutMs,
        jti,
        runId,
        modelo: "design",
        sistema: entrada.sistema,
        usuario: entrada.usuario,
        maxSalida: entrada.maxSalida,
      });
      if (respuesta.cortadoEnTope) {
        // El modelo se paró en el tope: el JSON llega a medias y la validación
        // lo rechaza igual. Se dice en stderr con el tope, los tokens gastados y
        // los primeros 200 caracteres de lo que escribió: sin esa muestra el
        // diagnóstico se hace a ciegas (prosa, material repetido o presupuesto
        // gastado antes de la primera llave).
        const muestra = respuesta.texto.slice(0, 200).replace(/[\r\n\t]+/g, " ");
        process.stderr.write(
          `atelier-director truncado motivo="finishReason=length" maxSalida=${entrada.maxSalida} tokensSalida=${respuesta.tokensSalida ?? "desconocido"} caracteres=${respuesta.texto.length} muestra="${muestra}" runId=${runId}\n`,
        );
      }
      texto = respuesta.cortadoEnTope ? "" : respuesta.texto;
    } catch (err) {
      // Una línea en stderr con el motivo, los milisegundos de verdad y el id
      // de la ejecución. Nunca el material ni la clave: eso no se registra.
      // `motivo=tiempo` es el plazo, `motivo=red` la conexión y
      // `motivo=proveedor` un 4xx/5xx, que lleva su `status`.
      const fallo = comoFallo(err);
      const campos = [`motivo=${fallo.motivo}`];
      if (fallo.estado !== null) campos.push(`status=${fallo.estado}`);
      campos.push(`ms=${Date.now() - inicioLlamada}`);
      campos.push(`runId=${runId}`);
      const detalle = aplanar(fallo.message);
      if (detalle !== "") campos.push(`detalle="${detalle}"`);
      process.stderr.write(`atelier-director error ${campos.join(" ")}\n`);
      texto = "";
    }

    // 3) El cierre: `ok` si hubo texto, `error` si no. Mejor esfuerzo: si el
    //    cierre falla, el texto (o la cadena vacía) se devuelve igual.
    const estado = texto.trim() === "" ? "error" : "ok";
    if (estado === "error") {
      process.stderr.write(`atelier-director cierre estado=error ms=${timeoutMs} runId=${runId}\n`);
    }
    try {
      await enTransaccion(elPool(), userId, async (cliente) => {
        await cliente.query("UPDATE agent_runs SET status = $1, ended_at = now() WHERE id = $2", [
          estado,
          runId,
        ]);
      });
    } catch (err) {
      // Una ejecución sin cerrar no cambia lo que ve el visitante, pero se
      // queda en `running` para siempre: si el rol no tiene UPDATE, hay que
      // enterarse por el log y no por una fila vieja en la tabla.
      process.stderr.write(
        `atelier-director cierre-fallido estado=${estado} motivo=base detalle="${aplanar(
          err instanceof Error ? err.message : String(err),
        )}" runId=${runId}\n`,
      );
    }

    return texto.trim() === "" ? "" : texto;
  }

  return {
    /**
     * Con las variables sin configurar no se toca ni la red ni la base (y no se
     * ocupa un hueco del semáforo). Con ellas, cada llamada espera su turno.
     */
    completo(entrada): Promise<string> {
      if (gatewayUrl === "" || databaseUrl === "" || !esUuid(userId)) return Promise.resolve("");
      return turno(() => completo(entrada));
    },
  };
}

type Llamada = {
  gatewayUrl: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  jti: string;
  runId: string;
  modelo: string;
  sistema: string;
  usuario: string;
  maxSalida: number;
};

/** Lo que devuelve la llamada: el texto, y si el modelo se cortó en el tope. */
type Respuesta = {
  texto: string;
  /** `finishReason === "length"`: el texto viene incompleto y no se usa. */
  cortadoEnTope: boolean;
  /** Tokens de salida que contó el gateway, si los dijo. */
  tokensSalida: number | null;
};

/** El POST al gateway, con plazo propio: si falla, sube el motivo, nunca un `""`. */
async function llamar(datos: Llamada): Promise<Respuesta> {
  const control = new AbortController();
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  // Marca puesta por el plazo: si el aborto llega como `AbortError` en vez de
  // como rechazo del temporizador, el motivo sigue siendo el plazo.
  let vencido = false;
  // El plazo se cumple aunque un `fetch` inyectado ignore la señal de aborto.
  const corte = new Promise<Response>((_, rechazar) => {
    temporizador = setTimeout(() => {
      vencido = true;
      control.abort();
      rechazar(new FalloLlamada("tiempo", "sin respuesta del gateway dentro del plazo"));
    }, datos.timeoutMs);
  });

  try {
    const peticion = datos.fetchImpl(`${datos.gatewayUrl}/v1/complete`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${datos.jti}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        runId: datos.runId,
        model: datos.modelo,
        messages: [
          { role: "system", content: datos.sistema },
          { role: "user", content: datos.usuario },
        ],
        maxOutputTokens: datos.maxSalida,
        // Sin esto el proveedor razona por su cuenta antes de escribir el JSON:
        // medido, 2.400–3.100 tokens de salida y 23–27 s por llamada, y a veces
        // el razonamiento se comía el tope y el texto llegaba vacío.
        sinRazonamiento: true,
      }),
      signal: control.signal,
    });
    // La petición que pierde el plazo rechaza después, al abortarse: se ata aquí
    // para que no quede un rechazo sin dueño. El motivo ya lo da el plazo.
    peticion.catch(() => undefined);

    const respuesta = await Promise.race([peticion, corte]);

    if (!respuesta.ok) {
      // Un 4xx/5xx no es un plazo agotado: viaja con su código para el log.
      throw new FalloLlamada(
        "proveedor",
        `el gateway contestó ${respuesta.status}`,
        respuesta.status,
      );
    }
    let cuerpo: {
      text?: unknown;
      finishReason?: unknown;
      usage?: { tokensOut?: unknown };
    };
    try {
      cuerpo = (await respuesta.json()) as typeof cuerpo;
    } catch {
      throw new FalloLlamada("respuesta", `el cuerpo no es JSON (${respuesta.status})`, respuesta.status);
    }
    const tokens = cuerpo.usage?.tokensOut;
    return {
      texto: typeof cuerpo.text === "string" ? cuerpo.text : "",
      cortadoEnTope: cuerpo.finishReason === "length",
      tokensSalida: typeof tokens === "number" ? tokens : null,
    };
  } catch (error) {
    if (error instanceof FalloLlamada) throw error;
    if (vencido || (error instanceof Error && error.name === "AbortError")) {
      throw new FalloLlamada("tiempo", "sin respuesta del gateway dentro del plazo");
    }
    throw new FalloLlamada("red", error instanceof Error ? error.message : String(error));
  } finally {
    if (temporizador !== undefined) clearTimeout(temporizador);
  }
}

/** Por qué falló la llamada: cada motivo se lee distinto en el log. */
type Motivo = "tiempo" | "red" | "proveedor" | "respuesta" | "desconocido";

/** Un fallo con su motivo y, si lo hubo, el código HTTP del proveedor. */
class FalloLlamada extends Error {
  readonly motivo: Motivo;
  readonly estado: number | null;

  constructor(motivo: Motivo, detalle: string, estado: number | null = null) {
    super(detalle);
    this.name = "FalloLlamada";
    this.motivo = motivo;
    this.estado = estado;
  }
}

/** Nada que suba se queda sin motivo, aunque no sea un `FalloLlamada`. */
function comoFallo(error: unknown): FalloLlamada {
  if (error instanceof FalloLlamada) return error;
  return new FalloLlamada("desconocido", error instanceof Error ? error.message : String(error));
}

/** Una línea de log no puede partirse ni llevar comillas sueltas. */
function aplanar(texto: string): string {
  return texto.replace(/["\r\n\t]+/g, " ").trim().slice(0, 200);
}

/** Las tres variables a la vez: si falta una, el servidor sigue como siempre. */
export function transporteDesdeEntorno(
  entorno: Record<string, string | undefined> = process.env,
): TransporteDirector | null {
  const gatewayUrl = (entorno.LLM_GATEWAY_URL ?? "").trim();
  const databaseUrl = (entorno.DATABASE_URL ?? "").trim();
  // Aquí se exige la variable, sin el usuario por defecto: encender el Director
  // es una decisión explícita de despliegue, no la consecuencia de un descuido.
  const userId = (entorno.ATELIER_USER_ID ?? "").trim();
  if (gatewayUrl === "" || databaseUrl === "" || !esUuid(userId)) return null;
  return crearTransporteDirector({ entorno });
}
