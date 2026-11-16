import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { HomeScreen } from "@/home/HomeScreen";
import { getAppVersion, hasBackend, onDaemonDisconnected } from "@/lib/ipc";
import { useCanvasStore } from "@/stores/canvas-store";
import { useSessionsStore } from "@/stores/sessions-store";
import { TitleBar } from "./TitleBar";
import { Workspace } from "./Workspace";

/** Arranca en la pantalla de inicio; la flecha lleva a la pantalla de trabajo. */
export function App() {
  const backend = hasBackend();
  const [version, setVersion] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [entered, setEntered] = useState(false);
  const loadSessions = useSessionsStore((s) => s.load);

  useEffect(() => {
    if (!backend) return;
    getAppVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
    // Conecta con el daemon; si se cae, se avisa abajo y se puede reconectar.
    void loadSessions();
    void useCanvasStore.getState().restore();

    const unlisten = onDaemonDisconnected(() => setDisconnected(true));
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [backend, loadSessions]);

  const reconnect = () => {
    setDisconnected(false);
    void loadSessions();
  };

  return (
    <div className="relative h-full">
      {/* El inicio ocupa toda la ventana; la barra de título flota encima, transparente. */}
      <main className="relative h-full">
        {entered ? (
          <Workspace />
        ) : (
          <HomeScreen version={version} onEnter={() => setEntered(true)} />
        )}

        {disconnected && (
          <div className="absolute inset-x-0 top-11 z-40 flex items-center justify-center gap-3 bg-navy-800/90 px-4 py-2 font-mono text-xs">
            <span>Se perdió la conexión con lenz-daemon.</span>
            <Button variant="ghost" onClick={reconnect}>
              Reconectar
            </Button>
          </div>
        )}
      </main>
      <TitleBar />
    </div>
  );
}
