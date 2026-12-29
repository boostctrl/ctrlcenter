import fs from "fs/promises";
import path from "path";
import { log } from "./log";
import { listed } from "./reading";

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
import { UPLOADED_FONT_ID, type UploadedFont } from "./fonts";
import { MAX_FONT_BYTES, MAX_ICON_BYTES } from "./upload-limits";
import { readWoff2 } from "./woff2";
export { MAX_ICON_BYTES };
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

// An upload's file, whole or not at all: a write on a full disk leaves part
// of one, which would be served, and go into every backup.
async function writeWhole(full: string, data: Uint8Array): Promise<void> {
  await fs.mkdir(uploadsDir(), { recursive: true });
  const part = `${full}.${crypto.randomUUID()}.part`;
  try {
    await fs.writeFile(/* turbopackIgnore: true */ part, data);
    await fs.rename(/* turbopackIgnore: true */ part, full);
  } catch (e) {
    await fs.rm(/* turbopackIgnore: true */ part, { force: true });
    throw e;
  }
}

// Save an uploaded image and return its stored filename + serving URL. The
// admin's browser squares a non-square raster before it's sent
// (components/admin/squareIcon.ts), so it reads correctly as a favicon; the
// server keeps what it's given, with no image library of its own (#838).
export async function saveIcon(
  originalName: string,
  type: string,
  data: Uint8Array
): Promise<UploadedIcon> {
  const ext = extForType(type);
  if (!ext) throw new Error("Unsupported image type");
  const name = `${slugifyBase(originalName)}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  await writeWhole(path.join(/* turbopackIgnore: true */ uploadsDir(), name), data);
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
  const name = `${WALLPAPER_PREFIX}${slugifyBase(originalName)}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  await writeWhole(path.join(/* turbopackIgnore: true */ uploadsDir(), name), data);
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

// --- Uploaded fonts (#825) ---
// Beside the icons, each named by its id: nothing in the file or its name
// decides where it goes. Their extension isn't one of an icon's, so neither
// the icon list nor /api/icons knows of them; /api/fonts/[id] serves them.
function fontPath(id: string): string | null {
  return UPLOADED_FONT_ID.test(id) ? iconPath(`${id}.woff2`) : null;
}

export async function saveFontFile(id: string, data: Uint8Array): Promise<void> {
  const full = fontPath(id);
  if (!full) throw new Error("Not a font's id");
  await writeWhole(full, data);
}

export async function readFontFile(id: string): Promise<ArrayBuffer | null> {
  const full = fontPath(id);
  if (!full) return null;
  try {
    const buf = await fs.readFile(/* turbopackIgnore: true */ full);
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  } catch {
    return null;
  }
}

// How big a font's file is, or null when it isn't there, or not all of it:
// config.yaml carried here without its uploads/ folder, or a disk that
// failed.
export async function fontFileSize(id: string): Promise<number | null> {
  const file = await readFontFile(id);
  return file && (await readWoff2(new Uint8Array(file))).ok ? file.byteLength : null;
}

// Which of some fonts have no file to show, or not a whole one, for the lists
// that offer them on every page (#1340). A file is read through once, and
// again only when it has changed. One that couldn't be read is tried again
// each time: what stopped it (its permissions, too many files open) can be
// put right without the file changing.
const looked = new Map<string, { stamp: string; whole: boolean }>();
export async function markMissingFonts(fonts: readonly UploadedFont[]): Promise<UploadedFont[]> {
  return Promise.all(
    fonts.map(async (font): Promise<UploadedFont> => {
      const full = fontPath(font.id);
      const stat = full && (await fs.stat(/* turbopackIgnore: true */ full).catch(() => null));
      if (!stat) return { ...font, missing: true };
      const stamp = `${stat.size} ${stat.mtimeMs}`;
      let seen = looked.get(font.id);
      if (seen?.stamp !== stamp) {
        const file = await readFontFile(font.id);
        if (!file) return { ...font, missing: true };
        seen = { stamp, whole: (await readWoff2(new Uint8Array(file))).ok };
        looked.set(font.id, seen);
      }
      return seen.whole ? font : { ...font, missing: true };
    })
  );
}

export async function deleteFontFile(id: string): Promise<void> {
  const full = fontPath(id);
  if (full) await fs.rm(/* turbopackIgnore: true */ full, { force: true });
}

// --- Backup bundling (see /api/config) ---
// Uploaded icons ride inside the config export as base64 entries, so a backup
// is one self-contained JSON file and an import on a fresh instance restores
// the icons the config references.

// One icon serialized into an export: the stored filename plus its bytes.
export type BundledIcon = { name: string; data: string };

// Cap the number of bundled entries an import will accept — with the per-file
// MAX_ICON_BYTES cap this bounds how much a hand-crafted backup can write.
// Far past any library: an export carries the whole of one, and at 300 a
// backup with one more couldn't be restored (#1344).
export const MAX_BUNDLED_ICONS = 2000;

// Why a backup's `uploads` can't be taken for how many there are, or null.
export function bundledIconsProblem(input: unknown): string | null {
  if (!Array.isArray(input) || input.length <= MAX_BUNDLED_ICONS) return null;
  const [has, takes] = [input.length, MAX_BUNDLED_ICONS].map((n) => n.toLocaleString("en-US"));
  return `That file has ${has} icons and wallpapers in it, and CtrlCenter takes ${takes} at most, so nothing was changed. Delete some where it came from, then export it again.`;
}

// The most an icon or a wallpaper (#333) may be, by its name's prefix.
const mostBytes = (name: string) => (isWallpaperName(name) ? MAX_WALLPAPER_BYTES : MAX_ICON_BYTES);

// The most names of images left out that are said, for a line on a page.
const LEFT_NAMED = 3;

// What a backup or a restore left out, for the admin to read (#1386: only the
// log said it), or "" when it's whole.
export function leftOutWords(names: readonly string[]): string {
  if (names.length === 0) return "";
  const said = names.length > LEFT_NAMED + 1 ? [...names.slice(0, LEFT_NAMED), `${names.length - LEFT_NAMED} more`] : names;
  return names.length === 1 ? `One image was left out, as empty or too large: ${names[0]}.` : `${names.length} images were left out, as empty or too large: ${listed(said)}.`;
}

// Every stored icon with its contents, for bundling into a config export. One
// put in the folder by hand that's empty, or larger than an upload may be, is
// left out and logged, and added to `left`: the import would refuse the lot
// for it (#1373).
export async function exportIcons(left: string[] = []): Promise<BundledIcon[]> {
  const icons = await listIcons();
  const out: BundledIcon[] = [];
  for (const { name } of icons) {
    const icon = await readIcon(name);
    if (!icon) continue;
    if (icon.data.byteLength === 0 || icon.data.byteLength > mostBytes(name)) left.push(name);
    else out.push({ name, data: Buffer.from(icon.data).toString("base64") });
  }
  if (left.length > 0) log.warn(`left out of the backup, as empty or too large to be put back: ${left.join(", ")}`);
  return out;
}

// Validate one bundled entry: the same single-segment name shape the rest of
// this module enforces, a servable image extension, and base64 within the
// upload size cap. Returns the decoded bytes, "unusable" for one with nothing
// in it or too much, or null when unacceptable.
function decodeBundledIcon(
  entry: unknown
): { name: string; bytes: Uint8Array } | "unusable" | null {
  if (!entry || typeof entry !== "object") return null;
  const { name, data } = entry as Record<string, unknown>;
  if (typeof name !== "string" || typeof data !== "string") return null;
  if (!isSafeName(name) || !(extOf(name) in EXT_TO_TYPE)) return null;
  const cap = mostBytes(name);
  // Cheap pre-check before decoding: base64 is ~4/3 of the byte length.
  if (data.length > Math.ceil((cap * 4) / 3) + 4) return "unusable";
  const bytes = new Uint8Array(Buffer.from(data, "base64"));
  if (bytes.byteLength === 0 || bytes.byteLength > cap) return "unusable";
  return { name, bytes };
}

// Validate a backup's `uploads` field. Absent/empty → no icons ([]); anything
// malformed → null, so the import can refuse the whole file with a clear error
// instead of restoring it partially. An image that's empty, or larger than an
// upload may be, is left out, logged and added to `left`, as the export does:
// a backup from before it did was refused for one, and may be the only one
// there is (#1373).
export function sanitizeBundledIcons(
  input: unknown,
  left: string[] = []
): { name: string; bytes: Uint8Array }[] | null {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input) || input.length > MAX_BUNDLED_ICONS) return null;
  const out: { name: string; bytes: Uint8Array }[] = [];
  for (const entry of input) {
    const decoded = decodeBundledIcon(entry);
    if (!decoded) return null;
    if (decoded === "unusable") left.push((entry as { name: string }).name);
    else out.push(decoded);
  }
  if (left.length > 0) log.warn(`left out of the import, as empty or too large: ${left.join(", ")}`);
  return out;
}

