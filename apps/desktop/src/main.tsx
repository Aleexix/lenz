import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@xyflow/react/dist/style.css";
import "@xterm/xterm/css/xterm.css";
import "./styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { applyCachedAppearance } from "./settings/apply-appearance";

applyCachedAppearance();

// Sin el menú del clic derecho del navegador (Atrás, Actualizar, Inspeccionar…) en toda la app.
// En captura, antes que nadie: aunque un componente corte la propagación, el menú no sale. Los
// menús propios de Lenz (árbol de notas, pestañas, proyectos) igual reciben el evento y se
// abren; los campos de texto conservan el suyo (cortar, copiar, pegar).
window.addEventListener(
  "contextmenu",
  (e) => {
    const target = e.target;
    const field =
      (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
      !target.classList.contains("xterm-helper-textarea");
    if (!field) e.preventDefault();
  },
  { capture: true },
);

const root = document.getElementById("root");
if (!root) throw new Error("No se encontró #root");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
