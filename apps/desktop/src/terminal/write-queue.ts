/**
 * Control de flujo hacia xterm.js: lo que llega del daemon no se escribe todo de una vez.
 *
 * - Con la terminal libre, lo que llega se escribe en el acto (el eco de lo que se teclea no se
 *   retrasa).
 * - Mientras xterm procesa una escritura, lo que llega se junta, y se escribe en un solo bloque
 *   (hasta `budget` bytes) cuando xterm avisa que terminó (`term.write(data, callback)`, el patrón
 *   que recomienda xterm). Así nunca se le entrega más de lo que puede masticar.
 * - Una terminal que no se ve escribe poco y cada tanto (`hiddenBudget` cada `hiddenIntervalMs`):
 *   la visible se lleva el tiempo de la UI. Si su atraso pasa de `maxBacklog`, se pone al día a
 *   velocidad normal para no acumular memoria sin límite.
 *
 * Nunca se pierden ni se reordenan bytes: los bloques se cortan en cualquier punto (xterm sigue
 * secuencias de escape y UTF-8 partidas entre escrituras). `ESC[6n` lo contesta el daemon, no esto.
 */

export type WritableTerminal = {
  write(data: Uint8Array | string, callback?: () => void): void;
};

export type WriteQueueOptions = {
  /** Bytes por escritura en la terminal visible. */
  budget?: number;
  /** Bytes por escritura en una oculta, y cada cuánto. */
  hiddenBudget?: number;
  hiddenIntervalMs?: number;
  /** Atraso de una oculta a partir del cual se pone al día a velocidad normal. */
  maxBacklog?: number;
};

const DEFAULTS: Required<WriteQueueOptions> = {
  budget: 64 * 1024,
  hiddenBudget: 32 * 1024,
  hiddenIntervalMs: 100,
  maxBacklog: 8 * 1024 * 1024,
};

export class WriteQueue {
  private readonly opts: Required<WriteQueueOptions>;
  private chunks: (Uint8Array | string | (() => void))[] = [];
  private queued = 0;
  private busy = false;
  private visible = true;
  private disposed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly term: WritableTerminal,
    options: WriteQueueOptions = {},
  ) {
    this.opts = { ...DEFAULTS, ...options };
  }

  /** Bytes que todavía no se le dieron a xterm. */
  get backlog(): number {
    return this.queued;
  }

  push(data: Uint8Array | string): void {
    if (this.disposed || data.length === 0) return;
    this.chunks.push(data);
    this.queued += data.length;
    if (!this.busy && this.timer === null) this.pump();
  }

  /**
   * Corre `action` en su turno: después de que xterm procesó todo lo encolado antes y antes de
   * lo que se encole después (p. ej. cambiar el tamaño entre el reinicio y la pantalla).
   */
  run(action: () => void): void {
    if (this.disposed) return;
    this.chunks.push(action);
    if (!this.busy && this.timer === null) this.pump();
  }

  /** La terminal se ve (o deja de verse). Al volver a verse se pone al día enseguida. */
  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (visible && !this.busy) {
      this.cancelTimer();
      this.pump();
    }
  }

  /** Descarta lo pendiente (p. ej. antes de reproducir una pantalla completa nueva). */
  clear(): void {
    this.chunks = [];
    this.queued = 0;
    this.cancelTimer();
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
  }

  private cancelTimer() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private get throttled(): boolean {
    return !this.visible && this.queued <= this.opts.maxBacklog;
  }

  private pump = (): void => {
    this.timer = null;
    if (this.disposed || this.busy) return;
    while (typeof this.chunks[0] === "function") (this.chunks.shift() as () => void)();
    if (this.disposed || this.busy || this.chunks.length === 0) return;
    const batch = this.take(this.throttled ? this.opts.hiddenBudget : this.opts.budget);
    this.busy = true;
    this.term.write(batch, this.written);
  };

  private written = (): void => {
    this.busy = false;
    if (this.disposed || this.chunks.length === 0) return;
    if (this.throttled && typeof this.chunks[0] !== "function")
      this.timer = setTimeout(this.pump, this.opts.hiddenIntervalMs);
    else this.pump();
  };

  /**
   * Saca del frente hasta `budget` bytes, en un solo bloque. Un texto (`string`) sale solo, en su
   * turno: no se mezcla con bytes.
   */
  private take(budget: number): Uint8Array | string {
    const first = this.chunks[0] as Uint8Array | string;
    if (typeof first === "string") {
      this.chunks.shift();
      this.queued -= first.length;
      return first;
    }
    const parts: Uint8Array[] = [];
    let size = 0;
    while (size < budget) {
      const next = this.chunks[0];
      if (next === undefined || typeof next !== "object") break;
      const room = budget - size;
      if (next.length <= room) {
        parts.push(next);
        size += next.length;
        this.chunks.shift();
      } else {
        parts.push(next.subarray(0, room));
        this.chunks[0] = next.subarray(room);
        size += room;
      }
    }
    this.queued -= size;
    if (parts.length === 1) return parts[0] as Uint8Array;
    const out = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }
}
