//! PATH del usuario en macOS.
//!
//! Una app abierta desde Finder, el Dock o Aplicaciones recibe de `launchd` un PATH mínimo
//! (`/usr/bin:/bin:/usr/sbin:/sbin`), sin Homebrew, npm ni `~/.local/bin`. Con ese PATH el daemon
//! no encuentra `claude` ni los demás agentes. Al arrancar se le pide el suyo al shell del usuario
//! y se deja en el proceso, así lo heredan las terminales, git y todo lo que lance el daemon.

use std::ffi::OsString;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

/// Lo que imprimen los archivos de inicio del shell (saludos, avisos) queda fuera de las marcas.
const MARK: &str = "__LENZ_PATH__";
/// La app espera al daemon unos segundos: un `.zshrc` muy lento no puede frenar el arranque.
const TIMEOUT: Duration = Duration::from_secs(3);

/// Completa el PATH del proceso. Se llama al principio de `main`, antes de crear otros hilos.
pub fn init() {
    // Lanzado desde una terminal (p. ej. `pnpm dev`), el PATH heredado ya es el del usuario.
    if std::env::var_os("TERM").is_some() {
        return;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let from_shell = read_from_shell(&shell, TIMEOUT);
    if from_shell.is_none() {
        tracing::warn!(%shell, "el shell no dio su PATH; se usan las carpetas habituales");
    }
    let merged = merge(
        from_shell,
        std::env::var_os("PATH"),
        &common_dirs(dirs::home_dir().as_deref()),
    );
    if let Some(path) = merged {
        tracing::info!(path = %path.to_string_lossy(), "PATH del usuario");
        std::env::set_var("PATH", path);
    }
}

/// El PATH que ve el usuario en su terminal: shell de login (`.zprofile`) e interactivo
/// (`.zshrc`, donde suelen ir nvm y compañía). `printenv` lo da igual en zsh, bash y fish.
fn read_from_shell(shell: &str, timeout: Duration) -> Option<OsString> {
    let script = format!("echo {MARK}; /usr/bin/printenv PATH; echo {MARK}");
    let mut child = Command::new(shell)
        .args(["-i", "-l", "-c", &script])
        // Que oh-my-zsh no se ponga a buscar actualizaciones.
        .env("DISABLE_AUTO_UPDATE", "true")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let stdout = child.stdout.take()?;
    let (tx, rx) = mpsc::channel();
    // En un hilo: si el shell se cuelga, o deja algo corriendo con la salida abierta, no se espera.
    std::thread::spawn(move || {
        let mut lines = BufReader::new(stdout).lines().map_while(Result::ok);
        let path = lines
            .by_ref()
            .find(|line| line.ends_with(MARK))
            .and_then(|_| lines.next())
            .filter(|line| !line.is_empty() && line != MARK);
        let _ = tx.send(path);
    });
    let path = rx.recv_timeout(timeout).ok().flatten();
    let _ = child.kill();
    let _ = child.wait();
    path.map(OsString::from)
}

/// Donde se instalan los agentes normalmente. Van siempre al final: cubren un shell que no
/// respondió y un CLI instalado después de arrancar el daemon.
fn common_dirs(home: Option<&Path>) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = home
        .into_iter()
        .flat_map(|home| {
            [".local/bin", ".bun/bin", ".cargo/bin", ".npm-global/bin"].map(|dir| home.join(dir))
        })
        .collect();
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    dirs
}

/// Primero el del shell, después el heredado y las habituales que falten, sin repetir.
fn merge(
    shell: Option<OsString>,
    inherited: Option<OsString>,
    common: &[PathBuf],
) -> Option<OsString> {
    let mut merged: Vec<PathBuf> = Vec::new();
    let known = [shell, inherited].into_iter().flatten();
    let dirs = known
        .flat_map(|path| std::env::split_paths(&path).collect::<Vec<_>>())
        .chain(common.iter().cloned());
    for dir in dirs {
        if !dir.as_os_str().is_empty() && !merged.contains(&dir) {
            merged.push(dir);
        }
    }
    std::env::join_paths(merged).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::time::Instant;

    /// Un "shell" de mentira: corre `startup` (su archivo de inicio) y después lo que le piden.
    fn fake_shell(name: &str, startup: &str) -> PathBuf {
        let file = std::env::temp_dir().join(format!("lenz-{name}-{}", std::process::id()));
        std::fs::write(&file, format!("#!/bin/sh\n{startup}\neval \"$4\"\n")).unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
        file
    }

    #[test]
    fn lee_el_path_del_shell_sin_el_ruido_del_inicio() {
        let shell = fake_shell(
            "shell-ok",
            "echo hola; printf 'sin salto'; export PATH=/opt/ana/bin:/usr/bin",
        );
        let path = read_from_shell(shell.to_str().unwrap(), Duration::from_secs(10));
        let _ = std::fs::remove_file(shell);
        assert_eq!(path, Some(OsString::from("/opt/ana/bin:/usr/bin")));
    }

    #[test]
    fn un_shell_colgado_no_frena_el_arranque() {
        let shell = fake_shell("shell-colgado", "sleep 20");
        let start = Instant::now();
        let path = read_from_shell(shell.to_str().unwrap(), Duration::from_millis(300));
        let _ = std::fs::remove_file(shell);
        assert_eq!(path, None);
        assert!(start.elapsed() < Duration::from_secs(5));
        assert_eq!(read_from_shell("/no/existe", TIMEOUT), None);
    }

    /// El caso real: zsh (el shell de macOS) con el PATH mínimo que da Finder.
    #[cfg(target_os = "macos")]
    #[test]
    fn zsh_carga_zprofile_y_zshrc() {
        let home = std::env::temp_dir().join(format!("lenz-zsh-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        std::fs::write(home.join(".zprofile"), "export PATH=/lenz/profile:$PATH\n").unwrap();
        std::fs::write(home.join(".zshrc"), "export PATH=/lenz/rc:$PATH\n").unwrap();
        let wrapper = home.join("zsh");
        let script = format!(
            "#!/bin/sh\nexport PATH=/usr/bin:/bin ZDOTDIR='{}'\nexec /bin/zsh \"$@\"\n",
            home.display()
        );
        std::fs::write(&wrapper, script).unwrap();
        std::fs::set_permissions(&wrapper, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = read_from_shell(wrapper.to_str().unwrap(), Duration::from_secs(20));
        let _ = std::fs::remove_dir_all(&home);
        let path = path.expect("zsh no dio su PATH");
        let dirs: Vec<_> = std::env::split_paths(&path).collect();
        assert!(dirs.contains(&PathBuf::from("/lenz/profile")), "{dirs:?}");
        assert!(dirs.contains(&PathBuf::from("/lenz/rc")), "{dirs:?}");
    }

    #[test]
    fn junta_sin_repetir_y_con_las_habituales_al_final() {
        let common = common_dirs(Some(Path::new("/Users/ana")));
        let path = merge(
            Some("/opt/homebrew/bin:/usr/bin".into()),
            Some("/usr/bin:/bin".into()),
            &common,
        )
        .unwrap();
        let dirs: Vec<_> = std::env::split_paths(&path).collect();
        assert_eq!(dirs[0], Path::new("/opt/homebrew/bin"));
        assert_eq!(dirs[1], Path::new("/usr/bin"));
        assert_eq!(dirs[2], Path::new("/bin"));
        assert!(dirs.contains(&PathBuf::from("/Users/ana/.local/bin")));
        let brew = Path::new("/opt/homebrew/bin");
        assert_eq!(dirs.iter().filter(|d| d.as_path() == brew).count(), 1);
    }
}
