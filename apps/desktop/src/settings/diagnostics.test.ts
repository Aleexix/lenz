import { describe, expect, it } from "vitest";
import { diagnostics } from "./diagnostics";
import { DEFAULT_SETTINGS } from "./persistence";

describe("diagnóstico", () => {
  it("lleva versiones y perfiles pero nunca los valores de las variables", () => {
    const text = diagnostics(
      { version: "0.1.0", os: "windows", arch: "x86_64", dev: true, protocolVersion: 6 },
      { version: "0.1.0", protocolVersion: 6, buildId: "abc" },
      {
        ...DEFAULT_SETTINGS,
        profiles: [
          {
            id: "z",
            name: "z.ai",
            provider: "claude",
            command: "claude",
            args: "",
            env: [{ key: "ANTHROPIC_API_KEY", value: "sk-secreto-123" }],
            workdir: "home",
            cwd: "",
          },
        ],
      },
    );
    expect(text).toContain("Lenz 0.1.0 (dev) · windows x86_64 · protocol 6");
    expect(text).toContain("daemon 0.1.0 · protocol 6 · build abc");
    expect(text).toContain("z.ai (claude)");
    expect(text).not.toContain("sk-secreto-123");
    expect(text).not.toContain("ANTHROPIC_API_KEY");
  });
});
