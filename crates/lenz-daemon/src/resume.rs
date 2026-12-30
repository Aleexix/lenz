//! Reanudar conversaciones de Claude Code (`claude --resume <id>`, ADR 0005) sin tropezar con
//! las que nunca llegaron a existir.
//!
//! Claude solo escribe la conversación (`<config>/projects/<carpeta>/<id>.jsonl`) con el primer
//! mensaje. Una terminal que se durmió o se cerró sin que nadie le escribiera puede tener guardado
//! un id sin archivo (de antes de que los hooks lo filtraran), y `claude --resume` con ese id
//! falla con "No conversation found". En ese caso se abre un `claude` nuevo en la misma carpeta.

use std::path::{Path, PathBuf};

/// `<config de Claude>/projects`, donde Claude guarda las conversaciones. La cuenta es la del
/// `CLAUDE_CONFIG_DIR` con que se abre la terminal (`env`), si trae uno (otra cuenta, p. ej.
/// `~/.claude-trabajo`); si no, la del daemon o `~/.claude`.
pub fn projects_dir(env: Option<&[(String, String)]>) -> Option<PathBuf> {
    let from_env = env.and_then(|vars| {
        vars.iter()
            .rev()
            .find(|(k, _)| k == "CLAUDE_CONFIG_DIR")
            .map(|(_, v)| PathBuf::from(v))
    });
    let base = from_env
        .or_else(|| std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from))
        .or_else(|| dirs::home_dir().map(|h| h.join(".claude")))?;
    Some(base.join("projects"))
}

/// El id de `claude … --resume <id>`, si el comando es eso.
fn resume_id(command: Option<&Vec<String>>) -> Option<&str> {
    let command = command?;
    if !is_claude(command.first()) {
        return None;
    }
    let flag = command.iter().position(|a| a == "--resume" || a == "-r")?;
    command.get(flag + 1).map(String::as_str)
}

/// Prepara una terminal que reanuda una conversación de Claude: si la conversación no está en la
/// cuenta con que se abre (su `CLAUDE_CONFIG_DIR`, o la del daemon), se busca en las demás
/// cuentas (`~/.claude-trabajo`…) y se abre con la que la tiene. Así "Reanudar" funciona aunque
/// quien lo pide no sepa de qué cuenta era (una terminal dormida, por ejemplo). Si no está en
/// ninguna, se abre Claude de cero (ver [`without_missing_resume`]).
pub fn prepare(
    command: Option<Vec<String>>,
    mut env: Vec<(String, String)>,
) -> (Option<Vec<String>>, Vec<(String, String)>) {
    let accounts: Vec<PathBuf> = crate::claude_accounts::discover()
        .into_iter()
        .map(|a| a.dir)
        .collect();
    let projects = projects_dir(Some(&env));
    if let (Some(id), Some(own)) = (resume_id(command.as_ref()), projects.as_deref()) {
        if !conversation_exists(own, id) {
            if let Some(account) = account_with(&accounts, id) {
                tracing::info!(conversation = %id, account = %account.display(), "la conversación es de otra cuenta; se reanuda con esa");
                env.push((
                    "CLAUDE_CONFIG_DIR".to_string(),
                    account.to_string_lossy().into_owned(),
                ));
            }
        }
    }
    let command = without_missing_resume(command, projects_dir(Some(&env)).as_deref());
    (command, env)
}

/// La cuenta (su carpeta) que tiene guardada la conversación `id`, si alguna la tiene.
fn account_with(accounts: &[PathBuf], id: &str) -> Option<PathBuf> {
    accounts
        .iter()
        .find(|dir| {
            let projects = dir.join("projects");
            projects.is_dir() && conversation_exists(&projects, id)
        })
        .cloned()
}

/// Si el comando es `claude … --resume <id>` y esa conversación no existe en `projects`, lo
/// devuelve sin `--resume <id>`. Sin carpeta de proyectos que mirar no lo toca: mejor el error
/// de Claude que perder una conversación que sí existía.
pub fn without_missing_resume(
    command: Option<Vec<String>>,
    projects: Option<&Path>,
) -> Option<Vec<String>> {
    let (Some(mut command), Some(projects)) = (command.clone(), projects) else {
        return command;
    };
    if !projects.is_dir() || !is_claude(command.first()) {
        return Some(command);
    }
    let Some(flag) = command.iter().position(|a| a == "--resume" || a == "-r") else {
        return Some(command);
    };
    let Some(id) = command.get(flag + 1) else {
        return Some(command);
    };
    if conversation_exists(projects, id) {
        return Some(command);
    }
    tracing::info!(conversation = %id, "la conversación no existe; se abre Claude sin --resume");
    command.drain(flag..=flag + 1);
    Some(command)
}

