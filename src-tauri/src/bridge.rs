use base64::Engine;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::ai;
use crate::export_docx::{self, DocxMedia};
use crate::export_html;
use crate::history;
use crate::i18n::{self, tr};
use crate::images;
use crate::settings::{
    load_settings, merge_settings, recovery_path, remember_recent, save_settings, set_secret,
    settings_to_json,
};
use crate::update;

#[derive(Clone, Debug)]
pub struct WatchedMeta {
    pub mtime: Option<SystemTime>,
    pub len: u64,
    pub hash: String,
}

pub struct AppState {
    pub current_file: Mutex<Option<String>>,
    pub is_dirty: Mutex<bool>,
    pub allow_close: AtomicBool,
    pub frontend_ready: AtomicBool,
    pub watched_files: Mutex<HashMap<String, WatchedMeta>>,
    /// File path passed on the command line (file association / "open with").
    /// Consumed once by the frontend via app:editorReady.
    pub launch_file: Mutex<Option<String>>,
    /// Pre-read markdown for launch_file (same lifetime / single consume).
    pub launch_markdown: Mutex<Option<String>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            current_file: Mutex::new(None),
            is_dirty: Mutex::new(false),
            allow_close: AtomicBool::new(false),
            frontend_ready: AtomicBool::new(false),
            watched_files: Mutex::new(HashMap::new()),
            launch_file: Mutex::new(None),
            launch_markdown: Mutex::new(None),
        }
    }
}

