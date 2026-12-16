//! Lightweight locale detection & bilingual (English / Simplified Chinese) helper.
//!
//! Follows POSIX `LC_ALL` / `LC_MESSAGES` / `LANG` / `LANGUAGE` on Unix (and optional env
//! overrides on Windows) so Linux/AppImage environments outside a Chinese locale cleanly
//! default to English, while Chinese locales automatically get Simplified Chinese.

use std::sync::atomic::{AtomicU8, Ordering};

use crate::settings::AppSettings;

/// 0 = auto (follow system locale), 1 = force English, 2 = force Chinese.
static LANG_PREF: AtomicU8 = AtomicU8::new(0);

/// Parse a POSIX or BCP-47 locale tag (e.g. `zh_CN.UTF-8`, `zh-TW`, `en_US.UTF-8`, `C`).
/// Returns `Some(true)` for Chinese, `Some(false)` for non-Chinese, `None` if empty.
pub fn parse_locale_is_zh(raw: &str) -> Option<bool> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // `LANGUAGE` can be a colon-separated priority list like `zh_CN:en_US` or `en_US:zh_CN`.
    let first = trimmed.split(':').find(|s| !s.trim().is_empty())?.trim();
    let lower = first.to_ascii_lowercase();
    if lower == "c" || lower == "posix" || lower.starts_with("c.") || lower.starts_with("posix.") {
        return Some(false);
    }
    let primary = lower
        .split(['_', '-', '.', '@'])
        .next()
        .unwrap_or("");
    Some(primary == "zh")
}

#[cfg(target_os = "windows")]
fn windows_ui_is_zh() -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserDefaultUILanguage() -> u16;
    }
    // Primary language ID is lower 10 bits; LANG_CHINESE = 0x04.
    let lang_id = unsafe { GetUserDefaultUILanguage() };
    (lang_id & 0x03ff) == 0x04
}

/// Detect the OS locale: returns `"zh"` in Chinese locales and `"en"` everywhere else.
pub fn detect_system_lang() -> &'static str {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG", "LANGUAGE"] {
        if let Ok(val) = std::env::var(key) {
            if let Some(is_zh) = parse_locale_is_zh(&val) {
                return if is_zh { "zh" } else { "en" };
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        if windows_ui_is_zh() {
            return "zh";
        }
    }
    "en"
}

/// Sync cached language preference from `AppSettings.language` (`"auto" | "en" | "zh"`).
pub fn sync_from_settings(settings: &AppSettings) {
    let code = match settings.language.trim().to_ascii_lowercase().as_str() {
        "zh" | "zh-cn" | "zh_cn" => 2,
        "en" | "en-us" | "en_us" => 1,
        _ => 0,
    };
    LANG_PREF.store(code, Ordering::Relaxed);
}

pub fn is_zh() -> bool {
    match LANG_PREF.load(Ordering::Relaxed) {
        2 => true,
        1 => false,
        _ => detect_system_lang() == "zh",
    }
}

#[inline]
pub fn tr(zh: &'static str, en: &'static str) -> &'static str {
    if is_zh() {
        zh
    } else {
        en
    }
}

#[cfg(test)]
mod tests {
    use super::parse_locale_is_zh;

    #[test]
    fn parses_posix_and_bcp47_locales() {
        assert_eq!(parse_locale_is_zh("zh_CN.UTF-8"), Some(true));
        assert_eq!(parse_locale_is_zh("zh-CN"), Some(true));
        assert_eq!(parse_locale_is_zh("zh_TW.UTF-8"), Some(true));
        assert_eq!(parse_locale_is_zh("zh_HK:en_US"), Some(true));
        assert_eq!(parse_locale_is_zh("en_US.UTF-8"), Some(false));
        assert_eq!(parse_locale_is_zh("en_US:zh_CN"), Some(false));
        assert_eq!(parse_locale_is_zh("C"), Some(false));
        assert_eq!(parse_locale_is_zh("C.UTF-8"), Some(false));
        assert_eq!(parse_locale_is_zh("POSIX"), Some(false));
        assert_eq!(parse_locale_is_zh("ja_JP.UTF-8"), Some(false));
        assert_eq!(parse_locale_is_zh("de_DE.UTF-8"), Some(false));
        assert_eq!(parse_locale_is_zh(""), None);
        assert_eq!(parse_locale_is_zh("   "), None);
    }
}
