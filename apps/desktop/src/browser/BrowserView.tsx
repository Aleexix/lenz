import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type WheelEvent,
} from "react";
import { IconButton } from "@/components/ui/IconButton";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BrowserIcon,
  CloseIcon,
  ExternalIcon,
  LockIcon,
  PlusIcon,
  PointerIcon,
  ReloadIcon,
  SearchIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "@/components/ui/icons";
import { SharkSpinner } from "@/components/ui/SharkSpinner";
import { useT } from "@/i18n/i18n";
import { hasBackend, openUrl } from "@/lib/ipc";
import {
  ActivityStatus,
  AgentCursor,
  ConsolePanel,
  FindBar,
  StepPreview,
  StepsStrip,
} from "./BrowserExtras";
import { type BrowserSession, type BrowserStep, browserSession } from "./browser-session";
import { displayUrl } from "./cdp";
import { StartPage } from "./StartPage";

type BrowserViewProps = {
  /** Id del nodo (y del navegador en el daemon). */
  id: string;
  /** `big`: en el modo foco. */
  size?: "node" | "big";
};

/** Sesión conectada mientras la vista está montada. */
function useBrowser(id: string) {
  const session = browserSession(id);
  useEffect(() => {
    session.retain();
    return () => session.release();
  }, [session]);
  const snap = useSyncExternalStore(session.subscribe, session.snapshot);
  return { session, snap };
}

/**
 * El navegador del agente: pestañas, barra de dirección y la página en vivo. Con "Tomar el
 * control", el mouse y el teclado van a la página; si no, solo se mira lo que hace Claude.
 */
export function BrowserView({ id, size = "node" }: BrowserViewProps) {
  const t = useT();
  const m = t.canvas.browser;
  const { session, snap } = useBrowser(id);
  const big = size === "big";
  const stage = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<"steps" | "console" | null>(null);
  const [preview, setPreview] = useState<BrowserStep | null>(null);
  const [finding, setFinding] = useState(false);
  const errors = snap.logs.filter((l) => l.level === "error").length;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: solo escucha Mod+F para buscar en la página.
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-xl bg-navy-950"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
          e.preventDefault();
          e.stopPropagation();
          setFinding(true);
        }
      }}
    >
      {(snap.tabs.length > 1 || big) && <Tabs session={session} />}
      <Toolbar session={session} onFind={() => setFinding(true)} />
      <div ref={stage} className="relative min-h-0 flex-1 border-navy-800 border-t">
        {snap.status === "ready" ? (
          <>
            <Page session={session} />
            <AgentCursor session={session} area={stage} />
            {finding && <FindBar session={session} onClose={() => setFinding(false)} />}
            {preview && <StepPreview step={preview} onClose={() => setPreview(null)} />}
            {/* Sin página todavía: el inicio, en vez del cuadro negro de about:blank. */}
            {(snap.url === "" || snap.url === "about:blank") && !snap.loading && (
              <StartPage id={id} session={session} />
            )}
            {snap.control && (
              <div className="nodrag pointer-events-auto absolute bottom-3 left-1/2 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-3 rounded-lg border border-navy-800 bg-navy-900 py-1.5 pr-1.5 pl-3 text-ice text-small shadow-pop">
                {snap.agentWaiting ? (
                  <SharkSpinner size={16} className="flex-none text-warn" />
                ) : (
                  <PointerIcon className="size-3.5 flex-none text-warn" />
                )}
                <span className="truncate">
                  {snap.agentWaiting ? m.agentWaiting : m.agentPaused}
                </span>
                <button
                  type="button"
                  className="h-6 flex-none cursor-pointer rounded-md border-0 bg-warn px-2.5 font-medium text-navy-975 text-small"
                  onClick={() => session.setControl(false)}
                >
                  {m.giveBack}
                </button>
              </div>
            )}
          </>
        ) : snap.status === "starting" ? (
          <div className="absolute inset-0 grid place-items-center">
            <div className="flex flex-col items-center gap-3 text-electric-400">
              <SharkSpinner size={big ? 96 : 64} label={m.starting(snap.browser)} />
              <span className="text-small text-ice/60">{m.starting(snap.browser)}</span>
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 grid place-items-center p-6">
            <div className="flex max-w-[360px] flex-col items-center gap-2 text-center">
              <BrowserIcon className="size-6 text-ice/40" />
              <span className="font-semibold text-ice">{snap.error ? m.failed : m.lost}</span>
              {snap.error && (
                <span className="text-pretty text-small text-ice/60">{snap.error}</span>
              )}
              <button
                type="button"
                className="nodrag mt-1 h-7 cursor-pointer rounded-md border border-navy-800 bg-transparent px-2.5 text-ice text-small hover:bg-navy-800"
                onClick={() => session.retry()}
              >
                {m.retry}
              </button>
            </div>
          </div>
        )}
      </div>
      {panel && (
        <div className="nodrag h-[170px] flex-none border-navy-800 border-t bg-navy-975">
          {panel === "steps" ? (
            <StepsStrip session={session} onPick={setPreview} />
          ) : (
            <ConsolePanel session={session} />
          )}
        </div>
      )}
      <div className="nodrag flex h-[28px] flex-none items-center gap-1 border-navy-800 border-t bg-navy-975 px-1.5 text-caption text-ice/50">
        <FooterTab
          on={panel === "steps"}
          onClick={() => setPanel(panel === "steps" ? null : "steps")}
          label={m.steps}
          count={snap.steps.length}
        />
        <FooterTab
          on={panel === "console"}
          onClick={() => setPanel(panel === "console" ? null : "console")}
          label={m.console}
          count={errors}
          alert={errors > 0}
        />
        <span className="ml-2 truncate font-mono">{m.profile(snap.browser)}</span>
        {/* Lo que Claude está por hacer va aquí abajo, sin tapar la página. */}
        <ActivityStatus session={session} />
      </div>
    </div>
  );
}

