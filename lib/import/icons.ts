// Icons that come with an import (#756): a Flame data folder's uploads. The
// preview carries each once, as a data address under a short key, and the
// items name it as `imported:<key>`; once the admin adds them, the ones the
// picked items use are stored as uploaded icons, and the items point there.
// What the file says an image is isn't trusted: its bytes say.
import { createHash } from "node:crypto";
import { MAX_ICON_BYTES } from "../upload-limits";

export { IMPORTED_ICON } from "./types";
// The most icons, and bytes of them, one import carries: what a preview
// holds has to come back with the admin's picks.
export const MAX_IMPORT_ICONS = 300;
export const MAX_IMPORT_ICON_TOTAL = 4 * 1024 * 1024;
export { MAX_ICON_BYTES };

// The image type the bytes are, of those an uploaded icon may be, or null.
export function sniffImage(b: Uint8Array): string | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && Buffer.from(b.subarray(0, 4)).toString("latin1") === "GIF8") return "image/gif";
  if (b.length >= 12 && Buffer.from(b.subarray(0, 4)).toString("latin1") === "RIFF" && Buffer.from(b.subarray(8, 12)).toString("latin1") === "WEBP") return "image/webp";
  if (b.length >= 6 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "image/x-icon";
  const head = Buffer.from(b.subarray(0, 1024)).toString("utf8").replace(/^﻿/, "").trimStart();
  if (head.startsWith("<") && /<svg[\s>]/i.test(head)) return "image/svg+xml";
  return null;
}

// A short key for an icon's bytes: the same image is carried once.
export const iconKey = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex").slice(0, 16);

export const dataAddress = (type: string, b: Uint8Array): string => `data:${type};base64,${Buffer.from(b).toString("base64")}`;

// A data address back to its bytes and type, when it's an image an uploaded
// icon may be and within the cap, else null.
export function fromDataAddress(v: string): { type: string; bytes: Uint8Array } | null {
  const m = /^data:([a-z+/.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(v);
  if (!m || m[2].length > Math.ceil((MAX_ICON_BYTES * 4) / 3) + 4) return null;
  const bytes = new Uint8Array(Buffer.from(m[2], "base64"));
  const type = sniffImage(bytes);
  if (!type || bytes.length === 0 || bytes.length > MAX_ICON_BYTES) return null;
  return { type, bytes };
}
