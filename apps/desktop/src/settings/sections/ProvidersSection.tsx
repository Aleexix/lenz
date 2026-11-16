import { useState } from "react";
import { ProviderLogo } from "@/canvas/ProviderLogo";
import { Button } from "@/components/ui/Button";
import { PlusIcon } from "@/components/ui/icons";
import { fieldClass, SectionHeader, SelectField } from "../SettingsControls";

const WORKDIRS = [
  { value: "project", label: "Carpeta del proyecto (o su worktree)" },
  { value: "fixed", label: "Carpeta fija…" },
] as const;

/** Perfiles que heredan de otro proveedor (por ahora de muestra). */
const PROFILES = [
  { id: "zai", name: "z.ai", provider: "claude", detail: "perfil de Claude Code · 2 variables" },
  {
    id: "nvidia",
    name: "NVIDIA",
    provider: "claude",
    detail: "perfil de Claude Code · 2 variables",
  },
] as const;

const Chip = ({ tone, children }: { tone: "ok" | "info"; children: string }) => (
  <span
    className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] ${tone === "ok" ? "border-ok/35 bg-ok/12 text-ok" : "border-electric-400/30 bg-electric-400/10 text-electric-400"}`}
  >
    {children}
  </span>
);

const Dot = ({ label }: { label: string }) => (
  <span className="flex items-center gap-1.5">
    <span className="size-[7px] rounded-full bg-ok" />
    {label}
  </span>
);

/** Proveedores: los CLIs de agentes que Lenz puede lanzar. */
export function ProvidersSection() {
  const [command, setCommand] = useState("claude");
  const [args, setArgs] = useState("");
  const [workdir, setWorkdir] = useState("project");

  return (
    <section className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeader
          title="Proveedores"
          description="Los CLIs de agentes que Lenz puede lanzar. Cada perfil define comando, argumentos, variables y directorio."
        />
        <Button className="mb-3 flex items-center gap-1.5">
          <PlusIcon className="size-3.5" />
          Nuevo perfil
        </Button>
      </div>

      <div className="overflow-hidden rounded-xl border border-electric-400/30 bg-navy-900">
        <div className="flex items-center gap-3 border-electric-400/15 border-b px-4 py-3.5">
          <ProviderLogo provider="claude" size={22} />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-[14.5px]">Claude Code</div>
            <div className="font-mono text-[11.5px] text-ice/60">claude · encontrado en PATH</div>
          </div>
          <Chip tone="ok">listo</Chip>
          <Chip tone="info">predeterminado</Chip>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 p-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="provider-command" className="text-ice/70 text-xs">
              Comando
            </label>
            <input
              id="provider-command"
              className={`${fieldClass} font-mono`}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="provider-args" className="text-ice/70 text-xs">
              Argumentos
            </label>
            <input
              id="provider-args"
              className={`${fieldClass} font-mono`}
              placeholder="ninguno"
              value={args}
              onChange={(e) => setArgs(e.target.value)}
            />
          </div>
          <div className="col-span-2 flex flex-col gap-1.5">
            <label htmlFor="provider-workdir" className="text-ice/70 text-xs">
              Directorio de trabajo
            </label>
            <SelectField
              id="provider-workdir"
              options={WORKDIRS}
              value={workdir}
              onChange={setWorkdir}
              className="w-full"
            />
          </div>
          <div className="col-span-2 flex flex-col gap-1.5">
            <div className="text-ice/70 text-xs">Variables de entorno</div>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-electric-400/30 border-dashed px-3 py-2.5">
              <span className="text-[12.5px] text-ice/60">
                Sin variables. Usa la sesión de tu suscripción.
              </span>
              <Button variant="ghost">Agregar variable</Button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-electric-400/15 border-t bg-navy-975 px-4 py-3 text-[12.5px]">
          <Dot label="Hooks de estado instalados" />
          <Dot label="Límites del plan vía statusline" />
          <button
            type="button"
            className="ml-auto cursor-pointer bg-transparent text-[12.5px] text-electric-400 hover:text-ice"
          >
            Reinstalar hooks
          </button>
        </div>
      </div>

      <div className="flex flex-col overflow-hidden rounded-xl border border-electric-400/20">
        {PROFILES.map((p) => (
          <div
            key={p.id}
            className="flex items-center gap-3 border-electric-400/12 border-b px-4 py-3"
          >
            <ProviderLogo provider={p.provider} size={18} className="opacity-75" />
            <div className="min-w-0 flex-1">
              <div className="font-medium text-[13.5px]">{p.name}</div>
              <div className="font-mono text-[11px] text-ice/60">{p.detail}</div>
            </div>
            <Button variant="ghost">Editar</Button>
          </div>
        ))}
        <div className="flex items-center gap-3 px-4 py-3">
          <ProviderLogo provider="gemini" size={18} />
          <div className="min-w-0 flex-1">
            <div className="font-medium text-[13.5px]">Gemini CLI</div>
            <div className="font-mono text-[11px] text-warn">gemini · no se encontró en PATH</div>
          </div>
          <Button variant="ghost">Indicar ruta</Button>
        </div>
      </div>
    </section>
  );
}
