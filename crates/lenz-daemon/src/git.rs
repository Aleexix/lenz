//! Git por CLI (nunca libgit2, ver CLAUDE.md): el estado para el explorador y el panel de git
//! (preparar, commit y push). El mensaje sugerido por IA está en `commit_message.rs`.

use std::{
    io::ErrorKind,
    path::Path,
    process::{Command, Stdio},
};

use anyhow::Context;
use lenz_protocol::{GitChange, GitFileStatus, GitPanel, GitStatus};

/// Estado del repositorio que contiene `path`. `None` si no es un repositorio, o si git no está
/// instalado: el explorador simplemente no muestra letras.
pub fn status(path: &str) -> anyhow::Result<Option<GitStatus>> {
    let dir = Path::new(path);
    if !dir.is_dir() {
        return Ok(None);
    }
    let Some(root) = git(dir, &["rev-parse", "--show-toplevel"])? else {
        return Ok(None);
    };
    let root = String::from_utf8_lossy(&root).trim().to_owned();
    let Some(out) = git(
        Path::new(&root),
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=normal",
            "--no-renames",
        ],
    )?
    else {
        return Ok(None);
    };
    Ok(Some(GitStatus {
        root,
        files: parse_porcelain(&out),
    }))
}

/// Rama, commits pendientes y cambios (preparados y no) del repositorio que contiene `path`.
pub fn panel(path: &str) -> anyhow::Result<Option<GitPanel>> {
    let dir = Path::new(path);
    if !dir.is_dir() {
        return Ok(None);
    }
    let Some(root) = git(dir, &["rev-parse", "--show-toplevel"])? else {
        return Ok(None);
    };
    let root = String::from_utf8_lossy(&root).trim().to_owned();
    let Some(out) = git(
        Path::new(&root),
        &[
            "status",
            "--porcelain=v1",
            "--branch",
            "-z",
            "--untracked-files=all",
            "--no-renames",
        ],
    )?
    else {
        return Ok(None);
    };
    Ok(Some(parse_panel(root, &out)))
}

/// Diff unificado del archivo `path` (ruta absoluta) contra `HEAD`: lo preparado y lo que no, como
/// lo vería el próximo commit. Vacío si no hay cambios, si no está en un repositorio, si todavía no
/// hay ningún commit o si el archivo es nuevo (sin historia): el editor lo muestra todo agregado.
pub fn file_diff(path: &str) -> anyhow::Result<String> {
    let file = Path::new(path);
    let (Some(dir), Some(name)) = (file.parent(), file.file_name()) else {
        return Ok(String::new());
    };
    if !dir.is_dir() || git(dir, &["rev-parse", "--show-toplevel"])?.is_none() || !has_head(dir) {
        return Ok(String::new());
    }
    let name = name.to_string_lossy();
    let out = run(
        dir,
        &[
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--unified=3",
            "HEAD",
            "--",
            name.as_ref(),
        ],
    )?;
    Ok(String::from_utf8_lossy(&out).into_owned())
}

/// Prepara (o saca del índice) archivos; rutas relativas a `root`, como las da el panel.
pub fn stage(root: &str, paths: &[String], stage: bool) -> anyhow::Result<()> {
    if paths.is_empty() {
        return Ok(());
    }
    let dir = Path::new(root);
    let mut args: Vec<&str> = if stage {
        vec!["add", "-A", "--"]
    } else if has_head(dir) {
        vec!["reset", "-q", "--"]
    } else {
        // Sin ningún commit todavía no hay HEAD al que volver: se quitan del índice.
        vec!["rm", "--cached", "-r", "-q", "--"]
    };
    args.extend(paths.iter().map(String::as_str));
    run(dir, &args).map(drop)
}

