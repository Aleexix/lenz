import type { UsageBucket } from "@/lib/ipc";

/**
 * Precios de lista de la API de Anthropic, en USD por millón de tokens (consultados el
 * 2026-11-26). Sirven para estimar lo que costaría el uso a precio de API: con un plan
 * (Pro/Max) no es lo que se paga, pero dice cuánto valen los tokens y dónde se van.
 *
 * La caché escrita se cobra a 1,25× la entrada (TTL de 5 minutos, el de Claude Code).
 * Haiku 5.5 cuesta más con prompts de más de 100K tokens; aquí se usa el precio base.
 */
type Price = { input: number; output: number; cacheRead: number };

const PRICES: [prefix: string, price: Price][] = [
  ["claude-fable-5-2", { input: 8, output: 40, cacheRead: 0.2 }],
  ["claude-mythos-5-2", { input: 8, output: 40, cacheRead: 0.2 }],
  ["claude-fable-5-1", { input: 10, output: 50, cacheRead: 0.25 }],
  ["claude-mythos-5-1", { input: 10, output: 50, cacheRead: 0.25 }],
  ["claude-fable-5", { input: 10, output: 50, cacheRead: 1 }],
  ["claude-mythos-5", { input: 10, output: 50, cacheRead: 1 }],
  ["claude-opus-5-5", { input: 4, output: 20, cacheRead: 0.2 }],
  ["claude-opus-5", { input: 5, output: 25, cacheRead: 0.5 }],
  ["claude-opus-4-8", { input: 5, output: 25, cacheRead: 0.5 }],
  ["claude-opus-4-7", { input: 5, output: 25, cacheRead: 0.5 }],
  ["claude-opus-4-6", { input: 5, output: 25, cacheRead: 0.5 }],
  ["claude-opus-4-5", { input: 5, output: 25, cacheRead: 0.5 }],
  ["claude-opus-4", { input: 15, output: 75, cacheRead: 1.5 }],
  ["claude-sonnet-5-5", { input: 2, output: 10, cacheRead: 0.1 }],
  ["claude-sonnet-5", { input: 2, output: 10, cacheRead: 0.2 }],
  ["claude-sonnet-4", { input: 3, output: 15, cacheRead: 0.3 }],
  ["claude-3-7-sonnet", { input: 3, output: 15, cacheRead: 0.3 }],
  ["claude-haiku-5-5", { input: 0.1, output: 0.5, cacheRead: 0.01 }],
  ["claude-haiku-4-5", { input: 1, output: 5, cacheRead: 0.1 }],
  ["claude-3-5-haiku", { input: 0.8, output: 4, cacheRead: 0.08 }],
];

const CACHE_WRITE = 1.25;

/**
 * Precio de un modelo por su id (también con fecha: `claude-sonnet-4-5-20250929`). Gana el
 * prefijo más largo: `claude-opus-5-5` antes que `claude-opus-5`. `null`: sin precio conocido
 * (p. ej. los de Codex).
 */
export function priceOf(model: string): Price | null {
  const id = model.toLowerCase();
  let best: [string, Price] | null = null;
  for (const entry of PRICES) {
    const [prefix] = entry;
    const exact = id === prefix || id.startsWith(`${prefix}-`) || id.startsWith(`${prefix}[`);
    if (exact && (!best || prefix.length > best[0].length)) best = entry;
  }
  return best?.[1] ?? null;
}

/** Lo que cuesta cada parte de un uso, en USD. */
export type CostParts = { input: number; output: number; cacheWrite: number; cacheRead: number };

export const costTotal = (c: CostParts) => c.input + c.output + c.cacheWrite + c.cacheRead;

/** Costo de un grupo de tokens con el precio de su modelo; `null` si el modelo no tiene precio. */
export function bucketCost(
  b: Pick<UsageBucket, "model" | "input" | "output" | "cacheWrite" | "cacheRead">,
): CostParts | null {
  const price = priceOf(b.model);
  if (!price) return null;
  const m = 1_000_000;
  return {
    input: (b.input * price.input) / m,
    output: (b.output * price.output) / m,
    cacheWrite: (b.cacheWrite * price.input * CACHE_WRITE) / m,
    cacheRead: (b.cacheRead * price.cacheRead) / m,
  };
}

/** Lo que se ahorró por leer de caché en vez de mandar esos tokens como entrada nueva. */
export function cacheSavings(b: Pick<UsageBucket, "model" | "cacheRead">): number {
  const price = priceOf(b.model);
  return price ? (b.cacheRead * (price.input - price.cacheRead)) / 1_000_000 : 0;
}

/** "$0.42", "$12.30", "$1.2 k". Por debajo de un centavo, "<$0.01". */
export function formatUsd(value: number): string {
  if (value <= 0) return "$0";
  if (value < 0.01) return "<$0.01";
  if (value < 1000) return `$${value.toFixed(2)}`;
  return `$${(value / 1000).toFixed(1)} k`;
}
