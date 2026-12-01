import fs from "fs/promises";
import path from "path";

// Uploaded custom icons live beside config.yaml so they persist in the same
// mounted volume as the rest of the app's data (not in /public, which is baked
// into the build and isn't writable at runtime in the standalone container).
// Resolved per call and untraced, like the other runtime files beside
// config.yaml (#370): built on a module-level constant, Next's file tracing
// followed the directory and copied a dev checkout's uploads into the standalone
// output (#554).
function uploadsDir(): string {
  const configPath =
    process.env.CONFIG_PATH ||
    path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(configPath), "uploads");
}

// Icons are small; cap uploads so config storage can't be filled with large
// images.
export const MAX_ICON_BYTES = 512 * 1024; // 512 KB
// Wallpapers (#333) are whole-screen photos: a larger cap, under their own
// name prefix so the icon picker and the import caps can tell them apart.
export const MAX_WALLPAPER_BYTES = 4 * 1024 * 1024; // 4 MB
export const WALLPAPER_PREFIX = "wallpaper-";

export function isWallpaperName(name: string): boolean {
  return name.startsWith(WALLPAPER_PREFIX);
}

// Raster-only: a wallpaper is a photo, not a glyph.
const WALLPAPER_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

// Allowed image content types → the canonical extension we store them under. The
// extension is derived from the validated type, never from the uploaded
// filename, so an uploader can't control the on-disk path. SVG is allowed but
// served defensively (see app/api/icons/[name]) so it can't execute scripts.
const TYPE_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

// Stored extension → content type for serving and for filtering the listing.
const EXT_TO_TYPE: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
};

export type UploadedIcon = { name: string; url: string };

export function extForType(type: string): string | null {
  return TYPE_TO_EXT[type] ?? null;
}

// The public URL an uploaded icon is served at; this is what gets stored as an
// app/bookmark/favicon icon value.
export function uploadUrl(name: string): string {
  return `/api/icons/${name}`;
}

// Single-segment names with an allowed-looking shape only; rejects anything with
// a path separator or `..` so a request can never escape the uploads dir.
export function isSafeName(name: string): boolean {
  return /^[a-zA-Z0-9._-]+$/.test(name) && !name.includes("..");
}

function extOf(name: string): string {
  return name.slice(name.lastIndexOf(".") + 1).toLowerCase();
}

function slugifyBase(name: string): string {
  const base = name
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "icon";
}

// Absolute path for a stored icon, or null if the name is unsafe or would resolve
// outside the uploads dir (defense in depth on top of isSafeName). The fs
// calls that take its result carry their own turbopackIgnore: the mark on the
// join here doesn't follow the path out of this function, and unmarked they
// traced the whole config directory (#554).
function iconPath(name: string): string | null {
  if (!isSafeName(name)) return null;
  const dir = uploadsDir();
  const full = path.join(/* turbopackIgnore: true */ dir, name);
  const rel = path.relative(dir, full);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return full;
}

// Raster types we pad to a square (transparent) canvas, so a non-square logo —
// e.g. a wide wordmark used as the favicon — isn't stretched by the browser tab
// or a PWA. SVG (vector, keeps its own ratio) and ICO (already square) pass
// through untouched.
const SQUARABLE = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