/// Commit de lo preparado; si no hay nada preparado, de todos los cambios (como VS Code).
/// Con `push`, después lo sube.
pub fn commit(root: &str, message: &str, push: bool) -> anyhow::Result<()> {
    let message = message.trim();
    anyhow::ensure!(!message.is_empty(), "el mensaje del commit está vacío");
    let dir = Path::new(root);
    // `--quiet` sale con error si hay algo preparado: si sale bien, no hay nada.
    if run(dir, &["diff", "--cached", "--quiet"]).is_ok() {
        run(dir, &["add", "-A"])?;
    }
    run(dir, &["commit", "-q", "-m", message])?;
    if push {
        self::push(root)?;
    }
    Ok(())
}

/// Sube la rama actual. Si todavía no sigue a ninguna remota, la crea en `origin`.
pub fn push(root: &str) -> anyhow::Result<()> {
    let dir = Path::new(root);
    let tracked = run(
        dir,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
    )
    .is_ok();
    if tracked {
        run(dir, &["push"])?;
    } else {
        run(dir, &["push", "-u", "origin", "HEAD"])?;
    }
    Ok(())
}

/// Diff de lo que entraría en el próximo commit (para sugerir el mensaje): lo preparado o, si
/// no hay nada preparado, todos los cambios y los nombres de los archivos nuevos.
pub fn pending_diff(root: &str) -> anyhow::Result<String> {
    let dir = Path::new(root);
    let staged = run(dir, &["diff", "--cached", "--stat", "--patch"])?;
    if !staged.is_empty() {
        return Ok(String::from_utf8_lossy(&staged).into_owned());
    }
    let mut diff = String::from_utf8_lossy(&run(dir, &["diff", "--stat", "--patch"])?).into_owned();
    let untracked = run(dir, &["ls-files", "--others", "--exclude-standard"])?;
    if !untracked.is_empty() {
        diff.push_str("\nArchivos nuevos:\n");
        diff.push_str(&String::from_utf8_lossy(&untracked));
    }
    Ok(diff)
}

/// Los últimos commits, para que el mensaje sugerido siga el estilo del repositorio.
pub fn recent_subjects(root: &str) -> String {
    run(Path::new(root), &["log", "-n", "12", "--format=%s"])
        .map(|out| String::from_utf8_lossy(&out).into_owned())
        .unwrap_or_default()
}

fn has_head(dir: &Path) -> bool {
    run(dir, &["rev-parse", "--verify", "-q", "HEAD"]).is_ok()
}

fn command(dir: &Path, args: &[&str]) -> Command {
    let mut command = Command::new("git");
    command
        .args(args)
        .current_dir(dir)
        // Como VS Code: no toma el candado del índice, así no choca con el git del usuario.
        .env("GIT_OPTIONAL_LOCKS", "0")
        // Sin una terminal donde escribir, pedir usuario o clave colgaría: mejor que falle.
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: sin una consola que aparezca y desaparezca.
        command.creation_flags(0x0800_0000);
    }
    command
}

