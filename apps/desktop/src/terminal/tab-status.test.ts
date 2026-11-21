import { describe, expect, it } from "vitest";
import { tabStatus } from "./tab-status";

describe("tabStatus", () => {
  it("usa el estado del agente mientras el proceso vive", () => {
    expect(tabStatus({ exited: false, exitCode: null, agentState: "working" })).toBe("working");
    expect(tabStatus({ exited: false, exitCode: null, agentState: "needsInput" })).toBe(
      "needsInput",
    );
    expect(tabStatus({ exited: false, exitCode: null, agentState: null })).toBeNull();
    expect(tabStatus({ exited: false, exitCode: null })).toBeNull();
  });

  it("al terminar el proceso: verde si salió bien, rojo si falló", () => {
    expect(tabStatus({ exited: true, exitCode: 0, agentState: "working" })).toBe("done");
    expect(tabStatus({ exited: true, exitCode: 1 })).toBe("failed");
    expect(tabStatus({ exited: true, exitCode: null })).toBe("failed");
  });

  it("una pestaña de antes de reiniciar el daemon no muestra nada (está en pausa)", () => {
    expect(tabStatus({ exited: true, exitCode: null, dormant: true })).toBeNull();
  });
});
