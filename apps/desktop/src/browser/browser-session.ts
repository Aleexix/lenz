import { useSyncExternalStore } from "react";
import {
  type BrowserActivity,
  hasBackend,
  onBrowserActivity,
  onBrowserBlocked,
  onBrowserOpened,
  setBrowserControl,
  startBrowser,
} from "@/lib/ipc";
import { Cdp, isUserPage, type TargetInfo, toUrl } from "./cdp";

/**
 * Lo que la UI ve de un navegador del agente (ADR 0015). El proceso lo abre el daemon; aquí
 * solo se conecta al CDP para mostrar la pestaña activa (screencast) y usarla.
 *
 * Una sesión por nodo, compartida por las vistas que la muestran (el nodo y el modo foco): se
 * conecta con la primera y se desconecta al irse la última. El navegador sigue abierto.
 */

export type BrowserTab = { targetId: string; title: string; url: string };

/** Un paso del agente en el navegador, con cómo quedó la página (bitácora). */
export type BrowserStep = {
  key: number;
  tool: string;
  target: string | null;
  text: string | null;
  url: string;
  at: number;
  /** Miniatura de la página un momento después (`data:image/jpeg…`). */
  thumb: string | null;
};

/** Una línea de la consola o un pedido de red que falló. */
export type BrowserLog = {
  key: number;
  level: "error" | "warn" | "info";
  source: "console" | "network";
  text: string;
  at: number;
};

/** Dónde está el puntero en la página (px CSS), para dibujar el cursor del agente. */
export type BrowserPointer = {
  x: number;
  y: number;
  /** Cuándo se movió por última vez (el cursor se esconde si se queda quieto). */
  at: number;
  /** Clic: cuándo fue y el recuadro del elemento, para resaltarlo un momento. */
  click: { at: number; rect: { x: number; y: number; w: number; h: number } | null } | null;
};

export type BrowserSnapshot = {
  status: "starting" | "ready" | "error";
  error: string | null;
  /** `Edge`, `Chrome`… */
  browser: string;
  tabs: BrowserTab[];
  activeId: string | null;
  url: string;
  title: string;
  loading: boolean;
  /** Último cuadro de la pestaña activa (`data:image/jpeg…`). */
  frame: string | null;
  /** Tamaño en px CSS de la página en ese cuadro: para llevar el mouse a la página. */
  page: { width: number; height: number } | null;
  /** El usuario usa la página (mouse y teclado van al navegador). El agente espera. */
  control: boolean;
  /** El agente quiso usar la página mientras el usuario la tenía (se borra al devolverla). */
  agentWaiting: boolean;
  /** Lo que el agente está por hacer (se muestra un momento). */
  current: BrowserStep | null;
  /** Los últimos pasos del agente, el más nuevo al final. */
  steps: BrowserStep[];
  logs: BrowserLog[];
  pointer: BrowserPointer | null;
  /** Zoom de la página (1 = 100 %). */
  zoom: number;
};

const INITIAL: BrowserSnapshot = {
  status: "starting",
  error: null,
  browser: "",
  tabs: [],
  activeId: null,
  url: "",
  title: "",
  loading: false,
  frame: null,
  page: null,
  control: false,
  agentWaiting: false,
  current: null,
  steps: [],
  logs: [],
  pointer: null,
  zoom: 1,
};

/** Cuántos pasos y líneas de consola se guardan. */
const MAX_STEPS = 40;
const MAX_LOGS = 200;

/**
 * Lo que se inyecta en cada página: avisa dónde está el puntero y en qué se hace clic (también
 * los del agente, que son eventos de verdad). Así el nodo dibuja el cursor de Claude.
 */
const POINTER_SCRIPT = `(() => {
  if (window.__lenzPointerOn || typeof window.__lenzPointer !== "function") return;
  window.__lenzPointerOn = true;
  let last = 0;
  const send = (e, click) => {
    const now = Date.now();
    if (!click && now - last < 40) return;
    last = now;
    let rect = null;
    if (click && e.target && e.target.getBoundingClientRect) {
      const r = e.target.getBoundingClientRect();
      rect = { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    try { window.__lenzPointer(JSON.stringify({ x: e.clientX, y: e.clientY, click, rect })); } catch {}
  };
  addEventListener("mousemove", (e) => send(e, false), true);
  addEventListener("mousedown", (e) => send(e, true), true);
})();`;

