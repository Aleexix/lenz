//! `lenz-daemon --browser-mcp`: el MCP del navegador que lleva cada Claude abierto en Lenz
//! (ADR 0015). Es un intermediario delante del MCP de Playwright:
//!
//! - Al arrancar le pide al daemon el puerto del navegador de su sesión (`LENZ_SESSION_ID`), sin
//!   abrirlo, y arranca Playwright apuntando a ese puerto. Claude ve las herramientas desde el
//!   principio, pero no se abre nada.
//! - Antes de cada `tools/call` le pide al daemon que el navegador esté abierto. La primera vez lo
//!   abre y la app muestra el nodo junto a la terminal de esa sesión.
//!
//! Los mensajes van y vienen tal cual (JSON-RPC, uno por línea).

use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};

use lenz_protocol::{paths, Request, Response, SessionId};
use serde_json::{json, Value};

use crate::{browser, hooks, plan_cli};

pub const FLAG: &str = "--browser-mcp";

pub fn run() -> i32 {
    // Fuera de Lenz (sin sesión) no hay navegador: un servidor sin herramientas.
    let Ok(session) = std::env::var("LENZ_SESSION_ID") else {
        serve_empty(None);
        return 0;
    };
    if let Ok(endpoint) = std::env::var(hooks::ENDPOINT_ENV) {
        std::env::set_var(paths::ENDPOINT_ENV, endpoint);
    }
    let session = SessionId(session);
    let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    else {
        return 1;
    };
    let ask = |start: bool| {
        runtime.block_on(plan_cli::send(Request::SessionBrowser {
            session: session.clone(),
            start,
        }))
    };
    let port = match ask(false) {
        Ok(Response::Browser(info)) => info.port,
        // Una terminal de un Lenz que todavía no tiene el navegador (otra versión instalada).
        Ok(_) | Err(_) => {
            serve_empty(Some(OLD_LENZ));
            return 0;
        }
    };

    let (program, args) = browser::playwright_command(port);
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let Ok(mut child) = cmd.spawn() else {
        eprintln!("lenz: no se pudo abrir npx (¿está Node instalado?)");
        serve_empty(Some(NO_NODE));
        return 1;
    };
    let mut to_child = child.stdin.take().expect("stdin del MCP");
    let from_child = child.stdout.take().expect("stdout del MCP");
    let out = Arc::new(Mutex::new(std::io::stdout()));

    // Playwright → Claude, tal cual.
    let out_child = out.clone();
    let pump = std::thread::spawn(move || {
        for line in BufReader::new(from_child).lines() {
            let Ok(line) = line else { break };
            let mut o = out_child.lock().unwrap();
            if writeln!(o, "{line}").and_then(|()| o.flush()).is_err() {
                break;
            }
        }
    });

    // Claude → Playwright. Antes de usar una herramienta, el navegador tiene que estar abierto.
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        if let Some(id) = tool_call_id(&line) {
            match ask(true) {
                Ok(Response::Browser(_)) => {
                    // La app muestra qué va a hacer; si es algo que se ve (un clic, escribir),
                    // espera un momento para que se alcance a leer antes de que pase.
                    let call = tool_call(&line);
                    let _ = runtime.block_on(plan_cli::send(Request::BrowserActivity {
                        session: session.clone(),
                        tool: call.tool.clone(),
                        target: call.target,
                        text: call.text,
                    }));
                    if is_visible_action(&call.tool) {
                        std::thread::sleep(std::time::Duration::from_millis(650));
                    }
                }
                Ok(other) => {
                    reply_error(
                        &out,
                        id,
                        &format!("respuesta inesperada de Lenz: {other:?}"),
                    );
                    continue;
                }
                Err(e) => {
                    reply_error(&out, id, &format!("{e:#}"));
                    continue;
                }
            }
        }
        if writeln!(to_child, "{line}")
            .and_then(|()| to_child.flush())
            .is_err()
        {
            break;
        }
    }
    drop(to_child);
    let _ = child.kill();
    let _ = pump.join();
    0
}

/// El id de un pedido `tools/call` (`None` si la línea es otra cosa).
fn tool_call_id(line: &str) -> Option<Value> {
    let msg: Value = serde_json::from_str(line).ok()?;
    (msg.get("method")?.as_str()? == "tools/call").then(|| msg.get("id").cloned())?
}

