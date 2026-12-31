// What the app knows about the icon sets' drawings (lib/icon-sets.ts),
// measured once from the drawings themselves and shipped as names
// (lib/icon-facts.json), so that no page has to look at a picture:
//
//   faint     the icons that hardly show on a dark card, and those that
//             hardly show on a light one (#1328). Each gets a thin edge there.
//   swapped   the icons whose two files the set's index has the wrong way
//             round (#1304): it calls light the one drawn for a light page.
//   asPng     the icons whose SVG is too large to serve, or one a browser
//             can't draw, and whose PNG is fine: that's served (#1370).
//   refused   the icons with neither, so nothing offers them.
//   variant   selfh.st's icons that hardly show on a card, and have a pale or
//             a dark file for it (#1418): that one is served there.
//
// And the names of Material Design Icons, whose list doesn't change
// (lib/material-icons/names.json), without those its licence isn't for, and
// the words its list has them go by as well, for the icon picker's search
// (also.json).
//
//   node scripts/icon-facts.mjs [--cache DIR]
//
//   --cache DIR   keep the icons there, and read the ones it has. Without it
//                 all of them are downloaded again, about 160 MB in 10 minutes.
//
// It reads dashboard-icons (Apache 2.0) where the app does, on jsDelivr: the
// list of its files (tree.json), its index (metadata.json) and each SVG, or
// the PNG of a name that has no SVG. And selfh.st/icons (CC BY 4.0) the same
// way, by its index.json. Run
// it when an icon someone uses shows badly or in the wrong one of its two
// files, or for the icons the set has added; the names are sorted, so the
// diff says what changed. An icon it couldn't read this time keeps what it
// had. Needs a Chromium as the smoke test does (CHROMIUM_PATH).
import fs from "node:fs";
import path from "node:path";

const SET = "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main";
const SELFHST = "https://cdn.jsdelivr.net/gh/selfhst/icons@main";
const OUT = path.resolve(import.meta.dirname, "..", "lib", "icon-facts.json");
const MATERIAL_OUT = path.resolve(import.meta.dirname, "..", "lib", "material-icons", "names.json");
const ALSO_OUT = path.join(path.dirname(MATERIAL_OUT), "also.json");
// Larger than this, the app doesn't serve it (lib/icon-cache.ts).
const MAX_BYTES = 512 * 1024;
// Each is measured this many pixels square.
export const SIZE = 64;

// --- Whether a drawing shows ---

// The tile an app's icon is on, in the default look, and what a point has to
// be to show on it: so much lighter or darker, or so much more colorful. Dark
// colors run together sooner than pale ones, so a dark card asks for more.
const CARDS = {
  dark: { color: [27, 28, 33], contrast: 2, chroma: 0.15 },
  light: { color: [228, 230, 235], contrast: 1.5, chroma: 0.1 },
};

