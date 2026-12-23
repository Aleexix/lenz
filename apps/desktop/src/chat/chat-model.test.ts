import { describe, expect, it } from "vitest";
import type { ChatEntry } from "@/lib/ipc";
import {
  type AssistantPart,
  buildItems,
  commandOutput,
  groupParts,
  modelLabel,
  shortTokens,
  singleQuestion,
  toolActivity,
  toolNames,
  toolSummary,
  userText,
} from "./chat-model";

const user = (uuid: string, text: string): ChatEntry => ({
  uuid,
  messageId: null,
  role: "user",
  time: null,
  blocks: [{ type: "text", text }],
});

describe("buildItems", () => {
  it("une las líneas seguidas del agente y pega cada resultado a su herramienta", () => {
    const entries: ChatEntry[] = [
      user("u1", "revisa el login"),
      {
        uuid: "a1",
        messageId: "m1",
        role: "assistant",
        time: null,
        blocks: [{ type: "text", text: "Miro el código." }],
      },
      {
        uuid: "a2",
        messageId: "m1",
        role: "assistant",
        time: null,
        blocks: [{ type: "toolUse", id: "t1", name: "Bash", input: '{"command":"ls"}' }],
      },
      {
        uuid: "r1",
        messageId: null,
        role: "user",
        time: null,
        blocks: [{ type: "toolResult", toolUseId: "t1", text: "a.ts", isError: false }],
      },
      {
        uuid: "a3",
        messageId: "m2",
        role: "assistant",
        time: null,
        blocks: [{ type: "text", text: "Listo." }],
      },
    ];
    const items = buildItems(entries);
    expect(items.map((i) => i.kind)).toEqual(["user", "assistant"]);
    const answer = items[1];
    if (answer?.kind !== "assistant") throw new Error("se esperaba la respuesta");
    expect(answer.parts.map((p) => p.kind)).toEqual(["text", "tool", "text"]);
    const tool = answer.parts[1];
    expect(tool?.kind === "tool" && tool.call.result?.text).toBe("a.ts");
  });

  it("un mensaje nuevo del usuario corta la respuesta", () => {
    const answer = (uuid: string): ChatEntry => ({
      uuid,
      messageId: uuid,
      role: "assistant",
      time: null,
      blocks: [{ type: "text", text: uuid }],
    });
    const items = buildItems([answer("a1"), user("u1", "otra cosa"), answer("a2")]);
    expect(items.map((i) => i.kind)).toEqual(["assistant", "user", "assistant"]);
  });
});

describe("userText", () => {
  it("muestra el comando y esconde la salida de los comandos locales", () => {
    expect(userText("<command-name>/model</command-name>\n<command-args>opus</command-args>")).toBe(
      "/model opus",
    );
    expect(userText("<local-command-stdout>Set model</local-command-stdout>")).toBeNull();
    expect(userText("  hola  ")).toBe("hola");
    expect(userText("   ")).toBeNull();
  });
});

describe("toolSummary", () => {
  it("saca lo principal de la entrada", () => {
    expect(toolSummary("Bash", '{"command":"git status","description":"x"}')).toBe("git status");
    expect(toolSummary("Read", '{"file_path":"C:\\\\PROJECTS\\\\lenz\\\\src\\\\a.ts"}')).toBe(
      "…/src/a.ts",
    );
    expect(toolSummary("Otra", '{"n":1}')).toBe("");
    expect(toolSummary("Otra", "no es json")).toBe("no es json");
  });
});

describe("groupParts", () => {
  it("junta las herramientas seguidas y deja el texto entre ellas", () => {
    const tool = (id: string, name: string): AssistantPart => ({
      kind: "tool",
      call: { id, name, input: "{}", result: null },
    });
    const blocks = groupParts([
      { kind: "text", text: "Miro." },
      tool("1", "Read"),
      tool("2", "Bash"),
      tool("3", "Read"),
      { kind: "text", text: "Listo." },
      tool("4", "Edit"),
    ]);
    expect(blocks.map((b) => (b.kind === "tools" ? b.calls.length : b.kind))).toEqual([
      "text",
      3,
      "text",
      1,
    ]);
    const first = blocks[1];
    expect(first?.kind === "tools" && toolNames(first.calls)).toEqual(["Read", "Bash"]);
  });
});

describe("commandOutput", () => {
  it("muestra la salida de un comando sin colores", () => {
    expect(
      commandOutput("<local-command-stdout>\x1b[1mTotal\x1b[22m: $0.10</local-command-stdout>"),
    ).toEqual({
      text: "Total: $0.10",
      error: false,
    });
    expect(commandOutput("<local-command-stdout></local-command-stdout>")).toBeNull();
    expect(commandOutput("hola")).toBeNull();
  });
});

describe("encabezado", () => {
  it("nombra los modelos y los tokens en corto", () => {
    expect(modelLabel("claude-opus-5-5")).toBe("Opus 5.5");
    expect(modelLabel("claude-sonnet-4-20250514")).toBe("Sonnet 4");
    expect(modelLabel("gpt-x")).toBe("gpt-x");
    expect(shortTokens(850)).toBe("850");
    expect(shortTokens(45_300)).toBe("45k");
    expect(shortTokens(1_000_000)).toBe("1M");
  });
});

describe("singleQuestion", () => {
  it("solo con una pregunta de opción única", () => {
    const one = JSON.stringify({
      questions: [{ question: "¿Cuál?", options: [{ label: "A" }, { label: "B" }] }],
    });
    expect(singleQuestion(one)).toEqual({ question: "¿Cuál?", options: ["A", "B"] });
    expect(singleQuestion("{}")).toBeNull();
    expect(singleQuestion("no json")).toBeNull();
  });
});

describe("toolActivity", () => {
  it("dice qué hace cada herramienta", () => {
    expect(toolActivity("Bash", '{"command":"npm test"}')).toEqual({
      kind: "run",
      detail: "npm test",
    });
    expect(toolActivity("Skill", '{"skill":"pdf"}')).toEqual({ kind: "skill", detail: "pdf" });
    expect(toolActivity("mcp__github__list_prs", "{}").kind).toBe("tool");
  });
});
