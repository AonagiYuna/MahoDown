use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use tauri::{AppHandle, Emitter};

use crate::i18n::{self, tr};
use crate::settings::{get_secret, load_settings, AppSettings};

const DOC_START: &str = "<<<MAHODOWN_DOC>>>";
const DOC_END: &str = "<<<END>>>";

fn is_local_endpoint(base: &str) -> bool {
    let lower = base.to_ascii_lowercase();
    lower.contains("://127.0.0.1")
        || lower.contains("://localhost")
        || lower.contains("://[::1]")
        || lower.contains("://0.0.0.0")
}

fn resolve_api_key(base: &str) -> Result<Option<String>, String> {
    let key = get_secret("ai", "token").filter(|s| !s.trim().is_empty());
    if key.is_some() {
        return Ok(key);
    }
    if is_local_endpoint(base) {
        return Ok(None);
    }
    Err(tr(
        "请先在设置 → AI 中填写 API Key",
        "Please configure your API Key in Settings → AI first",
    )
    .into())
}

/// OpenAI-compatible chat completion (DeepSeek / OpenAI / Ollama / SiliconFlow / Moonshot …).
pub fn complete(action: &str, text: &str, context: &str) -> Result<String, String> {
    let settings = load_settings();
    let base = settings
        .ai_base_url
        .trim()
        .trim_end_matches('/')
        .to_string();
    if base.is_empty() {
        return Err(tr(
            "请先在设置 → AI 中配置 API Base URL",
            "Please configure API Base URL in Settings → AI first",
        )
        .into());
    }
    let model = if settings.ai_model.trim().is_empty() {
        "deepseek-chat".to_string()
    } else {
        settings.ai_model.trim().to_string()
    };
    let key = resolve_api_key(&base)?;

    let (system, user) = build_messages(action, text, context)?;
    let body = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": system },
            { "role": "user", "content": user }
        ],
        "temperature": if action == "continue" { 0.8 } else { 0.4 },
        "stream": false
    });

    let content = post_completion(&base, key.as_deref(), &body)?;
    Ok(strip_outer_fence(&content))
}

fn build_chat_payload(
    messages: &[(String, String)],
    document: &str,
    model: &str,
    stream: bool,
) -> Value {
    let (system, doc_msg) = if i18n::is_zh() {
        (
            format!(
                "你是 MahoDown 的写作助手，嵌入在一个 Markdown 编辑器里。\n\
                 - 正常问答时用简洁中文回复。\n\
                 - 当用户希望你修改文档（润色、改写、增删、翻译、调整结构等）时：先用一两句话说明你改了什么，\
                 然后输出【完整】的修改后 Markdown 文档，并严格用下面两行标记包裹（每个标记独占一行）：\n\
                 {DOC_START}\n（这里放完整文档内容）\n{DOC_END}\n\
                 只有确实修改文档时才输出这个块；纯问答不要输出。必须输出整篇文档（含未改动部分），不要用省略号省略。"
            ),
            format!("这是当前文档，全文如下：\n{DOC_START}\n{document}\n{DOC_END}"),
        )
    } else {
        (
            format!(
                "You are MahoDown's writing assistant embedded inside a Markdown editor.\n\
                 - For general Q&A, reply concisely in the user's language.\n\
                 - When the user asks you to edit the document (polish, rewrite, add/remove, translate, restructure, etc.): \
                 first explain what you changed in 1–2 sentences, then output the COMPLETE updated Markdown document \
                 wrapped strictly between these two delimiter lines (each on its own line):\n\
                 {DOC_START}\n(full updated document here)\n{DOC_END}\n\
                 Only output this block when actually editing the document; omit it for Q&A. Always output the entire document without eliding unchanged sections."
            ),
            format!("Here is the current document:\n{DOC_START}\n{document}\n{DOC_END}"),
        )
    };

    let mut msgs = vec![
        json!({ "role": "system", "content": system }),
        json!({ "role": "system", "content": doc_msg }),
    ];
    for (role, content) in messages {
        let r = if role == "assistant" { "assistant" } else { "user" };
        msgs.push(json!({ "role": r, "content": content }));
    }

    json!({
        "model": model,
        "messages": msgs,
        "temperature": 0.5,
        "stream": stream
    })
}

fn resolve_base_and_model(model_override: &str) -> Result<(String, String, Option<String>), String> {
    let settings = load_settings();
    let base = settings
        .ai_base_url
        .trim()
        .trim_end_matches('/')
        .to_string();
    if base.is_empty() {
        return Err(tr(
            "请先在设置 → AI 中配置 API Base URL",
            "Please configure API Base URL in Settings → AI first",
        )
        .into());
    }
    let model = {
        let m = model_override.trim();
        if !m.is_empty() {
            m.to_string()
        } else if settings.ai_model.trim().is_empty() {
            "deepseek-chat".to_string()
        } else {
            settings.ai_model.trim().to_string()
        }
    };
    let key = resolve_api_key(&base)?;
    Ok((base, model, key))
}

