//! Aetheris desktop backend. Each `#[tauri::command]` can be called from React with `invoke("name")`.
//! See "Backend Architecture" and "Desktop App Setup" in the Obsidian vault.

mod auth;
mod content;
mod crash;
mod instances;
mod java;
mod launch;
mod server;
mod settings;
mod skins;
mod capes;
mod media;
mod selfie;
mod tasks;
mod tunnel;
mod util;
mod versions;

use serde::Serialize;
use std::sync::Mutex;
use sysinfo::System;
use tauri::Manager;

static SYS: Mutex<Option<System>> = Mutex::new(None);

#[derive(Serialize)]
struct SystemInfo {
    total_gb: f64,
    used_gb: f64,
    cpu_count: usize,
    os: String,
    data_dir: String,
    version: String,
}

const GB: f64 = 1024.0 * 1024.0 * 1024.0;

#[tauri::command]
fn system_info() -> SystemInfo {
    let mut g = SYS.lock().unwrap();
    if g.is_none() { *g = System::new().ok(); }
    let (total, used) = match g.as_mut() {
        Some(s) => { s.refresh_memory(); (s.total_memory() as f64 / GB, s.used_memory() as f64 / GB) }
        None => (8.0, 0.0),
    };
    SystemInfo {
        total_gb: total,
        used_gb: used,
        cpu_count: std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1),
        os: System::long_os_version().unwrap_or_else(|_| "Unknown OS".into()),
        data_dir: util::data().to_string_lossy().into(),
        version: util::VERSION.into(),
    }
}

pub fn sysinfo_total_gb() -> u32 {
    system_info().total_gb.round() as u32
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_data_dir().expect("no app data folder");
            util::init(app.handle(), dir);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            system_info,
            settings::settings_get, settings::settings_set,
            auth::accounts_list, auth::account_set_active, auth::account_remove, auth::account_add_offline, auth::auth_start, auth::auth_cancel,
            versions::mc_versions, versions::loader_versions,
            instances::instances_list, instances::instance_create, instances::instance_update, instances::instance_delete,
            instances::open_path, instances::open_url, instances::mods_list, instances::mod_toggle, instances::mod_delete,
            launch::instance_install, launch::launch_instance, launch::stop_instance, launch::game_logs, launch::game_logs_clear, launch::jvm_args_preview,
            java::java_list, java::java_install, java::java_remove,
            crash::crash_analyze, crash::apply_fix, crash::prelaunch_check,
            content::content_search, content::content_install, content::content_installed, content::modpack_install,
            content::mrpack_import, content::mrpack_export, content::pack_check_update, content::pack_update,
            server::servers_list, server::server_get, server::server_logs, server::server_create, server::server_install,
            server::server_accept_eula, server::server_delete, server::server_properties, server::server_set_properties,
            server::server_command, server::server_start, server::server_stop, server::server_whitelist,
            skins::skins_list, skins::skin_import_file, skins::skin_import_data, skins::skin_import_player,
            skins::skin_account_current, skins::skin_update, skins::skin_delete, skins::skin_apply,
            capes::capes_list, capes::cape_save, capes::cape_import_file, capes::cape_rename, capes::cape_delete,
            capes::cape_export, capes::capes_lookup, capes::capes_owned, capes::cape_equip,
            media::image_save,
            selfie::selfie_info,
            tunnel::playit_status, tunnel::playit_link, tunnel::playit_unlink, tunnel::tunnel_enable, tunnel::tunnel_disable,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Aetheris")
        .run(|_app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                // Save worlds and close child processes before quitting.
                launch::stop_all();
                tunnel::agent_stop();
                tauri::async_runtime::block_on(server::stop_all_and_wait());
            }
        });
}
