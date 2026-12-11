/** 本機資料有變更時通知同步排程（修改後閒置一段時間自動同步） */
type Listener = () => void;
const listeners = new Set<Listener>();

export function onLocalChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitLocalChange(): void {
  for (const fn of listeners) fn();
}

/** 編輯器註冊「立即儲存尚未存檔的輸入」，同步前與切換畫面時呼叫 */
type Flusher = () => Promise<void> | void;
const flushers = new Set<Flusher>();

export function registerFlusher(fn: Flusher): () => void {
  flushers.add(fn);
  return () => flushers.delete(fn);
}

export async function flushPendingEdits(): Promise<void> {
  await Promise.all([...flushers].map((fn) => fn()));
}
