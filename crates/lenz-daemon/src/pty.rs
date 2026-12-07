//! Apertura de PTYs con `portable-pty` (ConPTY en Windows, PTY nativo en macOS)
//! y elección del shell por defecto.

use std::ffi::OsString;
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
    search_path()
        .is_some_and(|paths| std::env::split_paths(&paths).any(|dir| dir.join(exe).is_file()))
}

/// El PATH con el que se buscan y se lanzan los programas. En Windows es el actual del registro
/// (sistema + usuario) más lo que el daemon heredó: el daemon vive días, y un CLI instalado
/// después (p. ej. `agy`) se encuentra sin reiniciarlo. En macOS, el del proceso, que `shell_path`
/// completa al arrancar con el del shell del usuario.
pub fn search_path() -> Option<OsString> {
    #[cfg(windows)]
    {
        windows_path::current()
    }
    #[cfg(unix)]
    {
        std::env::var_os("PATH")
    }
}

#[cfg(windows)]
mod windows_path {
    use std::collections::HashSet;
    use std::ffi::OsString;
    use std::path::PathBuf;
    use std::sync::Mutex;
    use std::time::{Duration, Instant};

    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::{RegKey, HKEY};

    const SYSTEM_KEY: &str = r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment";
    /// Se vuelve a leer como mucho cada tanto (se usa al buscar comandos y al abrir terminales).
    const TTL: Duration = Duration::from_secs(5);
    static CACHE: Mutex<Option<(Instant, OsString)>> = Mutex::new(None);

    pub fn current() -> Option<OsString> {
        let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((at, path)) = cache.as_ref() {
            if at.elapsed() < TTL {
                return Some(path.clone());
            }
        }
        let registry = [
            read(HKEY_LOCAL_MACHINE, SYSTEM_KEY),
            read(HKEY_CURRENT_USER, "Environment"),
        ];
        let path = merge(
            registry
                .into_iter()
                .flatten()
                .map(|v| expand(&v, |k| std::env::var(k).ok())),
            std::env::var_os("PATH"),
        );
        *cache = path.clone().map(|p| (Instant::now(), p));
        path
    }

    fn read(root: HKEY, key: &str) -> Option<String> {
        RegKey::predef(root)
            .open_subkey(key)
            .ok()?
            .get_value::<String, _>("Path")
            .ok()
    }

    /// Las carpetas del registro primero (como arma Windows el PATH) y después las heredadas que
    /// falten, sin repetir (sin distinguir mayúsculas ni la barra final).
    pub(super) fn merge(
        registry: impl Iterator<Item = String>,
        inherited: Option<OsString>,
    ) -> Option<OsString> {
        let mut dirs: Vec<PathBuf> = registry
            .flat_map(|v| std::env::split_paths(&v).collect::<Vec<_>>())
            .collect();
        if let Some(inherited) = inherited {
            dirs.extend(std::env::split_paths(&inherited));
        }
        let mut seen = HashSet::new();
        dirs.retain(|d| {
            let key = d.to_string_lossy().trim_end_matches('\\').to_lowercase();
            !key.is_empty() && seen.insert(key)
        });
        std::env::join_paths(dirs).ok()
    }

    /// Expande `%VAR%` (el registro guarda el PATH sin expandir); las que no existen quedan igual.
    pub(super) fn expand(value: &str, var: impl Fn(&str) -> Option<String>) -> String {
        let mut out = String::new();
        let mut rest = value;
        while let Some(start) = rest.find('%') {
            out.push_str(&rest[..start]);
            let after = &rest[start + 1..];
            let Some(end) = after.find('%') else {
                out.push_str(&rest[start..]);
                return out;
            };
            let name = &after[..end];
            match var(name).filter(|_| !name.is_empty()) {
                Some(v) => out.push_str(&v),
                None => {
                    out.push('%');
                    out.push_str(name);
                    out.push('%');
                }
            }
            rest = &after[end + 1..];
        }
        out.push_str(rest);
        out
    }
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
    let paths = search_path()?;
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

    #[cfg(windows)]
    #[test]
    fn arma_el_path_del_registro_y_el_heredado() {
        use windows_path::{expand, merge};
        let var = |k: &str| (k == "USERPROFILE").then(|| r"C:\Users\ana".to_string());
        assert_eq!(
            expand(r"%USERPROFILE%\bin;%NADA%\x;50%", var),
            r"C:\Users\ana\bin;%NADA%\x;50%"
        );
        let path = merge(
            [r"C:\Windows;C:\Users\ana\agy\bin".to_string()].into_iter(),
            Some(OsString::from(r"c:\windows\;C:\tools")),
        );
        assert_eq!(
            path,
            Some(OsString::from(r"C:\Windows;C:\Users\ana\agy\bin;C:\tools"))
        );
    }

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
