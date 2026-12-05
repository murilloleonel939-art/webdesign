// Entrada del navegador: monta la app con el plan y la tanda que el servidor
// dejó en la página.
import { createRoot } from "react-dom/client";
import type { Plan } from "../motor/tipos.ts";
import { App } from "./App.tsx";
import type { PropuestaVista } from "./App.tsx";
import "./estilos.css";

const raiz = document.getElementById("raiz");

/** El JSON que dejó el servidor en un `<script type="application/json">`. */
function leer<T>(nodo: HTMLElement | null): T | null {
  if (nodo === null) return null;
  try {
    return JSON.parse(nodo.textContent ?? "") as T;
  } catch {
    return null;
  }
}

const plan = leer<Plan>(document.getElementById("datos-plan"));
// Sin tanda —un HTML de antes de la tira— la app se queda con el plan activo.
const propuestas = leer<PropuestaVista[]>(document.getElementById("datos-propuestas")) ?? [];

if (plan !== null && raiz !== null) {
  createRoot(raiz).render(<App plan={plan} propuestas={propuestas} />);
}
