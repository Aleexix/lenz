import { CircleAlert, CircleCheck, CircleX, LoaderCircle, SquareTerminal } from "lucide-react";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import type { TabStatus } from "@/terminal/tab-status";

/**
 * Junto al nombre, el estado del agente con su propia forma (se entiende sin ver el color): girando
 * mientras trabaja, "!" si te necesita, check si terminó, ✕ si falló.
 */
export function StatusMark({ status, label }: { status: TabStatus; label: string }) {
  const common = { role: "img", "aria-label": label, strokeWidth: 2.25 } as const;
  if (status === "working") {
    return (
      <LoaderCircle
        {...common}
        className="size-[13px] flex-none animate-spin text-electric-400 motion-reduce:animate-none"
      />
    );
  }
  if (status === "needsInput") {
    return <CircleAlert {...common} className="size-[13px] flex-none text-warn" />;
  }
  if (status === "done")
    return <CircleCheck {...common} className="size-[13px] flex-none text-ok" />;
  return <CircleX {...common} className="size-[13px] flex-none text-err" />;
}

/** Ícono de una terminal: el logo del agente, o el de una shell. */
export function TabIcon({ provider, dim }: { provider: string | null; dim: boolean }) {
  if (provider) {
    return <ProviderLogo provider={provider} size={13} className={dim ? "opacity-60" : ""} />;
  }
  return (
    <SquareTerminal
      aria-hidden="true"
      strokeWidth={2}
      className={`size-[14px] flex-none ${dim ? "text-ice/60" : "text-ice"}`}
    />
  );
}