// Center a non-square raster on a transparent square canvas (its longest side),
// re-encoded as PNG to keep the transparency. Already-square images, vector/ICO
// types, and anything sharp can't read are returned unchanged so an upload never
// fails on this. sharp is imported lazily so it stays out of the public
// icon-serving route's bundle.
async function squareIcon(
  type: string,
  data: Uint8Array
): Promise<{ type: string; data: Uint8Array }> {
  if (!SQUARABLE.has(type)) return { type, data };
  try {
    const sharp = (await import("sharp")).default;
    // Cap decoded pixels (defense-in-depth against a decompression bomb on top of
    // the 512 KB upload limit) and the output dimension.
    const opts = { limitInputPixels: 24_000_000 };
    const meta = await sharp(data, opts).metadata();
    if (!meta.width || !meta.height || meta.width === meta.height) {
      return { type, data };
    }
    const size = Math.min(1024, Math.max(meta.width, meta.height));
    const out = await sharp(data, opts)
      .resize(size, size, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();
    return { type: "image/png", data: new Uint8Array(out) };
  } catch {
    return { type, data };
  }
}

// Save an uploaded image and return its stored filename + serving URL. Raster
// images are squared first (see squareIcon) so they read correctly as a favicon.
export async function saveIcon(
  originalName: string,
  type: string,
  data: Uint8Array
): Promise<UploadedIcon> {
  const squared = await squareIcon(type, data);
  const ext = extForType(squared.type);
  if (!ext) throw new Error("Unsupported image type");
  await fs.mkdir(uploadsDir(), { recursive: true });
  const name = `${slugifyBase(originalName)}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  await fs.writeFile(path.join(/* turbopackIgnore: true */ uploadsDir(), name), squared.data);
  return { name, url: uploadUrl(name) };
}

// Save an uploaded wallpaper as-is (no squaring), served like an icon at
// /api/icons/<name>.
export async function saveWallpaper(
  originalName: string,
  type: string,
  data: Uint8Array
): Promise<UploadedIcon> {
  const ext = WALLPAPER_TYPES.has(type) ? extForType(type) : null;
  if (!ext) throw new Error("Unsupported image type");
  await fs.mkdir(uploadsDir(), { recursive: true });
  const name = `${WALLPAPER_PREFIX}${slugifyBase(originalName)}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  await fs.writeFile(path.join(/* turbopackIgnore: true */ uploadsDir(), name), data);
  return { name, url: uploadUrl(name) };
}

export function isWallpaperType(type: string): boolean {
  return WALLPAPER_TYPES.has(type);
}

export async function listIcons(): Promise<UploadedIcon[]> {
  let entries: string[];
  try {
    entries = await fs.readdir(uploadsDir());
  } catch {
    return []; // no uploads dir yet
  }
  return entries
    .filter((n) => isSafeName(n) && extOf(n) in EXT_TO_TYPE)
    .sort()
    .map((name) => ({ name, url: uploadUrl(name) }));
}

export async function readIcon(
  name: string
): Promise<{ data: ArrayBuffer; type: string } | null> {
  const full = iconPath(name);
  if (!full) return null;
  const type = EXT_TO_TYPE[extOf(name)];
  if (!type) return null;
  try {
    const buf = await fs.readFile(/* turbopackIgnore: true */ full);
    // A standalone ArrayBuffer (sliced to this file's bytes) is a valid response
    // BodyInit; the raw Node Buffer's generic type isn't.
    const data = buf.buffer.slice(
      buf.byteOffset,
      buf.byteOffset + buf.byteLength
    ) as ArrayBuffer;
    return { data, type };
  } catch {
    return null;
  }
}

export async function deleteIcon(name: string): Promise<boolean> {
  const full = iconPath(name);
  if (!full) return false;
  try {
    await fs.unlink(/* turbopackIgnore: true */ full);
    return true;
  } catch {
    return false;
  }
}

// --- Backup bundling (see /api/config) ---
// Uploaded icons ride inside the config export as base64 entries, so a backup
// is one self-contained JSON file and an import on a fresh instance restores
// the icons the config references.

// One icon serialized into an export: the stored filename plus its bytes.
export type BundledIcon = { name: string; data: string };

// Cap the number of bundled entries an import will accept — with the per-file
// MAX_ICON_BYTES cap this bounds how much a hand-crafted backup can write.
export const MAX_BUNDLED_ICONS = 300;

// Every stored icon with its contents, for bundling into a config export.
export async function exportIcons(): Promise<BundledIcon[]> {
  const icons = await listIcons();
  const out: BundledIcon[] = [];
  for (const { name } of icons) {
    const icon = await readIcon(name);
    if (icon) {
      out.push({ name, data: Buffer.from(icon.data).toString("base64") });
    }
  }
  return out;
}

// Validate one bundled entry: the same single-segment name shape the rest of
// this module enforces, a servable image extension, and base64 within the
// upload size cap. Returns the decoded bytes, or null when unacceptable.
function decodeBundledIcon(
  entry: unknown
): { name: string; bytes: Uint8Array } | null {
  if (!entry || typeof entry !== "object") return null;
  const { name, data } = entry as Record<string, unknown>;
  if (typeof name !== "string" || typeof data !== "string") return null;
  if (!isSafeName(name) || !(extOf(name) in EXT_TO_TYPE)) return null;
  // Wallpapers (#333) get their larger cap, by their name prefix.
  const cap = isWallpaperName(name) ? MAX_WALLPAPER_BYTES : MAX_ICON_BYTES;
  // Cheap pre-check before decoding: base64 is ~4/3 of the byte length.
  if (data.length > Math.ceil((cap * 4) / 3) + 4) return null;
  const bytes = new Uint8Array(Buffer.from(data, "base64"));
  if (bytes.byteLength === 0 || bytes.byteLength > cap) return null;
  return { name, bytes };
}

// Validate a backup's `uploads` field. Absent/empty → no icons ([]); anything
// malformed → null, so the import can refuse the whole file with a clear error
// instead of restoring it partially.
export function sanitizeBundledIcons(
  input: unknown
): { name: string; bytes: Uint8Array }[] | null {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input) || input.length > MAX_BUNDLED_ICONS) return null;
  const out: { name: string; bytes: Uint8Array }[] = [];
  for (const entry of input) {
    const decoded = decodeBundledIcon(entry);
    if (!decoded) return null;
    out.push(decoded);
  }
  return out;
}

// Write restored icons under their exported names (the imported config's icon
// URLs point at those exact names). Files not named in the bundle are left
// alone — an import merges into the icon library rather than wiping it.
export async function writeBundledIcons(
  icons: { name: string; bytes: Uint8Array }[]
): Promise<void> {
  if (icons.length === 0) return;
  await fs.mkdir(uploadsDir(), { recursive: true });
  for (const { name, bytes } of icons) {
    const full = iconPath(name);
    if (!full) continue; // names were validated; belt and braces
    await fs.writeFile(/* turbopackIgnore: true */ full, bytes);
  }
}
