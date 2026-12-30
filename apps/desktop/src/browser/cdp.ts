/**
 * Cliente mínimo del Chrome DevTools Protocol sobre el WebSocket del navegador (ADR 0015).
 * Una sola conexión al navegador y sesiones "flatten" por pestaña: así se ven las pestañas que
 * abre el agente sin abrir otra conexión.
 */

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type Listener = (params: Record<string, unknown>, sessionId?: string) => void;

export class Cdp {
  private ws: WebSocket;
  private next = 1;
  private pending = new Map<number, Pending>();
  private listeners = new Map<string, Set<Listener>>();
  private closedListeners = new Set<() => void>();
  readonly ready: Promise<void>;

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve(), { once: true });
      this.ws.addEventListener("error", () => reject(new Error("cdp: no se pudo conectar")), {
        once: true,
      });
    });
    this.ws.addEventListener("message", (e) => this.onMessage(String(e.data)));
    this.ws.addEventListener("close", () => {
      for (const p of this.pending.values()) p.reject(new Error("cdp: conexión cerrada"));
      this.pending.clear();
      for (const f of this.closedListeners) f();
    });
  }

  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<T> {
    const id = this.next++;
    const message = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise<T>((resolve, reject) => {
      if (this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error("cdp: no conectado"));
        return;
      }
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.ws.send(JSON.stringify(message));
    });
  }

  /** Escucha un evento (`Page.screencastFrame`…). Devuelve la función para dejar de escuchar. */
  on(method: string, listener: Listener): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(listener);
    return () => set.delete(listener);
  }

  onClose(listener: () => void): () => void {
    this.closedListeners.add(listener);
    return () => this.closedListeners.delete(listener);
  }

  close() {
    this.ws.close();
  }

  private onMessage(raw: string) {
    let msg: {
      id?: number;
      result?: unknown;
      error?: { message?: string };
      method?: string;
      params?: Record<string, unknown>;
      sessionId?: string;
    };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message ?? "cdp: error"));
      else p.resolve(msg.result ?? {});
      return;
    }
    if (msg.method) {
      for (const f of this.listeners.get(msg.method) ?? []) f(msg.params ?? {}, msg.sessionId);
    }
  }
}

/** Pestaña del navegador, tal como la da `Target.getTargets`. */
export type TargetInfo = {
  targetId: string;
  type: string;
  title: string;
  url: string;
  attached?: boolean;
};

/**
 * Pestañas que se muestran: páginas, sin las internas del navegador (sincronización, extensiones,
 * `edge://`), que no abrió nadie a propósito.
 */
export function isUserPage(target: TargetInfo): boolean {
  if (target.type !== "page") return false;
  return !/^(edge|chrome|chrome-extension|devtools|chrome-untrusted|edge-untrusted):/i.test(
    target.url,
  );
}

/** Lo que se escribe en la barra de dirección, como URL: `localhost:5173` → `http://…`. */
export function toUrl(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^localhost:\d/i.test(text)) return text;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(text)) return `http://${text}`;
  if (/^[^\s/]+\.[^\s/]+/.test(text) && !/\s/.test(text)) return `https://${text}`;
  return `https://www.google.com/search?q=${encodeURIComponent(text)}`;
}

/** URL para mostrar en la barra: sin `https://` ni la barra final. */
export function displayUrl(url: string): string {
  if (!url || url === "about:blank") return "";
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}
