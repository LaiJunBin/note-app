import i18n from '../i18n';
import { localDay, nowIso } from '../lib/time';

export interface BuiltinTemplate {
  key: 'meeting' | 'diary' | 'reading';
  title: string;
  content: string;
}

/** 內建範本（不存進 repo，所以不會在兩台裝置重複產生）；{{date}} 會換成今天 */
export function builtinTemplates(): BuiltinTemplate[] {
  const date = localDay(nowIso());
  return (['meeting', 'diary', 'reading'] as const).map((key) => ({
    key,
    title: i18n.t(`templates.${key}Title`),
    content: i18n.t(`templates.${key}`, { date }),
  }));
}

/** 使用者範本中的 {{date}} / {{time}} 變數 */
export function fillTemplate(text: string): string {
  const now = new Date();
  const date = localDay(nowIso(now));
  const time = now.toTimeString().slice(0, 5);
  return text.replace(/\{\{\s*date\s*\}\}/g, date).replace(/\{\{\s*time\s*\}\}/g, time);
}
