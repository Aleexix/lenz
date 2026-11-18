//! Apertura de PTYs con `portable-pty` (ConPTY en Windows, PTY nativo en macOS)
//! y elección del shell por defecto.

use std::path::{Path, PathBuf};

use portable_pty::{native_pty_system, CommandBuilder, PtyPair, PtySize};

pub fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    }
}

pub fn open(cols: u16, rows: u16) -> anyhow::Result<PtyPair> {
    native_pty_system().openpty(size(cols, rows))
}

/// Variables que el daemon heredó de donde se lanzó (p. ej. una terminal dentro de Claude Code)
/// y que no deben llegar a las sesiones: apagan los colores (`NO_COLOR`, `FORCE_COLOR=0`), dicen
/// ser otra terminal (`TERM_PROGRAM`, `WT_SESSION`) o hacen creer a Claude Code que corre dentro de
/// otra sesión suya (`CLAUDECODE`, `CLAUDE_CODE_*`).
pub fn is_leaked_var(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    matches!(
        name.as_str(),
        "NO_COLOR"
            | "FORCE_COLOR"
            | "CLICOLOR_FORCE"
            | "TERM_PROGRAM"
            | "TERM_PROGRAM_VERSION"
            | "WT_SESSION"
            | "WT_PROFILE_ID"
            | "CLAUDECODE"
            | "CLAUDE_PID"
            | "CLAUDE_EFFORT"
            | "AI_AGENT"
    ) || (name.starts_with("CLAUDE_CODE_") && name != "CLAUDE_CODE_GIT_BASH_PATH")
}

/// Quita de `cmd` las variables heredadas que no corresponden a una terminal de Lenz.
pub fn clean_env(cmd: &mut CommandBuilder) {
    for (key, _) in std::env::vars_os() {
        if key.to_str().is_some_and(is_leaked_var) {
            cmd.env_remove(key);
        }
    }
}

/// Shell por defecto y su título: `pwsh`/`powershell` en Windows, `$SHELL` en macOS.
pub fn default_command() -> (CommandBuilder, String) {
    #[cfg(windows)]
    {
        let exe = if in_path("pwsh.exe") {
            "pwsh.exe"
        } else {
            "powershell.exe"
        };
        let mut cmd = CommandBuilder::new(exe);
        cmd.arg("-NoLogo");
        (cmd, exe.trim_end_matches(".exe").to_string())
    }
    #[cfg(unix)]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        let title = std::path::Path::new(&shell)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| shell.clone());
        let mut cmd = CommandBuilder::new(&shell);
        cmd.arg("-l");
        (cmd, title)
    }
}

#[cfg(windows)]
fn in_path(exe: &str) -> bool {
    std::env::var_os("PATH")
        .is_some_and(|paths| std::env::split_paths(&paths).any(|dir| dir.join(exe).is_file()))
}

/// Busca un comando como lo haría la shell: una ruta (absoluta o relativa) se usa tal cual
/// si existe; un nombre suelto se busca en el PATH. En Windows prueba las extensiones de
/// `PATHEXT` (`claude` → `claude.exe` o `claude.cmd`, como instala npm).
pub fn find_command(name: &str) -> Option<PathBuf> {
    let name = name.trim();
    if name.is_empty() {
        return None;
    }
    let path = Path::new(name);
    if path.components().count() > 1 || path.is_absolute() {
        return candidates(path).into_iter().find(|p| p.is_file());
    }
    let paths = std::env::var_os("PATH")?;
    std::env::split_paths(&paths)
        .flat_map(|dir| candidates(&dir.join(name)))
        .find(|p| p.is_file())
}

#[cfg(windows)]
fn candidates(base: &Path) -> Vec<PathBuf> {
    if base.extension().is_some() {
        return vec![base.to_path_buf()];
    }
    let exts = std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into());
    exts.split(';')
        .filter(|e| !e.is_empty())
        .map(|ext| {
            let mut name = base.as_os_str().to_owned();
            name.push(ext.to_ascii_lowercase());
            PathBuf::from(name)
        })
        .collect()
}

#[cfg(unix)]
fn candidates(base: &Path) -> Vec<PathBuf> {
    vec![base.to_path_buf()]
}

/// Arma el comando para `argv`. En Windows los `.cmd`/`.bat` (los atajos que instala npm)
/// no se pueden lanzar directo: van por `cmd.exe /c`.
pub fn command_for(argv: &[String]) -> CommandBuilder {
    let program = find_command(&argv[0]).unwrap_or_else(|| PathBuf::from(&argv[0]));
    #[cfg(windows)]
    {
        let script = program
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"));
        if script {
            let mut cmd = CommandBuilder::new("cmd.exe");
            cmd.arg("/c");
            cmd.arg(&program);
            cmd.args(&argv[1..]);
            return cmd;
        }
    }
    let mut cmd = CommandBuilder::new(&program);
    cmd.args(&argv[1..]);
    cmd
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_commands_in_path() {
        #[cfg(windows)]
        let shell = "cmd";
        #[cfg(unix)]
        let shell = "sh";
        assert!(find_command(shell).is_some());
        assert!(find_command("lenz-comando-que-no-existe").is_none());
        assert!(find_command("").is_none());
    }

    #[test]
    fn drops_leaked_vars() {
        for name in [
            "NO_COLOR",
            "force_color",
            "CLAUDECODE",
            "CLAUDE_CODE_CHILD_SESSION",
            "TERM_PROGRAM",
        ] {
            assert!(is_leaked_var(name), "{name}");
        }
        for name in [
            "PATH",
            "TERM",
            "COLORTERM",
            "CLAUDE_CONFIG_DIR",
            "CLAUDE_CODE_GIT_BASH_PATH",
        ] {
            assert!(!is_leaked_var(name), "{name}");
        }
    }
}
