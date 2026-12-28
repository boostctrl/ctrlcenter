import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_ORIGIN, adminSession, memberSession, params, request, useScratchConfig } from "@/lib/testing/routes";
import { FILE_POLICY } from "@/lib/csp";
import { MAX_FONT_BYTES } from "@/lib/upload-limits";

// Uploading a font (#825), through the real handlers: who may, what's taken,
// and what comes back.
let list: typeof import("./route");
let one: typeof import("./[id]/route");
let configPath: string;
let session: string;
const uploads = () => path.join(path.dirname(configPath), "uploads");
const stored = async () => ((YAML.load(await fs.readFile(configPath, "utf8")) as { fonts?: unknown[] }).fonts ?? []) as { id: string; name: string }[];
const files = async () => (await fs.readdir(uploads()).catch(() => [])).sort();

const FREDOKA = "node_modules/@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2";
let woff2: Uint8Array<ArrayBuffer>;

beforeAll(async () => {
  configPath = await useScratchConfig();
  list = await import("./route");
  one = await import("./[id]/route");
  session = await adminSession();
  woff2 = new Uint8Array(await fs.readFile(FREDOKA));
});
beforeEach(async () => {
  await fs.rm(uploads(), { recursive: true, force: true });
  await fs.writeFile(configPath, YAML.dump({ settings: { title: "Home" }, fonts: [] }), "utf8");
});

function upload(over: { data?: Uint8Array<ArrayBuffer>; file?: string; name?: string | null; as?: string | null; headers?: Record<string, string> } = {}) {
  const body = new FormData();
  body.append("file", new File([over.data ?? woff2], over.file ?? "fredoka.woff2", { type: "font/woff2" }));
  if (over.name !== null) body.append("name", over.name ?? "Rounded");
  const bare = request("/api/fonts", { method: "POST", session: over.as === null ? undefined : (over.as ?? session), headers: over.headers });
  return list.POST(new NextRequest(new URL("/api/fonts", TEST_ORIGIN), { method: "POST", headers: bare.headers, body }));
}
const get = (id: string) => one.GET(request(`/api/fonts/${id}`), params({ id }));
const rename = (id: string, name: unknown, as: string | undefined = session) => one.PATCH(request(`/api/fonts/${id}`, { method: "PATCH", body: { name }, session: as }), params({ id }));
const remove = (id: string, as: string | undefined = session) => one.DELETE(request(`/api/fonts/${id}`, { method: "DELETE", session: as }), params({ id }));