pub fn hash_bytes(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn record_watched(state: &AppState, path: &str, bytes: &[u8]) {
    let meta = fs::metadata(path).ok();
    let entry = WatchedMeta {
        mtime: meta.as_ref().and_then(|m| m.modified().ok()),
        len: meta.map(|m| m.len()).unwrap_or(bytes.len() as u64),
        hash: hash_bytes(bytes),
    };
    state
        .watched_files
        .lock()
        .unwrap()
        .insert(path.to_string(), entry);
}

#[tauri::command]
pub async fn bridge_dispatch(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    command: String,
    payload: Value,
) -> Result<Value, String> {
    let state = Arc::clone(state.inner());
    let app2 = app.clone();
    let light = matches!(
        command.as_str(),
        "app:editorReady"
            | "app:getSettings"
            | "app:getRecentFiles"
            | "app:setDirtyState"
            | "app:forceClose"
            | "file:setActive"
            | "file:unwatch"
            | "ai:presets"
    );
    if light {
        return dispatch_sync(&app2, &state, &command, payload);
    }
    tokio::task::spawn_blocking(move || dispatch_sync(&app2, &state, &command, payload))
        .await
        .map_err(|e| e.to_string())?
}

fn dispatch_sync(
    app: &AppHandle,
    state: &AppState,
    command: &str,
    payload: Value,
) -> Result<Value, String> {
    match command {
        "app:editorReady" => editor_ready(app, state),
        "app:setDirtyState" => {
            let dirty = payload
                .get("isDirty")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            *state.is_dirty.lock().unwrap() = dirty;
            update_title(app, state);
            Ok(json!({ "ok": true }))
        }
        "app:forceClose" => {
            state.allow_close.store(true, Ordering::SeqCst);
            *state.is_dirty.lock().unwrap() = false;
            let _ = fs::remove_file(recovery_path());
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.close();
            }
            Ok(json!({ "ok": true }))
        }
        "app:getSettings" => {
            let s = load_settings();
            Ok(ai::merge_ai_into_settings_json(settings_to_json(&s), &s))
        }
        "app:updateSettings" => {
            let mut merged = merge_settings(load_settings(), &payload);
            if let Some(key) = payload.get("aiApiKey").and_then(|v| v.as_str()) {
                if !key.is_empty() && key != "********" {
                    set_secret("ai", "token", key)?;
                }
            }
            if let Some(v) = payload.get("aiBaseUrl").and_then(|x| x.as_str()) {
                merged.ai_base_url = v.trim().to_string();
            }
            if let Some(v) = payload.get("aiModel").and_then(|x| x.as_str()) {
                merged.ai_model = v.trim().to_string();
            }
            i18n::sync_from_settings(&merged);
            save_settings(&merged)?;
            update_title(app, state);
            Ok(ai::merge_ai_into_settings_json(
                settings_to_json(&merged),
                &merged,
            ))
        }
        "ai:complete" => {
            let action = payload
                .get("action")
                .and_then(|v| v.as_str())
                .unwrap_or("polish");
            let text = payload.get("text").and_then(|v| v.as_str()).unwrap_or("");
            let context = payload
                .get("context")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let content = ai::complete(action, text, context)?;
            Ok(json!({ "content": content, "action": action }))
        }
        "ai:chat" => {
            let messages = parse_chat_messages(&payload);
            let document = payload
                .get("document")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let model = payload.get("model").and_then(|v| v.as_str()).unwrap_or("");
            ai::chat(&messages, document, model)
        }
        "ai:chatStream" => {
            let messages = parse_chat_messages(&payload);
            let document = payload
                .get("document")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let model = payload.get("model").and_then(|v| v.as_str()).unwrap_or("");
            let request_id = payload
                .get("requestId")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            ai::chat_stream(app, request_id, &messages, document, model)
        }
        "ai:presets" => Ok(json!({ "presets": ai::presets() })),
        "app:checkUpdate" => update::check_update(),
        "app:applyUpdate" => {
            state.allow_close.store(true, Ordering::SeqCst);
            update::apply_update(app)
        }
        "app:openExternal" => {
            let url = payload
                .get("url")
                .and_then(|v| v.as_str())
                .ok_or("url required")?;
            update::open_external(url)?;
            Ok(json!({ "ok": true }))
        }
        "app:getUpdateMeta" => Ok(json!({
            "currentVersion": env!("CARGO_PKG_VERSION"),
            "repo": update::GITHUB_REPO,
            "repoUrl": update::repo_web_url(),
            "releasesUrl": update::releases_url(),
            "configured": !update::GITHUB_REPO.contains("YOUR_GITHUB"),
        })),
        "app:getRecentFiles" => {
            let s = load_settings();
            Ok(json!({ "items": recent_items(&s) }))
        }
        "app:setSecret" => {
            let host_id = payload
                .get("hostId")
                .and_then(|v| v.as_str())
                .ok_or("hostId required")?;
            let key = payload
                .get("key")
                .and_then(|v| v.as_str())
                .unwrap_or("secret");
            let value = payload.get("value").and_then(|v| v.as_str()).unwrap_or("");
            set_secret(host_id, key, value)?;
            Ok(json!({ "ok": true }))
        }
        "recovery:save" => {
            let markdown = payload
                .get("markdown")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let file_path = payload.get("filePath").and_then(|v| v.as_str());
            let draft = json!({
                "filePath": file_path,
                "markdown": markdown,
                "savedAt": chrono::Utc::now().to_rfc3339()
            });
            let text = serde_json::to_string(&draft).map_err(|e| e.to_string())?;
            fs::write(recovery_path(), text).map_err(|e| e.to_string())?;
            Ok(json!({ "ok": true }))
        }
        "recovery:clear" => {
            let _ = fs::remove_file(recovery_path());
            Ok(json!({ "ok": true }))
        }
        "file:setActive" => {
            let path = payload
                .get("filePath")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let dirty = payload
                .get("isDirty")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            *state.current_file.lock().unwrap() = path;
            *state.is_dirty.lock().unwrap() = dirty;
            update_title(app, state);
            Ok(json!({ "ok": true }))
        }
        "file:unwatch" => {
            if let Some(p) = payload.get("filePath").and_then(|v| v.as_str()) {
                state.watched_files.lock().unwrap().remove(p);
            }
            Ok(json!({ "ok": true }))
        }
        "file:new" => {
            *state.current_file.lock().unwrap() = None;
            *state.is_dirty.lock().unwrap() = false;
            update_title(app, state);
            Ok(json!({
                "markdown": tr("# 未命名文档\n\n开始书写…\n", "# Untitled\n\nStart writing…\n"),
                "filePath": null,
                "isDirty": false
            }))
        }
        "file:open" => open_file(app, state, payload.get("filePath").and_then(|v| v.as_str())),
        "file:save" => save_file(app, state, &payload, false, false),
        "file:saveAs" => save_file(app, state, &payload, true, false),
        "file:saveSilent" => save_file(app, state, &payload, false, true),
        "file:listDir" => list_dir_markdown(
            state,
            payload.get("dirPath").and_then(|v| v.as_str()),
        ),
        "file:pickFolder" => pick_folder(app),
        "file:createInDir" => create_file_in_dir(
            state,
            payload.get("dirPath").and_then(|v| v.as_str()),
            payload.get("fileName").and_then(|v| v.as_str()),
        ),
        "file:readAsset" => {
            let rel = payload
                .get("relativePath")
                .and_then(|v| v.as_str())
                .ok_or("relativePath required")?;
            let doc = payload
                .get("documentPath")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| state.current_file.lock().unwrap().clone());
            images::read_asset(doc.as_deref(), rel)
        }
        "temp:writeFile" => {
            let name = payload
                .get("originalFileName")
                .and_then(|v| v.as_str())
                .unwrap_or("image.png");
            let b64 = payload
                .get("base64")
                .and_then(|v| v.as_str())
                .ok_or("base64 required")?;
            Ok(json!(images::write_temp_file(name, b64)?))
        }
        "image:upload" => {
            let settings = load_settings();
            let source = payload
                .get("sourcePath")
                .and_then(|v| v.as_str())
                .ok_or("sourcePath required")?;
            let name = payload
                .get("originalFileName")
                .and_then(|v| v.as_str())
                .unwrap_or("image.png");
            let ct = payload
                .get("contentType")
                .and_then(|v| v.as_str())
                .unwrap_or("application/octet-stream");
            let doc = payload
                .get("documentPath")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| state.current_file.lock().unwrap().clone());
            let host = payload.get("hostId").and_then(|v| v.as_str());
            images::upload_image(&settings, source, name, ct, doc.as_deref(), host)
        }
        "image:cleanupUnused" => {
            let doc = payload
                .get("documentPath")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| state.current_file.lock().unwrap().clone());
            let refs: Vec<String> = payload
                .get("referenced")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_default();
            let dry_run = payload
                .get("dryRun")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            images::cleanup_unused_local_images(doc.as_deref(), &refs, dry_run)
        }
        "provider:testConnection" => {
            let host = payload
                .get("hostId")
                .and_then(|v| v.as_str())
                .ok_or("hostId required")?;
            let (ok, message) = images::test_connection(&load_settings(), host)?;
            Ok(json!({ "ok": ok, "message": message }))
        }
        "history:list" => {
            let path = payload
                .get("filePath")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| state.current_file.lock().unwrap().clone());
            Ok(json!({ "items": history::list_snapshots(path.as_deref())? }))
        }
        "history:save" => {
            let md = payload
                .get("markdown")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let kind = payload
                .get("kind")
                .and_then(|v| v.as_str())
                .unwrap_or("manual");
            let path = payload
                .get("filePath")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| state.current_file.lock().unwrap().clone());
            let info = history::save_snapshot(path.as_deref(), md, kind)?;
            Ok(serde_json::to_value(info).unwrap_or(json!({})))
        }
        "history:load" => {
            let id = payload
                .get("id")
                .or_else(|| payload.get("snapshotId"))
                .and_then(|v| v.as_str())
                .ok_or("id required")?;
            let path = payload
                .get("filePath")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| state.current_file.lock().unwrap().clone());
            Ok(json!({ "markdown": history::load_snapshot(path.as_deref(), id)? }))
        }
        "export:file" => export_file(app, &payload),
        "print:document" => Ok(json!({ "ok": true, "note": tr("请使用前端应用内打印", "Please use the in-app print dialog") })),
        other => Err(format!("Unknown command: {other}")),
    }
}

