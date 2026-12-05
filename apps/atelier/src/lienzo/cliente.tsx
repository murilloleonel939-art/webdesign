// Entrada del navegador: monta el estudio con lo que el servidor dejó en la página.
// `/` ya no sirve un plan de ejemplo, así que sin plan el estudio abre en su
// pantalla de encargo: se pide el negocio y la tanda la trae el cliente.
import { createRoot } from "react-dom/client";
import type { Plan } from "../motor/tipos.ts";
import { Lienzo } from "./App.tsx";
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

const plan = leer<Plan | null>(document.getElementById("datos-plan"));
// Sin tanda —un HTML de antes de la tira— el lienzo se queda con el plan activo.
const propuestas = leer<PropuestaVista[]>(document.getElementById("datos-propuestas")) ?? [];

if (raiz !== null) {
  createRoot(raiz).render(<Lienzo plan={plan} propuestas={propuestas} />);
}
