//! Navegador del agente (ADR 0015): un Edge o Chrome aparte por cada nodo Navegador del lienzo,
//! sin ventana, con su propio perfil y el puerto de depuración (CDP) abierto solo en 127.0.0.1.
//!
//! La UI se conecta al CDP para ver la página (screencast) y usarla; Claude Code, con el MCP de
//! Playwright apuntando al mismo puerto (`--mcp-config`, ver [`BrowserManager::start`]).

use std::collections::HashMap;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use anyhow::{bail, Context};
use lenz_protocol::BrowserInfo;

/// Cuánto se espera a que el navegador abra su puerto de depuración.
const START_TIMEOUT: Duration = Duration::from_secs(15);

/// Orígenes de la app que pueden abrir el WebSocket del CDP: el de desarrollo (Vite), el de
/// Windows y el de macOS. Una página web cualquiera no puede (Chrome revisa el `Origin`).
const APP_ORIGINS: &str = "http://localhost:1420,http://tauri.localhost,tauri://localhost";

/// Tamaño de la ventana (invisible) del navegador: lo que ve el agente y lo que llega a la UI.
const WINDOW_SIZE: &str = "1280,800";

/// Nombre del servidor MCP en Claude Code: sus herramientas salen como `mcp__lenz-browser__…`.
const MCP_NAME: &str = "lenz-browser";

struct Running {
    child: Child,
    info: BrowserInfo,
}

/// Los navegadores abiertos, por id del nodo del lienzo.
#[derive(Default)]
pub struct BrowserManager {
    running: Mutex<HashMap<String, Running>>,
    /// Puerto de cada navegador mientras vive el daemon: el mismo aunque se cierre y se vuelva a
    /// abrir, así el MCP de Claude (que lo tiene en su configuración) lo sigue encontrando.
    ports: Mutex<HashMap<String, u16>>,
    /// Navegadores que está usando el usuario ("Tomar el control"): el agente espera.
    controlled: Mutex<std::collections::HashSet<String>>,
}

/// Id del navegador de una sesión: el que abre su Claude (y el del nodo que lo muestra).
pub fn session_browser_id(session: &str) -> String {
    format!("browser-{session}")
}

impl BrowserManager {
    /// Marca (o desmarca) que el usuario está usando el navegador `id`.
    pub fn set_control(&self, id: &str, control: bool) {
        let mut set = self.controlled.lock().unwrap();
        if control {
            set.insert(id.to_owned());
        } else {
            set.remove(id);
        }
    }

    /// ¿Lo está usando el usuario?
    pub fn is_controlled(&self, id: &str) -> bool {
        self.controlled.lock().unwrap().contains(id)
    }

    /// El puerto de `id`: el que ya tenía o uno libre (sin abrir el navegador).
    pub fn reserve(&self, id: &str) -> anyhow::Result<u16> {
        check_id(id)?;
        let mut ports = self.ports.lock().unwrap();
        if let Some(port) = ports.get(id) {
            return Ok(*port);
        }
        let port = free_port()?;
        ports.insert(id.to_owned(), port);
        Ok(port)
    }

    /// Abre el navegador `id` (o devuelve el que ya está abierto). Bloqueante: espera a que el
    /// navegador abra su puerto.
    pub fn start(&self, id: &str) -> anyhow::Result<BrowserInfo> {
        self.start_fresh(id).map(|(info, _)| info)
    }

