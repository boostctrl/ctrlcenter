// Whether some bytes are a PNG an icon can be, read from the file itself
// rather than from its name or what it was sent as (#1370): its signature, a
// header with a size an icon might have, and the chunk that ends one, so a
// file cut short isn't kept.

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const END = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]; // "IEND" and its checksum

// A picture takes four bytes a point once it's drawn, however small its file:
// a few KB can say they're 60,000 points a side. This is 32 MB of them, and
// all but one of the icon set's fit.
const MAX_POINTS = 8_000_000;

const holds = (bytes: Uint8Array, from: number, expected: readonly number[]) => expected.every((b, i) => bytes[from + i] === b);

// Its width and height, or null for anything that isn't such a PNG.
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 45 || !holds(bytes, 0, SIGNATURE)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The header comes first, and is always 13 bytes: "IHDR".
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return null;
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  if (width === 0 || height === 0 || width * height > MAX_POINTS) return null;
  return holds(bytes, bytes.byteLength - END.length, END) ? { width, height } : null;
}
