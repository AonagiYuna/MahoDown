mod ai;
mod bridge;
mod export_docx;
mod export_html;
mod history;
mod i18n;
mod images;
mod settings;
mod update;

use std::fs;
use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use bridge::{bridge_dispatch, hash_bytes, AppState};
use serde_json::json;
use tauri::{Emitter, Manager, WindowEvent};

fn is_markdown_path(p: &Path) -> bool {
    p.is_file()
        && matches!(
            p.extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase())
                .as_deref(),
            Some("md") | Some("markdown") | Some("txt")
        )
}

fn find_markdown_arg<I, S>(args: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter().skip(1).find_map(|a| {
        let s = a.as_ref();
        if is_markdown_path(Path::new(s)) {
            Some(s.to_string())
        } else {
            None
        }
    })
}

fn spawn_file_watcher(app: tauri::AppHandle, state: Arc<AppState>) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_millis(750));
            let snapshot: Vec<(String, bridge::WatchedMeta)> = {
                let guard = state.watched_files.lock().unwrap();
                guard
                    .iter()
                    .map(|(k, v)| (k.clone(), v.clone()))
                    .collect()
            };

            for (path, prev) in snapshot {
                let meta = match fs::metadata(&path) {
                    Ok(m) => m,
                    Err(_) => continue,
                };
                let mtime = meta.modified().ok();
                let len = meta.len();
                // Fast skip when mtime & size are unchanged
                if mtime == prev.mtime && len == prev.len {
                    continue;
                }
                let Ok(bytes) = fs::read(&path) else {
                    continue;
                };
                let hash = hash_bytes(&bytes);
                let mut guard = state.watched_files.lock().unwrap();
                if let Some(entry) = guard.get_mut(&path) {
                    entry.mtime = mtime;
                    entry.len = len;
                    if entry.hash == hash {
                        continue;
                    }
                    entry.hash = hash;
                } else {
                    continue;
                }
                drop(guard);

                if let Ok(text) = String::from_utf8(bytes) {
                    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
                    let content = if normalized.ends_with('\n') {
                        normalized
                    } else {
                        format!("{normalized}\n")
                    };
                    let _ = app.emit(
                        "file:externalChanged",
                        json!({
                            "filePath": path,
                            "markdown": content
                        }),
                    );
                }
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    i18n::sync_from_settings(&settings::load_settings());
    let launch_file = find_markdown_arg(std::env::args());
    let launch_markdown = launch_file
        .as_ref()
        .and_then(|p| fs::read_to_string(p).ok());
    let open_on_launch = launch_file.is_some();

    let state = Arc::new(AppState::default());
    if let Some(path) = launch_file {
        *state.launch_file.lock().unwrap() = Some(path);
        *state.launch_markdown.lock().unwrap() = launch_markdown;
    }

    let state_for_close = Arc::clone(&state);
    let state_for_watch = Arc::clone(&state);

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
            if let Some(path) = find_markdown_arg(argv) {
                let _ = app.emit("app:openExternalFile", json!({ "filePath": path }));
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(state)
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if state_for_close.allow_close.load(Ordering::SeqCst) {
                    let _ = fs::remove_file(settings::recovery_path());
                    return;
                }
                let dirty = *state_for_close.is_dirty.lock().unwrap();
                if dirty {
                    api.prevent_close();
                    let _ = window.emit("app:closeRequested", ());
                } else {
                    let _ = fs::remove_file(settings::recovery_path());
                }
            }
        })
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            {
                // Attach standard macOS Edit menu so Cmd+C/V/X/A/Z work natively in WKWebView.
                if let Ok(menu) = tauri::menu::Menu::default(app.handle()) {
                    let _ = app.set_menu(menu);
                }
            }

            spawn_file_watcher(app.handle().clone(), Arc::clone(&state_for_watch));

            if let Some(win) = app.get_webview_window("main") {
                if open_on_launch {
                    use tauri::{LogicalSize, Size};
                    let _ = win.set_size(Size::Logical(LogicalSize::new(1180.0, 760.0)));
                    let _ = win.set_min_size(Some(Size::Logical(LogicalSize::new(800.0, 520.0))));
                    let _ = win.center();
                }
                let _ = win.show();
                let _ = win.set_focus();
                let fallback = win.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(2500));
                    let _ = fallback.show();
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![bridge_dispatch])
        .build(tauri::generate_context!())
        .expect("error while building MahoDown")
        .run(|_app_handle, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        if is_markdown_path(&path) {
                            if let Some(p) = path.to_str() {
                                let state = _app_handle.state::<Arc<AppState>>();
                                if state.frontend_ready.load(Ordering::SeqCst) {
                                    let _ = _app_handle
                                        .emit("app:openExternalFile", json!({ "filePath": p }));
                                } else {
                                    *state.launch_file.lock().unwrap() = Some(p.to_string());
                                    *state.launch_markdown.lock().unwrap() =
                                        fs::read_to_string(p).ok();
                                }
                            }
                        }
                    }
                }
            }
        });
}