describe("/api/fonts", () => {
  it("is an admin's alone, but for the file", async () => {
    const { id } = await (await upload()).json();
    const member = await memberSession("sam");
    for (const as of [undefined, member]) {
      expect((await list.GET(request("/api/fonts", { session: as }))).status).toBe(401);
      expect((await upload({ as: as ?? null, name: "Theirs" })).status).toBe(401);
      expect((await one.PATCH(request(`/api/fonts/${id}`, { method: "PATCH", body: { name: "Theirs" }, session: as }), params({ id }))).status).toBe(401);
      expect((await one.DELETE(request(`/api/fonts/${id}`, { method: "DELETE", session: as }), params({ id }))).status).toBe(401);
    }
    // Nor from another site's page, in an admin's browser.
    expect((await upload({ name: "Forged", headers: { "sec-fetch-site": "cross-site" } })).status).toBe(401);
    expect((await stored()).map((f) => f.name)).toEqual(["Rounded"]);
    expect(await files()).toEqual([`${id}.woff2`]);
    expect((await get(id)).status).toBe(200);
  });

  it("keeps the file under an id of its own, and says what's in it", async () => {
    const res = await upload({ file: "../../../etc/cron.d/x.woff2", name: "  Grand Hotel  " });
    expect(res.status).toBe(201);
    const font = await res.json();
    expect(font).toEqual({ id: expect.stringMatching(/^upload[0-9a-f]{8}$/), name: "Grand Hotel", weight: 300, weightMax: 700, size: woff2.length });
    expect(await files()).toEqual([`${font.id}.woff2`]);
    expect(await stored()).toEqual([{ id: font.id, name: "Grand Hotel", weight: 300, weightMax: 700 }]);
    expect(await (await list.GET(request("/api/fonts", { session }))).json()).toEqual([{ ...font, accounts: 0 }]);
    // It's no icon: not in their list, and not served as one.
    const icons = await import("../icons/route");
    const icon = await import("../icons/[name]/route");
    expect(await (await icons.GET(request("/api/icons", { session }))).json()).toEqual([]);
    expect((await icon.GET(request(`/api/icons/${font.id}.woff2`), params({ name: `${font.id}.woff2` }))).status).toBe(404);
  });

  it("serves the file to anyone, as a font and nothing else", async () => {
    const { id } = await (await upload()).json();
    const res = await get(id);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(woff2);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "font/woff2",
      "x-content-type-options": "nosniff",
      "content-security-policy": FILE_POLICY,
      "cache-control": "public, max-age=31536000, immutable",
    });
  });

  it("serves nothing else that's there", async () => {
    await fs.mkdir(uploads(), { recursive: true });
    await fs.writeFile(path.join(uploads(), "logo.png"), "png");
    await fs.writeFile(path.join(uploads(), "secret.woff2"), "s");
    for (const id of ["../config.yaml", "..%2Fconfig.yaml", "logo.png", "secret", "secret.woff2", "uploadffffffff", "uploadffffffff.woff2", ""]) expect((await get(id)).status, id).toBe(404);
  });

  it("refuses what isn't a WOFF2 of a fair size, by what's in it as well as its name", async () => {
    const bytes = (s: string) => new Uint8Array(Buffer.from(s));
    const why = async (over: Parameters<typeof upload>[0]) => {
      const res = await upload(over);
      expect(res.status).toBe(400);
      return (await res.json()).error;
    };
    expect(await why({ file: "fredoka.ttf" })).toMatch(/^CtrlCenter takes a font as a \.woff2 file/);
    expect(await why({ file: "page.woff2.html" })).toMatch(/^CtrlCenter takes a font as a \.woff2 file/);
    expect(await why({ data: bytes("<script>alert(1)</script>") })).toMatch(/isn't a WOFF2 font, whatever its name says/);
    expect(await why({ data: woff2.slice(0, 5000) })).toMatch(/damaged or cut short/);
    expect(await why({ data: bytes("") })).toBe("That font is empty.");
    expect(await why({ data: new Uint8Array(MAX_FONT_BYTES + 1) })).toMatch(/^That font is 2.1 MB; a font can be at most 2 MB/);
    expect(await why({ name: null })).toBe("Give the font a name");
    expect(await why({ name: "   " })).toBe("Give the font a name");
    expect(await why({ name: "x".repeat(61) })).toMatch(/at most 60 characters/);
    expect((await list.POST(request("/api/fonts", { method: "POST", session, body: { name: "x" } }))).status).toBe(400);
    expect(await stored()).toEqual([]);
    expect(await files()).toEqual([]);
  });

  it("takes twenty, each by a name of its own, and leaves no file of one it didn't", async () => {
    await upload();
    const twice = await upload({ name: "ROUNDED " });
    expect(twice.status).toBe(400);
    expect((await twice.json()).error).toBe("There's already a font called ROUNDED. Give this one another name.");
    // Nor one that comes with CtrlCenter's.
    expect((await upload({ name: "fredoka" })).status).toBe(400);
    for (let i = 2; i <= 20; i++) expect((await upload({ name: `Font ${i}` })).status).toBe(201);
    const over = await upload({ name: "One more" });
    expect(over.status).toBe(400);
    expect((await over.json()).error).toMatch(/20 is the most CtrlCenter takes/);
    expect(await stored()).toHaveLength(20);
    expect(await files()).toHaveLength(20);
    // Twenty fonts read and written, some 3 s of it alone.
  }, 30_000);

  it("leaves no part of a file it couldn't write", async () => {
    const rename = fs.rename;
    const full = vi.spyOn(fs, "rename").mockImplementation(async (from, to) => {
      if (String(to).endsWith(".woff2")) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
      return rename(from, to);
    });
    await expect(upload()).rejects.toThrow("ENOSPC");
    full.mockRestore();
    expect(await files()).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  it("renames one, but not to another's name", async () => {
    const { id } = await (await upload()).json();
    await upload({ name: "Other" });
    expect((await rename(id, "Round One")).status).toBe(200);
    expect((await stored()).map((f) => f.name)).toEqual(["Round One", "Other"]);
    // Its own name again, spelled otherwise.
    expect((await rename(id, "round one")).status).toBe(200);
    for (const bad of ["other", "Lora", "", 5, undefined]) expect((await rename(id, bad)).status, String(bad)).toBe(400);
    expect((await rename("uploadffffffff", "X")).status).toBe(404);
    expect((await rename("../x", "X")).status).toBe(404);
    expect((await stored()).map((f) => f.name)).toEqual(["round one", "Other"]);
  });

  it("deletes one with its file, and leaves what named it naming it", async () => {
    const { id } = await (await upload()).json();
    const { id: other } = await (await upload({ name: "Other" })).json();
    const { mutate } = await import("@/lib/config/store");
    await mutate((c) => void (c.settings.theme.font = id));
    expect((await remove(id)).status).toBe(200);
    expect(await files()).toEqual([`${other}.woff2`]);
    expect((await get(id)).status).toBe(404);
    expect((await remove(id)).status).toBe(404);
    expect((await remove("../config.yaml")).status).toBe(404);
    const { getSettings } = await import("@/lib/config");
    expect((await getSettings()).theme.font).toBe(id);
  });

  it("tells an admin how many accounts use each, and not whose (#1340)", async () => {
    const { id } = await (await upload()).json();
    const { id: other } = await (await upload({ name: "Other" })).json();
    const { patchAccountPrefs } = await import("@/lib/account-prefs");
    for (const who of ["sam", "kim", "lee"]) await memberSession(who);
    // One wears it, one has it in a theme they saved, for its light numbers.
    await patchAccountPrefs("sam", { "ctrlcenter:font": JSON.stringify({ dark: id, light: null }) });
    await patchAccountPrefs("kim", { "ctrlcenter:themes": JSON.stringify([{ name: "Reef", typographyLight: { numberFont: id } }, { name: "Bay", font: id }]) });
    await patchAccountPrefs("lee", { "ctrlcenter:font": JSON.stringify({ dark: "lora", light: null }) });
    const rows = await (await list.GET(request("/api/fonts", { session }))).json();
    expect(rows.map((f: { id: string; accounts: number }) => [f.id, f.accounts])).toEqual([[id, 2], [other, 0]]);
    expect(JSON.stringify(rows)).not.toMatch(/sam|kim|lee/);
  });

  it("says when a font's file is missing", async () => {
    const { id } = await (await upload()).json();
    await fs.rm(path.join(uploads(), `${id}.woff2`));
    expect(await (await list.GET(request("/api/fonts", { session }))).json()).toMatchObject([{ id, size: null }]);
    const { markMissingFonts } = await import("@/lib/uploads");
    const listed = [{ id, name: "Rounded" }];
    expect(await markMissingFonts(listed)).toEqual([{ id, name: "Rounded", missing: true }]);
    // Or isn't all there, as a full disk once left it.
    await fs.writeFile(path.join(uploads(), `${id}.woff2`), woff2.slice(0, 5000));
    expect(await (await list.GET(request("/api/fonts", { session }))).json()).toMatchObject([{ id, size: null }]);
    expect(await markMissingFonts(listed)).toEqual([{ id, name: "Rounded", missing: true }]);
    // Put back, as a restored folder does, it's one like any other.
    await fs.writeFile(path.join(uploads(), `${id}.woff2`), woff2);
    expect(await markMissingFonts(listed)).toEqual(listed);
    // And can still take it off the list.
    expect((await remove(id)).status).toBe(200);
    expect(await stored()).toEqual([]);
  });

  it("isn't missing for good once a file that couldn't be read can be (#1340)", async () => {
    const { id } = await (await upload()).json();
    const { markMissingFonts } = await import("@/lib/uploads");
    const listed = [{ id, name: "Rounded" }];
    // Too many files open, for a moment: the file itself is as it was.
    const read = vi.spyOn(fs, "readFile").mockRejectedValueOnce(Object.assign(new Error("EMFILE"), { code: "EMFILE" }));
    expect(await markMissingFonts(listed)).toEqual([{ id, name: "Rounded", missing: true }]);
    expect(await markMissingFonts(listed)).toEqual(listed);
    // Read through once, and no more while it's the same file.
    const times = read.mock.calls.length;
    expect(await markMissingFonts(listed)).toEqual(listed);
    expect(read.mock.calls.length).toBe(times);
    read.mockRestore();
  });
});
