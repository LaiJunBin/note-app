import { db } from '../db';
import { newId } from '../lib/id';
import { extFromFile } from '../lib/files';
import { compressImage } from '../lib/image';
import { nowIso } from '../lib/time';
import type { Asset } from '../types';
import { emitLocalChange } from './changes';

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

export class AttachmentTooLargeError extends Error {}

/** 新增圖片或附件，回傳要插入 Markdown 的文字 */
export async function addAttachment(
  file: File | Blob,
  name = (file as File).name || 'file',
): Promise<{ asset: Asset; markdown: string }> {
  const isImage = file.type.startsWith('image/');
  const data = isImage ? await compressImage(file) : file;
  if (data.size > MAX_ATTACHMENT_BYTES) throw new AttachmentTooLargeError(name);
  const ext = extFromFile(name, data.type);
  const id = `${newId()}.${ext}`;
  const asset: Asset = {
    id,
    path: `assets/${id}`,
    name,
    mime: data.type || 'application/octet-stream',
    size: data.size,
    blob: data,
    remoteSha: null,
    dirty: 1,
    created: nowIso(),
  };
  await db.assets.add(asset);
  emitLocalChange();
  const label = name.replace(/[[\]]/g, '');
  const markdown = isImage
    ? `![${label.replace(/\.[^.]+$/, '')}](../assets/${id})`
    : `[📎 ${label}](../assets/${id})`;
  return { asset, markdown };
}

type Downloader = (asset: Asset) => Promise<Blob | null>;
let downloader: Downloader | null = null;

/** 由同步模組註冊：圖片還沒下載時，從 GitHub 抓取 */
export function setAssetDownloader(fn: Downloader | null) {
  downloader = fn;
}

const inflight = new Map<string, Promise<Blob | null>>();

export async function getAssetBlob(id: string): Promise<Blob | null> {
  const asset = await db.assets.get(id);
  if (!asset) return null;
  if (asset.blob) return asset.blob;
  if (!downloader) return null;
  let p = inflight.get(id);
  if (!p) {
    p = downloader(asset)
      .then(async (blob) => {
        if (blob) await db.assets.update(id, { blob, size: blob.size });
        return blob;
      })
      .finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p;
}

const urlCache = new Map<string, string>();

/** 已經載入過的附件網址（同步取得，用來避免預覽閃爍） */
export function getCachedAssetUrl(id: string): string | undefined {
  return urlCache.get(id);
}

export async function getAssetUrl(id: string): Promise<string | null> {
  const cached = urlCache.get(id);
  if (cached) return cached;
  const blob = await getAssetBlob(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(id, url);
  return url;
}
