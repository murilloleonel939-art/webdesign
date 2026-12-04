// Entrada del navegador: monta la app con el plan que el servidor dejó en la página.
import { createRoot } from "react-dom/client";
import type { Plan } from "../motor/tipos.ts";
import { App } from "./App.tsx";
import "./estilos.css";

const nodoDatos = document.getElementById("datos-plan");
const raiz = document.getElementById("raiz");

if (nodoDatos !== null && raiz !== null) {
  const plan = JSON.parse(nodoDatos.textContent ?? "{}") as Plan;
  createRoot(raiz).render(<App plan={plan} />);
}
