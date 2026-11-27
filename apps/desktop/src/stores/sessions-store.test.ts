import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "@/lib/ipc";

const ipc = vi.hoisted(() => ({
  createSession: vi.fn(),
  closeSession: vi.fn(),
  renameSession: vi.fn(),
}));
vi.mock("@/lib/ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ipc")>()),
  ...ipc,
}));

const { useSessionsStore } = await import("./sessions-store");
const { useWorkspaceStore } = await import("./workspace-store");

const info = (id: string, extra: Partial<SessionInfo> = {}): SessionInfo => ({
  id,
  title: id,
  cwd: "C:/proyecto",
  cols: 100,
  rows: 30,
  exited: false,
  exitCode: null,
  ...extra,
});

const old = info("viejo", {
  exited: true,
  dormant: true,
  conversation: "conv-1",
  title: "Mi agente",
  renamed: true,
});

beforeEach(() => {
  vi.clearAllMocks();
  ipc.closeSession.mockResolvedValue(undefined);
  ipc.renameSession.mockImplementation(async (id: string, title: string) => info(id, { title }));
  useSessionsStore.setState({ sessions: [old], replacedBy: {}, error: null });
  useWorkspaceStore.setState({ assigned: { viejo: "p-1" } });
});

describe("reanudar", () => {
  it("lanza claude --resume en la carpeta y reemplaza la sesión de una vez", async () => {
    ipc.createSession.mockResolvedValue(info("nuevo"));
    const states: string[][] = [];
    const stop = useSessionsStore.subscribe((s) => states.push(s.sessions.map((x) => x.id)));
    const session = await useSessionsStore.getState().resume(old);
    stop();

    expect(ipc.createSession).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), {
      command: ["claude", "--resume", "conv-1"],
      cwd: "C:/proyecto",
    });
    // Nunca conviven la vieja y la nueva: el lienzo vería un nodo de más.
    expect(states[0]).toEqual(["nuevo"]);
    expect(useSessionsStore.getState().replacedBy).toEqual({ viejo: "nuevo" });
    expect(ipc.closeSession).toHaveBeenCalledWith("viejo");
    expect(ipc.renameSession).toHaveBeenCalledWith("nuevo", "Mi agente");
    expect(session?.title).toBe("Mi agente");
    expect(useWorkspaceStore.getState().assigned.nuevo).toBe("p-1");
  });

  it("si no arranca, deja la dormida como estaba", async () => {
    ipc.createSession.mockRejectedValue(new Error("sin daemon"));
    expect(await useSessionsStore.getState().resume(old)).toBeNull();
    expect(useSessionsStore.getState().sessions.map((x) => x.id)).toEqual(["viejo"]);
    expect(ipc.closeSession).not.toHaveBeenCalled();
  });

  it("sin conversación reabre el mismo programa en la misma carpeta (ADR 0008)", async () => {
    ipc.createSession.mockResolvedValue(info("nueva"));
    const old = info("shell", { exited: true, dormant: true, command: ["pwsh", "-NoLogo"] });
    const session = await useSessionsStore.getState().resume(old);
    expect(session?.id).toBe("nueva");
    expect(ipc.createSession).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), {
      command: ["pwsh", "-NoLogo"],
      cwd: old.cwd,
    });
  });
});
