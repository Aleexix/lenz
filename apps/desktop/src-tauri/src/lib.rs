//! Backend Tauri de Lenz. Traductor delgado entre la UI y `lenz-daemon`:
//! sin lógica de negocio aquí (ver CLAUDE.md, reglas de arquitectura).

mod commands;
mod daemon_client;

use tauri::Manager;

use crate::daemon_client::DaemonClient;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        // Actualizaciones firmadas desde los releases de `lenz-releases` (ARQUITECTURA.md §15).
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            app.manage(DaemonClient::new(app.handle().clone()));
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = handle.state::<DaemonClient>().warm_up().await {
                    tracing::warn!(error = %e, "no se pudo conectar con lenz-daemon al iniciar");
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_version,
            commands::app_info,
            commands::daemon_info,
            commands::daemon_update_pending,
            commands::restart_daemon,
            commands::open_data_folder,
            commands::list_sessions,
            commands::create_session,
            commands::attach_session,
            commands::detach_session,
            commands::write_input,
            commands::resize_session,
            commands::rename_session,
            commands::close_session,
            commands::load_canvas,
            commands::save_canvas,
            commands::load_workspace,
            commands::save_workspace,
            commands::list_dir,
            commands::read_file,
            commands::write_file,
            commands::file_modified,
            commands::git_status,
            commands::git_panel,
            commands::git_file_diff,
            commands::git_stage,
            commands::git_commit,
            commands::git_push,
            commands::suggest_commit_message,
            commands::read_image,
            commands::list_notes,
            commands::list_chats,
            commands::read_chat,
            commands::search_chats,
            commands::start_browser,
            commands::stop_browser,
            commands::set_browser_control,
            commands::open_url,
            commands::note_links,
            commands::search_notes,
            commands::reveal_path,
            commands::watch_notes,
            commands::create_entry,
            commands::rename_entry,
            commands::trash_entry,
            commands::load_canvas_background,
            commands::save_canvas_background,
            commands::find_commands,
            commands::load_settings,
            commands::save_settings,
            commands::agent_usage,
            commands::claude_limits,
            commands::set_claude_statusline,
            commands::dpa_tickets,
            commands::save_pasted_image,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Lenz");
}
