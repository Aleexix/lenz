import { describe, expect, it } from "vitest";
import { filterCommands, frontmatter, type SlashCommand, slashQuery } from "./slash-commands";

const cmd = (name: string): SlashCommand => ({ name, description: "", source: "claude" });

describe("slashQuery", () => {
  it("solo con un comando a medio escribir", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/Com")).toBe("com");
    expect(slashQuery("/model opus")).toBeNull();
    expect(slashQuery("hola /x")).toBeNull();
  });
});

describe("filterCommands", () => {
  it("primero los que empiezan así", () => {
    const list = [cmd("security-review"), cmd("review"), cmd("clear")];
    expect(filterCommands(list, "rev").map((c) => c.name)).toEqual(["review", "security-review"]);
    expect(filterCommands(list, "").length).toBe(3);
  });
});

describe("frontmatter", () => {
  it("lee nombre y descripción", () => {
    const text = '---\nname: pr\ndescription: "Abre un PR"\n---\n# Hola';
    expect(frontmatter(text)).toEqual({ name: "pr", description: "Abre un PR" });
    expect(frontmatter("# sin frontmatter")).toEqual({});
  });
});
