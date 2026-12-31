// Integration definitions (#755): a service described as data, run by one
// engine (lib/services/lite.ts), so a new service is a short file in this
// folder rather than a new client. A "lite" integration gets a tile, Test
// connection, its health on the status ring and the Overview, alerts, and a
// page made from its definition (#1442, components/monitor/detail/LiteDetail).
// A service that earns more, its lists or its actions, becomes a full
// integration, with its client in lib/services/.
//
// Pure data and its schema, safe to import from client components: the
// admin form and the Monitor face read the labels and hints from here.
// Definitions ship with the app only; nobody supplies their own.

import { z } from "zod";
import { INSIDE } from "../lite-path";
import { parseSelector } from "../prometheus";

// A path into a JSON reply, a small JSONPath subset (lib/services/lite-path.ts):
// `$.queries.total`, `$.items[0].name`, `$[-1]` (the last), `[*]` for every
// item of a list (`$.items[*].status`) and `.*` for every value of an object
// (`$.summary.*.temp`). A path with a `*` reads several values, which a field
// or a health rule counts, adds up, or takes the largest of. Where `[*]`
// finds something that isn't a list, it reads nothing, not a count of 0.
const jsonPath = z.string().regex(/^\$/, "a path starts with $");

// What a value means, for formatting it on the tile.
//   number   — a plain number, grouped (12,345)
//   compact  — a large count shortened (12.3k)
//   percent  — a number that is already a percentage (42.1 → 42.1%)
//   ratio    — a share from 0 to 1 (0.421 → 42.1%)
//   bytes    — a size in bytes (1.2 TiB)
//   rate     — bytes a second (12.3 MiB/s)
//   bits     — bits a second (940 Mbps)
//   ms       — milliseconds (12 ms)
//   celsius  — a temperature (38 °C)
//   perSecond — how often a second (12.3/s), for a counter read as a `rate`
//   duration — seconds, as how long that is (1h 20m)
//   since    — a moment, as how long ago it was (3h ago, #1166): an ISO date
//              and time, or a count of seconds (or of thousandths or
//              millionths of one) since 1970. It has no
//              number, so nothing of it is recorded or charted.
// Numbers and moments only, on purpose: a tile set to "Everyone" shows its
// fields, and neither can carry a name, a title or an address from the
// service (lib/widgets/integration-tiles.test.ts).
export const LITE_FORMATS = ["number", "compact", "percent", "ratio", "bytes", "rate", "bits", "ms", "celsius", "perSecond", "duration", "since"] as const;

// How a path that reads several values becomes one:
//   count — how many there are (with `where`, how many pass it)
//   sum   — added up
//   max   — the largest
//   min   — the smallest
//   first — the first
const reduce = z.enum(["count", "sum", "max", "min", "first"]);

// A comparison on a value, written as an operator and a JSON value:
// `== "error"`, `> 0`, `!= 1`; or `& 3`, which passes when any of those
// bits is set (a status that is a set of flags); or `in ["a", "b"]`, one of
// several (#1081), or `not in` them; or `has "OB"`, that word among several
// with spaces between (a UPS's "OB DISCHRG", #1419).
const TEST = /^\s*((==|!=|<=|>=|<|>)\s*\S|&\s*\d+\s*$|(not\s+)?in\s*\[.+\]\s*$|has\s*"[^"\s]+"\s*$)/;
const test = z.string().regex(TEST, "a test is an operator and a value, e.g. > 0");
// What each of several values is counted by: a test on the value, or on a
// path inside it (`.device.archived != true`, or `["ups.status"] has "OB"`
// for a key with a dot in it). A value without that path
// passes only `!=` and `not in`. Several tests count a value that passes all of them
// (`[".archived != true", ".device_status & 3"]`).
const whereTest = z
  .string()
  .refine((s) => TEST.test(s.trimStart().replace(INSIDE, "")), "a test, optionally after a .path, e.g. .status == \"up\"");
const where = z.union([whereTest, z.array(whereTest).min(1).max(4)]);

// A metric in a Prometheus reply (#818), picked as PromQL picks one: its
// name, and optionally labels to match exactly (`=`, `!=`) or against a
// regular expression (`=~`, `!~`):
// `traefik_entrypoint_requests_total{code=~"5.."}`.
const metricSelector = z.string().superRefine((s, ctx) => {
  const parsed = parseSelector(s);
  if ("error" in parsed) ctx.addIssue({ code: "custom", message: parsed.error });
});
const isMetricSource = (s: string) => !s.trimStart().startsWith("$");

