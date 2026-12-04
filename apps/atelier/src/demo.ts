// La página de ejemplo del estudio, en un solo sitio: la sirve el servidor y la
// usan las pruebas. Los datos son de mentira; la frase, el sector y la ciudad no.
import { crearPlan, entradaVacia } from "./motor/index.ts";
import type { EntradaNegocio } from "./motor/index.ts";

export const FRASE_DEMO = "una cafetería en Barranquilla";

export function entradaDemo(): EntradaNegocio {
  return {
    ...entradaVacia(FRASE_DEMO),
    nombre: "Café Matamba",
    telefono: "300 214 7788",
    direccion: "Carrera 52 #76-24, El Prado",
    horario: [
      { dia: "Lunes a jueves", horas: "6:30 — 20:00" },
      { dia: "Viernes", horas: "6:30 — 22:00" },
      { dia: "Sábado", horas: "7:00 — 22:00" },
      { dia: "Domingo", horas: "8:00 — 18:00" },
    ],
    mesas: 12,
    apertura: 2018,
    testimonio: {
      texto: "Vengo por el cold brew y me quedo por el pan. Es el único sitio del barrio donde no te apuran.",
      autor: "Laura M., vecina de El Prado",
    },
  };
}

export const PLAN_DEMO = crearPlan(entradaDemo());
