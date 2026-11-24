import { describe, expect, it } from "vitest";
import { allAdded, parseUnifiedDiff } from "./unified-diff";

const DIFF = `diff --git a/src/users.ts b/src/users.ts
index 1a2b3c4..5d6e7f8 100644
--- a/src/users.ts
+++ b/src/users.ts
@@ -1,4 +1,4 @@ import
 import { router } from "./api";
-router.get("/users", async (req) => {
+router.get("/users", requireToken(async (req) => {
   return listUsers(req.session.org);
 });
\\ No newline at end of file
`;

describe("diff unificado", () => {
  it("numera las líneas de antes y de después y se salta la cabecera", () => {
    expect(parseUnifiedDiff(DIFF)).toEqual([
      { kind: "hunk", old: null, new: null, text: "import" },
      { kind: "ctx", old: 1, new: 1, text: 'import { router } from "./api";' },
      { kind: "del", old: 2, new: null, text: 'router.get("/users", async (req) => {' },
      {
        kind: "add",
        old: null,
        new: 2,
        text: 'router.get("/users", requireToken(async (req) => {',
      },
      { kind: "ctx", old: 3, new: 3, text: "  return listUsers(req.session.org);" },
      { kind: "ctx", old: 4, new: 4, text: "});" },
    ]);
  });

  it("varios bloques retoman la numeración de su encabezado", () => {
    const lines = parseUnifiedDiff("@@ -10 +10 @@\n-a\n+b\n@@ -40,2 +40,3 @@\n x\n+y\n z\n");
    expect(lines.filter((l) => l.kind === "hunk")).toHaveLength(2);
    expect(lines.at(-1)).toEqual({ kind: "ctx", old: 41, new: 42, text: "z" });
  });

  it("sin cambios no hay líneas", () => {
    expect(parseUnifiedDiff("")).toEqual([]);
  });

  it("un archivo nuevo aparece entero como agregado", () => {
    expect(allAdded("a\r\nb\n")).toEqual([
      { kind: "add", old: null, new: 1, text: "a" },
      { kind: "add", old: null, new: 2, text: "b" },
    ]);
  });
});
