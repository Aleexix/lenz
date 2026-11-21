import { describe, expect, it } from "vitest";
import type { AgentState, SessionInfo } from "@/lib/ipc";
import { agentBadges } from "./project-sessions";
import { newProject } from "./projects";

const session = (id: string, cwd: string, agentState: AgentState | null): SessionInfo => ({
  id,
  title: id,
  cwd,
  cols: 80,
  rows: 24,
  exited: false,
  exitCode: null,
  agentState,
});

describe("agentBadges", () => {
  const lenz = newProject("C:\\PROJECTS\\Lenz", [], "lenz");
  const api = newProject("C:\\PROJECTS\\api", [lenz], "api");
  const projects = [lenz, api];

  it("cuenta los que te necesitan y marca los que terminaron sin mirar", () => {
    const sessions = [
      session("a", "C:\\PROJECTS\\api", "needsInput"),
      session("b", "C:\\PROJECTS\\api\\src", "needsInput"),
      session("c", "C:\\PROJECTS\\api", "done"),
      session("d", "C:\\PROJECTS\\api", "working"),
    ];
    expect(agentBadges(sessions, projects, {}, "lenz", { c: true }).get("api")).toEqual({
      needsYou: 2,
      done: true,
    });
  });

  it("no marca el proyecto que se está viendo ni lo ya visto", () => {
    const sessions = [
      session("a", "C:\\PROJECTS\\Lenz", "needsInput"),
      session("b", "C:\\PROJECTS\\api", "done"),
      // Sin carpeta de proyecto: es del que se le asignó.
      session("c", "D:\\otra", "needsInput"),
    ];
    const badges = agentBadges(sessions, projects, { c: "api" }, "lenz", {});
    expect(badges.has("lenz")).toBe(false);
    expect(badges.get("api")).toEqual({ needsYou: 1, done: false });
  });
});
