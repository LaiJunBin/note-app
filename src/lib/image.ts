const MAX_EDGE = 1920;
const QUALITY = 0.85;

/**
 * 壓縮圖片：最長邊 1920px、轉成 WebP。
 * GIF 保留原檔（保留動畫）；SVG 不處理。
 * 如果壓縮後反而變大，就使用原檔。
 */
export async function compressImage(file: Blob): Promise<Blob> {
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file; // 瀏覽器無法解碼（例如部分 HEIC），保留原檔
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const out = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', QUALITY),
  );
  // Safari 不支援輸出 WebP 時會回傳 PNG，PNG 通常更大，改用 JPEG
  let result = out;
  if (!result || result.type !== 'image/webp') {
    result = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', QUALITY),
    );
  }
  if (!result) return file;
  return result.size < file.size || scale < 1 ? result : file;
}