/// Non-streaming chat fallback.
pub fn chat(
    messages: &[(String, String)],
    document: &str,
    model_override: &str,
) -> Result<Value, String> {
    let (base, model, key) = resolve_base_and_model(model_override)?;
    let body = build_chat_payload(messages, document, &model, false);
    let content = post_completion(&base, key.as_deref(), &body)?;
    let (reply, doc, truncated) = split_doc(&content);
    Ok(json!({ "reply": reply, "document": doc, "truncated": truncated }))
}

/// Streaming chat via SSE: emits `ai:stream` events to the frontend while assembling full output.
pub fn chat_stream(
    app: &AppHandle,
    request_id: &str,
    messages: &[(String, String)],
    document: &str,
    model_override: &str,
) -> Result<Value, String> {
    let (base, model, key) = resolve_base_and_model(model_override)?;
    let body = build_chat_payload(messages, document, &model, true);

    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client
        .post(chat_url(&base))
        .header("Content-Type", "application/json")
        .header("Accept", "text/event-stream");
    if let Some(k) = key.as_deref() {
        req = req.header("Authorization", format!("Bearer {k}"));
    }

    let resp = req
        .json(&body)
        .send()
        .map_err(|e| format!("{}: {e}", tr("AI 请求失败", "AI request failed")))?;

    let status = resp.status();
    if !status.is_success() {
        let raw = resp.text().unwrap_or_default();
        let hint = serde_json::from_str::<Value>(&raw)
            .ok()
            .and_then(|v| {
                v.pointer("/error/message")
                    .and_then(|m| m.as_str())
                    .map(|s| s.to_string())
            })
            .unwrap_or_else(|| raw.chars().take(200).collect());
        return Err(format!("{} {status}: {hint}", tr("AI 返回", "AI returned")));
    }

    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    // Some proxies ignore stream:true and return plain application/json.
    if content_type.contains("application/json") {
        let raw = resp.text().map_err(|e| e.to_string())?;
        let parsed: Value = serde_json::from_str(&raw)
            .map_err(|e| format!("{}: {e}", tr("解析 AI 响应失败", "Failed to parse AI response")))?;
        let full = parsed
            .pointer("/choices/0/message/content")
            .and_then(|c| c.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if full.is_empty() {
            return Err(tr("AI 未返回有效内容", "AI returned empty content").into());
        }
        let (reply, doc, truncated) = split_doc(&full);
        let _ = app.emit(
            "ai:stream",
            json!({ "requestId": request_id, "preview": reply, "receivingDoc": doc.is_some(), "done": true }),
        );
        return Ok(json!({ "reply": reply, "document": doc, "truncated": truncated }));
    }

    let reader = BufReader::new(resp);
    let mut full = String::new();
    let mut last_emit = std::time::Instant::now();

    for line_res in reader.lines() {
        let line = match line_res {
            Ok(l) => l,
            Err(_) => break,
        };
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with(':') {
            continue;
        }
        let data = match trimmed.strip_prefix("data:") {
            Some(d) => d.trim(),
            None => continue,
        };
        if data == "[DONE]" {
            break;
        }
        if let Ok(chunk) = serde_json::from_str::<Value>(data) {
            let delta = chunk
                .pointer("/choices/0/delta/content")
                .and_then(|v| v.as_str())
                .or_else(|| {
                    chunk
                        .pointer("/choices/0/message/content")
                        .and_then(|v| v.as_str())
                });
            if let Some(text) = delta {
                full.push_str(text);
                if last_emit.elapsed().as_millis() >= 60 {
                    last_emit = std::time::Instant::now();
                    let (visible_reply, receiving_doc) = stream_preview(&full);
                    let _ = app.emit(
                        "ai:stream",
                        json!({
                            "requestId": request_id,
                            "preview": visible_reply,
                            "receivingDoc": receiving_doc,
                            "done": false
                        }),
                    );
                }
            }
        }
    }

    if full.trim().is_empty() {
        return Err(tr("AI 未返回有效内容", "AI returned empty content").into());
    }

    let (reply, doc, truncated) = split_doc(&full);
    let _ = app.emit(
        "ai:stream",
        json!({ "requestId": request_id, "preview": reply, "receivingDoc": false, "done": true }),
    );
    Ok(json!({ "reply": reply, "document": doc, "truncated": truncated }))
}

fn stream_preview(full: &str) -> (String, bool) {
    if let Some(start) = full.find(DOC_START) {
        let before = full[..start].trim();
        let label = if before.is_empty() {
            tr("正在生成文档改动…", "Generating document edits…").to_string()
        } else {
            before.to_string()
        };
        return (label, true);
    }
    // Hide partial marker prefix near tail while streaming
    let display = full.trim_end_matches('<').to_string();
    (display, false)
}

/// Split an assistant reply into chat text + optional full-document block.
/// Safety: if `DOC_START` appears without a matching `DOC_END`, the output was truncated —
/// NEVER offer a partial/cut-off document for acceptance!
pub fn split_doc(content: &str) -> (String, Option<String>, bool) {
    if let Some(start) = content.find(DOC_START) {
        let before = content[..start].trim().to_string();
        let after = &content[start + DOC_START.len()..];
        if let Some(end) = after.find(DOC_END) {
            let doc = after[..end]
                .trim_matches(|c: char| c == '\n' || c == '\r')
                .to_string();
            let reply = if before.is_empty() {
                tr(
                    "已生成文档改动，请在下方确认。",
                    "Document edits generated. Please review and accept below.",
                )
                .to_string()
            } else {
                before
            };
            return (reply, Some(doc), false);
        } else {
            let reply = if before.is_empty() {
                tr(
                    "⚠ AI 输出达到长度上限被截断，未完整生成文档（已拦截以免破坏原文）。建议分段落让 AI 修改。",
                    "⚠ AI output was truncated before completing the document (blocked to protect your text). Try editing section by section.",
                )
                .to_string()
            } else {
                format!(
                    "{before}\n\n{}",
                    tr(
                        "⚠ 文档输出被截断，未生成可应用改动（避免覆盖丢内容），建议分段落修改。",
                        "⚠ Document output was truncated; edit discarded to prevent data loss. Try editing section by section."
                    )
                )
            };
            return (reply, None, true);
        }
    }
    (content.trim().to_string(), None, false)
}

fn chat_url(base: &str) -> String {
    if base.ends_with("/chat/completions") {
        base.to_string()
    } else if base.ends_with("/v1") {
        format!("{base}/chat/completions")
    } else {
        format!("{base}/v1/chat/completions")
    }
}

/// Shared OpenAI-compatible POST → assistant message content.
fn post_completion(base: &str, key: Option<&str>, body: &Value) -> Result<String, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client
        .post(chat_url(base))
        .header("Content-Type", "application/json");
    if let Some(k) = key {
        req = req.header("Authorization", format!("Bearer {k}"));
    }
    let resp = req
        .json(body)
        .send()
        .map_err(|e| format!("{}: {e}", tr("AI 请求失败", "AI request failed")))?;

    let status = resp.status();
    let raw = resp.text().map_err(|e| e.to_string())?;
    if !status.is_success() {
        let hint = serde_json::from_str::<Value>(&raw)
            .ok()
            .and_then(|v| {
                v.pointer("/error/message")
                    .and_then(|m| m.as_str())
                    .map(|s| s.to_string())
            })
            .unwrap_or_else(|| raw.chars().take(200).collect());
        return Err(format!("{} {status}: {hint}", tr("AI 返回", "AI returned")));
    }
    let parsed: Value = serde_json::from_str(&raw)
        .map_err(|e| format!("{}: {e}", tr("解析 AI 响应失败", "Failed to parse AI response")))?;
    parsed
        .pointer("/choices/0/message/content")
        .and_then(|c| c.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| tr("AI 未返回有效内容", "AI returned empty content").to_string())
}

