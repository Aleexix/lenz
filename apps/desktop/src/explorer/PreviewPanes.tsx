import { type MouseEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/i18n/i18n";
import { readImage } from "@/lib/ipc";
import {
  dirName,
  HEADING_PREFIX,
  imageMime,
  isExternal,
  renderMarkdown,
  resolveLocal,
  slug,
} from "./preview";

/** Blob URL de una imagen local (la pide al daemon). Se libera al desmontar o cambiar. */
function useImageUrl(path: string, version: number) {
  const [state, setState] = useState<{ url: string | null; error: string | null; size: number }>({
    url: null,
    error: null,
    size: 0,
  });
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    // `version` (la fecha de modificación) fuerza a recargar si cambió en disco.
    void version;
    // Mientras llega la nueva, no se muestra la anterior (su URL ya se liberó).
    setState({ url: null, error: null, size: 0 });
    readImage(path)
      .then((bytes) => {
        if (cancelled) return;
        url = URL.createObjectURL(new Blob([bytes], { type: imageMime(path) ?? "" }));
        setState({ url, error: null, size: bytes.byteLength });
      })
      .catch((error) => {
        if (!cancelled) setState({ url: null, error: String(error), size: 0 });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, version]);
  return state;
}

const formatSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** Una imagen del explorador: ajustada a la ventana o a tamaño real (clic para alternar). */
export function ImagePreview({ path, modified }: { path: string; modified: number }) {
  const t = useT().explorer.image;
  const { url, error, size } = useImageUrl(path, modified);
  const [actual, setActual] = useState(false);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

  if (error) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-ice/50 text-sm">
        {t.failed(error)}
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <div className="lenz-checker min-h-0 flex-1 overflow-auto">
        {url && (
          <button
            type="button"
            onClick={() => setActual((v) => !v)}
            title={actual ? t.fit : t.actual}
            className={`flex min-h-full min-w-full p-4 ${
              actual
                ? "cursor-zoom-out items-start justify-start"
                : "cursor-zoom-in items-center justify-center"
            }`}
          >
            <img
              src={url}
              alt=""
              onLoad={(e) =>
                setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
              }
              className={actual ? "max-w-none" : "max-h-full max-w-full object-contain"}
            />
          </button>
        )}
      </div>
      <div className="flex h-6 shrink-0 items-center gap-3 border-navy-800 border-t px-2.5 font-mono text-[10.5px] text-ice/60">
        {dims ? (
          <>
            <span>
              {dims.w} × {dims.h} px
            </span>
            <span>{formatSize(size)}</span>
          </>
        ) : (
          <span>{t.loading}</span>
        )}
        <span className="ml-auto">
          {actual ? t.actualSize : t.fitted} · {t.clickToChange}
        </span>
      </div>
    </div>
  );
}

type MarkdownPreviewProps = {
  text: string;
  path: string;
  root: string | null;
  /** Abrir un archivo local enlazado desde el Markdown. */
  onOpen: (path: string) => void;
};

/** Markdown renderizado, con las imágenes locales y los enlaces a otros archivos funcionando. */
export function MarkdownPreview({ text, path, root, onOpen }: MarkdownPreviewProps) {
  const t = useT().explorer;
  // Mientras se escribe, el render va un paso atrás para no trabar el editor.
  const deferred = useDeferredValue(text);
  const html = useMemo(() => renderMarkdown(deferred), [deferred]);
  const hostRef = useRef<HTMLDivElement>(null);
  /** Imágenes ya pedidas (o en camino): una sola carga por archivo, aunque se escriba rápido. */
  const loads = useRef(new Map<string, Promise<string>>());
  const urls = useRef(new Map<string, string>());
  const [notice, setNotice] = useState<string | null>(null);
  const dir = dirName(path);

  // Liberar las imágenes al cerrar.
  useEffect(() => {
    const cache = urls.current;
    const pending = loads.current;
    return () => {
      for (const url of cache.values()) URL.revokeObjectURL(url);
      cache.clear();
      pending.clear();
    };
  }, []);

  // Imágenes locales: se piden al daemon (se recuerdan para no recargarlas en cada tecla).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `html` cambia el DOM a revisar.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    for (const img of host.querySelectorAll<HTMLImageElement>("img[data-lenz-src]")) {
      const target = resolveLocal(dir, img.dataset.lenzSrc ?? "", root);
      if (!target) continue;
      const known = urls.current.get(target);
      if (known) {
        img.src = known;
        continue;
      }
      let load = loads.current.get(target);
      if (!load) {
        load = readImage(target).then((bytes) => {
          const url = URL.createObjectURL(new Blob([bytes], { type: imageMime(target) ?? "" }));
          urls.current.set(target, url);
          return url;
        });
        // Si falla, se puede volver a intentar en el próximo render.
        load.catch(() => loads.current.delete(target));
        loads.current.set(target, load);
      }
      load
        .then((url) => {
          if (!cancelled) img.src = url;
        })
        .catch(() => {
          if (!cancelled) img.classList.add("lenz-md-broken");
        });
    }
    return () => {
      cancelled = true;
    };
  }, [html, dir, root]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 2500);
    return () => window.clearTimeout(id);
  }, [notice]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const link = (e.target as HTMLElement).closest("a");
    const href = link?.getAttribute("href");
    if (!href) return;
    e.preventDefault();
    if (href.startsWith("#")) {
      let id = href.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {}
      hostRef.current
        ?.querySelector(`[id="${CSS.escape(HEADING_PREFIX + slug(id))}"]`)
        ?.scrollIntoView({ block: "start" });
      return;
    }
    if (isExternal(href)) {
      void navigator.clipboard
        .writeText(href)
        .then(() => setNotice(t.linkCopied(href)))
        .catch(() => setNotice(href));
      return;
    }
    const target = resolveLocal(dir, href, root);
    if (target) onOpen(target);
  };

  return (
    <div className="relative h-full">
      {/* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: los enlaces de adentro ya se activan con el teclado; aquí solo se intercepta su clic. */}
      <div
        ref={hostRef}
        onClick={onClick}
        className="lenz-md h-full overflow-auto px-6 py-5"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: el HTML pasa por DOMPurify en renderMarkdown.
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {notice && (
        <output className="lenz-toast absolute right-3 bottom-3 max-w-[80%] truncate rounded-lg border border-electric-400/30 bg-navy-900/95 px-3 py-1.5 text-[11.5px] text-ice/85 shadow-lg">
          {notice}
        </output>
      )}
    </div>
  );
}
