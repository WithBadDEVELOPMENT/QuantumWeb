use tauri::Manager;
use tauri_plugin_shell::ShellExt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let sidecar = app.shell().sidecar("quantum-server").unwrap();
            let (_rx, _child) = sidecar.spawn().expect("Failed to start QUANTUMweb server");

            if let Some(window) = app.get_webview_window("main") {
                std::thread::sleep(std::time::Duration::from_millis(600));
                let _ = window.eval("window.location.replace('http://127.0.0.1:47321/')");
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
