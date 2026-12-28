// The upload limits, safe to import from the browser (lib/uploads.ts holds
// the node-only rest).
import { formatDecimalBytes } from "./format";

export const MAX_ICON_BYTES = 512 * 1024; // 512 KB
// A font (#825): a WOFF2 with every Latin letter is some 20 to 200 KB, and
// one with Chinese or Japanese in it runs to a few MB.
export const MAX_FONT_BYTES = 2 * 1024 * 1024; // 2 MB
// And one that isn't called a WOFF2, before it's read.
export const NOT_WOFF2_NAME = "CtrlCenter takes a font as a .woff2 file, the kind made for websites. A .ttf, .otf or .woff can be converted to one.";

// A limit in round numbers, as every page says it: "512 KB", "2 MB". What it
// allows is a little more, never less.
const limitWords = (max: number) => (max >= 1024 ** 2 ? `${max / 1024 ** 2} MB` : `${max / 1024} KB`);

// Why an image, or a font, can't be taken for its size, saying how big it is
// (#913): "Image must be 1 byte to 512 KB." didn't, for a 6 MB photo. Null
// when it can.
export function uploadSizeProblem(size: number, max: number, what: string, kind = "image"): string | null {
  if (size === 0) return `That ${kind} is empty.`;
  if (size <= max) return null;
  return `That ${kind} is ${formatDecimalBytes(size)}; ${what} can be at most ${limitWords(max)}. Use a smaller one.`;
}
