import { describe, expect, it } from 'vitest';
import { resolveUiLang } from './i18n';

describe('resolveUiLang', () => {
  it('honors explicit language overrides', () => {
    expect(resolveUiLang('en', 'zh', 'zh-CN')).toBe('en');
    expect(resolveUiLang('zh', 'en', 'en-US')).toBe('zh');
  });

  it('prefers authoritative OS systemLocale from Rust when auto', () => {
    expect(resolveUiLang('auto', 'en', 'zh-CN')).toBe('en');
    expect(resolveUiLang('auto', 'zh', 'en-US')).toBe('zh');
  });

  it('falls back to navigator.language and defaults non-Chinese locales to English', () => {
    expect(resolveUiLang('auto', null, 'zh-CN')).toBe('zh');
    expect(resolveUiLang('auto', null, 'zh_TW')).toBe('zh');
    expect(resolveUiLang('auto', null, 'en-US')).toBe('en');
    expect(resolveUiLang('auto', null, 'de-DE')).toBe('en');
    expect(resolveUiLang('auto', null, 'ja-JP')).toBe('en');
    expect(resolveUiLang('auto', null, '')).toBe('en');
  });
});
