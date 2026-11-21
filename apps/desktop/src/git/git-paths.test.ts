import { describe, expect, it } from "vitest";
import { absoluteGitPath, splitGitPath } from "./git-paths";

describe("splitGitPath", () => {
  it("separa el nombre de su carpeta", () => {
    expect(splitGitPath("src/git/GitPanel.tsx")).toEqual({ name: "GitPanel.tsx", dir: "src/git" });
    expect(splitGitPath("README.md")).toEqual({ name: "README.md", dir: "" });
    expect(splitGitPath("docs/nueva/")).toEqual({ name: "nueva", dir: "docs" });
  });
});

describe("absoluteGitPath", () => {
  it("usa el separador de la carpeta base", () => {
    expect(absoluteGitPath("C:\\PROJECTS\\Lenz", "src/a.ts")).toBe("C:\\PROJECTS\\Lenz\\src\\a.ts");
    expect(absoluteGitPath("/Users/yo/lenz/", "src/a.ts")).toBe("/Users/yo/lenz/src/a.ts");
  });
});
