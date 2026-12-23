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
      checkUpdates: false,
      lastVersion: "0.1.0",
      notifiedUpdate: "0.2.0",
      welcomed: true,
      boardLabAdded: true,
      dpaToken: "ABC123",
      dpaOnBoard: false,
      dpaRefresh: 15,
      boardColumns: [
        { id: "todo", name: "Ideas" },
        { id: "col-x", name: "Bloqueadas", icon: "blocked" },
      ],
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
      chatTitles: { "abc-1": "Arreglar el login" },
      chatPinned: ["abc-1"],
      chatArchived: ["def-2"],
      chatGroups: [{ id: "g1", name: "Login", collapsed: false }],
      chatGroupOf: { "abc-1": "g1" },
      notesGraph: {
        vault: "/Users/ana/Notas",
        zones: true,
        count: 6,
        names: ["Ideas", "Proyectos", "", "Laboratorio", "Lecturas", "", "", "", ""],
        colors: [0, null, 3, 7, null, 1, null, null, null],
        pins: { "Inicio.md": [120, -40.5] },
        view: { x: 10, y: -20, zoom: 1.5 },
        tab: true,
      },
    };
    expect(parseSettings(serializeSettings(settings))).toEqual(settings);
  });

  it("descarta las posiciones del grafo que no sirven", () => {
    const s = parseSettings(
      JSON.stringify({
        notesGraph: {
          zones: 1,
          names: ["  Ideas  ", 3],
          colors: [2, 9, -1, 1.5],
          pins: { "a.md": [1, "x"], "b.md": [2, 3] },
        },
      }),
    );
    expect(s.notesGraph).toEqual({
      vault: null,
      zones: false,
      count: 4,
      names: ["Ideas", "", "", "", "", "", "", "", ""],
      colors: [2, null, null, null, null, null, null, null, null],
      pins: { "b.md": [2, 3] },
      view: null,
      tab: false,
    });
  });

  it("usa los valores por defecto si el documento no sirve", () => {
    expect(parseSettings("no es json")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("null")).toEqual(DEFAULT_SETTINGS);
    expect(
      parseSettings(
        '{"language":"fr","startView":"settings","notify":"si","mode":"x","accent":"rojo","customThemes":[{"name":"x"}]}',
      ),
    ).toEqual({ ...DEFAULT_SETTINGS, welcomed: true });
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
      welcomed: true,
    });
  });

  it("la bienvenida sale solo en una instalación nueva", () => {
    expect(DEFAULT_SETTINGS.welcomed).toBe(false);
    expect(parseSettings('{"v":1}').welcomed).toBe(true);
    expect(parseSettings('{"welcomed":false}').welcomed).toBe(false);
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

  describe("columna Lab", () => {
    it("se agrega una vez, primera, a los tableros guardados antes", () => {
      const old = JSON.stringify({ v: 1, boardColumns: [{ id: "todo", name: "" }] });
      const parsed = parseSettings(old);
      expect(parsed.boardColumns.map((c) => c.id)).toEqual(["lab", "todo"]);
      expect(parsed.boardColumns[0]?.icon).toBe("lab");
      expect(parsed.boardLabAdded).toBe(true);
    });

    it("si el usuario la quitó, no vuelve", () => {
      const doc = JSON.stringify({
        v: 1,
        boardLabAdded: true,
        boardColumns: [{ id: "todo", name: "" }],
      });
      expect(parseSettings(doc).boardColumns.map((c) => c.id)).toEqual(["todo"]);
    });
  });
});
