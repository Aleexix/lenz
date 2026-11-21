//! Mensaje de commit sugerido por IA para el panel de git: le pasa el diff a Claude Code en modo
//! no interactivo (`claude -p`, con el modelo rápido) y se queda con la primera línea.

use std::{
    io::{Read, Write},
    path::PathBuf,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

use anyhow::Context;

/// Tope del diff que se le pasa (los diffs enormes no mejoran el mensaje y tardan más).
const MAX_DIFF: usize = 60_000;
/// Si Claude no contesta en este tiempo, se corta.
const TIMEOUT: Duration = Duration::from_secs(90);

const INSTRUCTIONS: &str = "Escribe el mensaje de commit para los cambios de abajo. \
Sigue el estilo y el idioma de los commits recientes del repositorio (por ejemplo Conventional \
Commits en español). Una sola línea corta, sin cuerpo, sin comillas ni bloques de código. \
Responde solo con el mensaje.";

/// Sugiere un mensaje para lo que entraría en el próximo commit de `root`.
pub fn suggest(root: &str) -> anyhow::Result<String> {
    let diff = crate::git::pending_diff(root)?;
    anyhow::ensure!(!diff.trim().is_empty(), "no hay cambios para describir");
    let prompt = format!(
        "{INSTRUCTIONS}\n\nCommits recientes:\n{}\nCambios:\n{}",
        crate::git::recent_subjects(root),
        truncate(&diff, MAX_DIFF),
    );
    let program = crate::pty::find_command("claude")
        .context("no se encontró Claude Code (`claude`) en el PATH")?;
    let reply = run_claude(program, root, &prompt)?;
    first_line(&reply).context("Claude no devolvió ningún mensaje")
}

fn run_claude(program: PathBuf, root: &str, prompt: &str) -> anyhow::Result<String> {
    let mut command = command_for(program);
    command
        .args(["-p", "--model", "haiku"])
        .current_dir(root)
        // No es una sesión de Lenz: sus hooks no deben pintar ninguna pestaña.
        .env_remove("LENZ_SESSION_ID")
        .env_remove("CLAUDECODE")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn().context("no se pudo ejecutar Claude Code")?;
    // El prompt va por stdin: así no pasa por las comillas de `cmd /c`.
    let mut stdin = child.stdin.take().context("sin stdin")?;
    let input = prompt.to_owned();
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(input.as_bytes());
    });
    let mut stdout = child.stdout.take().context("sin stdout")?;
    let reader = std::thread::spawn(move || {
        let mut out = String::new();
        let _ = stdout.read_to_string(&mut out);
        out
    });
    let mut stderr = child.stderr.take().context("sin stderr")?;
    let errors = std::thread::spawn(move || {
        let mut out = String::new();
        let _ = stderr.read_to_string(&mut out);
        out
    });

    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if started.elapsed() > TIMEOUT {
            let _ = child.kill();
            let _ = child.wait();
            anyhow::bail!("Claude tardó demasiado en contestar");
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    let _ = writer.join();
    let out = reader.join().unwrap_or_default();
    let err = errors.join().unwrap_or_default();
    if !status.success() {
        let detail = if err.trim().is_empty() { &out } else { &err };
        anyhow::bail!("Claude Code falló: {}", detail.trim());
    }
    Ok(out)
}

/// En Windows los `.cmd` (como instala npm) van por `cmd.exe /c`.
fn command_for(program: PathBuf) -> Command {
    #[cfg(windows)]
    {
        let script = program
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"));
        if script {
            let mut command = Command::new("cmd.exe");
            command.arg("/c").arg(program);
            return command;
        }
    }
    Command::new(program)
}

fn truncate(text: &str, max: usize) -> &str {
    if text.len() <= max {
        return text;
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

/// Primera línea con texto, sin comillas ni marcas de código alrededor.
fn first_line(reply: &str) -> Option<String> {
    reply
        .lines()
        .map(|line| {
            line.trim()
                .trim_matches(|c| c == '`' || c == '"' || c == '\'')
        })
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn se_queda_con_la_primera_linea_limpia() {
        assert_eq!(
            first_line("```\nfeat: panel de git\n```\n").as_deref(),
            Some("feat: panel de git")
        );
        assert_eq!(
            first_line("\n  \"fix: algo\"  \ncuerpo").as_deref(),
            Some("fix: algo")
        );
        assert_eq!(first_line("   \n"), None);
    }

    #[test]
    fn recorta_sin_partir_caracteres() {
        assert_eq!(truncate("ñandú", 3), "ña");
        assert_eq!(truncate("abc", 10), "abc");
    }
}
