import type { LaunchSpec } from "@/lib/ipc";
import { isMac } from "@/lib/platform";
import { useCommandsStore } from "@/stores/commands-store";

/**
 * Shells que se pueden elegir en Ajustes > Terminal. `system` deja que el daemon elija
 * (pwsh o PowerShell en Windows, `$SHELL` en macOS).
 */
export type ShellId = "system" | "powershell" | "cmd" | "gitbash" | "zsh" | "bash";

export const SHELL_IDS: readonly ShellId[] = [
  "system",
  "powershell",
  "cmd",
  "gitbash",
  "zsh",
  "bash",
];

/** Las de cada plataforma, en el orden del menú. */
export const platformShells = (): ShellId[] =>
  isMac ? ["system", "zsh", "bash"] : ["system", "powershell", "cmd", "gitbash"];

/** Comandos que hay que buscar en el PATH para saber qué shells están instaladas. */
export const SHELL_PROBES = isMac ? ["zsh", "bash"] : ["pwsh", "powershell", "cmd", "git"];

/**
 * Git Bash vive junto a Git: `…\Git\cmd\git.exe` → `…\Git\bin\bash.exe`.
 * (No se usa el `bash` del PATH: en Windows suele ser el de WSL.)
 */
export function gitBashFrom(gitPath: string | null | undefined): string | null {
  if (!gitPath) return null;
  const match = /^(.*?)[\\/](?:cmd|bin|mingw64[\\/]bin)[\\/]git\.exe$/i.exec(gitPath);
  if (!match?.[1]) return null;
  const sep = gitPath.includes("\\") ? "\\" : "/";
  return [match[1], "bin", "bash.exe"].join(sep);
}

type Paths = Record<string, string | null>;

/** Cómo lanzar la shell elegida; `null` = la del daemon (no está instalada o es `system`). */
export function shellLaunch(shell: ShellId, paths: Paths): LaunchSpec | null {
  switch (shell) {
    case "powershell": {
      const exe = paths.pwsh ?? paths.powershell;
      return exe ? { command: [exe, "-NoLogo"], title: paths.pwsh ? "pwsh" : "powershell" } : null;
    }
    case "cmd":
      return paths.cmd ? { command: [paths.cmd], title: "cmd" } : null;
    case "gitbash": {
      const candidate = gitBashFrom(paths.git);
      const bash = candidate ? paths[candidate] : null;
      return bash ? { command: [bash, "--login", "-i"], title: "bash" } : null;
    }
    case "zsh":
      return paths.zsh ? { command: [paths.zsh, "-l"], title: "zsh" } : null;
    case "bash":
      return paths.bash ? { command: [paths.bash, "-l"], title: "bash" } : null;
    default:
      return null;
  }
}

/** Qué shells de la plataforma están instaladas (`system` siempre). */
export function availableShells(paths: Paths): ShellId[] {
  return platformShells().filter((id) => id === "system" || shellLaunch(id, paths) !== null);
}

/** Busca las shells en el daemon (y Git Bash junto a Git). */
export async function detectShells() {
  const { check } = useCommandsStore.getState();
  await check(SHELL_PROBES);
  const bash = gitBashFrom(useCommandsStore.getState().paths.git);
  if (bash) await check([bash]);
}
