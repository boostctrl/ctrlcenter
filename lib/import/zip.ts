// Reading a few files out of a zip (#756), for an import of Flame's `data/`
// folder: its database and its uploaded icons. A zip from someone else is
// untrusted, so nothing here trusts what it says about itself: the entries
// are counted, each is inflated no further than its own cap and must come out
// the size it claimed, and the whole is capped too. Only stored and deflated
// entries are read; encrypted ones, and Zip64, aren't. Server-only.
import { inflateRawSync } from "node:zlib";

export type ZipCaps = {
  // The most entries the zip's directory may list.
  entries: number;
  // The most every wanted entry together may inflate to.
  totalBytes: number;
};

export class ZipError extends Error {}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

// Whether the bytes start as a zip does.
export const isZip = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

// Every entry's name, and the bytes of the ones `want` keeps, which says the
// most each may inflate to: those over it come back in `tooBig` instead.
export function readZip(
  bytes: Uint8Array,
  want: (name: string) => number | false,
  caps: ZipCaps
): { names: string[]; files: Map<string, Buffer>; tooBig: string[] } {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end of central directory record: within the last 64 KB and 22 bytes
  // (its comment's longest), read from the end.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("It isn't a zip that can be read.");
  const count = buf.readUInt16LE(eocd + 10);
  const dirSize = buf.readUInt32LE(eocd + 12);
  const dirAt = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || dirAt === 0xffffffff) throw new ZipError("It's a Zip64 file, which can't be read: zip the folder again with a standard zip.");
  if (count > caps.entries) throw new ZipError(`It holds more than ${caps.entries} files.`);
  if (dirAt + dirSize > buf.length) throw new ZipError("It isn't a zip that can be read.");
  const names: string[] = [];
  const files = new Map<string, Buffer>();
  const tooBig: string[] = [];
  let total = 0;
  let at = dirAt;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== CENTRAL) throw new ZipError("It isn't a zip that can be read.");
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const localAt = buf.readUInt32LE(at + 42);
    // Some Windows zips separate folders with a backslash.
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen).replace(/\\/g, "/");
    at += 46 + nameLen + extraLen + commentLen;
    names.push(name);
    const cap = name.endsWith("/") ? false : want(name);
    if (cap === false) continue;
    // Encrypted, or packed in a way not read here: left out.
    if (flags & 1 || (method !== 0 && method !== 8)) continue;
    if (size > cap) {
      tooBig.push(name);
      continue;
    }
    if (total + size > caps.totalBytes) throw new ZipError("What it holds is too big to import.");
    if (localAt + 30 > buf.length || buf.readUInt32LE(localAt) !== LOCAL) throw new ZipError("It isn't a zip that can be read.");
    const dataAt = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28);
    if (dataAt + packed > buf.length) throw new ZipError("It isn't a zip that can be read.");
    const raw = buf.subarray(dataAt, dataAt + packed);
    let out: Buffer;
    try {
      // Inflated no further than it claimed, so a bomb stops at its claim.
      out = method === 0 ? Buffer.from(raw) : inflateRawSync(raw, { maxOutputLength: Math.max(1, size) });
    } catch {
      throw new ZipError("It isn't a zip that can be read.");
    }
    if (out.length !== size) throw new ZipError("It isn't a zip that can be read.");
    total += size;
    files.set(name, out);
  }
  return { names, files, tooBig };
}
