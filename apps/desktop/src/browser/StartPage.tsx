import { useState } from "react";
import { PROVIDERS, ProviderLogo } from "@/canvas/ProviderLogo";
import { useTerminalIdentity } from "@/canvas/use-terminal-identity";
import { BrandMark } from "@/components/ui/BrandMark";
import { useT } from "@/i18n/i18n";
import type { BrowserSession } from "./browser-session";

/** La sesión de la terminal que abrió este navegador (`browser-<sesión>`), si es de una. */
const sessionOf = (id: string) => {
  const rest = id.startsWith("browser-") ? id.slice("browser-".length) : "";
  return /^s\d+-\d+$/.test(rest) ? rest : "";
};

/**
 * Inicio del navegador (mientras no abrió ninguna página): la marca, una línea para escribir la
 * dirección y los agentes que pueden manejarlo, con el que lo usa encendido.
 */
export function StartPage({ id, session }: { id: string; session: BrowserSession }) {
  const t = useT();
  const m = t.canvas.browser;
  const identity = useTerminalIdentity(sessionOf(id), "");
  const active = identity.provider && PROVIDERS[identity.provider] ? identity.provider : null;
  const [draft, setDraft] = useState("");
  return (
    <div className="nodrag absolute inset-0 flex flex-col items-center justify-center gap-7 bg-navy-975 px-6">
      <BrandMark className="w-11 text-ice opacity-90" />
      <form
        className="flex w-full max-w-[420px] items-center gap-2.5 border-navy-800 border-b pb-2.5 focus-within:border-ice/30"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) session.navigate(draft);
        }}
      >
        <input
          className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[15px] text-ice outline-none placeholder:text-ice/35"
          aria-label={m.address}
          placeholder={m.startPlaceholder}
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      </form>
      <div className="flex items-center gap-3">
        <div className="flex gap-2">
          {Object.keys(PROVIDERS).map((p) => (
            <span
              key={p}
              title={PROVIDERS[p]?.name}
              className={`grid size-7 place-items-center rounded-full border ${p === active ? "" : "border-navy-800 opacity-35 grayscale"}`}
              style={p === active ? { borderColor: PROVIDERS[p]?.color } : undefined}
            >
              <ProviderLogo provider={p} size={14} />
            </span>
          ))}
        </div>
        <span className="text-ice/55 text-small">
          {active ? (
            <>
              <span className="text-ice">{PROVIDERS[active]?.name}</span> {m.drives}
            </>
          ) : (
            m.noAgent
          )}
        </span>
      </div>
    </div>
  );
}
