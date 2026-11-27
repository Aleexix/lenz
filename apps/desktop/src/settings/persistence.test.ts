import { describe, expect, it } from "vitest";
import {
  type AppSettings,
  DEFAULT_SETTINGS,
  parseSettings,
  resolveStartView,
  serializeSettings,
} from "./persistence";

describe("ajustes", () => {
  it("guarda y vuelve a leer todos los ajustes", () => {
    const settings: AppSettings = {
      v: 1,
      language: "en",
      startView: "last",
      lastView: "canvas",
      notify: false,
      sound: true,
      theme: "custom-a",
      mode: "system",
      accent: "#123456",
      customThemes: [
        {
          id: "custom-a",
          name: "Mío",
          accent: "violet",
          dark: {
            rail: "#000000",
            bg: "#111111",
            surface: "#222222",
            raised: "#333333",
            text: "#ffffff",
          },
          light: undefined,
          custom: true,
        },
      ],
      profiles: [
        {
          id: "profile-z",
          name: "z.ai",
          provider: "claude",
          command: "claude",
          args: "--verbose",
          env: [{ key: "ANTHROPIC_BASE_URL", value: "https://example.test" }],
          workdir: "fixed",
          cwd: "C:code",
        },
      ],
      defaultProfile: "profile-z",
      shell: "gitbash",
      terminalFontSize: 16,
      cursorStyle: "underline",
      scrollback: 12000,
      copyOnSelect: true,
      mascot: false,
      mascotCorner: "left",
      explorerRoot: "/Users/ana/code/lenz",
      projects: [
        {
          id: "p-1",
          path: "/Users/ana/code/lenz",
          name: "lenz",
          color: "#4fd1a1",
          icon: { kind: "symbol", name: "rocket" },
        },
        {
          id: "p-2",
          path: "/Users/ana/code/api",
          name: "API",
          color: "#f5b94a",
          icon: { kind: "symbol", name: "server" },
        },
      ],
      activeProject: "p-2",
      legacyCanvasMoved: true,
      editorFontSize: 15,
      editorWrap: false,
      markdownView: "preview",
      liveTerminals: 4,
      liveMinZoom: 75,
      canvasSnap: false,
      minimap: false,
      showUsage: false,
      canvasDim: 30,
      canvasBlur: 4,
      canvasDots: true,
      shortcuts: { group: { mod: true, shift: false, alt: false, key: "g" } },
      notesVault: "/Users/ana/Notas",
      notesTabs: ["Inicio.md", "Proyectos/Lenz.md"],
      notesActive: "Proyectos/Lenz.md",
      notesSort: "modified",
      notesSidebarWidth: 320,
      notesSidebar: false,
      notesPinned: ["Inicio.md"],
    };
    expect(parseSettings(serializeSettings(settings))).toEqual(settings);
  });

  it("usa los valores por defecto si el documento no sirve", () => {
    expect(parseSettings("no es json")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("null")).toEqual(DEFAULT_SETTINGS);
    expect(
      parseSettings(
        '{"language":"fr","startView":"settings","notify":"si","mode":"x","accent":"rojo","customThemes":[{"name":"x"}]}',
      ),
    ).toEqual(DEFAULT_SETTINGS);
  });

  it("ajusta los números de la terminal a sus límites", () => {
    const s = parseSettings('{"terminalFontSize":99,"scrollback":5,"shell":"fish"}');
    expect(s.terminalFontSize).toBe(20);
    expect(s.scrollback).toBe(1000);
    expect(s.shell).toBe("system");
  });

  it("ajusta atenuar y desenfocar el fondo a sus límites", () => {
    const s = parseSettings('{"canvasDim":95,"canvasBlur":5}');
    expect(s.canvasDim).toBe(80);
    expect(s.canvasBlur).toBe(6);
  });

  it("lee documentos viejos que solo tenían el idioma", () => {
    expect(parseSettings('{"v":1,"language":"en"}')).toEqual({
      ...DEFAULT_SETTINGS,
      language: "en",
    });
  });

  it("limpia las pestañas de notas guardadas", () => {
    const s = parseSettings('{"notesTabs":["a.md","a.md",3,""],"notesActive":"b.md"}');
    expect(s.notesTabs).toEqual(["a.md"]);
    expect(s.notesActive).toBe("a.md");
    expect(parseSettings('{"lastView":"notes"}').lastView).toBe("notes");
  });

  it("entra en la vista elegida o en la última usada", () => {
    expect(resolveStartView({ ...DEFAULT_SETTINGS, startView: "canvas" })).toBe("canvas");
    expect(resolveStartView({ ...DEFAULT_SETTINGS, startView: "last", lastView: "canvas" })).toBe(
      "canvas",
    );
  });
});