// Fonts (#825) go in a backup by themselves, not among the icons: a
// CtrlCenter from before them refuses a whole backup over an upload whose
// kind it doesn't know, and passes over a field it doesn't.
export type BundledFont = { id: string; data: string };

// One that's damaged is left out, as the import would refuse the lot for it:
// it comes back as a font whose file is missing, as Site look says it is.
export async function exportFontFiles(ids: readonly string[]): Promise<BundledFont[]> {
  const out: BundledFont[] = [];
  for (const id of ids) {
    const file = await readFontFile(id);
    if (file && (await readWoff2(new Uint8Array(file))).ok) out.push({ id, data: Buffer.from(file).toString("base64") });
  }
  return out;
}

// The fonts in a backup, each held to what an upload is: its id's shape, its
// size and what's in it. `listed` are the ones its config names; a file for
// any other has nothing to be used by, and is passed over. A file that isn't
// what a backup holds is said, by its font's name where it has one, so the
// import refuses it whole.
export async function sanitizeBundledFonts(
  input: unknown,
  listed: readonly { id: string; name: string }[]
): Promise<{ fonts: { id: string; bytes: Uint8Array }[] } | { error: string }> {
  const invalid = { error: "The fonts bundled in that file are invalid." };
  if (input === undefined || input === null) return { fonts: [] };
  if (!Array.isArray(input)) return invalid;
  const out: { id: string; bytes: Uint8Array }[] = [];
  for (const entry of input) {
    if (!entry || typeof entry !== "object") return invalid;
    const { id, data } = entry as Record<string, unknown>;
    if (typeof id !== "string" || typeof data !== "string" || !UPLOADED_FONT_ID.test(id)) return invalid;
    const font = listed.find((f) => f.id === id);
    if (!font || out.some((f) => f.id === id)) continue;
    // Before decoding: base64 is about 4/3 of the bytes.
    const fits = data.length <= Math.ceil((MAX_FONT_BYTES * 4) / 3) + 4;
    const bytes = new Uint8Array(Buffer.from(fits ? data : "", "base64"));
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_FONT_BYTES || !(await readWoff2(bytes)).ok)
      return { error: `The font ${font.name} in that file is damaged, or isn't one CtrlCenter takes. Nothing was imported.` };
    out.push({ id, bytes });
  }
  return { fonts: out };
}

// Puts a backup's fonts and icons in place: all of them, or, with no room for
// one, none that wasn't here already (#1338). A font left behind is in no
// list, so nobody could delete it. Hands back what takes them away again,
// for when the config they belong to couldn't be written either.
export async function writeBundledFiles(
  fonts: { id: string; bytes: Uint8Array }[],
  icons: { name: string; bytes: Uint8Array }[]
): Promise<() => Promise<void>> {
  const made: string[] = [];
  const undo = async () => {
    for (const full of made) await fs.rm(/* turbopackIgnore: true */ full, { force: true });
  };
  // Names were validated; belt and braces.
  const files = [...fonts.map((f) => ({ full: fontPath(f.id), bytes: f.bytes })), ...icons.map((i) => ({ full: iconPath(i.name), bytes: i.bytes }))];
  try {
    for (const { full, bytes } of files) {
      if (!full) continue;
      const here = await fs.access(/* turbopackIgnore: true */ full).then(
        () => true,
        () => false
      );
      await writeWhole(full, bytes);
      if (!here) made.push(full);
    }
  } catch (e) {
    await undo();
    throw e;
  }
  return undo;
}
