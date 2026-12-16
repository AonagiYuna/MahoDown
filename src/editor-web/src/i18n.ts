export type UiLang = 'en' | 'zh';
export type LangPref = 'auto' | 'en' | 'zh';

let langPref: LangPref = 'auto';
let systemLocale: UiLang | null = null;

function readQueryLangOverride(): UiLang | null {
  try {
    if (typeof window === 'undefined' || !window.location?.search) return null;
    const raw = new URLSearchParams(window.location.search).get('lang')?.trim().toLowerCase();
    if (raw === 'zh' || raw === 'zh-cn') return 'zh';
    if (raw === 'en' || raw === 'en-us') return 'en';
  } catch {
    // ignore
  }
  return null;
}

export function resolveUiLang(
  pref: LangPref,
  sysLocale: UiLang | null,
  navLanguage: string
): UiLang {
  if (pref === 'zh') return 'zh';
  if (pref === 'en') return 'en';
  if (sysLocale === 'zh' || sysLocale === 'en') return sysLocale;
  return /^zh(?:\b|[-_])/i.test(navLanguage.trim()) ? 'zh' : 'en';
}

export function getLang(): UiLang {
  const override = readQueryLangOverride();
  if (override) return override;
  const nav = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  return resolveUiLang(langPref, systemLocale, nav);
}

export function isZh(): boolean {
  return getLang() === 'zh';
}

export function htmlLang(): string {
  return isZh() ? 'zh-CN' : 'en';
}

export function tr(zh: string, en: string): string {
  return isZh() ? zh : en;
}

export function getLangPreference(): LangPref {
  return langPref;
}

export function syncDocumentLang(): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = htmlLang();
    document.documentElement.dataset.lang = getLang();
  }
}

export function setLangPreference(pref: LangPref): UiLang {
  langPref = pref;
  syncDocumentLang();
  return getLang();
}

export function setSystemLocale(locale: UiLang | null): UiLang {
  systemLocale = locale;
  syncDocumentLang();
  return getLang();
}
