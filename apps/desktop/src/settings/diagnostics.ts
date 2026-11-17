import type { AppInfo, DaemonInfo } from "@/lib/ipc";
import type { AppSettings } from "./persistence";

/**
 * Texto para pegar al reportar un problema. Nunca lleva valores de variables de entorno
 * (pueden ser claves de API): de los perfiles, solo el nombre y el comando.
 */
export function diagnostics(app: AppInfo | null, daemon: DaemonInfo | null, s: AppSettings) {
  const lines = [
    app
      ? `Lenz ${app.version}${app.dev ? " (dev)" : ""} · ${app.os} ${app.arch} · protocol ${app.protocolVersion}`
      : "Lenz (web)",
    daemon
      ? `daemon ${daemon.version} · protocol ${daemon.protocolVersion} · build ${daemon.buildId}`
      : "daemon: -",
    `ui ${navigator.userAgent}`,
    `language ${s.language} · theme ${s.theme}/${s.mode} · accent ${s.accent}`,
    `shell ${s.shell} · font ${s.terminalFontSize}px · scrollback ${s.scrollback}`,
    `live terminals ${s.liveTerminals} · min zoom ${s.liveMinZoom}% · minimap ${s.minimap} · usage ${s.showUsage}`,
    `profiles ${s.profiles.map((p) => `${p.name} (${p.command})`).join(", ") || "-"}`,
    `custom shortcuts ${Object.keys(s.shortcuts).join(", ") || "-"}`,
  ];
  return lines.join("\n");
}