/// Lo que dice un `tools/call` del MCP de Playwright, para contarlo en la app.
struct ToolCall {
    tool: String,
    target: Option<String>,
    text: Option<String>,
}

fn tool_call(line: &str) -> ToolCall {
    let msg: Value = serde_json::from_str(line).unwrap_or(Value::Null);
    let params = &msg["params"];
    let args = &params["arguments"];
    let str_of = |key: &str| {
        args.get(key)
            .and_then(Value::as_str)
            .map(|s| s.chars().take(200).collect())
    };
    ToolCall {
        tool: params["name"].as_str().unwrap_or("").to_owned(),
        target: str_of("element").or_else(|| str_of("startElement")),
        text: str_of("text")
            .or_else(|| str_of("url"))
            .or_else(|| str_of("key"))
            .or_else(|| {
                args.get("values").and_then(Value::as_array).map(|v| {
                    v.iter()
                        .filter_map(Value::as_str)
                        .collect::<Vec<_>>()
                        .join(", ")
                })
            }),
    }
}

/// Acciones que cambian la página a la vista (no las que solo la leen).
fn is_visible_action(tool: &str) -> bool {
    matches!(
        tool,
        "browser_click"
            | "browser_type"
            | "browser_hover"
            | "browser_select_option"
            | "browser_press_key"
            | "browser_drag"
            | "browser_fill_form"
            | "browser_file_upload"
    )
}

/// Responde a Claude con un error de herramienta (lo ve el agente, no corta la sesión).
fn reply_error(out: &Mutex<std::io::Stdout>, id: Value, text: &str) {
    let msg = json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": { "content": [{ "type": "text", "text": text }], "isError": true }
    });
    let mut o = out.lock().unwrap();
    let _ = writeln!(o, "{msg}");
    let _ = o.flush();
}

/// Lo que se le dice a Claude cuando el navegador no está disponible en su terminal.
const OLD_LENZ: &str = "El navegador de Lenz no está disponible en esta terminal: la versión de Lenz \
que la abrió todavía no lo tiene. Si te piden algo en un navegador, dile al usuario que actualice \
Lenz (o que use la terminal de la versión nueva) y pregúntale si prefiere que lo abras de otra forma.";
const NO_NODE: &str = "El navegador de Lenz necesita Node.js (npx) y no se encontró. Si te piden \
algo en un navegador, dile al usuario que instale Node.js.";

/// Un servidor MCP sin herramientas: contesta lo justo para que Claude no lo marque como roto.
/// `note`: por qué no hay navegador, para que Claude se lo cuente al usuario (`instructions`).
fn serve_empty(note: Option<&str>) {
    let mut out = std::io::stdout();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        let Ok(msg) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let (Some(id), Some(method)) = (msg.get("id"), msg.get("method").and_then(Value::as_str))
        else {
            continue;
        };
        let result = match method {
            "initialize" => json!({
                "protocolVersion": msg["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "lenz-browser", "version": env!("CARGO_PKG_VERSION") },
                "instructions": note.unwrap_or("")
            }),
            "tools/list" => json!({ "tools": [] }),
            _ => json!({}),
        };
        let reply = json!({ "jsonrpc": "2.0", "id": id, "result": result });
        if writeln!(out, "{reply}").and_then(|()| out.flush()).is_err() {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_the_tool_is_about_to_do() {
        let click = r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"browser_click","arguments":{"element":"Agregar al carrito","ref":"e14"}}}"#;
        let call = tool_call(click);
        assert_eq!(call.tool, "browser_click");
        assert_eq!(call.target.as_deref(), Some("Agregar al carrito"));
        assert!(is_visible_action(&call.tool));
        let nav = r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"browser_navigate","arguments":{"url":"http://localhost:5173"}}}"#;
        assert_eq!(
            tool_call(nav).text.as_deref(),
            Some("http://localhost:5173")
        );
        assert!(!is_visible_action("browser_snapshot"));
    }

    #[test]
    fn spots_tool_calls_only() {
        let call = r#"{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"browser_navigate"}}"#;
        assert_eq!(tool_call_id(call), Some(json!(7)));
        assert_eq!(
            tool_call_id(r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#),
            None
        );
        assert_eq!(
            tool_call_id(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#),
            None
        );
        assert_eq!(tool_call_id("no es json"), None);
    }
}
