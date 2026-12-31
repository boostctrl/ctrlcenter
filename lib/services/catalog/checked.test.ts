import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LITE_CATALOG, LITE_IDS, type LiteServiceId } from ".";
import { addWhich, mapLitePage, mapLiteSnapshot } from "../lite";
import { owed, readPaths } from "./__tests__/fixed-paths";
import { RECIPES, UNCHECKED } from "../../../scripts/real-service.mjs";

// What each catalogue service answered when it was run for real
// (scripts/real-service.mjs --record), read back through today's definition:
// a change to a definition that the real service's answers no longer fit
// fails here, without the service running.
const DIR = path.join(import.meta.dirname, "checked");
const recordings = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => ({ file: f, ...JSON.parse(readFileSync(path.join(DIR, f), "utf8")) }));

describe("the catalogue, checked against the real services", () => {
  it("has a recipe or a reason for every service, and a recording for every recipe", () => {
    for (const id of LITE_IDS) {
      const recipe = id in RECIPES;
      expect(recipe || id in UNCHECKED, `${id}: give it a recipe in scripts/real-service.mjs, or say in UNCHECKED why it can't have one`).toBe(true);
      expect(recipe && id in UNCHECKED, `${id} has a recipe and a reason not to`).toBe(false);
      if (recipe) expect(recordings.map((r) => r.service), `${id}: record it with node scripts/real-service.mjs ${id} --record`).toContain(id);
    }
  });

  it.each(recordings.map((r) => [r.service, r] as const))("%s's recorded answers still fit its definition", (_, r) => {
    expect(r.file).toBe(`${r.service}.json`);
    expect(r.version, "the version it was checked against").not.toBe("");
    expect(r.date).toMatch(/^\d{4}-\d\d-\d\d$/);
    const def = LITE_CATALOG[r.service as LiteServiceId];
    for (const name of new Set([...def.fields, ...def.health].map((m) => m.from))) {
      // Whether what's behind it is out, which is no reply.
      if (name.endsWith(".out")) continue;
      if (!def.requests[name].optional) expect(r.replies[name], `${name} isn't in the recording`).not.toBeUndefined();
    }
    // Every path's fixed part is still where the real service put it, and
    // what it couldn't try then is what the recording, and the site, say.
    const readings = readPaths(def, r.replies);
    for (const reading of readings) {
      if (owed(def, r.replies, reading)) expect(reading.found, `${reading.what}: ${r.service} ${r.version}'s ${reading.from} has no such place`).toBe(true);
    }
    expect(r.untried ?? [], "untried, as recorded").toEqual(readings.filter((x) => x.field && x.found && !x.tried).map((x) => x.what));
    expect(mapLiteSnapshot(def, r.replies).fields).toHaveLength(def.fields.length);
  });

  // #1160: a rule names what it found from the same reply, so each name is
  // where the real service put it.
  it("names what a rule found, in the real services' own answers", () => {
    const names = (id: LiteServiceId) => mapLiteSnapshot(LITE_CATALOG[id], recordings.find((r) => r.service === id).replies).trouble.map((t) => t.names);
    expect(names("traefik")).toEqual(["down@file"]);
    expect(names("caddy")).toEqual(["127.0.0.1:9"]);
    expect(names("prometheus")).toEqual(["127.0.0.1:9999", "HostDown", "ManySeries"]);
    expect(names("grafana")).toEqual(["Disk full", "Running warm"]);
    expect(names("healthchecks")).toEqual(["Offsite copy", "Certificate renewal"]);
    expect(names("gatus")).toEqual(["Lab/NAS"]);
    // Its second counts pushes, which have no name.
    expect(names("autobrr")).toEqual(["Offline network", undefined]);
    expect(names("beszel")).toEqual(["nas"]);
    // On battery, nearly empty, not answering, and a battery to replace.
    expect(names("peanut")).toEqual(["rack", "rack", "garage", "cellar"]);
    // By its id in the heartbeats, and named by the status page (#1482).
    expect(names("uptimekuma")).toEqual(["Nothing there"]);
    // What an *arr's checks say (#1081), and the indexers set aside, by the
    // name the list of them all has (#1442).
    expect(names("prowlarr")).toEqual(["Nothing there", "All indexers are unavailable due to failures"]);
    expect(names("lidarr")).toEqual([
      "No indexers available with RSS sync enabled, Lidarr will not grab new releases automatically",
      expect.stringMatching(/^No download client is available; No indexers available with Automatic Search enabled, /),
    ]);
  });

  // #1442: which ones a problem is about, where its card only counts them.
  it("says on its page which ones a real service's problem is about", () => {
    const page = (id: LiteServiceId) => {
      const def = LITE_CATALOG[id];
      const { replies } = recordings.find((r) => r.service === id);
      const { trouble } = mapLiteSnapshot(def, replies);
      const { found, noted } = addWhich(def, mapLitePage(def, replies), trouble.map((t) => t.rule), replies);
      return { wrong: trouble.map((t) => [t.text, found[t.rule]?.names]), routine: noted.map((n) => [n.text, n.names]) };
    };
    expect(page("netdata")).toEqual({
      wrong: [["1 critical alert", [expect.stringMatching(/^The machine is up: \d+ days /)]]],
      routine: [["1 warning", [expect.stringMatching(/^Up for this long: \d+ days /)]]],
    });
    expect(page("bazarr").wrong).toEqual([
      ["2 health warnings", ["Missing languages profile: You must create at least one languages profile and assign it to your content.", expect.stringMatching(/^Host name checking disabled: .{200}/)]],
      ["1 provider is resting", ["yifysubtitles: TooManyRequests, back in 23 years"]],
    ]);
    expect(page("deluge").wrong).toEqual([["1 torrent has errored", ["Broken torrent: Permission denied"]]]);
    expect(page("sabnzbd").wrong).toEqual([["1 warning", ["Invalid NZB file cut-short.nzb, skipping (error: no element found: line 1, column 134)"]]]);
    expect(page("lidarr").wrong[0][1]).toEqual(["No indexers available with RSS sync enabled, Lidarr will not grab new releases automatically"]);
  });

  // #1419: a scan that isn't what it says it is, by its file's name.
  it("names the import a real Paperless-ngx couldn't do", () => {
    const { replies } = recordings.find((r) => r.service === "paperless");
    expect(mapLiteSnapshot(LITE_CATALOG.paperless, replies)).toMatchObject({ version: "3.6.3", trouble: [{ text: "1 import has failed", names: "scan-0003.pdf", warn: true }] });
    // A user who may not see them, or a server before 3, isn't one without any.
    const without = mapLiteSnapshot(LITE_CATALOG.paperless, { ...replies, failed: undefined, settings: undefined });
    expect(without.trouble).toEqual([]);
    expect(without.unread).toEqual([0]);
    expect(without).not.toHaveProperty("version");
  });

  // Its try-out: a classifier it couldn't train was a failed import, and one
  // with no documents hadn't "reported" when the last was added.
  it("counts Paperless-ngx's imports and not its other tasks, and says when it has no documents", () => {
    const { replies } = recordings.find((r) => r.service === "paperless");
    const [scan] = replies.failed.results;
    const training = { ...scan, task_id: "t", task_type: "train_classifier", task_type_display: "Train Classifier", input_data: {} };
    const read = (over: object) => mapLiteSnapshot(LITE_CATALOG.paperless, { ...replies, ...over });
    expect(read({ failed: { results: [training, scan] } }).trouble).toMatchObject([{ text: "1 import has failed", names: "scan-0003.pdf" }]);
    expect(read({ failed: { results: [training] } }).trouble).toEqual([]);
    const added = (over: object) => read(over).fields.find((f) => f.label === "Last added");
    expect(added({ newest: { count: 0, results: [] } })).toMatchObject({ value: null, note: "Nothing added yet" });
    // One that didn't answer isn't one without any.
    expect(added({ newest: undefined })).not.toHaveProperty("note");
  });

  // #1419: its reply says who's listening and on what: neither is read.
  it("says what a real Navidrome is playing, and never who to", () => {
    const { replies } = recordings.find((r) => r.service === "navidrome");
    expect(replies.playing["subsonic-response"].nowPlaying.entry[0]).toMatchObject({ username: "admin", playerName: "a player" });
    const snapshot = mapLiteSnapshot(LITE_CATALOG.navidrome, replies);
    expect(snapshot).toMatchObject({ version: "0.66.0", playing: [{ title: "The Example Band · Song 1" }] });
    expect(JSON.stringify(snapshot)).not.toMatch(/admin|a player/);
  });

  // #1419: where a real one says whether it's scanning.
  it("reads whether Navidrome is scanning", () => {
    const { replies } = recordings.find((r) => r.service === "navidrome");
    const answer = replies.scan["subsonic-response"];
    expect(answer.scanStatus.scanning).toBe(false);
    const last = (scan: object) => mapLiteSnapshot(LITE_CATALOG.navidrome, { ...replies, scan: { "subsonic-response": { ...answer, scanStatus: scan } } }).fields[2];
    expect(last(answer.scanStatus).state).toBeUndefined();
    expect(last({ ...answer.scanStatus, scanning: true })).toMatchObject({ label: "Last scan", state: "Scanning now" });
  });

  // #1419: its feeds' articles are from 2019, and came in when it was checked.
  it("reads when FreshRSS's last article came in, not when it was written", () => {
    const r = recordings.find((x) => x.service === "freshrss");
    const at = Date.parse(`${r.date}T00:00:00Z`) + 86_400_000 * 2;
    expect(mapLiteSnapshot(LITE_CATALOG.freshrss, r.replies, undefined, at).fields.map((f) => f.value)).toEqual(["14", "3", "1d ago"]);
  });

  // #1415: with the tag each would move to, and known by it.
  it("tells a container's update apart from trouble, in a real What's Up Docker's answer", () => {
    const { news, trouble } = mapLiteSnapshot(LITE_CATALOG.wud, recordings.find((r) => r.service === "wud").replies);
    expect(news).toMatchObject([{ text: "2 containers have an update", found: ["jellyfin 10.11.2", "paperless 2.15.0"], known: ["jellyfin 10.11.2", "paperless 2.15.0"] }]);
    expect(trouble).toMatchObject([{ text: "1 container couldn't be checked", found: ["immich"], warn: true }]);
  });

  // #1357: the id that tells one server's streams from another's.
  it("reads a real Emby's own id, the one its sessions give", () => {
    const { info, sessions } = recordings.find((r) => r.service === "emby").replies;
    expect(mapLiteSnapshot(LITE_CATALOG.emby, { info, sessions }).server).toBe(sessions[0].ServerId);
  });

  it("would catch a definition that reads from the wrong place", () => {
    const r = recordings.find((x) => x.service === "audiobookshelf");
    const def = LITE_CATALOG.audiobookshelf;
    const moved = { ...def, fields: def.fields.map((f) => ({ ...f, path: f.path === "$.libraries[*]" ? "$.WRONGlibraries[*]" : f.path })) };
    expect(readPaths(moved, r.replies).find((x) => x.what === "Libraries")?.found).toBe(false);
  });
});