/** Achica un cuadro (`data:image/jpeg…`) para la bitácora. */
export function thumbnail(src: string, width = 360): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, width / img.width);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.72));
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

let stepKey = 0;
let logKey = 0;

type Frame = {
  data: string;
  sessionId: number;
  metadata: { deviceWidth: number; deviceHeight: number };
};

/** Teclas que no son texto: lo que el CDP necesita para que la página las reciba. */
const KEYS: Record<string, { code: string; keyCode: number }> = {
  Enter: { code: "Enter", keyCode: 13 },
  Backspace: { code: "Backspace", keyCode: 8 },
  Tab: { code: "Tab", keyCode: 9 },
  Escape: { code: "Escape", keyCode: 27 },
  Delete: { code: "Delete", keyCode: 46 },
  ArrowLeft: { code: "ArrowLeft", keyCode: 37 },
  ArrowUp: { code: "ArrowUp", keyCode: 38 },
  ArrowRight: { code: "ArrowRight", keyCode: 39 },
  ArrowDown: { code: "ArrowDown", keyCode: 40 },
  Home: { code: "Home", keyCode: 36 },
  End: { code: "End", keyCode: 35 },
  PageUp: { code: "PageUp", keyCode: 33 },
  PageDown: { code: "PageDown", keyCode: 34 },
};

export class BrowserSession {
  private snap: BrowserSnapshot = INITIAL;
  private listeners = new Set<() => void>();
  private cdp: Cdp | null = null;
  /** Sesión CDP de la pestaña activa. */
  private page: string | null = null;
  private targets = new Map<string, TargetInfo>();
  private refs = 0;
  /** Pedidos de red en curso (id → "GET url"), para nombrar los que fallan. */
  private requests = new Map<string, string>();
  private currentTimer: ReturnType<typeof setTimeout> | undefined;
  private releaseTimer: ReturnType<typeof setTimeout> | undefined;
  /** Tamaño pedido para la ventana del navegador (px CSS). */
  private size: { w: number; h: number } | null = null;
  private generation = 0;

  constructor(readonly id: string) {}