fn build_messages(action: &str, text: &str, context: &str) -> Result<(String, String), String> {
    let text = text.trim();
    let context = context.trim();
    let zh = i18n::is_zh();
    match action {
        "polish" => {
            if text.is_empty() {
                return Err(tr("请先选中要润色的文字", "Please select text to polish first").into());
            }
            if zh {
                Ok((
                    "你是写作润色助手。保持原文语言、原意、人称与 Markdown 结构（加粗/列表/标题等），\
                     让表达更通顺、准确、自然。只输出润色后的正文，不要解释、不加引号、不要前后缀。"
                        .into(),
                    format!("请润色以下内容：\n\n{text}"),
                ))
            } else {
                Ok((
                    "You are a writing editor. Preserve the original language, meaning, voice, and Markdown formatting \
                     (bold, lists, headings, etc.) while making the prose clearer and more natural. Output ONLY the polished text without commentary or quotes."
                        .into(),
                    format!("Please polish the following text:\n\n{text}"),
                ))
            }
        }
        "continue" => {
            let ctx = if !context.is_empty() {
                context
            } else if !text.is_empty() {
                text
            } else {
                return Err(tr("没有可续写的上下文", "No context available to continue from").into());
            };
            let ctx = if ctx.chars().count() > 3000 {
                let s: String = ctx
                    .chars()
                    .rev()
                    .take(3000)
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect();
                s
            } else {
                ctx.to_string()
            };
            if zh {
                Ok((
                    "你是写作助手。根据给定 Markdown 上下文保持相同语言、语气与格式自然续写下一段。\
                     只输出续写部分，不要重复原文，不要解释。"
                        .into(),
                    format!("上下文：\n\n{ctx}\n\n请续写："),
                ))
            } else {
                Ok((
                    "You are a writing assistant. Continue the next paragraph naturally in the same language, tone, and Markdown style as the context. \
                     Output ONLY the continuation without repeating the original text or adding commentary."
                        .into(),
                    format!("Context:\n\n{ctx}\n\nContinue:"),
                ))
            }
        }
        "translate" => {
            if text.is_empty() {
                return Err(tr("请先选中要翻译的文字", "Please select text to translate first").into());
            }
            let mostly_cjk = text
                .chars()
                .filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c))
                .count()
                * 2
                > text.chars().filter(|c| !c.is_whitespace()).count();
            if mostly_cjk {
                Ok((
                    "You are a translator. Preserve all Markdown formatting. Output ONLY the translation without commentary.".into(),
                    format!("Translate the following Chinese into natural English:\n\n{text}"),
                ))
            } else {
                Ok((
                    "你是翻译助手。保持 Markdown 结构。只输出译文，不要解释。".into(),
                    format!("将以下文本翻译成通顺中文：\n\n{text}"),
                ))
            }
        }
        other => Err(format!("{}: {other}", tr("未知 AI 动作", "Unknown AI action"))),
    }
}

