import { describe, expect, it } from "vitest";
import { sessionProvider } from "./session-provider";

const session = { id: "s1", title: "powershell", agent: null };
const profiles = [{ name: "Claude Code", provider: "claude" as const }];

describe("agente de una sesión", () => {
  it("primero el elegido al abrirla", () => {
    expect(sessionProvider({ ...session, agent: "claude" }, { s1: "codex" }, profiles)).toBe(
      "codex",
    );
  });

  it("después el que informan los hooks (escrito a mano en la shell)", () => {
    expect(sessionProvider({ ...session, agent: "claude" }, {}, [])).toBe("claude");
  });

  it("después el perfil con el mismo nombre que la sesión", () => {
    expect(sessionProvider({ ...session, title: " Claude Code " }, {}, profiles)).toBe("claude");
  });

  it("una shell no tiene agente", () => {
    expect(sessionProvider(session, {}, profiles)).toBeNull();
  });
});
