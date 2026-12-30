import { useId, useState } from "react";
import { CopyIcon, DoneIcon } from "@/components/ui/icons";
import { useT } from "@/i18n/i18n";
import { SectionHeader } from "../SettingsControls";

type Group = "plan" | "task" | "browser";

/** Color de la etiqueta de cada grupo (tokens del tema, como las categorías de Skills). */
const GROUP_TONE: Record<Group, string> = {
  task: "text-ok",
  plan: "text-electric-400",
  browser: "text-warn",
};

/**
 * Comandos de Lenz para el agente: lo que un Claude (o cualquier agente) puede usar dentro de
 * una terminal de Lenz. No se configuran: Lenz se los cuenta al agente al empezar. Una lista
 * como la de Skills; al abrir una fila se ve un ejemplo de lo que responde.
 */
export function CommandsSection() {
  const t = useT();
  const s = t.settings.commands;
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div>
      <SectionHeader title={s.title} description={s.description} />
      <ul className="m-0 list-none divide-y divide-navy-800 overflow-hidden rounded-xl border border-navy-800 bg-navy-950 p-0">
        {s.items.map((c) => (
          <Row
            key={c.command}
            {...c}
            open={openId === c.command}
            onToggle={() => setOpenId(openId === c.command ? null : c.command)}
          />
        ))}
      </ul>
      <p className="m-0 mt-3 text-pretty text-caption text-ice/50">{s.footer}</p>
    </div>
  );
}

type RowProps = {
  group: Group;
  command: string;
  text: string;
  copy: boolean;
  output?: string;
  open: boolean;
  onToggle: () => void;
};

function Row({ group, command, text, copy: copyable, output, open, onToggle }: RowProps) {
  const t = useT();
  const s = t.settings.commands;
  const detailsId = useId();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard
      .writeText(command)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      })
      .catch(() => {});
  };
  return (
    <li className={open ? "bg-navy-900/40" : undefined}>
      <div className="group flex items-center gap-2 pr-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={onToggle}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent py-2.5 pl-3.5 text-left text-ice transition-colors hover:bg-navy-900/60 focus-visible:outline-2 focus-visible:outline-electric-400 focus-visible:-outline-offset-2 motion-reduce:transition-none"
        >
          <svg
            viewBox="0 0 16 16"
            className={`size-3 flex-none text-ice/45 transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
            aria-hidden="true"
          >
            <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="truncate font-medium font-mono text-body">{command}</span>
              <span className={`flex-none text-caption ${GROUP_TONE[group]}`}>
                {s.groups[group]}
              </span>
            </span>
            {!open && <span className="block truncate text-caption text-ice/60">{text}</span>}
          </span>
        </button>
        {copyable && (
          <button
            type="button"
            onClick={copy}
            aria-label={s.copy(command)}
            title={s.copyLabel}
            className="grid size-6 flex-none cursor-pointer place-items-center rounded-md border-0 bg-transparent text-ice/50 opacity-0 transition-opacity hover:bg-ice/10 hover:text-ice focus-visible:opacity-100 group-hover:opacity-100 motion-reduce:transition-none"
          >
            {copied ? <DoneIcon className="size-3.5 text-ok" /> : <CopyIcon className="size-3.5" />}
          </button>
        )}
      </div>
      {open && (
        <div id={detailsId} className="flex flex-col gap-2.5 pr-4 pb-3.5 pl-[38px]">
          <p className="m-0 text-pretty text-body text-ice/70">{text}</p>
          {output && (
            <pre className="m-0 overflow-hidden whitespace-pre-wrap rounded-lg border border-navy-800 bg-navy-975 px-3 py-2 font-mono text-caption text-ice/60 leading-relaxed">
              {output}
            </pre>
          )}
        </div>
      )}
    </li>
  );
}