fn strip_outer_fence(s: &str) -> String {
    let t = s.trim();
    if let Some(rest) = t.strip_prefix("```") {
        if let Some(nl) = rest.find('\n') {
            let body = &rest[nl + 1..];
            if let Some(end) = body.rfind("```") {
                return body[..end].trim().to_string();
            }
        }
    }
    t.to_string()
}

pub fn ai_settings_public(settings: &AppSettings) -> Value {
    let has_key = get_secret("ai", "token")
        .map(|s| !s.is_empty())
        .unwrap_or(false);
    json!({
        "aiBaseUrl": settings.ai_base_url,
        "aiModel": settings.ai_model,
        "aiApiKey": if has_key { "********" } else { "" },
        "hasAiKey": has_key
    })
}

pub fn merge_ai_into_settings_json(mut value: Value, settings: &AppSettings) -> Value {
    if let Some(obj) = value.as_object_mut() {
        let pub_ai = ai_settings_public(settings);
        if let Some(map) = pub_ai.as_object() {
            for (k, v) in map {
                obj.insert(k.clone(), v.clone());
            }
        }
    }
    value
}

/// Preset catalog for UI (OpenAI-compatible endpoints).
pub fn presets() -> Vec<HashMap<&'static str, &'static str>> {
    vec![
        HashMap::from([
            ("id", "deepseek"),
            ("title", "DeepSeek"),
            ("baseUrl", "https://api.deepseek.com/v1"),
            ("model", "deepseek-chat"),
        ]),
        HashMap::from([
            ("id", "openai"),
            ("title", "OpenAI"),
            ("baseUrl", "https://api.openai.com/v1"),
            ("model", "gpt-4o-mini"),
        ]),
        HashMap::from([
            ("id", "moonshot"),
            ("title", "Moonshot / Kimi"),
            ("baseUrl", "https://api.moonshot.cn/v1"),
            ("model", "moonshot-v1-8k"),
        ]),
        HashMap::from([
            ("id", "siliconflow"),
            ("title", tr("硅基流动", "SiliconFlow")),
            ("baseUrl", "https://api.siliconflow.cn/v1"),
            ("model", "deepseek-ai/DeepSeek-V3"),
        ]),
        HashMap::from([
            ("id", "ollama"),
            ("title", tr("Ollama 本地", "Ollama Local")),
            ("baseUrl", "http://127.0.0.1:11434/v1"),
            ("model", "qwen2.5"),
        ]),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_doc_rejects_truncated_doc() {
        let content = "我润色了第一段。\n<<<MAHODOWN_DOC>>>\n# 标题\n只写了一半";
        let (reply, doc, truncated) = split_doc(content);
        assert!(truncated);
        assert!(doc.is_none());
        assert!(reply.contains("截断") || reply.contains("truncated"));
    }

    #[test]
    fn split_doc_accepts_complete_doc() {
        let content = "已润色。\n<<<MAHODOWN_DOC>>>\n# 标题\n正文\n<<<END>>>";
        let (reply, doc, truncated) = split_doc(content);
        assert!(!truncated);
        assert_eq!(reply, "已润色。");
        assert_eq!(doc.as_deref(), Some("# 标题\n正文"));
    }
}
