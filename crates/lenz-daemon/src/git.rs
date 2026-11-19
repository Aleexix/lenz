//! Estado de git para el explorador: `git status` por CLI (nunca libgit2, ver CLAUDE.md).

use std::{
    io::ErrorKind,
    path::Path,
    process::{Command, Stdio},
};

use lenz_protocol::{GitChange, GitFileStatus, GitStatus};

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

/// Corre git en `dir`. `None` si git no existe o falla (p. ej. no es un repositorio).
fn git(dir: &Path, args: &[&str]) -> anyhow::Result<Option<Vec<u8>>> {
    let mut command = Command::new("git");
    command
        .args(args)
        .current_dir(dir)
        // Como VS Code: no toma el candado del índice, así no choca con el git del usuario.
        .env("GIT_OPTIONAL_LOCKS", "0")
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: sin una consola que aparezca y desaparezca.
        command.creation_flags(0x0800_0000);
    }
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
