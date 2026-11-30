import { describe, expect, it } from "vitest";
import { BUILTIN_PROFILES, launchSpec, parseProfile, splitArgs } from "./profiles";

describe("perfiles de agentes", () => {
  it("parte los argumentos respetando las comillas", () => {
    expect(splitArgs("")).toEqual([]);
    expect(splitArgs("  --model  opus ")).toEqual(["--model", "opus"]);
    expect(splitArgs(`--append "dos palabras" 'otra cosa' ""`)).toEqual([
      "--append",
      "dos palabras",
      "otra cosa",
      "",
    ]);
  });

  it("arma lo que necesita el daemon para lanzar el perfil", () => {
    const spec = launchSpec({
      ...(BUILTIN_PROFILES[0] as (typeof BUILTIN_PROFILES)[number]),
      name: "z.ai",
      args: "--verbose",
      env: [
        { key: "ANTHROPIC_BASE_URL", value: "https://example.test" },
        { key: "mal nombre", value: "x" },
      ],
      workdir: "fixed",
      cwd: " C:\\proyectos ",
    });
    expect(spec).toEqual({
      command: ["claude", "--verbose"],
      env: [["ANTHROPIC_BASE_URL", "https://example.test"]],
      cwd: "C:\\proyectos",
      title: "z.ai",
    });
  });

  it("descarta perfiles guardados que no sirven y completa lo que falta", () => {
    expect(parseProfile(null)).toBeNull();
    expect(parseProfile({ command: "aider" })).toBeNull();
    // Sin comando se conserva: se estaba editando y no debe perderse al reiniciar.
    expect(parseProfile({ id: "x", name: "Mío", env: [{ key: "K", value: "v" }] })).toMatchObject({
      name: "Mío",
      command: "",
      env: [{ key: "K", value: "v" }],
    });
    expect(parseProfile({ id: "x", command: "aider", provider: "otro" })).toMatchObject({
      name: "aider",
      provider: "custom",
      env: [],
      workdir: "home",
    });
  });

  it("el perfil de fábrica de Gemini CLI pasa a ser el de Antigravity", () => {
    const old = {
      id: "gemini",
      name: "Gemini CLI",
      provider: "gemini",
      command: "gemini",
      args: "",
      env: [],
      workdir: "home",
      cwd: "",
    };
    expect(parseProfile(old)).toEqual(BUILTIN_PROFILES.find((p) => p.id === "antigravity"));
    // Si el usuario lo cambió, se respeta (como perfil propio).
    expect(parseProfile({ ...old, args: "--yolo" })).toMatchObject({
      id: "gemini",
      provider: "custom",
      args: "--yolo",
    });
  });
});
