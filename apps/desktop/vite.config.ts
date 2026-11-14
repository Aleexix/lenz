import { readFile } from "node:fs/promises";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * Los archivos de `src/vendor/` se copian sin modificar y apuntan a un `.map` que no
 * viene con ellos; Vite avisaría en cada carga. Se cargan sin esa referencia.
 */
function vendorWithoutSourcemaps(): Plugin {
  return {
    name: "lenz:vendor-without-sourcemaps",
    enforce: "pre",
    async load(id) {
      const file = id.split("?")[0].replaceAll("\\", "/");
      if (!file.includes("/src/vendor/") || !file.endsWith(".js")) return null;
      const code = await readFile(file, "utf8");
      // `g`: algunos archivos (p. ej. AsciiOcean.js) traen la referencia más de una vez.
      return code.replace(/^\/\/# sourceMappingURL=.*$/gm, "");
    },
  };
}

// Configuración recomendada por Tauri: puerto fijo y sin observar src-tauri.
export default defineConfig({
  plugins: [vendorWithoutSourcemaps(), react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Componentes copiados de Framer importan `framer`; ver src/vendor/ascii-ocean/README.md.
      framer: fileURLToPath(new URL("./src/vendor/framer-shim.ts", import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    // WebView2 (Windows) y WKWebView (macOS 12+).
    target: ["chrome105", "safari15"],
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});