    /// Como [`Self::start`], y dice si lo abrió ahora (`true`) o ya estaba abierto.
    pub fn start_fresh(&self, id: &str) -> anyhow::Result<(BrowserInfo, bool)> {
        check_id(id)?;
        let mut running = self.running.lock().unwrap();
        if let Some(r) = running.get_mut(id) {
            if r.child.try_wait().ok().flatten().is_none() {
                return Ok((r.info.clone(), false));
            }
            running.remove(id);
        }
        let exe = find_browser().context(
            "no se encontró Microsoft Edge ni Google Chrome: instala uno para usar el navegador",
        )?;
        let dir = root().join(id);
        let profile = dir.join("profile");
        std::fs::create_dir_all(&profile).context("crear el perfil del navegador")?;
        let port = self.reserve(id)?;
        let child = launch(&exe, &profile, port)?;
        let mut started = Running {
            child,
            info: BrowserInfo {
                id: id.to_owned(),
                ws_url: String::new(),
                port,
                mcp_config: String::new(),
                browser: browser_name(&exe),
            },
        };
        match wait_ws_url(&mut started.child, port) {
            Ok(ws) => started.info.ws_url = ws,
            Err(e) => {
                let _ = started.child.kill();
                return Err(e);
            }
        }
        let config = dir.join("mcp.json");
        std::fs::write(&config, mcp_config(port)).context("escribir la configuración del MCP")?;
        started.info.mcp_config = config.to_string_lossy().into_owned();
        tracing::info!(id, port, browser = %started.info.browser, "navegador abierto");
        let info = started.info.clone();
        running.insert(id.to_owned(), started);
        Ok((info, true))
    }

    /// Cierra el navegador `id`. `forget`: borra también su perfil (el nodo se quitó del lienzo).
    pub fn stop(&self, id: &str, forget: bool) -> anyhow::Result<()> {
        check_id(id)?;
        self.set_control(id, false);
        if let Some(mut r) = self.running.lock().unwrap().remove(id) {
            let _ = r.child.kill();
            let _ = r.child.wait();
            tracing::info!(id, "navegador cerrado");
        }
        if forget {
            // El proceso puede tardar un momento en soltar los archivos del perfil.
            let dir = root().join(id);
            for _ in 0..10 {
                if !dir.exists() || std::fs::remove_dir_all(&dir).is_ok() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(200));
            }
        }
        Ok(())
    }

    /// Cierra todos (al apagarse el daemon). Los perfiles quedan para la próxima vez.
    pub fn stop_all(&self) {
        for (_, mut r) in self.running.lock().unwrap().drain() {
            let _ = r.child.kill();
            let _ = r.child.wait();
        }
    }
}

/// Los ids salen de la UI y forman una carpeta: solo letras, números, `-` y `_`.
fn check_id(id: &str) -> anyhow::Result<()> {
    let ok = !id.is_empty()
        && id.len() <= 80
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !ok {
        bail!("id de navegador no válido: {id:?}");
    }
    Ok(())
}

fn root() -> PathBuf {
    lenz_protocol::paths::data_dir().join("browsers")
}

/// Un puerto libre de 127.0.0.1. Fijo (y no `--remote-debugging-port=0`) para poder escribirlo en
/// la configuración del MCP antes de que Claude arranque.
fn free_port() -> anyhow::Result<u16> {
    let listener = TcpListener::bind("127.0.0.1:0").context("buscar un puerto libre")?;
    Ok(listener.local_addr()?.port())
}

fn launch(exe: &Path, profile: &Path, port: u16) -> anyhow::Result<Child> {
    // Si quedó de una ejecución anterior, se leería un puerto viejo.
    let _ = std::fs::remove_file(profile.join("DevToolsActivePort"));
    let mut cmd = Command::new(exe);
    cmd.arg("--headless=new")
        .arg(format!("--remote-debugging-port={port}"))
        .arg("--remote-debugging-address=127.0.0.1")
        .arg(format!("--remote-allow-origins={APP_ORIGINS}"))
        .arg(format!("--user-data-dir={}", profile.display()))
        .arg(format!("--window-size={WINDOW_SIZE}"))
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg("--disable-sync")
        .arg("--disable-features=Translate,msEdgeSidebarV2,msHubApps")
        .arg("about:blank")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
        .with_context(|| format!("abrir {}", exe.display()))
}