fn parse_chat_messages(payload: &Value) -> Vec<(String, String)> {
    payload
        .get("messages")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|m| {
                    let role = m.get("role").and_then(|r| r.as_str())?.to_string();
                    let content = m.get("content").and_then(|c| c.as_str())?.to_string();
                    Some((role, content))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn ensure_nl(s: &str) -> String {
    let normalized = s.replace("\r\n", "\n").replace('\r', "\n");
    if normalized.ends_with('\n') {
        normalized
    } else {
        format!("{normalized}\n")
    }
}

fn recent_items(settings: &crate::settings::AppSettings) -> Vec<Value> {
    settings
        .recent_files
        .iter()
        .filter(|p| Path::new(p).exists())
        .take(12)
        .map(|p| {
            let name = Path::new(p)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(p)
                .to_string();
            json!({ "filePath": p, "fileName": name, "lastWriteTime": "" })
        })
        .collect()
}

fn read_pending_recovery() -> Option<Value> {
    let path = recovery_path();
    let text = fs::read_to_string(&path).ok()?;
    let val: Value = serde_json::from_str(&text).ok()?;
    let md = val.get("markdown").and_then(|v| v.as_str())?;
    if md.trim().is_empty() {
        let _ = fs::remove_file(&path);
        return None;
    }
    // If filePath matches an existing disk file with identical content, discard stale draft
    if let Some(fp) = val.get("filePath").and_then(|v| v.as_str()) {
        if let Ok(disk) = fs::read_to_string(fp) {
            if ensure_nl(&disk) == ensure_nl(md) {
                let _ = fs::remove_file(&path);
                return None;
            }
        }
    }
    Some(val)
}

fn editor_ready(app: &AppHandle, state: &AppState) -> Result<Value, String> {
    state.frontend_ready.store(true, Ordering::SeqCst);
    let open = state.launch_file.lock().unwrap().take();
    let mut markdown = state.launch_markdown.lock().unwrap().take();
    let mut settings = load_settings();
    i18n::sync_from_settings(&settings);

    if let Some(ref path) = open {
        if markdown.is_none() {
            markdown = fs::read_to_string(path).ok();
        }
        if let Some(ref md) = markdown {
            record_watched(state, path, md.as_bytes());
        }
        *state.current_file.lock().unwrap() = Some(path.clone());
        *state.is_dirty.lock().unwrap() = false;
        remember_recent(&mut settings, path);
        let to_save = settings.clone();
        std::thread::spawn(move || {
            let _ = save_settings(&to_save);
        });
        update_title(app, state);
    }

    let settings_json = ai::merge_ai_into_settings_json(settings_to_json(&settings), &settings);
    let recent = recent_items(&settings);
    let md_out = markdown.map(|m| ensure_nl(&m));
    let recovery = read_pending_recovery();

    Ok(json!({
        "isReady": true,
        "platform": std::env::consts::OS,
        "systemLocale": i18n::detect_system_lang(),
        "captionInsetPx": 0,
        "openPath": open,
        "markdown": md_out,
        "settings": settings_json,
        "recent": recent,
        "recovery": recovery
    }))
}

fn update_title(app: &AppHandle, state: &AppState) {
    let dirty = *state.is_dirty.lock().unwrap();
    let path = state.current_file.lock().unwrap().clone();
    let name = path
        .as_ref()
        .and_then(|p| Path::new(p).file_name())
        .and_then(|n| n.to_str())
        .unwrap_or(tr("未命名.md", "Untitled.md"));
    let title = if dirty {
        format!("MahoDown — {name} •")
    } else {
        format!("MahoDown — {name}")
    };
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_title(&title);
    }
}

fn open_file(app: &AppHandle, state: &AppState, explicit: Option<&str>) -> Result<Value, String> {
    let path = if let Some(p) = explicit {
        PathBuf::from(p)
    } else {
        match app
            .dialog()
            .file()
            .add_filter("Markdown", &["md", "markdown", "txt"])
            .blocking_pick_file()
        {
            Some(FilePath::Path(p)) => p,
            Some(_) => return Err(tr("不支持的路径类型", "Unsupported path type").into()),
            None => return Ok(json!({ "cancelled": true })),
        }
    };
    let raw_bytes = fs::read(&path).map_err(|e| format!("{}: {e}", tr("打开失败", "Failed to open")))?;
    let markdown = String::from_utf8(raw_bytes.clone())
        .map_err(|_| tr("文件不是有效的 UTF-8 文本", "File is not valid UTF-8 text").to_string())?;
    let path_str = path.to_string_lossy().to_string();
    record_watched(state, &path_str, &raw_bytes);
    *state.current_file.lock().unwrap() = Some(path_str.clone());
    *state.is_dirty.lock().unwrap() = false;
    let mut settings = load_settings();
    i18n::sync_from_settings(&settings);
    remember_recent(&mut settings, &path_str);
    let _ = save_settings(&settings);
    update_title(app, state);
    Ok(json!({
        "markdown": ensure_nl(&markdown),
        "filePath": path_str,
        "isDirty": false
    }))
}

fn save_file(
    app: &AppHandle,
    state: &AppState,
    payload: &Value,
    force_as: bool,
    silent: bool,
) -> Result<Value, String> {
    let markdown = payload
        .get("markdown")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let mut path = payload
        .get("filePath")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .or_else(|| state.current_file.lock().unwrap().clone());

    if force_as || path.is_none() {
        if silent {
            return Ok(json!({ "skipped": true }));
        }
        let suggested = path
            .as_ref()
            .and_then(|p| Path::new(p).file_name())
            .and_then(|n| n.to_str())
            .unwrap_or(tr("未命名.md", "Untitled.md"));
        match app
            .dialog()
            .file()
            .add_filter("Markdown", &["md"])
            .set_file_name(suggested)
            .blocking_save_file()
        {
            Some(FilePath::Path(p)) => {
                let p = if p.extension().is_none() {
                    p.with_extension("md")
                } else {
                    p
                };
                path = Some(p.to_string_lossy().to_string());
            }
            Some(_) => return Err(tr("不支持的路径类型", "Unsupported path type").into()),
            None => return Ok(json!({ "cancelled": true })),
        }
    }
    let path_str = path.ok_or(tr("无保存路径", "No save path specified"))?;
    let content = ensure_nl(markdown);
    fs::write(&path_str, content.as_bytes())
        .map_err(|e| format!("{}: {e}", tr("保存失败", "Failed to save")))?;
    record_watched(state, &path_str, content.as_bytes());
    let _ = fs::remove_file(recovery_path());

    *state.current_file.lock().unwrap() = Some(path_str.clone());
    *state.is_dirty.lock().unwrap() = false;
    if !silent {
        let mut settings = load_settings();
    i18n::sync_from_settings(&settings);
        remember_recent(&mut settings, &path_str);
        let _ = save_settings(&settings);
        let _ = history::save_snapshot(Some(&path_str), &content, "manual-save");
    }
    update_title(app, state);
    Ok(json!({
        "filePath": path_str,
        "markdown": content,
        "isDirty": false,
        "saved": true
    }))
}

fn pick_folder(app: &AppHandle) -> Result<Value, String> {
    match app.dialog().file().blocking_pick_folder() {
        Some(FilePath::Path(p)) => Ok(json!({ "dirPath": p.to_string_lossy().to_string() })),
        Some(_) => Err(tr("不支持的目录类型", "Unsupported folder type").into()),
        None => Ok(json!({ "cancelled": true })),
    }
}

fn create_file_in_dir(
    state: &AppState,
    dir_opt: Option<&str>,
    name_opt: Option<&str>,
) -> Result<Value, String> {
    let dir = match dir_opt {
        Some(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => state
            .current_file
            .lock()
            .unwrap()
            .as_ref()
            .and_then(|p| Path::new(p).parent().map(|pp| pp.to_path_buf()))
            .ok_or(tr(
                "请先打开文件夹或保存当前文档",
                "Please open a folder or save the current document first",
            ))?,
    };
    let raw_name = name_opt.unwrap_or("").trim();
    if raw_name.is_empty() || raw_name.contains('/') || raw_name.contains('\\') || raw_name.contains("..") {
        return Err(tr("无效文件名", "Invalid file name").into());
    }
    let final_name = if raw_name.ends_with(".md") || raw_name.ends_with(".markdown") {
        raw_name.to_string()
    } else {
        format!("{raw_name}.md")
    };
    let full = dir.join(&final_name);
    if full.exists() {
        return Err(tr("同名文件已存在", "A file with this name already exists").into());
    }
    let title = Path::new(&final_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(tr("新文档", "New Document"));
    let content = format!("# {title}\n\n");
    fs::write(&full, content.as_bytes())
        .map_err(|e| format!("{}: {e}", tr("创建失败", "Failed to create file")))?;
    let path_str = full.to_string_lossy().to_string();
    record_watched(state, &path_str, content.as_bytes());
    Ok(json!({
        "filePath": path_str,
        "markdown": content
    }))
}

fn list_dir_markdown(state: &AppState, explicit_dir: Option<&str>) -> Result<Value, String> {
    let root: Option<PathBuf> = match explicit_dir {
        Some(d) if !d.trim().is_empty() => Some(PathBuf::from(d)),
        _ => state
            .current_file
            .lock()
            .unwrap()
            .as_ref()
            .and_then(|p| Path::new(p).parent().map(|pp| pp.to_path_buf())),
    };
    let Some(dir) = root else {
        return Ok(json!({ "dirPath": null, "entries": [] }));
    };
    if !dir.is_dir() {
        return Ok(json!({ "dirPath": null, "entries": [] }));
    }

    let entries = scan_dir_entries(&dir, 0);
    Ok(json!({
        "dirPath": dir.to_string_lossy().to_string(),
        "dirName": dir.file_name().and_then(|n| n.to_str()).unwrap_or(""),
        "entries": entries
    }))
}

fn scan_dir_entries(dir: &Path, depth: usize) -> Vec<Value> {
    if depth > 2 {
        return vec![];
    }
    let Ok(rd) = fs::read_dir(dir) else {
        return vec![];
    };
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    for entry in rd.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.')
            || matches!(
                name.as_str(),
                "node_modules" | "target" | "dist" | "build" | "img"
            )
        {
            continue;
        }
        if path.is_dir() {
            let children = scan_dir_entries(&path, depth + 1);
            if !children.is_empty() {
                dirs.push((
                    name.to_lowercase(),
                    json!({
                        "kind": "dir",
                        "name": name,
                        "path": path.to_string_lossy().to_string(),
                        "children": children
                    }),
                ));
            }
        } else if path.is_file() {
            let is_md = matches!(
                path.extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_ascii_lowercase())
                    .as_deref(),
                Some("md" | "markdown" | "txt")
            );
            if is_md {
                files.push((
                    name.to_lowercase(),
                    json!({
                        "kind": "file",
                        "name": name,
                        "path": path.to_string_lossy().to_string()
                    }),
                ));
            }
        }
    }
    dirs.sort_by(|a, b| a.0.cmp(&b.0));
    files.sort_by(|a, b| a.0.cmp(&b.0));
    let mut out: Vec<Value> = dirs.into_iter().map(|(_, v)| v).collect();
    out.extend(files.into_iter().map(|(_, v)| v));
    out.truncate(150);
    out
}

fn decode_media_item(val: &Value) -> Option<DocxMedia> {
    let b64 = val.get("base64")?.as_str()?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .ok()?;
    let ext = val
        .get("ext")
        .and_then(|v| v.as_str())
        .unwrap_or("png")
        .to_string();
    let width_px = val.get("width").and_then(|v| v.as_u64()).unwrap_or(640) as u32;
    let height_px = val.get("height").and_then(|v| v.as_u64()).unwrap_or(360) as u32;
    Some(DocxMedia {
        bytes,
        ext,
        width_px,
        height_px,
    })
}

fn export_file(app: &AppHandle, payload: &Value) -> Result<Value, String> {
    let format = payload
        .get("format")
        .and_then(|v| v.as_str())
        .unwrap_or("html")
        .to_lowercase();
    let markdown = payload
        .get("markdown")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let title = payload
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or(tr("导出", "export"));
    let dark = payload
        .get("dark")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let (filter_name, exts, default_ext) = match format.as_str() {
        "html" => ("HTML", vec!["html"], "html"),
        "word" => ("Word", vec!["docx"], "docx"),
        "png" => (tr("PNG 图片", "PNG Image"), vec!["png"], "png"),
        "pdf" => (tr("HTML (打印转 PDF)", "HTML (Print to PDF)"), vec!["html"], "html"),
        _ => return Err(tr("不支持的导出格式。", "Unsupported export format.").into()),
    };

    let path = match app
        .dialog()
        .file()
        .add_filter(filter_name, &exts)
        .set_file_name(&format!("{title}.{default_ext}"))
        .blocking_save_file()
    {
        Some(FilePath::Path(p)) => p,
        Some(_) => return Err(tr("不支持的路径类型", "Unsupported path type").into()),
        None => return Ok(json!({ "cancelled": true })),
    };

    match format.as_str() {
        "html" => {
            if let Some(rendered) = payload.get("renderedHtml").and_then(|v| v.as_str()) {
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                fs::write(&path, rendered.as_bytes()).map_err(|e| e.to_string())?;
            } else {
                export_html::export_html(&path, title, markdown, dark)?;
            }
        }
        "word" => {
            let mut media_by_url = HashMap::new();
            if let Some(obj) = payload.get("docxMedia").and_then(|v| v.as_object()) {
                for (k, v) in obj {
                    if let Some(m) = decode_media_item(v) {
                        media_by_url.insert(k.clone(), m);
                    }
                }
            }
            let mut mermaid_pngs = Vec::new();
            if let Some(arr) = payload.get("mermaidPngs").and_then(|v| v.as_array()) {
                for item in arr {
                    if let Some(m) = decode_media_item(item) {
                        mermaid_pngs.push(m);
                    }
                }
            }
            export_docx::write_docx(&path, markdown, &media_by_url, &mermaid_pngs)?;
        }
        "png" => {
            let b64 = payload
                .get("pngBase64")
                .and_then(|v| v.as_str())
                .ok_or(tr("缺少图片数据", "Missing image data"))?;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(b64.trim())
                .map_err(|_| tr("PNG 数据解码失败", "Failed to decode PNG data").to_string())?;
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            fs::write(&path, &bytes)
                .map_err(|e| format!("{}: {e}", tr("写入 PNG 失败", "Failed to write PNG")))?;
        }
        "pdf" => {
            if let Some(rendered) = payload.get("renderedHtml").and_then(|v| v.as_str()) {
                fs::write(&path, rendered.as_bytes()).map_err(|e| e.to_string())?;
            } else {
                export_html::export_html(&path, title, markdown, dark)?;
            }
        }
        _ => {}
    }

    Ok(json!({ "filePath": path.to_string_lossy(), "format": format }))
}