pub(crate) fn is_claude(program: Option<&String>) -> bool {
    program
        .and_then(|p| Path::new(p).file_stem())
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("claude"))
}

/// ¿Hay un `<id>.jsonl` en alguna carpeta de `projects`? Se busca en todas porque Claude la
/// guarda bajo la carpeta donde se inició, que puede no ser la de la terminal.
fn conversation_exists(projects: &Path, id: &str) -> bool {
    // Un id de Claude es un UUID; cualquier otra cosa (p. ej. con separadores) no se busca.
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return true;
    }
    let file = format!("{id}.jsonl");
    let Ok(entries) = std::fs::read_dir(projects) else {
        return true;
    };
    entries
        .flatten()
        .any(|entry| entry.path().join(&file).is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Carpeta temporal propia de cada test; se borra al salir.
    struct Dir(PathBuf);
    impl Dir {
        fn new(name: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("lenz-resume-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn cmd(args: &[&str]) -> Option<Vec<String>> {
        Some(args.iter().map(|a| a.to_string()).collect())
    }

    #[test]
    fn keeps_a_resume_whose_conversation_exists() {
        let dir = Dir::new("exists");
        let project = dir.path().join("C--PROJECTS-lenz");
        std::fs::create_dir(&project).unwrap();
        std::fs::write(project.join("abc-123.jsonl"), "{}").unwrap();
        let command = cmd(&["claude", "--resume", "abc-123"]);
        assert_eq!(
            without_missing_resume(command.clone(), Some(dir.path())),
            command
        );
    }

    #[test]
    fn finds_the_account_that_has_the_conversation() {
        let dir = Dir::new("accounts");
        let main = dir.path().join(".claude");
        let work = dir.path().join(".claude-trabajo");
        std::fs::create_dir_all(main.join("projects").join("C--x")).unwrap();
        let project = work.join("projects").join("C--x");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(project.join("abc-123.jsonl"), "{}").unwrap();
        let accounts = vec![main, work.clone()];
        assert_eq!(account_with(&accounts, "abc-123"), Some(work));
        assert_eq!(account_with(&accounts, "zzz-999"), None);
    }

    #[test]
    fn looks_in_the_account_of_the_terminal() {
        let env = vec![(
            "CLAUDE_CONFIG_DIR".to_string(),
            "/home/ana/.claude-trabajo".to_string(),
        )];
        assert_eq!(
            projects_dir(Some(&env)),
            Some(PathBuf::from("/home/ana/.claude-trabajo").join("projects"))
        );
    }

    #[test]
    fn drops_a_resume_whose_conversation_is_missing() {
        let dir = Dir::new("missing");
        std::fs::create_dir(dir.path().join("C--PROJECTS-lenz")).unwrap();
        assert_eq!(
            without_missing_resume(cmd(&["claude", "--resume", "abc-123"]), Some(dir.path())),
            cmd(&["claude"])
        );
        assert_eq!(
            without_missing_resume(
                cmd(&["C:/bin/claude.exe", "-r", "abc-123", "--model", "opus"]),
                Some(dir.path())
            ),
            cmd(&["C:/bin/claude.exe", "--model", "opus"])
        );
    }

    #[test]
    fn leaves_other_commands_alone() {
        let dir = Dir::new("other");
        for command in [
            None,
            cmd(&["pwsh"]),
            cmd(&["codex", "--resume", "abc"]),
            cmd(&["claude"]),
            cmd(&["claude", "--resume"]),
        ] {
            assert_eq!(
                without_missing_resume(command.clone(), Some(dir.path())),
                command
            );
        }
        // Sin carpeta de proyectos no se sabe: se deja como está.
        let resume = cmd(&["claude", "--resume", "abc-123"]);
        assert_eq!(without_missing_resume(resume.clone(), None), resume);
        assert_eq!(
            without_missing_resume(resume.clone(), Some(&dir.path().join("no-existe"))),
            resume
        );
    }
}