/// Espera el archivo `DevToolsActivePort` del perfil (puerto y ruta del WebSocket del navegador).
fn wait_ws_url(child: &mut Child, port: u16) -> anyhow::Result<String> {
    let started = Instant::now();
    loop {
        if let Ok(Some(status)) = child.try_wait() {
            bail!("el navegador se cerró al abrir ({status})");
        }
        // El navegador escribe el archivo al abrir el puerto; también se puede preguntar al puerto.
        if let Some(path) = ws_path(port) {
            return Ok(format!("ws://127.0.0.1:{port}{path}"));
        }
        if started.elapsed() > START_TIMEOUT {
            bail!("el navegador no abrió su puerto de depuración");
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

/// Ruta del WebSocket del navegador, de `GET /json/version` (sin dependencias HTTP: es local).
fn ws_path(port: u16) -> Option<String> {
    use std::io::{Read, Write};
    let mut stream = std::net::TcpStream::connect_timeout(
        &([127, 0, 0, 1], port).into(),
        Duration::from_millis(300),
    )
    .ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    let request = format!(
        "GET /json/version HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).ok()?;
    // El CDP deja la conexión abierta aunque se pida cerrarla: se lee hasta tener el JSON entero,
    // sin esperar a que la cierre.
    let mut body = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                body.extend_from_slice(&chunk[..n]);
                if let Some(path) = parse_ws_path(&String::from_utf8_lossy(&body)) {
                    return Some(path);
                }
            }
        }
    }
    parse_ws_path(&String::from_utf8_lossy(&body))
}

fn parse_ws_path(response: &str) -> Option<String> {
    let json = &response[response.find('{')?..];
    let value: serde_json::Value = serde_json::from_str(json).ok()?;
    let url = value.get("webSocketDebuggerUrl")?.as_str()?;
    let path = &url[url.find("/devtools/")?..];
    Some(path.to_owned())
}

/// Configuración para `claude --mcp-config` con el MCP del navegador "dormido" (`--browser-mcp`,
/// ver `browser_mcp.rs`): Claude tiene las herramientas desde el principio y el navegador se abre
/// la primera vez que usa una. La lleva cada Claude que se abre en Lenz.
pub fn lazy_mcp_config() -> anyhow::Result<PathBuf> {
    let exe = crate::claude_limits::stable_exe()?;
    let config = serde_json::json!({
        "mcpServers": {
            MCP_NAME: { "command": exe.to_string_lossy(), "args": [crate::browser_mcp::FLAG] }
        }
    });
    let path = root().join("lenz-mcp.json");
    std::fs::create_dir_all(root())?;
    let text = serde_json::to_string_pretty(&config)?;
    if std::fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) {
        std::fs::write(&path, text).context("escribir la configuración del MCP")?;
    }
    Ok(path)
}

static USER_MCP: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// ¿Ya está el MCP del navegador en todas las cuentas de Claude? Entonces cualquier `claude`
/// (también el que el usuario escribe en una shell de Lenz) lo trae.
pub fn user_mcp_registered() -> bool {
    USER_MCP.load(std::sync::atomic::Ordering::Relaxed)
}

