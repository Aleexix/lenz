import { useEffect, useState } from "react";
import { alertAgentState, watchSessionExits } from "@/agents/alerts";
import { Button } from "@/components/ui/Button";
import { Tooltips } from "@/components/ui/Tooltips";
import { HomeScreen } from "@/home/HomeScreen";
import { useT } from "@/i18n/i18n";
import {
  appWindow,
  getAppVersion,
  hasBackend,
  onAgentState,
  onDaemonDisconnected,
} from "@/lib/ipc";
import { syncAppearance } from "@/settings/apply-appearance";
import { resolveStartView } from "@/settings/persistence";
import { useCanvasBackgroundStore } from "@/stores/canvas-background-store";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useWelcomeStore } from "@/stores/welcome-store";
import { useWorkspaceStore } from "@/stores/workspace-store";
import { detectShells } from "@/terminal/shells";
import { Welcome } from "@/welcome/Welcome";
import { AppUpdateNotice } from "./AppUpdateNotice";
import { DaemonUpdateNotice } from "./DaemonUpdateNotice";
import { PerfOverlay } from "./PerfOverlay";
import { TitleBar } from "./TitleBar";
import { Workspace } from "./Workspace";

/** Arranca en la pantalla de inicio; la flecha lleva a la pantalla de trabajo. */
export function App() {
  const t = useT();
  const language = useSettingsStore((s) => s.settings.language);
  const backend = hasBackend();
  const [version, setVersion] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [entered, setEntered] = useState(false);
  const loadSessions = useSessionsStore((s) => s.load);
  const welcomeOpen = useWelcomeStore((s) => s.open);
  const firstRun = useSettingsStore((s) => s.loaded && !s.settings.welcomed);

  useEffect(() => {
    if (!backend) return;
    getAppVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
    // Conecta con el daemon; si se cae, se avisa abajo y se puede reconectar.
    void loadSessions();
    void useCanvasStore.getState().restore();
    void useSettingsStore.getState().restore();
    void useCanvasBackgroundStore.getState().restore();
    // Qué shells hay instaladas, para lanzar la elegida en Ajustes > Terminal.
    void detectShells();

    const unlisten = onDaemonDisconnected(() => setDisconnected(true));
    const unlistenAgents = onAgentState((session, state, agent, conversation, plan, tool) => {
      const before = useSessionsStore.getState().sessions.find((s) => s.id === session);
      useSessionsStore.getState().setAgentState(session, state, agent, conversation, plan, tool);
      if (before && before.agentState !== state) alertAgentState(session, state);
    });
    const stopExitAlerts = watchSessionExits();
    // Lo que se recordaba de sesiones que ya no existen se olvida (solo con la lista del daemon).
    const stopForget = useSessionsStore.subscribe((s, prev) => {
      if (s.status === "ready" && (s.sessions !== prev.sessions || prev.status !== "ready")) {
        useWorkspaceStore.getState().forget(s.sessions.map((x) => x.id));
      }
    });
    return () => {
      void unlisten.then((fn) => fn());
      void unlistenAgents.then((fn) => fn());
      stopExitAlerts();
      stopForget();
    };
  }, [backend, loadSessions]);

  // Tema, modo y acento: se aplican al instante sobre toda la app.
  useEffect(
    () =>
      syncAppearance(
        (apply) => useSettingsStore.subscribe(apply),
        () => useSettingsStore.getState().settings,
      ),
    [],
  );

  // F11 entra y sale de la pantalla completa, como en el navegador (la app arranca en ella).
  // Tecla fija, sin modificador: F11 no la usan los programas de la terminal. En fase de captura
  // para que no llegue a xterm.
  useEffect(() => {
    if (!hasBackend()) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F11" || e.repeat) return;
      e.preventDefault();
      e.stopPropagation();
      void appWindow.toggleFullscreen().catch(() => {});
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // El idioma de la página sigue al de la app (lectores de pantalla, corrector).
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Instalación nueva: la bienvenida sale una vez, cuando ya llegaron los ajustes del daemon.
  useEffect(() => {
    if (backend && firstRun) useWelcomeStore.getState().show();
  }, [backend, firstRun]);

  // Se entra en la vista elegida en Ajustes > General.
  const enter = () => {
    useWorkspaceStore.getState().setView(resolveStartView(useSettingsStore.getState().settings));
    setEntered(true);
  };

  // Al terminar la bienvenida se vuelve al inicio (el océano).
  const finishWelcome = () => {
    useSettingsStore.getState().update({ welcomed: true });
    useWelcomeStore.getState().close();
    setEntered(false);
  };

  const reconnect = () => {
    setDisconnected(false);
    void loadSessions();
  };

  return (
    <div className="relative h-full">
      {/* El inicio ocupa toda la ventana; la barra de título flota encima, transparente. */}
      <main className="relative h-full">
        {entered ? <Workspace /> : <HomeScreen version={version} onEnter={enter} />}

        {!disconnected && <DaemonUpdateNotice />}
        <AppUpdateNotice />
        {disconnected && (
          <div className="absolute inset-x-0 top-11 z-40 flex items-center justify-center gap-3 bg-navy-800/90 px-4 py-2 text-xs">
            <span>{t.app.daemonLost}</span>
            <Button variant="ghost" onClick={reconnect}>
              {t.app.reconnect}
            </Button>
          </div>
        )}
      </main>
      {/* Solo en el inicio: en el espacio de trabajo la barra superior ya arrastra la ventana, y
      esta franja invisible taparía sus botones. */}
      {!entered && <TitleBar />}
      {welcomeOpen && <Welcome onDone={finishWelcome} />}
      <PerfOverlay />
      <Tooltips />
    </div>
  );
}