/// Corre git y devuelve su salida; si falla, el error lleva lo que git escribió.
fn run(dir: &Path, args: &[&str]) -> anyhow::Result<Vec<u8>> {
    let output = command(dir, args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .context("no se pudo ejecutar git")?;
    if output.status.success() {
        return Ok(output.stdout);
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    let text = if stderr.trim().is_empty() {
        stdout.trim()
    } else {
        stderr.trim()
    };
    anyhow::bail!("{}", text.lines().take(6).collect::<Vec<_>>().join("\n"))
}

/// Corre git en `dir`. `None` si git no existe o falla (p. ej. no es un repositorio).
fn git(dir: &Path, args: &[&str]) -> anyhow::Result<Option<Vec<u8>>> {
    let mut command = command(dir, args);
    command.stderr(Stdio::null());
    match command.output() {
        Ok(output) if output.status.success() => Ok(Some(output.stdout)),
        Ok(_) => Ok(None),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Lee `git status --porcelain=v1 -z`: entradas `XY ruta` separadas por `\0`.
fn parse_porcelain(out: &[u8]) -> Vec<GitFileStatus> {
    out.split(|&b| b == 0)
        .filter_map(|entry| {
            if entry.len() < 4 {
                return None;
            }
            let (x, y) = (entry[0], entry[1]);
            let change = match (x, y) {
                (b'?', b'?') => GitChange::Untracked,
                // Ignorados: no se piden, pero por las dudas.
                (b'!', b'!') => return None,
                (b'U', _) | (_, b'U') | (b'A', b'A') | (b'D', b'D') => GitChange::Conflict,
                (b'D', _) | (_, b'D') => GitChange::Deleted,
                (b'A', _) => GitChange::Added,
                _ => GitChange::Modified,
            };
            Some(GitFileStatus {
                path: String::from_utf8_lossy(&entry[3..]).into_owned(),
                change,
            })
        })
        .collect()
}

/// Letra de un lado (índice o carpeta de trabajo) del `XY` de porcelain.
fn side_change(c: u8) -> Option<GitChange> {
    match c {
        b'A' => Some(GitChange::Added),
        b'D' => Some(GitChange::Deleted),
        b'M' | b'T' | b'R' | b'C' => Some(GitChange::Modified),
        _ => None,
    }
}

/// Lee `git status --porcelain=v1 --branch -z`: la cabecera `## rama...remota [ahead 1]` y
/// cada archivo en preparados (letra X) y/o cambios (letra Y).
fn parse_panel(root: String, out: &[u8]) -> GitPanel {
    let mut panel = GitPanel {
        root,
        branch: None,
        upstream: None,
        ahead: 0,
        behind: 0,
        staged: Vec::new(),
        changes: Vec::new(),
    };
    for entry in out.split(|&b| b == 0) {
        if let Some(header) = entry.strip_prefix(b"## ") {
            parse_branch(&mut panel, &String::from_utf8_lossy(header));
            continue;
        }
        if entry.len() < 4 {
            continue;
        }
        let (x, y) = (entry[0], entry[1]);
        let path = String::from_utf8_lossy(&entry[3..]).into_owned();
        let file = |change| GitFileStatus {
            path: path.clone(),
            change,
        };
        match (x, y) {
            (b'!', b'!') => {}
            (b'?', b'?') => panel.changes.push(file(GitChange::Untracked)),
            (b'U', _) | (_, b'U') | (b'A', b'A') | (b'D', b'D') => {
                panel.changes.push(file(GitChange::Conflict));
            }
            _ => {
                if let Some(change) = side_change(x) {
                    panel.staged.push(file(change));
                }
                if let Some(change) = side_change(y) {
                    panel.changes.push(file(change));
                }
            }
        }
    }
    panel
}

fn parse_branch(panel: &mut GitPanel, header: &str) {
    if let Some(branch) = header
        .strip_prefix("No commits yet on ")
        .or_else(|| header.strip_prefix("Initial commit on "))
    {
        panel.branch = Some(branch.trim().to_owned());
        return;
    }
    let (names, counts) = match header.split_once(" [") {
        Some((names, rest)) => (names, rest.trim_end_matches(']')),
        None => (header, ""),
    };
    if !names.starts_with("HEAD (") {
        match names.split_once("...") {
            Some((branch, upstream)) => {
                panel.branch = Some(branch.to_owned());
                panel.upstream = Some(upstream.to_owned());
            }
            None => panel.branch = Some(names.trim().to_owned()),
        }
    }
    for part in counts.split(", ") {
        if let Some(n) = part.strip_prefix("ahead ") {
            panel.ahead = n.parse().unwrap_or(0);
        } else if let Some(n) = part.strip_prefix("behind ") {
            panel.behind = n.parse().unwrap_or(0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(path: &str, change: GitChange) -> GitFileStatus {
        GitFileStatus {
            path: path.into(),
            change,
        }
    }

    #[test]
    fn lee_cada_tipo_de_cambio() {
        let out = b" M src/a.ts\0M  src/b.ts\0A  nuevo.rs\0?? sin-seguir/\0 D borrado.md\0UU choque.txt\0AA ambos.txt\0";
        assert_eq!(
            parse_porcelain(out),
            vec![
                entry("src/a.ts", GitChange::Modified),
                entry("src/b.ts", GitChange::Modified),
                entry("nuevo.rs", GitChange::Added),
                entry("sin-seguir/", GitChange::Untracked),
                entry("borrado.md", GitChange::Deleted),
                entry("choque.txt", GitChange::Conflict),
                entry("ambos.txt", GitChange::Conflict),
            ]
        );
    }

    #[test]
    fn respeta_espacios_y_acentos_en_las_rutas() {
        let out = " M docs/guía de uso.md\0".as_bytes();
        assert_eq!(
            parse_porcelain(out),
            vec![entry("docs/guía de uso.md", GitChange::Modified)]
        );
    }

    #[test]
    fn separa_preparados_y_cambios() {
        let out = b"## main...origin/main [ahead 2, behind 1]\0M  listo.rs\0MM ambos.ts\0 D borrado.md\0?? nuevo.txt\0UU choque.txt\0";
        let panel = parse_panel("C:/repo".into(), out);
        assert_eq!(panel.branch.as_deref(), Some("main"));
        assert_eq!(panel.upstream.as_deref(), Some("origin/main"));
        assert_eq!((panel.ahead, panel.behind), (2, 1));
        assert_eq!(
            panel.staged,
            vec![
                entry("listo.rs", GitChange::Modified),
                entry("ambos.ts", GitChange::Modified),
            ]
        );
        assert_eq!(
            panel.changes,
            vec![
                entry("ambos.ts", GitChange::Modified),
                entry("borrado.md", GitChange::Deleted),
                entry("nuevo.txt", GitChange::Untracked),
                entry("choque.txt", GitChange::Conflict),
            ]
        );
    }

    #[test]
    fn lee_ramas_sin_remota_sin_commits_y_sueltas() {
        let panel = parse_panel("r".into(), b"## feature/x\0");
        assert_eq!(panel.branch.as_deref(), Some("feature/x"));
        assert_eq!(panel.upstream, None);
        let panel = parse_panel("r".into(), b"## No commits yet on main\0");
        assert_eq!(panel.branch.as_deref(), Some("main"));
        let panel = parse_panel("r".into(), b"## HEAD (no branch)\0");
        assert_eq!(panel.branch, None);
        let panel = parse_panel("r".into(), b"## dev...origin/dev [gone]\0");
        assert_eq!((panel.branch.as_deref(), panel.ahead), (Some("dev"), 0));
    }

    #[test]
    fn el_diff_de_un_archivo_muestra_lo_que_cambio_desde_el_ultimo_commit() {
        let dir = std::env::temp_dir().join(format!("lenz-git-diff-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // Sin git instalado no hay nada que probar.
        if git(&dir, &["init", "-q"]).ok().flatten().is_none() {
            return;
        }
        let file = dir.join("a.txt");
        let path = file.to_str().unwrap();
        // Todavía sin commits: no hay contra qué comparar.
        std::fs::write(&file, "uno\ndos\n").unwrap();
        assert_eq!(file_diff(path).unwrap(), "");
        run(&dir, &["add", "a.txt"]).unwrap();
        run(
            &dir,
            &[
                "-c",
                "user.name=Lenz",
                "-c",
                "user.email=lenz@example.com",
                "commit",
                "-q",
                "-m",
                "inicio",
            ],
        )
        .unwrap();
        assert_eq!(file_diff(path).unwrap(), "");
        std::fs::write(&file, "uno\ntres\n").unwrap();
        let diff = file_diff(path).unwrap();
        assert!(diff.contains("-dos"), "{diff}");
        assert!(diff.contains("+tres"), "{diff}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn un_archivo_fuera_de_un_repositorio_no_tiene_diff() {
        assert_eq!(file_diff("/no/existe/esta/carpeta/a.txt").unwrap(), "");
    }

    #[test]
    fn una_carpeta_que_no_es_repositorio_no_tiene_estado() {
        let dir = std::env::temp_dir();
        // El temporal del sistema no suele estar dentro de un repositorio.
        if git(&dir, &["rev-parse", "--show-toplevel"])
            .ok()
            .flatten()
            .is_none()
        {
            assert_eq!(status(dir.to_str().unwrap()).unwrap(), None);
        }
    }
}