// One request to the service. `path` is joined to the address the admin
// saved (or to its origin, with `fromOrigin`), and may hold `{slug}`: the
// part of the saved address after `/<slugAfter>/` (an Uptime Kuma status
// page's name, after /status/), and `{weekAgo}`: the time a week before it's
// asked, for what's new since (#1081). `body` is sent as JSON with a POST.
// `alternates` are tried in turn when the path answers 404 (an older
// version's API), and the one that answers is kept.
const request = z.object({
  path: z.string().regex(/^\//, "a path starts with /"),
  alternates: z.array(z.string().regex(/^\//)).max(3).optional(),
  method: z.enum(["GET", "POST"]).default("GET"),
  body: z.unknown().optional(),
  fromOrigin: z.boolean().default(false),
  // The body an older version of the service takes instead, sent when the
  // definition's `newerFrom` says the service is older (Transmission before
  // 4.1 speaks its own RPC rather than JSON-RPC 2.0).
  olderBody: z.unknown().optional(),
  // Read only when a field or rule needs it, and a failure of an optional
  // request leaves its fields empty instead of failing the tile.
  optional: z.boolean().default(false),
  // What it answers comes from something behind the service, which can be out
  // while the service itself is there (PeaNUT's UPS server, #1503): a failure
  // of the server's own, or no answer in time, while the probe's `versionFrom`
  // answers. The reading stands then, with nothing of this request in it, and
  // a health rule reads whether it's so as `<request>.out`, 1 or 0. The words
  // are Test connection's.
  out: z.string().min(1).max(200).optional(),
  // What the reply is: JSON, read with paths, or Prometheus's text format
  // (a /metrics endpoint, #818), read with metric selectors.
  format: z.enum(["json", "prometheus"]).default("json"),
  // Its things are known by their ids alone, and another request has their
  // names (#1482): what's under each id at `at` gets, as `name`, the one the
  // thing with that `id` has among those at `path` of the reply to `from`.
  // `by`: they come as a list, each with its id there (Prowlarr's
  // `indexerId`), rather than under it.
  named: z.object({ at: jsonPath, by: z.string().min(1).optional(), from: z.string().min(1), path: jsonPath, id: z.string().min(1), name: z.string().min(1) }).optional(),
});

// What a rule reads whether that's so from (the request's `out`).
export const outOf = (request: string): string => `${request}.out`;

// What reads a value from a reply: the request it comes from, the path (or
// paths, the first that reaches anything: a reply whose shape changed
// between versions), and how several values become one. From a Prometheus
// reply, a `metric` (or several, the first the reply reports) in place of
// the path: its series' values, added up unless `reduce` says otherwise. A
// metric the service reports with no series that match adds up to 0.
//
// Then, in order:
//   rate       — a counter's increase a second, since the reading before
//                (the Monitor reads each service at least once a minute);
//                nothing on the first reading, or after the counter restarts
//   per        — divided by another value read the same way (from the same
//                request unless it says), for a share: busy CPU time over
//                all CPU time; nothing when that is 0
//   complement — 1 minus the share, for the part used from the part free
const source = {
  path: z.union([jsonPath, z.array(jsonPath).min(1).max(3)]).optional(),
  metric: z.union([metricSelector, z.array(metricSelector).min(1).max(3)]).optional(),
  reduce: reduce.optional(),
  where: where.optional(),
  rate: z.boolean().optional(),
};
const measure = {
  from: z.string().min(1),
  ...source,
  per: z.object({ from: z.string().min(1).optional(), ...source }).optional(),
  complement: z.boolean().optional(),
};

// What names each thing a rule counts (#1160), read from inside it: a path in
// a counted value (`{labels.instance}`), or a label of a counted series
// (`{service}`), several with what goes between them (`{group}/{name}`), a key
// with a dot in it as it is (`{peanut.device_id}`), a
// number to two digits with `:2` (`S{season:2}E{episode:2}`). Of several
// patterns, the first whose every part is there.
const nameParts = z.string().regex(/^[^{}]*(\{[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*(:2)?\}[^{}]*)+$/, "a pattern of {parts}, e.g. {name}");
const names = z.union([nameParts, z.array(nameParts).min(1).max(3)]);

// Of a figure that's the least or the most of several things (UPSes, #1419),
// what's said of the one it is of:
//   whose  — its name, for an admin, where there's more than one: "Emptiest:
//            rack" (`most`)
//   state  — how it is, the first that's so: "Charging". Of a figure that's
//            of one thing alone too, by what's beside it: a last scan's
//            "Scanning now". An admin's alone, as the name is.
//   unless — those whose figure is none, and what's said where that's all of
//            them: a UPS that's switched off isn't one whose battery is at 0%
//   among  — those it's of alone while there are any, and what they are: with
//            one UPS on battery, the least of the others' says nothing of the
//            cut. Whose it is then says so: "On battery: rack", or of several
//            "Emptiest on battery: rack"
const thing = {
  whose: z.object({ names, most: z.string().min(1).max(16) }).optional(),
  state: z.array(z.object({ where, says: z.string().min(1).max(24) })).min(1).max(3).optional(),
  unless: z.array(z.object({ where: whereTest, says: z.string().min(1).max(24) })).min(1).max(3).optional(),
  among: z.object({ where: whereTest, is: z.string().min(1).max(16) }).optional(),
};

const field = z.object({
  label: z.string().min(1).max(24),
  // The label for one of it, where that differs: a headline of 1 reads
  // "1 stream" under it, not "1 streams" (#1159).
  one: z.string().min(1).max(24).optional(),
  // The label of the field it's a part of: its line reads "1 of 3
  // transcoding", as a media server's card says it, not "Transcoding 1"
  // (#1159).
  of: z.string().min(1).max(24).optional(),
  ...measure,
  format: z.enum(LITE_FORMATS).default("number"),
  // Multiplied in before formatting (a kilobyte figure to bytes: 1024).
  scale: z.number().positive().optional(),
  decimals: z.number().int().min(0).max(3).optional(),
  // What its card says first when a headline of what's kept is 0: "No recipes
  // yet", where the next figure led, "Categories 0" (#1482).
  none: z.string().min(1).max(34).optional(),
  // What its line says to an admin when the service doesn't report it, where
  // that's how it was set up: left out, nothing said it was missing (#1482).
  missing: z.string().min(1).max(34).optional(),
  ...thing,
  // A share that's low from here down: its ring and bar aren't drawn in the
  // color of a full one (a battery's, #1419).
  low: z.number().positive().optional(),
  // The field that must count something for this to mean anything, by its
  // label: with no feeds, there's no last article (FreshRSS, #1419).
  given: z.string().optional(),
});

// A health rule: when its test passes, the service needs a look, and `says`
// is the sentence shown for it: "{n}" is the value read, and "{one|many}"
// picks by it ("{n} {drive is|drives are} failing"). `warn` makes it amber,
// worth a look, rather than red, needing fixing: what's often chosen or
// passes by itself (downloads paused, a provider resting), as an *arr's
// warnings are (#1131's try-out). Its alert goes out the same, unless
// `alerts` is false: shown, and never sent, as Sonarr's and Radarr's
// warnings aren't (#1081). `pressing`
// puts a red one first on the deck's list, with a NAS's own alerts: a drive
// failing, an alert the service calls critical (#1136). `outage`: it can't
// keep until morning (#1419: a power cut, held as a warning until the server
// it was about had gone off). Its alert goes out at the first reading that has
// it, with none to confirm it, and is an outage to a channel's quiet hours, as
// is its clearing. `names` says which
// ones a counting rule found, "2 servers are down behind it: api@file,
// web@docker". They can be internal addresses, so only an admin is told them
// (#1160): `says` stays a count, which is all a tile for anyone else shows.
// For a rule that doesn't count, they're read from what holds the value it
// tests, of each that passes: the disks that are nearly full, why a test failed.
// `which`: which ones, where that takes another request (#1442): asked for by
// its page alone, once the rule has tripped.
// `known`: what tells one from the next where its name is a sentence that
// changes with what's wrong, so the same trouble isn't alerted on again as
// it gets better (an *arr's health check, by its source).
// `own`: its names stay on the admin's own pages, and an alert says only how
// many: a document's file name can say what's in it (Paperless-ngx).
// `well`: its sentence on the service's page while nothing trips it (#1442),
// for one whose `says` doesn't put itself: "{n} checks are down" is "No checks
// are down" by itself (sayWell; catalog.test.ts holds the rest to having one).
// Two rules that read one thing share it.
// `any`: what its switch says it watches for, where "some UPSes are on battery"
// is odd to whoever has one.
// `news`: what it finds isn't a problem but something to know of (#1415: a
// container with an update waiting). Its card and page say it, and nothing
// turns amber or red for it; the alert about it is a switch of its own, by
// `id`, with these words.
// `each`: what an alert says of a thing it found by what that says of itself
// (#1419): "ups is on battery: 62% full, about 14 minutes left". `one` is the
// sentence for one alone, by its name; `full` and `left` are the keys in it of
// how full it is, as a percentage, and how long it has, in seconds, each left
// out where it doesn't say. `as`: what a report calls it in place of "Warning".
// `short`: what stands before their names on a card, where its whole sentence
// and those don't fit on a line: "On battery: rack, office". `wall`: what a
// wall screen says of it, for a guest and with no name: `all` while it's so of
// every one, else `some`, and beside either how the worst of them is
// (`worse`), then how full and how long, by the labels of the card's own
// figures. `but`: those another rule's line has said.
const wall = z.object({
  all: z.string().min(1).max(40),
  some: z.string().min(1).max(60),
  worse: z.object({ where: whereTest, says: z.string().min(1).max(24) }).optional(),
  but: whereTest.optional(),
  full: z.string().optional(),
  left: z.string().optional(),
});
const each = z.object({ as: z.string().min(1).max(30), short: z.string().min(1).max(14), wall: wall.optional(), one: z.string().regex(/^\{name\} \S/), full: z.string().min(1), left: z.string().min(1) });
const which = z.object({ from: z.string().min(1), path: jsonPath, where: where.optional(), names });
const health = z.object({
  ...measure,
  test,
  says: z.string().min(1).max(80),
  well: z.string().min(1).max(80).optional(),
  any: z.string().min(1).max(80).optional(),
  names: names.optional(),
  which: which.optional(),
  known: nameParts.optional(),
  own: z.boolean().default(false),
  warn: z.boolean().default(false),
  alerts: z.boolean().default(true),
  pressing: z.boolean().default(false),
  outage: z.boolean().default(false),
  each: each.optional(),
  news: z.object({ id: z.string().regex(/^[a-z]+$/), label: z.string().min(1).max(60), hint: z.string().min(1).max(300) }).optional(),
});

// What its page alone says (#1442), of what its card reads or asked for as a
// rule's `which` is:
//   noted  — what the service says that's routine, and one of its figures
//            counts ("Warnings 2"): in its health there, good to know, as a
//            rule's `news` is, and never on its card nor in an alert.
//   listed — everything it watches, by name and how each is, what's wrong
//            first, for one opened to see which there are. `is`: the first a
//            thing passes says how.
const noted = z.object({ ...measure, test, says: z.string().min(1).max(80), names: names.optional(), which: which.optional() });
const listed = z.object({
  title: z.string().min(1).max(24),
  from: z.string().min(1),
  path: jsonPath,
  names,
  is: z
    .array(z.object({ where: whereTest, says: z.string().min(1).max(24), tone: z.enum(["up", "warn", "down", "info", "muted"]) }))
    .min(1)
    .max(8),
});

// What a media server is playing (#1177): each thing at `path` that passes
// `where`, by its `title` alone, and whether it's paused or transcoded. Its tile says the
// first two and how many more, as Plex's does: what's playing, never who.
// `details` names whose words its bandwidth and quality are in, for an admin's
// pages (#802, lib/stream-details.ts). Nothing else about a stream is read, so
// nothing else can be shown.
const playing = z.object({
  from: z.string().min(1),
  path: jsonPath,
  where: where.optional(),
  title: z.array(nameParts).min(1).max(5),
  paused: whereTest.optional(),
  // And whether it's being converted, for an admin's page and list.
  transcoding: whereTest.optional(),
  // What a stream passes that says how it plays: one that doesn't isn't
  // counted as played direct (#1482).
  how: whereTest.optional(),
  details: z.enum(["emby"]).optional(),
});

// Where the credentials go. `key` and `user`/`password` name the
// integration's own fields (its API key, its username and password).
//   none    — nothing; the service answers whoever asks
//   header  — the API key in a header (`X-Api-Key`), after a `prefix` where
//             it wants one (`Token `)
//   query   — the API key as a query parameter (`?apikey=`)
//   bearer  — the API key as `Authorization: Bearer …`
//   basic   — the username and password as basic auth (none while the
//             username is blank)
//   form    — in the body of each request, a web form, with what else the
//             service wants beside them (Navidrome, #1419): `fields`, with
//             "{username}", "{password}" or "{apiKey}" standing for the
//             integration's own. Each request is a POST without a body of its
//             own.
//   session — sign in with a POST, then send what it hands back: a cookie,
//             or a token from its JSON reply in a header. Signs in again
//             once when a request is refused (401/403).
// `csrfHeader` is for a service that refuses a first request with 409 and
// names a header to send back (Transmission's X-Transmission-Session-Id);
// it may go with any style.
const sessionLogin = z.object({
  path: z.string().regex(/^\//),
  // The JSON body, with "{username}", "{password}" or "{apiKey}" standing
  // for the integration's own values. `form`: sent as a web form instead
  // (FreshRSS, #1419).
  body: z.unknown(),
  form: z.boolean().default(false),
  // Its reply is lines of `name=value` rather than JSON, read as an object
  // of them.
  lines: z.boolean().default(false),
  // The token in the reply, and the header that carries it; without one,
  // the cookies it sets are sent.
  token: z.object({ path: jsonPath, header: z.string().min(1), prefix: z.string().default("") }).optional(),
  // A test the reply must pass to count as signed in (Deluge answers 200
  // with `"result": false` to a wrong password).
  ok: z.object({ path: jsonPath, test }).optional(),
  // A token may be missing when the service has no password set (Pi-hole):
  // carry on without one.
  tokenOptional: z.boolean().default(false),
  // The statuses its sign-in answers a wrong password with (PocketBase's
  // is 400).
  refused: z.array(z.number().int().min(400).max(499)).default([401, 403]),
  // The status it answers while its API is turned off, and what to say then.
  off: z.object({ status: z.number().int().min(400).max(599), says: z.string().min(1).max(120) }).optional(),
  // A reply that says the session is over although it's a 2xx (Deluge
  // answers `{"error": {"code": 1}}`): signed in again once, as a 401 is.
  expired: z.object({ path: jsonPath, test }).optional(),
  // How long a session is used before a fresh sign-in, in minutes.
  maxAgeMinutes: z.number().int().min(1).max(1440).default(30),
  // How to end a session that's no longer used, where the service has few
  // to hand out (Pi-hole's seats): a request sent with the session.
  logout: z.object({ path: z.string().regex(/^\//), method: z.enum(["DELETE", "POST", "GET"]) }).optional(),
});

const auth = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("header"), name: z.string().min(1), prefix: z.string().min(1).optional() }),
  z.object({ type: z.literal("query"), name: z.string().min(1) }),
  z.object({ type: z.literal("bearer") }),
  z.object({ type: z.literal("basic") }),
  z.object({ type: z.literal("form"), fields: z.record(z.string().min(1), z.string()) }),
  z.object({ type: z.literal("session"), login: sessionLogin }),
]);

// Whether a path ends in a name, and not in every item or a place in a list.
const endsInName = (path: string) => /(?:[A-Za-z0-9_$-]|"\])$/.test(path) && path !== "$";

export const liteDefinitionSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9]*$/),
    label: z.string().min(1).max(40),
    tagline: z.string().min(1).max(40),
    // Its logo in the icon set (dashboard-icons slug).
    icon: z.string().min(1),
    // Where it's listed, as MONITOR_GROUPS (../ids.ts) orders them.
    group: z.enum(["Network", "Storage & Containers", "Smart home", "Media", "Downloads", "Household"]),
    // The admin form's copy.
    intro: z.string().min(1),
    placeholder: z.string().min(1),
    credentials: z.enum(["userPass", "apiKey", "none"]),
    keyLabel: z.string().optional(),
    keyHint: z.string().optional(),
    // The key may be left blank. A basic sign-in may be unless this says
    // false (Nextcloud reads nothing without its admin).
    keyOptional: z.boolean().optional(),
    usernameLabel: z.string().optional(),
    // What the password is called, where it isn't the one the user signs in
    // with (FreshRSS's API password).
    passwordLabel: z.string().optional(),
    signInHint: z.string().optional(),
    // The saved address is a page under the service rather than the
    // service itself (an Uptime Kuma status page): what the field is called.
    urlLabel: z.string().default("URL"),
    // Where the page's name is in that address (`status`: …/status/<name>),
    // for `{slug}`, and what to say when the address names none.
    slugAfter: z.string().optional(),
    slugMissing: z.string().optional(),
    // It may serve https with a certificate of its own making (Pi-hole
    // does by default): offer "Allow self-signed certificate".
    selfSignedTls: z.boolean().optional(),
    // The images it runs from and the ports its page is on (#543).
    images: z.array(z.string().min(1)).min(1),
    webPorts: z.array(z.number().int().min(1).max(65535)).optional(),
    // Its address serves only an API or metrics, no page of its own (Caddy's
    // admin endpoint, node exporter): no "Open" link, and discovery doesn't
    // list its container as an app.
    noWebUi: z.boolean().optional(),
    // How often its tile refreshes while a page is open.
    liveMs: z.number().int().min(5_000).max(300_000),
    auth: auth.default({ type: "none" }),
    // A reply that says the key was refused although it's a 2xx
    // (Technitium answers 200 with `"status": "invalid-token"`): refused,
    // as a 401 is, whatever the style of sign-in.
    refused: z.object({ path: jsonPath, test }).optional(),
    csrfHeader: z.string().optional(),
    // How the service says it's the newer version, for requests with an
    // `olderBody`: a version header on its CSRF challenge (the 409), newer
    // from that major version on. A challenge without the header, or with
    // an older version, means older.
    newerFrom: z.object({ header: z.string().min(1), major: z.number().int().min(1) }).optional(),
    requests: z.record(z.string(), request),
    // What Test connection reads, and where in it the version is. From a
    // Prometheus reply, `expect` is a metric it must report, and `version`
    // a label of one (node_exporter_build_info's `version`). `signedIn`:
    // another request that must be answered too, where the service answers
    // `from` to anyone, a wrong key's owner included (Tdarr's status, #1368).
    // `versionFrom`: the request that says the version, where `from` doesn't
    // (Paperless-ngx's settings, #1419): without its answer, none is said.
    // `host`: a label naming the machine it's about, or a path to its server's
    // name, said beside the version (#1160, #1482). `caution`: a metric it reports only when it's been set up so
    // that a figure is missing or not what it seems, and what to do about it,
    // but for one that also reports `unless`, the figure itself.
    // `server`: the server's own id, so two integrations connected to one
    // media server count its streams once (lib/streams.ts, #1357).
    // `emptyList`: a list with nothing in it is its answer too (#1482).
    probe: z.object({
      from: z.string(),
      emptyList: z.boolean().optional(),
      expect: z.union([jsonPath, z.array(jsonPath).min(1).max(3), metricSelector]),
      version: z.union([jsonPath, z.object({ metric: metricSelector, label: z.string().min(1) })]).optional(),
      versionFrom: z.string().optional(),
      signedIn: z.string().optional(),
      server: jsonPath.optional(),
      host: z.union([jsonPath, z.object({ metric: metricSelector, label: z.string().min(1) })]).optional(),
      caution: z.object({ metric: z.array(metricSelector).min(1).max(3), unless: metricSelector, says: z.string().min(1).max(200) }).optional(),
    }),
    // Up to five, the first the tile's headline: its card shows that and
    // three lines, and a fifth is read beside it (Emby's paused streams,
    // for the Streams page, #1116).
    fields: z.array(field).min(1).max(5),
    playing: playing.optional(),
    health: z.array(health).max(7).default([]),
    noted: z.array(noted).max(2).default([]),
    listed: listed.optional(),
    // How many minutes a problem lasts before its alert, where a reading can
    // catch one that passes by itself, such as a restart or a check that
    // failed once (#1162). The admin can change it (the integration's
    // `alertAfter`). Left out, it alerts at once. The card is red at once
    // either way, and a `pressing` rule's alert doesn't wait, nor an `outage`'s.
    alertAfter: z.number().int().min(1).max(1440).optional(),
  })
  .superRefine((d, ctx) => {
    const names = new Set(Object.entries(d.requests).flatMap(([name, r]) => (r.out === undefined ? [name] : [name, outOf(name)])));
    if (Object.values(d.requests).some((r) => r.out !== undefined) && d.probe.versionFrom === undefined) {
      ctx.addIssue({ code: "custom", message: "a request that can be out needs a versionFrom that answers without it", path: ["probe", "versionFrom"] });
    }
    const check = (from: string, path: (string | number)[]) => {
      if (!names.has(from)) ctx.addIssue({ code: "custom", message: `no request named "${from}"`, path });
    };
    check(d.probe.from, ["probe", "from"]);
    for (const [name, r] of Object.entries(d.requests)) if (r.named) check(r.named.from, ["requests", name, "named", "from"]);
    if (d.probe.signedIn !== undefined) check(d.probe.signedIn, ["probe", "signedIn"]);
    if (d.probe.versionFrom !== undefined) check(d.probe.versionFrom, ["probe", "versionFrom"]);
    d.fields.forEach((f, i) => check(f.from, ["fields", i, "from"]));
    d.fields.forEach((f, i) => {
      if (f.format === "since" && (f.of ?? f.scale ?? f.rate ?? f.per ?? f.complement ?? f.none) !== undefined) {
        ctx.addIssue({ code: "custom", message: "a moment isn't a number to work with", path: ["fields", i, "format"] });
      }
      if (f.of !== undefined && !d.fields.some((w) => w !== f && w.label === f.of)) {
        ctx.addIssue({ code: "custom", message: `no other field labelled "${f.of}"`, path: ["fields", i, "of"] });
      }
      if (f.given !== undefined && !d.fields.some((w) => w !== f && w.label === f.given)) {
        ctx.addIssue({ code: "custom", message: `no other field labelled "${f.given}"`, path: ["fields", i, "given"] });
      }
      const ofMany = f.reduce === "min" || f.reduce === "max";
      const ofOne = f.reduce === undefined && (f.whose ?? f.unless ?? f.among) === undefined;
      if ((f.whose ?? f.state ?? f.unless ?? f.among) !== undefined && (!(ofMany || ofOne) || (f.where ?? f.rate ?? f.per ?? f.complement) !== undefined || ![f.path ?? []].flat().every(endsInName))) {
        ctx.addIssue({ code: "custom", message: "what's said of the one a figure is of takes the least or the most, or the only one, of what's at a path that ends in a name", path: ["fields", i] });
      }
    });
    d.health.forEach((h, i) => check(h.from, ["health", i, "from"]));
    d.health.forEach((h, i) => {
      for (const label of [h.each?.wall?.full, h.each?.wall?.left]) {
        if (label !== undefined && !d.fields.some((f) => f.label === label)) ctx.addIssue({ code: "custom", message: `no field labelled "${label}"`, path: ["health", i, "each", "wall"] });
      }
      if (h.each?.wall && (h.reduce !== "count" || h.path === undefined || !h.outage)) ctx.addIssue({ code: "custom", message: "a wall's words are for an outage that counts things at a path", path: ["health", i, "each", "wall"] });
    });
    d.noted.forEach((h, i) => check(h.from, ["noted", i, "from"]));
    [...d.health, ...d.noted].forEach((h) => h.which && check(h.which.from, ["which", "from"]));
    if (d.listed) check(d.listed.from, ["listed", "from"]);
    if (d.playing) check(d.playing.from, ["playing", "from"]);
    // Whose view a tile is goes by what's playing or by health
    // (components/monitor/glances.ts), not yet by both.
    if (d.playing && d.health.length > 0) ctx.addIssue({ code: "custom", message: "one that says what's playing can't have health rules yet", path: ["playing"] });
    [...d.health, ...d.noted].forEach((h) => {
      if (h.names !== undefined && h.reduce !== "count" && (h.reduce === "sum" || h.metric !== undefined || ![h.path ?? []].flat().every((p) => /[A-Za-z0-9_$-]$/.test(p) && p !== "$"))) {
        ctx.addIssue({ code: "custom", message: "a rule that doesn't count names what holds each value it tests: its path ends in a name, and it adds nothing up", path: ["names"] });
      }
    });
    if (d.alertAfter !== undefined && !d.health.some((h) => h.alerts && !h.pressing && !h.outage)) {
      ctx.addIssue({ code: "custom", message: "alertAfter needs a health rule that waits", path: ["alertAfter"] });
    }
    // A path reads JSON and a metric reads Prometheus's format: each from a
    // request that answers in it.
    const formatOf = (from: string) => d.requests[from]?.format;
    const readsRight = (m: { from: string; path?: unknown; metric?: unknown }, path: (string | number)[]) => {
      if ((m.path === undefined) === (m.metric === undefined)) {
        ctx.addIssue({ code: "custom", message: "read a path or a metric, one of the two", path });
      } else if (formatOf(m.from) && (m.metric !== undefined) !== (formatOf(m.from) === "prometheus")) {
        ctx.addIssue({ code: "custom", message: `${m.metric !== undefined ? "a metric" : "a path"} can't read "${m.from}", which answers in ${formatOf(m.from)}`, path });
      }
    };
    [...d.fields.map((f, i) => ["fields", i, f] as const), ...d.health.map((h, i) => ["health", i, h] as const), ...d.noted.map((h, i) => ["noted", i, h] as const)].forEach(([kind, i, m]) => {
      readsRight(m, [kind, i]);
      if (m.per) {
        const from = m.per.from ?? m.from;
        check(from, [kind, i, "per", "from"]);
        readsRight({ ...m.per, from }, [kind, i, "per"]);
      }
    });
    const probeIsMetric = typeof d.probe.expect === "string" && isMetricSource(d.probe.expect);
    if (formatOf(d.probe.from) && probeIsMetric !== (formatOf(d.probe.from) === "prometheus")) {
      ctx.addIssue({ code: "custom", message: `the probe's expect doesn't fit "${d.probe.from}", which answers in ${formatOf(d.probe.from)}`, path: ["probe", "expect"] });
    }
    if (d.probe.version !== undefined && (typeof d.probe.version === "object") !== probeIsMetric) {
      ctx.addIssue({ code: "custom", message: "the probe's version is read the way its expect is", path: ["probe", "version"] });
    }
    if (d.probe.host !== undefined && (typeof d.probe.host === "object") !== probeIsMetric) {
      ctx.addIssue({ code: "custom", message: "the probe's host is read the way its expect is", path: ["probe", "host"] });
    }
    if (d.probe.caution && !probeIsMetric) {
      ctx.addIssue({ code: "custom", message: "the probe's caution is read from metrics", path: ["probe"] });
    }
    if (d.requests[d.probe.from]?.optional) {
      ctx.addIssue({ code: "custom", message: "the probe's request can't be optional", path: ["probe", "from"] });
    }
    const needsKey = ["header", "query", "bearer"].includes(d.auth.type);
    if (needsKey && d.credentials !== "apiKey") {
      ctx.addIssue({ code: "custom", message: `${d.auth.type} auth sends the API key: credentials must be apiKey`, path: ["credentials"] });
    }
    if (Object.values(d.requests).some((r) => [r.path, ...(r.alternates ?? [])].some((p) => p.includes("{slug}"))) && !d.slugAfter) {
      ctx.addIssue({ code: "custom", message: "a path with {slug} needs slugAfter", path: ["slugAfter"] });
    }
    if (Object.values(d.requests).some((r) => r.olderBody !== undefined) && !(d.newerFrom && d.csrfHeader)) {
      ctx.addIssue({ code: "custom", message: "an olderBody needs newerFrom and the csrfHeader it rides on", path: ["newerFrom"] });
    }
    if (d.auth.type === "basic" && d.credentials !== "userPass") {
      ctx.addIssue({ code: "custom", message: "basic auth sends a username and password: credentials must be userPass", path: ["credentials"] });
    }
    if (d.auth.type === "form") {
      const sends = Object.values(d.auth.fields).join(" ");
      if (!(d.credentials === "userPass" ? sends.includes("{password}") : d.credentials === "apiKey" && sends.includes("{apiKey}"))) {
        ctx.addIssue({ code: "custom", message: "form auth sends the credentials it asks for", path: ["auth", "fields"] });
      }
      for (const [name, r] of Object.entries(d.requests)) {
        if (r.method !== "POST" || r.body !== undefined) ctx.addIssue({ code: "custom", message: "with form auth, a request is a POST whose body is the form", path: ["requests", name] });
      }
    }
  });

// The definition as it's written in a catalog file (defaults may be left
// out), and as the engine reads it (defaults filled in).
export type LiteDefinitionInput = z.input<typeof liteDefinitionSchema>;
export type LiteDefinition = z.output<typeof liteDefinitionSchema>;
export type LiteFormat = (typeof LITE_FORMATS)[number];

// A health rule's sentence for the value it read: `n` as text, or null for
// the general form ("Some drives are failing"), as an alert switch's hint
// puts it.
export function sayRule(says: string, n: string | number | null): string {
  const one = n !== null && Number(n) === 1;
  const text = says.replace(/\{([^{}|]*)\|([^{}|]*)\}/g, (_, single: string, plural: string) => (one ? single : plural));
  if (n !== null) return text.replaceAll("{n}", String(n));
  // A figure in brackets goes; any other becomes "some".
  const general = text.replace(/\s*\([^()]*\{n\}[^()]*\)/g, "").replaceAll("{n}", "some");
  return general.charAt(0).toUpperCase() + general.slice(1);
}

// And as its switch says what it watches for.
export const sayAny = (rule: { says: string; any?: string }): string => rule.any ?? lowerFirst(sayRule(rule.says, null));

// The same rule while nothing trips it, on the service's page (#1442).
export const sayWell = (rule: { says: string; well?: string }): string => rule.well ?? sayRule(rule.says, "No");

// What a rule found, with which ones, for an admin alone (#1160): "2 servers
// are down behind it: api@file, web@docker".
export const namedRule = (t: { text: string; names?: string }): string => (t.names ? `${t.text}: ${t.names}` : t.text);

// How many a rule names before it counts the rest.
export const NAMED = 3;

// The first few of what a rule found, and how many more: "api@file,
// web@docker and 3 more". Several of one name (a service's servers) are
// named once, and names with a comma in them, a health check's message, are
// kept apart by more than one. An empty one has no name; undefined when none
// has. `most`: how many it names, where there's less room.
export function listNames(found: readonly string[], most = NAMED): string | undefined {
  const named = [...new Set(found.filter((n) => n !== ""))].slice(0, most);
  if (named.length === 0) return undefined;
  const rest = found.filter((n) => !named.includes(n)).length;
  return `${named.join(named.some((n) => n.includes(", ")) ? "; " : ", ")}${rest > 0 ? ` and ${rest} more` : ""}`;
}

// A label inside a sentence: its first letter lowered, unless its first
// word is an initialism ("API key", "CPU" stay; "Busiest CPU" becomes
// "busiest CPU").
export function lowerFirst(label: string): string {
  const word = label.split(/\s/)[0] ?? "";
  if (word.length > 1 && word === word.toUpperCase() && /[A-Z]/.test(word)) return label;
  return label.charAt(0).toLowerCase() + label.slice(1);
}

// What a field is known by in its readings (#844) and in an app's card's
// figures (#1231), from its label: "Fullest disk" is fullest-disk.
export const fieldKey = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Each catalog file declares its definition through this, which checks it
// against the schema at compile time and keeps its id's literal type.
export function defineLite<const I extends string>(def: LiteDefinitionInput & { id: I }): LiteDefinitionInput & { id: I } {
  return def;
}