const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
// A color's hue and strength, as OKLab's two axes for them.
function hue(rgb) {
  const [r, g, b] = rgb.map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

// Which points of a drawing (RGBA, `SIZE` square) are drawn at all.
const inkOf = (px) => Array.from({ length: SIZE * SIZE }, (_, i) => px[i * 4 + 3] > 77);

// The share of its outline's box a shape has filled in, and how solid it is:
// its own area over that of the shape a string around it would make. A disc,
// a shield or a rounded square is solid; letters and outlines aren't.
function solidity(ink) {
  const corners = [];
  for (let y = 0; y < SIZE; y++) {
    const from = ink.indexOf(true, y * SIZE);
    if (from === -1 || from >= (y + 1) * SIZE) continue;
    const to = ink.lastIndexOf(true, (y + 1) * SIZE - 1);
    for (const x of [from - y * SIZE, to - y * SIZE + 1]) corners.push([x, y], [x, y + 1]);
  }
  corners.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const side = (points) => {
    const hull = [];
    for (const p of points) {
      while (hull.length > 1) {
        const [a, b] = hull.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        hull.pop();
      }
      hull.push(p);
    }
    return hull.slice(0, -1);
  };
  const hull = [...side(corners), ...side([...corners].reverse())];
  const area = Math.abs(hull.reduce((sum, [x, y], i) => sum + x * hull[(i + 1) % hull.length][1] - hull[(i + 1) % hull.length][0] * y, 0)) / 2;
  const span = (k) => Math.max(...corners.map((c) => c[k])) - Math.min(...corners.map((c) => c[k]));
  return { solid: ink.filter(Boolean).length / area, box: area / (span(0) * span(1)) };
}

// Whether a drawing hardly shows on a dark or a light card. Three ways it
// does show, though much of it is lost: half of it or more is there; or half
// of its outline is, as a black cat drawn in a white line; or what's lost is
// a plain disc or square behind it, as a white letter on a black one.
export function hardlyShows(px, card) {
  const { color, contrast, chroma } = CARDS[card];
  const behind = color.map((v) => v / 255);
  const level = luminance(behind) + 0.05;
  const [a, b] = hue(behind);
  const ink = inkOf(px);
  const drawn = ink.filter(Boolean).length;
  if (drawn === 0) return false;
  const shows = ink.map((is, i) => {
    if (!is) return false;
    const alpha = px[i * 4 + 3] / 255;
    const rgb = behind.map((v, k) => (px[i * 4 + k] / 255) * alpha + v * (1 - alpha));
    const own = luminance(rgb) + 0.05;
    if (Math.max(own, level) / Math.min(own, level) >= contrast) return true;
    const [x, y] = hue(rgb);
    return Math.hypot(x - a, y - b) >= chroma;
  });
  const share = shows.filter(Boolean).length / drawn;
  if (share >= 0.5) return false;
  const { solid, box } = solidity(ink);
  if (solid >= 0.93 && box >= 0.6) return share < 0.08;
  // The points at its edge, and those with one that shows within two of them:
  // a line around a drawing is seldom at its very edge.
  const at = (grid, x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && grid[y * SIZE + x];
  const near = [];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dy * dy <= 4) near.push([dx, dy]);
  let edge = 0;
  let seen = 0;
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      if (!at(ink, x, y) || (at(ink, x - 1, y) && at(ink, x + 1, y) && at(ink, x, y - 1) && at(ink, x, y + 1))) continue;
      edge++;
      if (near.some(([dx, dy]) => at(shows, x + dx, y + dy))) seen++;
    }
  return seen / edge < 0.5;
}

// How light a drawing is, 0 to 1, over the part of it that's drawn.
export function lightness(px) {
  let sum = 0;
  let drawn = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    sum += Math.cbrt(luminance([px[i] / 255, px[i + 1] / 255, px[i + 2] / 255])) * px[i + 3];
    drawn += px[i + 3];
  }
  return drawn ? sum / drawn : 0;
}

// --- The set ---

// A file of dashboard-icons, or one of selfh.st's by the name the app has for
// it ("svg/sh-plex.svg").
const addressOf = (name) => (name.includes("/sh-") ? `${SELFHST}/${name.replace("/sh-", "/")}` : `${SET}/${name}`);

async function download(name) {
  for (let tries = 1; ; tries++) {
    const res = await fetch(/^https:/.test(name) ? name : addressOf(name), { signal: AbortSignal.timeout(60_000) }).catch((e) => ({ ok: false, status: e.message }));
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    // jsDelivr turns down a less-used file now and then, and serves it a
    // moment later (#1084): with a 403, or with a 404 as if it had none.
    if (tries === (res.status === 404 ? 2 : 5)) throw new Error(String(res.status));
    await new Promise((resolve) => setTimeout(resolve, tries * 1_500));
  }
}