function FooterTab({
  on,
  onClick,
  label,
  count,
  alert = false,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  count: number;
  alert?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex h-5 flex-none cursor-pointer items-center gap-1.5 rounded border-0 px-2 ${on ? "bg-ice/10 text-ice" : "bg-transparent text-ice/55 hover:text-ice"}`}
    >
      {label}
      {count > 0 && (
        <span className={`tabular-nums ${alert ? "text-err" : "text-ice/40"}`}>{count}</span>
      )}
    </button>
  );
}

function Tabs({ session }: { session: BrowserSession }) {
  const t = useT();
  const m = t.canvas.browser;
  const snap = useSyncExternalStore(session.subscribe, session.snapshot);
  return (
    <div className="nodrag flex h-8 flex-none items-end gap-0.5 overflow-hidden bg-navy-975 px-2">
      {snap.tabs.map((tab) => {
        const active = tab.targetId === snap.activeId;
        const title = tab.title || displayUrl(tab.url) || m.untitled;
        return (
          <div
            key={tab.targetId}
            className={`group flex h-7 w-[180px] min-w-0 items-center gap-1.5 rounded-t-md pr-1 pl-2.5 text-body ${active ? "bg-navy-900 text-ice" : "text-ice/60 hover:bg-navy-900/60"}`}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-inherit"
              onClick={() => void session.attach(tab.targetId)}
            >
              {active && snap.loading ? (
                <SharkSpinner size={14} className="text-electric-400" />
              ) : (
                <BrowserIcon className="size-3.5 flex-none text-ice/40" />
              )}
              <span className="truncate">{title}</span>
            </button>
            <IconButton
              size="sm"
              label={m.closeTab(title)}
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              onClick={() => session.closeTab(tab.targetId)}
            >
              <CloseIcon className="size-3" />
            </IconButton>
          </div>
        );
      })}
      <IconButton
        size="sm"
        label={m.newTab}
        className="mb-0.5"
        onClick={() => void session.newTab()}
      >
        <PlusIcon className="size-3.5" />
      </IconButton>
    </div>
  );
}

function Toolbar({ session, onFind }: { session: BrowserSession; onFind: () => void }) {
  const t = useT();
  const m = t.canvas.browser;
  const snap = useSyncExternalStore(session.subscribe, session.snapshot);
  const [draft, setDraft] = useState<string | null>(null);
  const secure = snap.url.startsWith("https://");
  return (
    <div className="nodrag flex h-10 flex-none items-center gap-0.5 px-1.5">
      <IconButton label={m.back} onClick={() => void session.history(-1)}>
        <ArrowLeftIcon className="size-4" />
      </IconButton>
      <IconButton label={m.forward} onClick={() => void session.history(1)}>
        <ArrowRightIcon className="size-4" />
      </IconButton>
      <IconButton
        label={snap.loading ? m.stop : m.reload}
        onClick={() => (snap.loading ? session.stop() : session.reload())}
      >
        {snap.loading ? <CloseIcon className="size-4" /> : <ReloadIcon className="size-4" />}
      </IconButton>
      <form
        className="mx-1 flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md border border-navy-800 bg-navy-975 px-2.5 focus-within:border-electric-400/60"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft !== null) session.navigate(draft);
          setDraft(null);
          (document.activeElement as HTMLElement | null)?.blur();
        }}
      >
        {snap.loading ? (
          <SharkSpinner size={14} className="text-electric-400" />
        ) : (
          <LockIcon className={`size-3.5 flex-none ${secure ? "text-ice/50" : "text-ice/25"}`} />
        )}
        <input
          className="min-w-0 flex-1 border-0 bg-transparent p-0 font-mono text-ice text-small outline-none placeholder:text-ice/35"
          aria-label={m.address}
          placeholder={m.address}
          spellCheck={false}
          value={draft ?? displayUrl(snap.url)}
          onFocus={(e) => {
            setDraft(snap.url === "about:blank" ? "" : snap.url);
            requestAnimationFrame(() => e.target.select());
          }}
          onBlur={() => setDraft(null)}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") (e.target as HTMLInputElement).blur();
          }}
        />
      </form>
      <IconButton label={m.find} onClick={onFind}>
        <SearchIcon className="size-4" />
      </IconButton>
      <IconButton label={m.zoomOut} onClick={() => session.setZoom(snap.zoom - 0.1)}>
        <ZoomOutIcon className="size-4" />
      </IconButton>
      {snap.zoom !== 1 && (
        <button
          type="button"
          title={m.zoomReset}
          className="h-6 flex-none cursor-pointer rounded-md border-0 bg-transparent px-1 font-mono text-caption text-ice/70 tabular-nums hover:bg-ice/10"
          onClick={() => session.setZoom(1)}
        >
          {Math.round(snap.zoom * 100)}%
        </button>
      )}
      <IconButton label={m.zoomIn} onClick={() => session.setZoom(snap.zoom + 0.1)}>
        <ZoomInIcon className="size-4" />
      </IconButton>
      <IconButton
        label={m.openExternal}
        disabled={!/^https?:/.test(snap.url) || !hasBackend()}
        onClick={() => void openUrl(snap.url).catch(() => {})}
      >
        <ExternalIcon className="size-4" />
      </IconButton>
      <button
        type="button"
        aria-pressed={snap.control}
        className={`flex h-7 flex-none cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-small transition-colors duration-150 motion-reduce:transition-none ${snap.control ? "border-warn bg-warn text-navy-975" : "border-navy-800 bg-transparent text-ice hover:bg-navy-800"}`}
        onClick={() => session.setControl(!snap.control)}
      >
        <PointerIcon className="size-3.5" />
        {snap.control ? m.giveBack : m.takeControl}
      </button>
    </div>
  );
}

function Page({ session }: { session: BrowserSession }) {
  const snap = useSyncExternalStore(session.subscribe, session.snapshot);
  const img = useRef<HTMLImageElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const clicks = useRef({ at: 0, count: 0 });

  // La ventana del navegador sigue el tamaño de la vista (el de diseño, sin el zoom del lienzo).
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const apply = () => session.resize(el.clientWidth, el.clientHeight);
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(apply, 120);
    });
    observer.observe(el);
    apply();
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [session]);

  // El cuadro va con `object-contain`: el punto de la página es relativo a la imagen dibujada.
  const toPage = (e: { clientX: number; clientY: number }) => {
    const el = img.current;
    const page = snap.page;
    if (!el || !page) return null;
    const box = el.getBoundingClientRect();
    const scale = Math.min(box.width / page.width, box.height / page.height);
    const w = page.width * scale;
    const left = box.left + (box.width - w) / 2;
    // `object-top`: arriba, centrada a lo ancho.
    const top = box.top;
    const x = (e.clientX - left) / scale;
    const y = (e.clientY - top) / scale;
    if (x < 0 || y < 0 || x > page.width || y > page.height) return null;
    return { x, y };
  };
  const button = (e: MouseEvent) => (e.button === 2 ? "right" : e.button === 1 ? "middle" : "left");
  const modifiers = (e: MouseEvent | KeyboardEvent) =>
    (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);

  const onDown = (e: PointerEvent) => {
    if (!snap.control) return;
    area.current?.focus();
    const p = toPage(e);
    if (!p) return;
    e.preventDefault();
    const now = performance.now();
    clicks.current.count = now - clicks.current.at < 400 ? clicks.current.count + 1 : 1;
    clicks.current.at = now;
    session.mouse("mousePressed", p.x, p.y, {
      button: button(e),
      clickCount: clicks.current.count,
      modifiers: modifiers(e),
    });
  };
  const onUp = (e: PointerEvent) => {
    const p = toPage(e);
    if (!p) return;
    session.mouse("mouseReleased", p.x, p.y, {
      button: button(e),
      clickCount: clicks.current.count,
      modifiers: modifiers(e),
    });
  };
  const onMove = (e: PointerEvent) => {
    const p = toPage(e);
    if (p) session.mouse("mouseMoved", p.x, p.y, { button: e.buttons & 1 ? "left" : "none" });
  };
  const onWheel = (e: WheelEvent) => {
    const p = toPage(e);
    if (p) session.mouse("mouseWheel", p.x, p.y, { deltaX: e.deltaX, deltaY: e.deltaY });
  };

  return (
    // nodrag/nowheel/nopan: con el control, la página recibe el mouse y la rueda, no el lienzo.
    // biome-ignore lint/a11y/noStaticElementInteractions: es la página remota; el teclado va por onKeyDown.
    <div
      ref={area}
      tabIndex={snap.control ? 0 : -1}
      className={`lenz-browser-page nodrag nopan absolute inset-0 bg-navy-975 outline-none ${snap.control ? "nowheel cursor-default shadow-[inset_0_0_0_2px_var(--color-warn)]" : ""}`}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerMove={snap.control ? onMove : undefined}
      onWheel={snap.control ? onWheel : undefined}
      onContextMenu={(e) => snap.control && e.preventDefault()}
      onKeyDown={(e) => {
        // Con el control, las teclas son de la página: ni atajos del lienzo ni Esc del foco.
        if (!snap.control) return;
        e.stopPropagation();
        if (session.key(e)) e.preventDefault();
      }}
      onPaste={(e) => {
        if (!snap.control) return;
        e.preventDefault();
        session.insertText(e.clipboardData.getData("text/plain"));
      }}
    >
      {snap.frame && (
        <img
          ref={img}
          src={snap.frame}
          alt=""
          draggable={false}
          className="pointer-events-none size-full select-none object-contain object-top"
        />
      )}
    </div>
  );
}
