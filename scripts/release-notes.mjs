// Imprime las novedades de una versión según CHANGELOG.md (la sección `## X.Y.Z`, sin el
// título). Sale con error si no la tiene: así el release no se publica sin novedades.
// Uso: node scripts/release-notes.mjs 0.1.8   (también acepta v0.1.8)

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const version = (process.argv[2] ?? "").replace(/^v/, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Uso: node scripts/release-notes.mjs X.Y.Z");
  process.exit(2);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const markdown = readFileSync(join(root, "CHANGELOG.md"), "utf8");

const sections = markdown.split(/^##\s+(?!#)/m).slice(1);
const section = sections.find((s) => (/^v?(\d+\.\d+\.\d+)/.exec(s.trim()) ?? [])[1] === version);
const body = section?.split(/\r?\n/).slice(1).join("\n").trim();

if (!body || !/^\s*[-*]\s+\S/m.test(body)) {
  console.error(
    `CHANGELOG.md no tiene novedades para la ${version} (falta "## ${version}" con viñetas).`,
  );
  process.exit(1);
}
console.log(body);
