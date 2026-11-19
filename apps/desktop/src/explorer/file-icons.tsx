import {
  fileExtensions,
  fileNames,
  folderNames,
  folderNamesExpanded,
} from "material-icon-theme/dist/material-icons.json";

/**
 * Íconos del explorador: los de Material Icon Theme (MIT), el tema de íconos más usado en VS Code.
 * Su manifiesto dice qué ícono lleva cada nombre de archivo, extensión y carpeta, igual que en
 * VS Code: `.gitignore` → git, `.ts` → TypeScript, `src/` → carpeta src.
 *
 * Cada SVG es un archivo aparte que Vite copia al build; aquí solo queda su URL.
 */
const ICONS = import.meta.glob<string>("/node_modules/material-icon-theme/icons/*.svg", {
  query: "?no-inline",
  import: "default",
  eager: true,
});

const byName = new Map(
  Object.entries(ICONS).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -4), url]),
);

const FILE_NAMES: Record<string, string> = fileNames;
const FILE_EXTENSIONS: Record<string, string> = fileExtensions;
const FOLDER_NAMES: Record<string, string> = folderNames;
const FOLDER_NAMES_OPEN: Record<string, string> = folderNamesExpanded;

/**
 * VS Code reconoce algunos archivos por su lenguaje y no por la extensión; el manifiesto los trae
 * por `languageIds`. Estos son los que no tienen entrada propia en `fileExtensions`.
 */
const BY_LANGUAGE: Record<string, string> = {
  ini: "settings",
  cfg: "settings",
  conf: "settings",
  bat: "console",
  cmd: "console",
  csv: "table",
  tsv: "table",
  diff: "diff",
  patch: "diff",
};

/** Nombre del ícono de un archivo: por nombre exacto, luego por la extensión más larga. */
export function fileIconName(name: string): string {
  const lower = name.toLowerCase();
  const exact = FILE_NAMES[lower];
  if (exact) return exact;
  // `a.test.ts` prueba `test.ts` antes que `ts`; `.env` prueba `env`.
  const parts = lower.split(".");
  for (let start = 1; start < parts.length; start += 1) {
    const suffix = parts.slice(start).join(".");
    const icon = FILE_EXTENSIONS[suffix] ?? BY_LANGUAGE[suffix];
    if (icon) return icon;
  }
  return "file";
}

export function folderIconName(name: string, open: boolean): string {
  const lower = name.toLowerCase();
  return (
    (open ? FOLDER_NAMES_OPEN[lower] : FOLDER_NAMES[lower]) ?? (open ? "folder-open" : "folder")
  );
}

function Icon({ name, fallback }: { name: string; fallback: string }) {
  const url = byName.get(name) ?? byName.get(fallback);
  if (!url) return <span aria-hidden className="size-4 flex-none" />;
  return (
    <img
      src={url}
      alt=""
      aria-hidden
      draggable={false}
      width={16}
      height={16}
      className="size-4 flex-none"
    />
  );
}

export function FileIcon({ name }: { name: string }) {
  return <Icon name={fileIconName(name)} fallback="file" />;
}

export function FolderIcon({ name, open }: { name: string; open: boolean }) {
  return <Icon name={folderIconName(name, open)} fallback={open ? "folder-open" : "folder"} />;
}