/// Registra el MCP del navegador en cada cuenta de Claude Code, en el ámbito de usuario, con el
/// propio `claude mcp add` (así Claude cuida su archivo). Fuera de Lenz el MCP no tiene
/// herramientas (no hay sesión): no molesta. Se llama al arrancar el daemon, en otro hilo.
pub fn register_user_mcp() {
    let Some(claude) = crate::pty::find_command("claude") else {
        return;
    };
    let Ok(exe) = crate::claude_limits::stable_exe() else {
        return;
    };
    let exe = exe.to_string_lossy().into_owned();
    let default = dirs::home_dir().map(|h| h.join(".claude"));
    let mut all = true;
    for account in crate::claude_accounts::discover() {
        let run = |args: &[&str]| -> Option<std::process::Output> {
            let mut cmd = claude_command(&claude);
            cmd.args(args).stdin(Stdio::null());
            if Some(&account.dir) != default.as_ref() {
                cmd.env("CLAUDE_CONFIG_DIR", &account.dir);
            }
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x0800_0000);
            }
            cmd.output().ok()
        };
        let has = run(&["mcp", "get", MCP_NAME]).is_some_and(|o| {
            o.status.success() && String::from_utf8_lossy(&o.stdout).contains(&exe)
        });
        if has {
            continue;
        }
        let _ = run(&["mcp", "remove", "--scope", "user", MCP_NAME]);
        let added = run(&[
            "mcp",
            "add",
            "--scope",
            "user",
            MCP_NAME,
            "--",
            &exe,
            crate::browser_mcp::FLAG,
        ])
        .is_some_and(|o| o.status.success());
        if !added {
            tracing::warn!(account = %account.dir.display(), "no se pudo registrar el MCP del navegador");
            all = false;
        }
    }
    USER_MCP.store(all, std::sync::atomic::Ordering::Relaxed);
    tracing::info!(all, "MCP del navegador en las cuentas de Claude");
}

/// `claude` es un `.exe` o, instalado con npm en Windows, un `.cmd` (se abre con `cmd /c`).
fn claude_command(path: &Path) -> Command {
    let is_cmd = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"));
    if is_cmd {
        let mut cmd = Command::new("cmd");
        cmd.arg("/c").arg(path);
        cmd
    } else {
        Command::new(path)
    }
}

/// Abre `url` en el navegador de siempre del usuario (solo http y https).
pub fn open_external(url: &str) -> anyhow::Result<()> {
    let ok = (url.starts_with("http://") || url.starts_with("https://"))
        && !url
            .chars()
            .any(|c| c.is_whitespace() || c == '"' || c == '^' || c == '&' || c == '|');
    if !ok {
        bail!("dirección no válida: {url:?}");
    }
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", url]);
        c.creation_flags(0x0800_0000);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(url);
        c
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(url);
        c
    };
    cmd.spawn().context("abrir el navegador")?;
    Ok(())
}

/// Comando del MCP de Playwright conectado al navegador del puerto `port`.
pub fn playwright_command(port: u16) -> (String, Vec<String>) {
    let endpoint = format!("http://127.0.0.1:{port}");
    let mut args: Vec<String> = ["-y", "@playwright/mcp@latest", "--cdp-endpoint", &endpoint]
        .map(String::from)
        .to_vec();
    // En Windows `npx` es un `.cmd`: se abre a través de `cmd /c`.
    if cfg!(windows) {
        args.splice(0..0, ["/c".to_owned(), "npx".to_owned()]);
        ("cmd".into(), args)
    } else {
        ("npx".into(), args)
    }
}

/// Configuración para `claude --mcp-config`: el MCP de Playwright conectado a este navegador.
fn mcp_config(port: u16) -> String {
    let endpoint = format!("http://127.0.0.1:{port}");
    let args = ["-y", "@playwright/mcp@latest", "--cdp-endpoint", &endpoint];
    // En Windows `npx` es un `.cmd`: Claude Code lo abre a través de `cmd /c`.
    let (command, args): (&str, Vec<&str>) = if cfg!(windows) {
        ("cmd", [&["/c", "npx"][..], &args[..]].concat())
    } else {
        ("npx", args.to_vec())
    };
    let config = serde_json::json!({
        "mcpServers": { MCP_NAME: { "command": command, "args": args } }
    });
    serde_json::to_string_pretty(&config).unwrap_or_default()
}

fn browser_name(exe: &Path) -> String {
    let name = exe.to_string_lossy().to_lowercase();
    if name.contains("edge") {
        "Edge".into()
    } else if name.contains("brave") {
        "Brave".into()
    } else if name.contains("chromium") {
        "Chromium".into()
    } else {
        "Chrome".into()
    }
}

