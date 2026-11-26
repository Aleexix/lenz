import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaves } from "@/terminal/pane-layout";
import { emptyGroups, splitWithTab, syncSessions } from "@/terminal/tab-groups";
import { serializeWorkspace } from "@/terminal/workspace-persistence";

const saved = new Map<string, string>();
const loadWorkspace = vi.fn(async (key: string) => saved.get(key) ?? null);
const saveWorkspace = vi.fn(async (key: string, document: string) => {
  saved.set(key, document);
});

vi.mock("@/lib/ipc", () => ({
  hasBackend: () => true,
  loadWorkspace: (key: string) => loadWorkspace(key),
  saveWorkspace: (key: string, document: string) => saveWorkspace(key, document),
}));

const { useWorkspaceStore } = await import("./workspace-store");
const state = () => useWorkspaceStore.getState();
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("vista Terminal guardada en el daemon", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    saved.clear();
    loadWorkspace.mockClear();
    saveWorkspace.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("al abrir un proyecto vuelve como estaba, con las pestañas nuevas al final", async () => {
    let before = syncSessions(emptyGroups(), ["a", "b", "c"]);
    before = splitWithTab(before, "c", "g0", "right");
    saved.set("p1", serializeWorkspace(before));

    // Mientras carga, la vista ya tiene las sesiones vivas (en otro orden, y una nueva).
    state().switchProject("p1");
    state().syncTabs(["c", "b", "a", "d"]);
    vi.useRealTimers();
    await settle();

    expect(loadWorkspace).toHaveBeenCalledWith("p1");
    expect(leaves(state().layout)).toEqual(["g0", "g1"]);
    expect(state().groups.g0?.tabs).toEqual(["a", "b"]);
    expect(state().groups.g1?.tabs).toEqual(["c", "d"]);
    expect(state().restoredAt).toBeGreaterThan(0);

    // Las guardadas que ya no viven se van al ajustar a las sesiones vivas.
    state().syncTabs(["a", "c", "d"]);
    expect(state().groups.g0?.tabs).toEqual(["a"]);
  });

  it("guarda un momento después del último cambio, y solo lo que ya se leyó", async () => {
    state().switchProject("p2");
    // Lo pendiente del proyecto que se deja (el de la prueba anterior) sale al cambiar.
    expect(saveWorkspace).toHaveBeenCalledWith("p1", expect.any(String));
    saveWorkspace.mockClear();
    // Antes de leer lo guardado no se guarda nada.
    state().syncTabs(["x"]);
    vi.advanceTimersByTime(1000);
    expect(saveWorkspace).not.toHaveBeenCalled();

    vi.useRealTimers();
    await settle();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    state().syncTabs(["x", "y"]);
    state().selectTab("x");
    expect(saveWorkspace).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(saveWorkspace).toHaveBeenCalledTimes(1);
    expect(JSON.parse(saved.get("p2") ?? "{}").groups.g0).toEqual({
      tabs: ["x", "y"],
      active: "x",
    });
  });
});