async function main(argv) {
  const at = argv.indexOf("--cache");
  const cache = at === -1 ? null : path.resolve(argv.splice(at, 2)[1] ?? "");
  if (argv.length) {
    console.error("Usage: node scripts/icon-facts.mjs [--cache DIR]");
    return 2;
  }
  if (cache) fs.mkdirSync(cache, { recursive: true });
  const read = async (name) => {
    const file = cache && path.join(cache, name);
    if (file && fs.existsSync(file)) return fs.readFileSync(file);
    const bytes = await download(name);
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    }
    return bytes;
  };
  await materialNames();
  // Loaded here, so that a test of the measuring needs no browser.
  const { launchBrowser } = await import("./page-check.mjs");
  const { pairOf } = await import("../lib/icon-facts.ts");
  const { pngSize } = await import("../lib/png.ts");

  // The list and the index are read anew each time.
  const index = JSON.parse(await download("metadata.json"));
  // The index names files the list doesn't have, and some of them are there.
  const pairs = Object.entries(index).filter(([, entry]) => entry?.colors);
  const tree = JSON.parse(await download("tree.json"));
  const files = new Set(tree.svg.map((f) => f.replace(/\.svg$/, "")));
  const drawn = new Set(files);
  for (const f of tree.png) files.add(f.replace(/\.png$/, ""));
  const pngs = new Set([...files].filter((name) => !drawn.has(name)));
  for (const [slug, { colors }] of pairs) for (const name of [slug, colors.light, colors.dark]) if (name) files.add(name);
  // selfh.st's, which has a PNG of each, and a pale and a dark file of most.
  const selfhst = new Map(JSON.parse(await download(`${SELFHST}/index.json`)).map((icon) => [`sh-${icon.Reference}`, icon]));
  for (const [name, icon] of selfhst) {
    files.add(name);
    if (icon.SVG !== "Yes") pngs.add(name);
  }
  const unread = new Map();
  const refused = new Set();
  const asPng = new Set();
  const queue = [...files];
  const faint = { dark: new Set(), light: new Set() };
  const light = new Map();

  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    // A file's pixels, when it's one the app serves with something drawn on
    // it. The set has PNGs under a .svg name and the other way round, so the
    // bytes say which it is.
    const pixelsOf = async (file) => {
      const type = pngSize(file) ? "image/png" : /^\s*<(svg|\?xml)/.test(file.subarray(0, 512).toString()) ? "image/svg+xml" : null;
      if (!type || file.length > MAX_BYTES) return null;
      const pixels = await page.evaluate(draw, [file.toString("base64"), type, SIZE]);
      const px = pixels && Buffer.from(pixels, "base64");
      return px && inkOf(px).includes(true) ? px : null;
    };
    const worker = async () => {
      for (let name = queue.pop(); name; name = queue.pop()) {
        try {
          let px = pngs.has(name) ? null : await pixelsOf(await read(`svg/${name}.svg`));
          if (!px) {
            const png = await read(`png/${name}.png`);
            px = pngs.has(name) || pngSize(png) ? await pixelsOf(png) : null;
            if (px && !pngs.has(name)) asPng.add(name);
            if (!px) {
              refused.add(name);
              continue;
            }
          }
          for (const card of ["dark", "light"]) if (hardlyShows(px, card)) faint[card].add(name);
          light.set(name, lightness(px));
        } catch (e) {
          unread.set(name, e.message);
        }
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
  } finally {
    await browser.close();
  }

  const variant = { dark: new Set(), light: new Set() };
  for (const card of ["dark", "light"])
    for (const name of faint[card]) {
      if (selfhst.get(name)?.[card === "dark" ? "Light" : "Dark"] !== "Yes") continue;
      faint[card].delete(name);
      variant[card].add(name);
    }

  const swapped = {};
  for (const [slug, { colors }] of pairs) {
    const named = [colors.light ?? slug, colors.dark ?? slug].map((name) => light.get(name));
    // Nearly as light as each other, either will do.
    if (named.includes(undefined) || named[1] - named[0] < 0.05) continue;
    (swapped[pairOf(slug, colors)] ??= []).push(slug);
  }

  // What was known of an icon that couldn't be read is kept.
  const was = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : null;
  for (const card of ["dark", "light"])
    for (const [had, to] of [[was?.faint, faint], [was?.variant, variant]])
      for (const name of had?.[card].flatMap((line) => line.split(" ")) ?? []) if (unread.has(name) && files.has(name)) to[card].add(name);

  const facts = {
    faint: { dark: lines(faint.dark), light: lines(faint.light) },
    swapped: Object.fromEntries(Object.entries(swapped).sort(([a], [b]) => (a < b ? -1 : 1)).map(([pair, slugs]) => [pair, lines(slugs)])),
    asPng: lines(asPng),
    refused: lines(refused),
    variant: { dark: lines(variant.dark), light: lines(variant.light) },
  };
  fs.writeFileSync(OUT, `${JSON.stringify(facts, null, 2)}\n`);
  console.log(`${light.size} icons measured: ${faint.dark.size} hardly show on a dark card, ${faint.light.size} on a light one, and ${Object.values(swapped).flat().length} have their two files the wrong way round.`);
  console.log(`${path.relative(process.cwd(), OUT)}: ${(fs.statSync(OUT).size / 1024).toFixed(1)} KB`);
  if (asPng.size) console.log(`Served as a PNG (${asPng.size}): ${[...asPng].sort().join(" ")}`);
  if (refused.size) console.log(`Not served (${refused.size}): ${[...refused].sort().join(" ")}`);
  if (unread.size) console.log(`Not measured (${unread.size}):\n${[...unread].map(([name, why]) => `  ${name}: ${why}`).join("\n")}`);
  return 0;
}

