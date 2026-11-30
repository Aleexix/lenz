/**
 * El log de arranque de la bienvenida: las líneas (con los agentes que de verdad hay en el
 * equipo), cuándo aparece cada carácter y qué se ve en cada momento. Sin React, para probarlo.
 */

export type Tone = "plain" | "accent" | "ok" | "muted";

export type Segment = { text: string; tone: Tone };

export type AgentFound = { command: string; installed: boolean };

export type BootTexts = {
  daemon: string;
  agents: string;
  ready: string;
  missing: string;
  canvas: string;
  hello: string;
};

/** Líneas del log. Los agentes van alineados en columna. */
export function bootLines(agents: readonly AgentFound[], m: BootTexts): Segment[][] {
  const width = Math.max(0, ...agents.map((a) => a.command.length)) + 3;
  const step = (text: string, ok = false): Segment[] => [
    { text: "▸ ", tone: "accent" },
    { text: ok ? `${text} … ` : text, tone: "plain" },
    ...(ok ? [{ text: "ok", tone: "ok" as const }] : []),
  ];
  return [
    [
      { text: "$ ", tone: "accent" },
      { text: "lenz", tone: "plain" },
    ],
    step(m.daemon, true),
    step(m.agents),
    ...agents.map((a): Segment[] => [
      { text: `   ${a.command.padEnd(width)}`, tone: "plain" },
      a.installed
        ? { text: `✓ ${m.ready}`, tone: "ok" }
        : { text: `· ${m.missing}`, tone: "muted" },
    ]),
    step(m.canvas, true),
    [],
    [{ text: m.hello, tone: "plain" }],
  ];
}

export type TimedChar = { ch: string; tone: Tone; at: number };

export const BOOT_TIMING = { startMs: 250, charMs: 11, lineMs: 150 } as const;

/** Cada carácter con el momento (ms desde el inicio) en que se escribe. `end`: el último. */
export function scheduleLines(
  lines: readonly Segment[][],
  timing: { startMs: number; charMs: number; lineMs: number } = BOOT_TIMING,
): { chars: TimedChar[]; end: number } {
  const chars: TimedChar[] = [];
  let at = timing.startMs;
  for (const line of lines) {
    for (const { text, tone } of line) {
      for (const ch of text) {
        chars.push({ ch, tone, at });
        at += timing.charMs;
      }
    }
    chars.push({ ch: "\n", tone: "plain", at });
    at += timing.lineMs;
  }
  return { chars, end: at };
}

/** Lo escrito hasta `elapsed`, agrupado en tramos del mismo color. */
export function visibleSegments(chars: readonly TimedChar[], elapsed: number): Segment[] {
  const out: Segment[] = [];
  for (const { ch, tone, at } of chars) {
    if (at > elapsed) break;
    const last = out[out.length - 1];
    if (last && last.tone === tone) last.text += ch;
    else out.push({ text: ch, tone });
  }
  return out;
}

const GLYPHS = "░▒▓█▀▄";

/**
 * Umbral de cada celda del dibujo: se "descifra" de arriba abajo, con algo de azar.
 * Va de 0 a 1; `decodeArt` la muestra cuando el avance la pasa.
 */
export function decodeThresholds(art: readonly string[], random: () => number = Math.random) {
  return art.map((row, y) =>
    Array.from(row, () => (y / Math.max(1, art.length)) * 0.55 + random() * 0.45),
  );
}

/** El dibujo a medio descifrar: celdas vacías, glifos al azar o el carácter final. */
export function decodeArt(
  art: readonly string[],
  thresholds: readonly number[][],
  progress: number,
  random: () => number = Math.random,
): string {
  return art
    .map((row, y) =>
      Array.from(row, (ch, x) => {
        if (ch === " ") return " ";
        const at = thresholds[y]?.[x] ?? 0;
        if (progress >= at + 0.18) return ch;
        if (progress >= at) return GLYPHS[Math.floor(random() * GLYPHS.length)];
        return " ";
      }).join(""),
    )
    .join("\n");
}
