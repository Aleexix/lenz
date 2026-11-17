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
    expect(parseProfile({ id: "x" })).toBeNull();
    expect(parseProfile({ id: "x", command: "aider", provider: "otro" })).toMatchObject({
      name: "aider",
      provider: "custom",
      env: [],
      workdir: "home",
    });
  });
});