// Material Design Icons' names, of the version the app serves. Its licence
// isn't for the "Brand / Logo" category, whose icons are being removed, nor
// are deprecated ones kept (https://pictogrammers.com/docs/general/license/).
async function materialNames() {
  const { MATERIAL_VERSION } = await import("../lib/icon-sets.ts");
  const icons = JSON.parse(await download(`https://cdn.jsdelivr.net/npm/@mdi/svg@${MATERIAL_VERSION}/meta.json`));
  const kept = icons.filter((icon) => !icon.deprecated && !icon.tags.some((tag) => tag.startsWith("Brand")));
  fs.writeFileSync(MATERIAL_OUT, `${JSON.stringify(lines(kept.map((icon) => icon.name)), null, 2)}\n`);
  console.log(`${path.relative(process.cwd(), MATERIAL_OUT)}: ${kept.length} of Material Design Icons' ${icons.length} names`);
  const also = alsoKnown(kept);
  fs.writeFileSync(ALSO_OUT, `${JSON.stringify(also, null, 2)}\n`);
  console.log(`${path.relative(process.cwd(), ALSO_OUT)}: other words for ${Object.keys(also).length} of them`);
}

// What each icon goes by beside its own name, from its aliases ("washer" for
// washing-machine): the words that don't start one of its own, and that no
// icon it's made from has (lib/icon-search.ts looks there too).
export function alsoKnown(icons) {
  const words = new Map();
  for (const { name, aliases } of icons) {
    const own = name.split("-");
    const other = aliases.flatMap((alias) => alias.toLowerCase().split(/[^a-z0-9]+/)).filter((w) => w.length > 1 && !own.some((o) => o.startsWith(w)));
    if (other.length) words.set(name, [...new Set(other)].sort());
  }
  const out = {};
  for (const [name, own] of [...words].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const parts = name.split("-");
    const had = new Set(parts.slice(1).flatMap((_, i) => words.get(parts.slice(0, i + 1).join("-")) ?? []));
    const left = own.filter((w) => !had.has(w));
    if (left.length) out[name] = left.join(" ");
  }
  return out;
}

// Names by their first letter, a line for each, so a diff stays small. One of
// another set's goes by the letter after its prefix.
function lines(names) {
  const by = {};
  for (const name of [...names].sort()) (by[name.replace(/^sh-/, "")[0]] ??= []).push(name);
  return Object.keys(by).sort().map((letter) => by[letter].join(" "));
}

// In the browser: a picture drawn as large as it fits, its pixels in base64.
async function draw([file, type, size]) {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(file), (c) => c.charCodeAt(0))], { type }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || size;
    const h = img.naturalHeight || size;
    const s = Math.min(size / w, size / h);
    const g = new OffscreenCanvas(size, size).getContext("2d", { willReadFrequently: true });
    g.drawImage(img, (size - w * s) / 2, (size - h * s) / 2, w * s, h * s);
    return btoa(String.fromCharCode(...g.getImageData(0, 0, size, size).data));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

if (import.meta.filename === process.argv[1]) process.exitCode = await main(process.argv.slice(2));
