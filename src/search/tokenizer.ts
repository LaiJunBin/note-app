const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}';
const TOKEN_RE = new RegExp(`[${CJK}]+|[\\p{L}\\p{N}_]+`, 'gu');
const CJK_START = new RegExp(`^[${CJK}]`, 'u');

/**
 * 中英文混合斷詞：
 * - 中日韓文字：單字 + 兩字一組（bigram），例如「會議紀錄」→ 會 議 紀 錄 會議 議紀 紀錄
 * - 英文數字：以單字為單位（小寫）
 */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(TOKEN_RE)) {
    const s = m[0];
    if (CJK_START.test(s)) {
      const chars = [...s];
      for (const c of chars) out.push(c);
      for (let i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
    } else {
      out.push(s);
    }
  }
  return out;
}

/** 查詢用：中文只用 bigram（單字時才用單字），精準度較高 */
export function tokenizeQuery(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(TOKEN_RE)) {
    const s = m[0];
    if (CJK_START.test(s)) {
      const chars = [...s];
      if (chars.length === 1) out.push(chars[0]);
      for (let i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
    } else {
      out.push(s);
    }
  }
  return out;
}

export function isCjk(s: string): boolean {
  return CJK_START.test(s);
}