  snapshot = () => this.snap;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(patch: Partial<BrowserSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const f of this.listeners) f();
  }

  /** Una vista más la muestra. La primera conecta. */
  retain() {
    this.refs++;
    clearTimeout(this.releaseTimer);
    // Sin conexión (la primera vista, o se desconectó): conecta. Si sigue conectada, nada.
    if (this.refs === 1 && !this.cdp && !this.connecting) void this.connect();
  }

  /** Una vista menos. Sin ninguna, se desconecta (el navegador sigue abierto). */
  release() {
    this.refs = Math.max(0, this.refs - 1);
    // Un momento de gracia: al pasar del nodo al modo foco una vista se va y otra llega.
    clearTimeout(this.releaseTimer);
    if (this.refs === 0)
      this.releaseTimer = setTimeout(() => this.refs === 0 && this.disconnect(), 1500);
  }

  /** Vuelve a conectar (después de un error, o si el navegador se cerró). */
  retry() {
    this.disconnect();
    if (this.refs > 0) void this.connect();
  }

  private disconnect() {
    this.generation++;
    this.cdp?.close();
    this.cdp = null;
    this.page = null;
    this.targets.clear();
    const { control, steps, logs, zoom } = this.snap;
    this.snap = { ...INITIAL, control, steps, logs, zoom };
  }

  /** Conectando (para no abrir dos conexiones a la vez). */
  private connecting = false;

  private async connect() {
    this.connecting = true;
    try {
      await this.connectOnce();
    } finally {
      this.connecting = false;
    }
  }

  private async connectOnce() {
    const gen = ++this.generation;
    this.set({ status: "starting", error: null });
    try {
      const info = await startBrowser(this.id);
      if (gen !== this.generation) return;
      const cdp = new Cdp(info.ws_url);
      await cdp.ready;
      if (gen !== this.generation) {
        cdp.close();
        return;
      }
      this.cdp = cdp;
      this.set({ browser: info.browser });
      this.listen(cdp, gen);
      await cdp.send("Target.setDiscoverTargets", { discover: true });
      const { targetInfos } = await cdp.send<{ targetInfos: TargetInfo[] }>("Target.getTargets");
      for (const t of targetInfos) this.targets.set(t.targetId, t);
      this.publishTabs();
      const first = targetInfos.find(isUserPage);
      if (first) await this.attach(first.targetId);
      else await this.newTab();
      if (gen === this.generation) {
        this.set({ status: "ready" });
        markOpen(this.id, true);
      }
    } catch (e) {
      if (gen !== this.generation) return;
      this.set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  private listen(cdp: Cdp, gen: number) {
    const live = () => gen === this.generation;
    cdp.on("Target.targetCreated", (p) => {
      const t = p.targetInfo as TargetInfo;
      this.targets.set(t.targetId, t);
      this.publishTabs();
      // Una pestaña que abre el agente (o un enlace): se pasa a ella, para ver lo que hace.
      if (live() && isUserPage(t) && t.targetId !== this.snap.activeId) {
        void this.attach(t.targetId);
      }
    });
    cdp.on("Target.targetInfoChanged", (p) => {
      const t = p.targetInfo as TargetInfo;
      this.targets.set(t.targetId, t);
      this.publishTabs();
      if (t.targetId === this.snap.activeId) this.set({ url: t.url, title: t.title });
    });
    cdp.on("Target.targetDestroyed", (p) => {
      const id = p.targetId as string;
      this.targets.delete(id);
      this.publishTabs();
      if (live() && id === this.snap.activeId) {
        const next = this.snap.tabs[0];
        if (next) void this.attach(next.targetId);
        else void this.newTab();
      }
    });
    cdp.on("Page.screencastFrame", (p, sessionId) => {
      if (sessionId !== this.page) return;
      const f = p as unknown as Frame;
      void cdp
        .send("Page.screencastFrameAck", { sessionId: f.sessionId }, sessionId)
        .catch(() => {});
      this.set({
        frame: `data:image/jpeg;base64,${f.data}`,
        page: { width: f.metadata.deviceWidth, height: f.metadata.deviceHeight },
      });
    });
    cdp.on("Runtime.bindingCalled", (p, sessionId) => {
      if (sessionId !== this.page || p.name !== "__lenzPointer") return;
      try {
        const d = JSON.parse(String(p.payload)) as {
          x: number;
          y: number;
          click: boolean;
          rect: { x: number; y: number; w: number; h: number } | null;
        };
        const click = d.click
          ? { at: Date.now(), rect: d.rect }
          : (this.snap.pointer?.click ?? null);
        this.set({ pointer: { x: d.x, y: d.y, at: Date.now(), click } });
      } catch {
        // Un aviso raro de la página: se ignora.
      }
    });
    cdp.on("Runtime.consoleAPICalled", (p, sessionId) => {
      if (sessionId !== this.page) return;
      const type = String(p.type);
      const level =
        type === "error" || type === "assert" ? "error" : type === "warning" ? "warn" : "info";
      const args = (p.args as { value?: unknown; description?: string }[] | undefined) ?? [];
      const text = args
        .map((a) => (a.value !== undefined ? String(a.value) : (a.description ?? "")))
        .join(" ");
      this.log(level, "console", text);
    });
    cdp.on("Runtime.exceptionThrown", (p, sessionId) => {
      if (sessionId !== this.page) return;
      const d = p.exceptionDetails as { text?: string; exception?: { description?: string } };
      this.log("error", "console", d.exception?.description?.split("\n")[0] ?? d.text ?? "Error");
    });
    cdp.on("Network.requestWillBeSent", (p, sessionId) => {
      if (sessionId !== this.page) return;
      const r = p.request as { url: string; method: string };
      this.requests.set(String(p.requestId), `${r.method} ${r.url}`);
      if (this.requests.size > 500) this.requests.clear();
    });
    cdp.on("Network.responseReceived", (p, sessionId) => {
      if (sessionId !== this.page) return;
      const r = p.response as { status: number; url: string };
      if (r.status >= 400) {
        const what = this.requests.get(String(p.requestId)) ?? r.url;
        this.log(r.status >= 500 ? "error" : "warn", "network", `${r.status} ${what}`);
      }
    });
    cdp.on("Network.loadingFailed", (p, sessionId) => {
      if (sessionId !== this.page || p.canceled) return;
      const what = this.requests.get(String(p.requestId)) ?? "";
      this.log("error", "network", `${String(p.errorText)} ${what}`.trim());
    });
    cdp.on("Page.frameStartedLoading", (_p, sessionId) => {
      if (sessionId === this.page) this.set({ loading: true });
    });
    cdp.on("Page.frameStoppedLoading", (_p, sessionId) => {
      if (sessionId !== this.page) return;
      this.set({ loading: false });
      if (this.snap.zoom !== 1) void this.applyZoom();
    });
    cdp.onClose(() => {
      if (!live()) return;
      this.set({ status: "error", error: null });
    });
  }

  private publishTabs() {
    const tabs = [...this.targets.values()]
      .filter(isUserPage)
      .map((t) => ({ targetId: t.targetId, title: t.title, url: t.url }));
    this.set({ tabs });
  }

  /** Muestra la pestaña `targetId`: deja la anterior y empieza el screencast de esta. */
  async attach(targetId: string) {
    const cdp = this.cdp;
    if (!cdp) return;
    const old = this.page;
    this.page = null;
    if (old) {
      void cdp.send("Page.stopScreencast", {}, old).catch(() => {});
      void cdp.send("Target.detachFromTarget", { sessionId: old }).catch(() => {});
    }
    const t = this.targets.get(targetId);
    this.set({ activeId: targetId, url: t?.url ?? "", title: t?.title ?? "", frame: null });
    const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    if (this.snap.activeId !== targetId) {
      void cdp.send("Target.detachFromTarget", { sessionId }).catch(() => {});
      return;
    }
    this.page = sessionId;
    await cdp.send("Page.enable", {}, sessionId);
    // El cursor del agente, la consola y la red de esta pestaña.
    await cdp.send("Runtime.enable", {}, sessionId).catch(() => {});
    await cdp.send("Network.enable", {}, sessionId).catch(() => {});
    await cdp.send("Runtime.addBinding", { name: "__lenzPointer" }, sessionId).catch(() => {});
    await cdp
      .send("Page.addScriptToEvaluateOnNewDocument", { source: POINTER_SCRIPT }, sessionId)
      .catch(() => {});
    void cdp.send("Runtime.evaluate", { expression: POINTER_SCRIPT }, sessionId).catch(() => {});
    await cdp.send("Target.activateTarget", { targetId }).catch(() => {});
    await cdp.send(
      "Page.startScreencast",
      { format: "jpeg", quality: 75, maxWidth: 1920, maxHeight: 1200, everyNthFrame: 1 },
      sessionId,
    );
    void this.applySize();
  }

  async newTab(url = "about:blank") {
    const cdp = this.cdp;
    if (!cdp) return;
    const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", { url });
    await this.attach(targetId);
  }

  closeTab(targetId: string) {
    void this.cdp?.send("Target.closeTarget", { targetId }).catch(() => {});
  }

  navigate(input: string) {
    const url = toUrl(input);
    if (!url || !this.page) return;
    this.set({ url, loading: true });
    void this.cdp
      ?.send("Page.navigate", { url }, this.page)
      .catch(() => this.set({ loading: false }));
  }

  reload() {
    if (this.page) void this.cdp?.send("Page.reload", {}, this.page).catch(() => {});
  }

  stop() {
    if (this.page) void this.cdp?.send("Page.stopLoading", {}, this.page).catch(() => {});
  }

  async history(step: -1 | 1) {
    const cdp = this.cdp;
    const page = this.page;
    if (!cdp || !page) return;
    const { currentIndex, entries } = await cdp.send<{
      currentIndex: number;
      entries: { id: number }[];
    }>("Page.getNavigationHistory", {}, page);
    const entry = entries[currentIndex + step];
    if (entry) await cdp.send("Page.navigateToHistoryEntry", { entryId: entry.id }, page);
  }

  /**
   * La ventana (invisible) del navegador toma la proporción de la vista, así la página la llena.
   * Nunca más angosta que `MIN_PAGE_WIDTH`: en un nodo chico las webs no pasan a su diseño de
   * celular; el cuadro se achica para entrar.
   */
  resize(width: number, height: number) {
    if (width < 50 || height < 50) return;
    const scale = Math.max(1, MIN_PAGE_WIDTH / width);
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    if (this.size && this.size.w === w && this.size.h === h) return;
    this.size = { w, h };
    void this.applySize();
  }

  private async applySize() {
    const cdp = this.cdp;
    const target = this.snap.activeId;
    if (!cdp || !target || !this.size) return;
    try {
      const { windowId, bounds } = await cdp.send<{
        windowId: number;
        bounds: { width: number; height: number };
      }>("Browser.getWindowForTarget", { targetId: target });
      // Sin ventana, el navegador igual descuenta una barra invisible: la ventana tiene que ser
      // esa diferencia más grande que la página que se quiere.
      let extra = { w: 0, h: 0 };
      if (this.page) {
        const inner = await cdp.send<{ result: { value: [number, number] } }>(
          "Runtime.evaluate",
          { expression: "[innerWidth, innerHeight]", returnByValue: true },
          this.page,
        );
        const [iw, ih] = inner.result.value;
        if (iw > 0 && ih > 0) extra = { w: bounds.width - iw, h: bounds.height - ih };
      }
      await cdp.send("Browser.setWindowBounds", {
        windowId,
        bounds: {
          width: this.size.w + Math.max(0, extra.w),
          height: this.size.h + Math.max(0, extra.h),
          windowState: "normal",
        },
      });
    } catch {
      // Sin ventana (todavía) o un navegador que no lo permite: la página queda en 1280 × 800.
    }
  }

  /** Tomar el control pausa al agente: el daemon no lo deja usar el navegador hasta devolverlo. */
  setControl(control: boolean) {
    this.set({ control, agentWaiting: false });
    if (hasBackend()) void setBrowserControl(this.id, control).catch(() => {});
  }

  private log(level: BrowserLog["level"], source: BrowserLog["source"], text: string) {
    const entry = { key: ++logKey, level, source, text: text.slice(0, 500), at: Date.now() };
    this.set({ logs: [...this.snap.logs, entry].slice(-MAX_LOGS) });
  }

  clearLogs() {
    this.set({ logs: [] });
  }

  /**
   * El agente va a usar una herramienta: se muestra un momento y queda en la bitácora; poco
   * después se guarda cómo quedó la página.
   */
  agentActivity(a: BrowserActivity) {
    const step: BrowserStep = {
      key: ++stepKey,
      tool: a.tool,
      target: a.target,
      text: a.text,
      url: this.snap.url,
      at: Date.now(),
      thumb: null,
    };
    this.set({ current: step, steps: [...this.snap.steps, step].slice(-MAX_STEPS) });
    clearTimeout(this.currentTimer);
    this.currentTimer = setTimeout(() => {
      if (this.snap.current?.key === step.key) this.set({ current: null });
    }, 2600);
    setTimeout(() => void this.capture(step.key), 1800);
  }

  private async capture(key: number) {
    const frame = this.snap.frame;
    if (!frame) return;
    const thumb = await thumbnail(frame);
    if (!thumb) return;
    const url = this.snap.url;
    this.set({ steps: this.snap.steps.map((s) => (s.key === key ? { ...s, thumb, url } : s)) });
  }

  /** Busca `text` en la página (resalta la siguiente coincidencia). */
  find(text: string, backwards = false) {
    if (!this.page || !text) return;
    const q = JSON.stringify(text);
    void this.cdp
      ?.send(
        "Runtime.evaluate",
        { expression: `window.find(${q}, false, ${backwards}, true, false, false, false)` },
        this.page,
      )
      .catch(() => {});
  }

  setZoom(zoom: number) {
    const z = Math.min(3, Math.max(0.3, Math.round(zoom * 10) / 10));
    this.set({ zoom: z });
    void this.applyZoom();
  }

  private async applyZoom() {
    if (!this.page) return;
    const z = this.snap.zoom;
    await this.cdp
      ?.send(
        "Runtime.evaluate",
        { expression: `document.documentElement.style.zoom = ${z === 1 ? '""' : String(z)}` },
        this.page,
      )
      .catch(() => {});
  }

  /** El agente quiso usar la página mientras el usuario la tenía. */
  agentBlocked() {
    if (this.snap.control) this.set({ agentWaiting: true });
  }

  /** Mouse en coordenadas de la página (px CSS). */
  mouse(
    type: "mousePressed" | "mouseReleased" | "mouseMoved" | "mouseWheel",
    x: number,
    y: number,
    extra: {
      button?: "left" | "right" | "middle" | "none";
      clickCount?: number;
      deltaX?: number;
      deltaY?: number;
      modifiers?: number;
    } = {},
  ) {
    if (!this.snap.control || !this.page) return;
    void this.cdp
      ?.send(
        "Input.dispatchMouseEvent",
        { type, x, y, button: extra.button ?? "none", ...extra },
        this.page,
      )
      .catch(() => {});
  }

  /** Una tecla. Devuelve `true` si la mandó (para que la vista no la use). */
  key(e: {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  }): boolean {
    if (!this.snap.control || !this.page) return false;
    const modifiers =
      (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
    const special = KEYS[e.key];
    const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey;
    if (!special && !printable) return false;
    const base = special
      ? { key: e.key, code: special.code, windowsVirtualKeyCode: special.keyCode, modifiers }
      : { key: e.key, text: e.key, unmodifiedText: e.key, modifiers };
    const send = (type: string, params: Record<string, unknown>) =>
      this.cdp
        ?.send("Input.dispatchKeyEvent", { type, ...params }, this.page ?? undefined)
        .catch(() => {});
    // Enter también es texto (`\r`): así envía formularios.
    void send(
      special ? "rawKeyDown" : "keyDown",
      e.key === "Enter" ? { ...base, text: "\r" } : base,
    );
    void send("keyUp", base);
    return true;
  }

  /** Texto pegado. */
  insertText(text: string) {
    if (!this.snap.control || !this.page || !text) return;
    void this.cdp?.send("Input.insertText", { text }, this.page).catch(() => {});
  }
}

/** Ancho mínimo de la página: el de una pantalla de laptop, para que se vea su diseño de escritorio. */
const MIN_PAGE_WIDTH = 1200;

/** Id del navegador que abre el Claude de una sesión (igual que `browser::session_browser_id`). */
export const sessionBrowserId = (sessionId: string) => `browser-${sessionId}`;

const sessions = new Map<string, BrowserSession>();

/** La sesión del navegador `id` (la misma para todas las vistas). */
export function browserSession(id: string): BrowserSession {
  let s = sessions.get(id);
  if (!s) {
    s = new BrowserSession(id);
    sessions.set(id, s);
  }
  return s;
}

if (hasBackend()) {
  void onBrowserBlocked((id) => sessions.get(id)?.agentBlocked());
  void onBrowserActivity((a) => {
    markOpen(a.id, true);
    browserSession(a.id).agentActivity(a);
  });
  void onBrowserOpened((id) => markOpen(id, true));
}

/** Navegadores que se sabe que están abiertos (para mostrarlos también en el Chat). */
const open = new Set<string>();
const openListeners = new Set<() => void>();
let openVersion = 0;
function markOpen(id: string, on: boolean) {
  if (open.has(id) === on) return;
  if (on) open.add(id);
  else open.delete(id);
  openVersion++;
  for (const f of openListeners) f();
}

/** ¿Está abierto el navegador `id`? (Se entera al abrirlo un Claude o al verse un nodo.) */
export function useBrowserOpen(id: string | null): boolean {
  useSyncExternalStore(
    (f) => {
      openListeners.add(f);
      return () => openListeners.delete(f);
    },
    () => openVersion,
  );
  return id !== null && open.has(id);
}

/** Olvida la sesión (el nodo se quitó del lienzo). */
export function dropBrowserSession(id: string) {
  markOpen(id, false);
  sessions.delete(id);
}
