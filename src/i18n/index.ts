import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en';
import zhTW from './zh-TW';

export type Lang = 'zh-TW' | 'en';

export function detectLanguage(): Lang {
  try {
    const saved = localStorage.getItem('lang');
    if (saved === 'zh-TW' || saved === 'en') return saved;
  } catch {
    /* ignore */
  }
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh-TW' : 'en';
}

void i18n.use(initReactI18next).init({
  resources: { 'zh-TW': { translation: zhTW }, en: { translation: en } },
  lng: detectLanguage(),
  fallbackLng: 'en',
  // 範本內容裡的 {{date}} 由程式自己替換，所以關掉 i18next 的插值跳脫
  interpolation: { escapeValue: false },
});

export function setLanguage(lang: Lang) {
  try {
    localStorage.setItem('lang', lang);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = lang;
  void i18n.changeLanguage(lang);
}

document.documentElement.lang = i18n.language;

export default i18n;
