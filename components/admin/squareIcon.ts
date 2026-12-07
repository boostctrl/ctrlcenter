// Squaring an uploaded icon in the admin's browser (#838): a non-square
// raster logo (a wide wordmark used as the favicon) is centred on a
// transparent square canvas, its longest side, so a browser tab or a PWA
// doesn't stretch it. The server once did this with sharp, whose native
// image libraries came under a dozen licences; the browser's canvas needs
// none. SVG (keeps its own ratio) and ICO (already square) pass through, as
// does anything the browser can't read, or a result over the upload limit:
// an upload never fails on this.
import { MAX_ICON_BYTES } from "@/lib/upload-limits";

const SQUARABLE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
// The largest side a squared icon is drawn at.
const MAX_SIDE = 1024;

// Where the image goes on its square: the square's side, and the image's
// size and offset in it. Null when it's square already.
export function squareLayout(width: number, height: number): { side: number; x: number; y: number; w: number; h: number } | null {
  if (!(width > 0 && height > 0) || width === height) return null;
  const side = Math.min(MAX_SIDE, Math.max(width, height));
  const scale = side / Math.max(width, height);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  return { side, x: Math.floor((side - w) / 2), y: Math.floor((side - h) / 2), w, h };
}

export async function squareIcon(file: File): Promise<File> {
  if (!SQUARABLE.has(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const at = squareLayout(bitmap.width, bitmap.height);
    if (!at) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = at.side;
    canvas.height = at.side;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, at.x, at.y, at.w, at.h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob || blob.size > MAX_ICON_BYTES) return file;
    return new File([blob], file.name.replace(/\.[^.]*$/, "") + ".png", { type: "image/png" });
  } catch {
    return file;
  }
}