/// Edge primero en Windows (viene con el sistema), Chrome primero en macOS.
fn find_browser() -> Option<PathBuf> {
    candidates().into_iter().find(|p| p.is_file())
}

#[cfg(windows)]
fn candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    let roots: Vec<PathBuf> = ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"]
        .iter()
        .filter_map(|v| std::env::var_os(v).map(PathBuf::from))
        .collect();
    for rel in [
        ["Microsoft", "Edge", "Application", "msedge.exe"],
        ["Google", "Chrome", "Application", "chrome.exe"],
        ["BraveSoftware", "Brave-Browser", "Application", "brave.exe"],
    ] {
        for root in &roots {
            out.push(rel.iter().fold(root.clone(), |p, part| p.join(part)));
        }
    }
    out
}

#[cfg(target_os = "macos")]
fn candidates() -> Vec<PathBuf> {
    let apps = [
        "Google Chrome.app/Contents/MacOS/Google Chrome",
        "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "Brave Browser.app/Contents/MacOS/Brave Browser",
        "Chromium.app/Contents/MacOS/Chromium",
    ];
    let mut roots = vec![PathBuf::from("/Applications")];
    if let Some(home) = dirs::home_dir() {
        roots.push(home.join("Applications"));
    }
    roots
        .iter()
        .flat_map(|r| apps.iter().map(move |a| r.join(a)))
        .collect()
}

#[cfg(not(any(windows, target_os = "macos")))]
fn candidates() -> Vec<PathBuf> {
    [
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/microsoft-edge",
    ]
    .iter()
    .map(PathBuf::from)
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_websocket_path_from_json_version() {
        let response = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{\n \"Browser\": \"Edg/131\",\n \"webSocketDebuggerUrl\": \"ws://127.0.0.1:9222/devtools/browser/abc-123\"\n}";
        assert_eq!(
            parse_ws_path(response).as_deref(),
            Some("/devtools/browser/abc-123")
        );
        assert_eq!(parse_ws_path("HTTP/1.1 404 Not Found\r\n\r\n"), None);
    }

    #[test]
    fn rejects_ids_that_are_not_a_plain_folder_name() {
        assert!(check_id("browser-a1B2_c3").is_ok());
        for bad in ["", "../x", "a/b", "a\\b", "c:", "con fin"] {
            assert!(check_id(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn mcp_config_points_playwright_at_the_port() {
        let config: serde_json::Value = serde_json::from_str(&mcp_config(9333)).unwrap();
        let server = &config["mcpServers"][MCP_NAME];
        let args: Vec<&str> = server["args"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| a.as_str().unwrap())
            .collect();
        assert!(args.contains(&"@playwright/mcp@latest"));
        assert_eq!(args.last(), Some(&"http://127.0.0.1:9333"));
        if cfg!(windows) {
            assert_eq!(server["command"], "cmd");
            assert_eq!(&args[..2], &["/c", "npx"]);
        } else {
            assert_eq!(server["command"], "npx");
        }
    }
}

#[cfg(test)]
mod live {
    /// Abre de verdad un navegador (Edge o Chrome del equipo). `cargo test -- --ignored live`.
    #[test]
    #[ignore]
    fn live_opens_and_closes_a_browser() {
        let dir = std::env::temp_dir().join(format!("lenz-browser-{}", std::process::id()));
        std::env::set_var(lenz_protocol::paths::DATA_DIR_ENV, &dir);
        let manager = super::BrowserManager::default();
        let started = std::time::Instant::now();
        let info = manager.start("live-test").expect("abre");
        eprintln!("abierto en {:?}: {info:?}", started.elapsed());
        assert!(info.ws_url.starts_with("ws://127.0.0.1:"));
        manager.stop("live-test", true).unwrap();
        let _ = std::fs::remove_dir_all(dir);
    }
}
