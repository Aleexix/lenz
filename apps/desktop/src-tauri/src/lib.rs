//! Backend Tauri de Lenz. Traductor delgado entre la UI y `lenz-daemon`:
//! sin lógica de negocio aquí (ver CLAUDE.md, reglas de arquitectura).

mod commands;
mod daemon_client;
mod paste;

use tauri::Manager;

use crate::daemon_client::DaemonClient;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            app.manage(DaemonClient::new(app.handle().clone()));
            // Limpia las imágenes pegadas viejas sin demorar el arranque.
            std::thread::spawn(paste::remove_old);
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
            commands::list_dir,
            commands::read_file,
            commands::write_file,
            commands::file_modified,
            commands::read_image,
            commands::load_canvas_background,
            commands::save_canvas_background,
            commands::find_commands,
            commands::load_settings,
            commands::save_settings,
            commands::agent_usage,
            commands::claude_limits,
            commands::set_claude_statusline,
            paste::save_pasted_image,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Lenz");
}
