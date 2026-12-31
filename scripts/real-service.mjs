// A catalogue integration checked against the real service (agreed with the
// maintainer on 2026-12-16): the service's own image, started here and set up
// as someone would set it up, then asked what its definition asks through
// the app's own engine (lib/services/catalog/real-service.test.ts). A full
// integration with a recipe (Home Assistant, #651) is asked through its own
// client, by a test of its own (the recipe's `full`). A fake
// written from the same reading of the docs as the definition can't catch a
// misreading; the service itself can.
//
//   node scripts/real-service.mjs <id>            check it against its definition
//   node scripts/real-service.mjs <id> --record   and record what it answered, its version
//                                                 and the date, in lib/services/catalog/checked/<id>.json
//                                                 (a full integration's in lib/services/checked/)
//   node scripts/real-service.mjs <id> --keep     leave it running, and print its address and sign-in
//   node scripts/real-service.mjs --list          the services it can start
//
// With a recording there already, a check also fails when a field that had
// a value then has none now: how a new version of the service shows it moved
// something (.github/workflows/services.yml runs each, weekly).
//
// Needs Docker. A cloud session has it but doesn't run it: start it with
// `nohup dockerd > /tmp/dockerd.log 2>&1 &`. Each service runs on Docker's
// own network, its port published at the same number here: not on the
// host's, where an image (all `latest`, some from Docker Hub) could reach
// what listens on this machine's loopback, a cloud session's proxy among
// them. One that can't be set up from outside (no
// image, or a first run only its own page can do) has no recipe here, and
// its page on the site says it hasn't been checked against a running one.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const CHECKED = path.join(ROOT, "lib/services/catalog/checked");
// A full integration's recording (#651).
const FULL_CHECKED = path.join(ROOT, "lib/services/checked");
const PASS = "ctrlcenter-checked";

const sh = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(url, body, headers = {}) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status} ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    return {}; // not JSON: Audiobookshelf's /init answers "OK"
  }
}

// A torrent nobody has: added, it looks for its peers for good.
const MAGNET = `magnet:?xt=urn:btih:${"c7".repeat(20)}&dn=ctrlcenter`;

// One of an empty file, which is there at once, and one of a byte (#1442):
// moved to /sys, where nothing can be written, it's in error.
const BROKEN = Buffer.concat([
  Buffer.from("d4:infod5:filesld6:lengthi0e4:pathl5:emptyeed6:lengthi1e4:pathl3:oneeee4:name14:Broken torrent12:piece lengthi16384e6:pieces20:"),
  Buffer.alloc(20, 7),
  Buffer.from("ee"),
]).toString("base64");

// The Servarr apps write their API key into config.xml on first start.
const servarr = (image, port) => ({
  image,
  port,
  ready: "/ping",
  setup: (name) => ({ key: sh("docker", ["exec", name, "sh", "-c", "grep -o '<ApiKey>[^<]*' /config/config.xml | cut -d'>' -f2"]) }),
});

// A Servarr's health checks run now, and what they said.
async function checksRun(url, headers) {
  const { id } = await post(`${url}/api/v1/command`, { name: "CheckHealth" }, headers);
  for (let i = 0; i < 60; i++) {
    const { status } = await call(`${url}/api/v1/command/${id}`, { headers });
    if (status === "completed") return call(`${url}/api/v1/health`, { headers });
    await sleep(1_000);
  }
  throw new Error("its health checks never finished");
}

// Each service CtrlCenter's catalogue knows that can be started and set up
// here: its image, the port it answers on, a path that answers once it's
// up, what its container needs (`env`, `files` copied in before it starts,
// `flags` for docker run, `args` for the image, `beside` for the containers it
// can't do without, `started` for what's put right once it's running), and how
// to get the key or sign-in the definition asks for, and its address where
// that isn't the service's own (`url`).
export const RECIPES = {
  prowlarr: {
    ...servarr("ghcr.io/linuxserver/prowlarr:latest", 9696),
    // An indexer whose address answers nothing: off as it's added, or it
    // would be tried and refused, and then turned on with the page's own
    // "edit several".
    setup: async (name, url) => {
      const login = servarr().setup(name);
      const headers = { "X-Api-Key": login.key };
      const schemas = await fetch(`${url}/api/v1/indexer/schema`, { headers }).then((r) => r.json());
      const plain = schemas.find((s) => s.implementation === "Newznab");
      const fields = plain.fields.map((f) => (f.name === "baseUrl" ? { ...f, value: "http://127.0.0.1:9" } : f));
      const { id } = await post(`${url}/api/v1/indexer`, { ...plain, fields, name: "Nothing there", enable: false, appProfileId: 1, priority: 25 }, headers);
      const on = await fetch(`${url}/api/v1/indexer/bulk`, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ ids: [id], enable: true }) });
      if (!on.ok) throw new Error(`Prowlarr's indexer/bulk: HTTP ${on.status} ${(await on.text()).slice(0, 200)}`);
      // Searched, it fails, and Prowlarr sets it aside for a minute.
      await fetch(`${url}/api/v1/search?query=anything&type=search&indexerIds=${id}`, { headers });
      const aside = await checksRun(url, headers).then(() => call(`${url}/api/v1/indexerstatus`, { headers }));
      if (aside.length !== 1) throw new Error("Prowlarr set no indexer aside");
      return login;
    },
  },
  // New, it has no indexer and no download client, which its health checks
  // say once they've run: that's how they're recorded.
  lidarr: {
    ...servarr("ghcr.io/linuxserver/lidarr:latest", 8686),
    setup: async (name, url) => {
      const login = servarr().setup(name);
      await checksRun(url, { "X-Api-Key": login.key });
      return login;
    },
  },
  transmission: {
    image: "ghcr.io/linuxserver/transmission:latest",
    port: 9091,
    ready: "/transmission/web/",
    env: { USER: "ctrlcenter", PASS },
    setup: () => ({ user: "ctrlcenter", pass: PASS }),
  },
  deluge: {
    image: "ghcr.io/linuxserver/deluge:latest",
    port: 8112,
    ready: "/",
    // The web UI's password on a first start. A first start's web UI isn't
    // connected to its daemon yet (its Connection Manager does that), so
    // connect it, as someone would once, and wait until it is: the web UI
    // answers before the daemon listens.
    setup: async (_, url) => {
      const call = async (cookie, method, params) => {
        const res = await fetch(`${url}/json`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ method, params, id: 1 }) });
        const body = await res.json();
        if (body.error) throw new Error(`Deluge's ${method}: ${body.error.message}`);
        return { result: body.result, cookie: (res.headers.get("set-cookie") ?? cookie).split(";")[0] };
      };
      const signIn = await call("", "auth.login", ["deluge"]);
      if (signIn.result !== true) throw new Error("Deluge's web UI refused its first-start password");
      for (let i = 0; i < 60; i++) {
        const [host] = (await call(signIn.cookie, "web.get_hosts", [])).result ?? [];
        if (host) await call(signIn.cookie, "web.connect", [host[0]]).catch(() => {});
        if ((await call(signIn.cookie, "web.connected", [])).result === true) {
          await call(signIn.cookie, "core.add_torrent_magnet", [MAGNET, {}]);
          const { result: broken } = await call(signIn.cookie, "core.add_torrent_file", ["broken.torrent", BROKEN, {}]);
          await sleep(3_000); // checked first
          await call(signIn.cookie, "core.move_storage", [[broken], "/sys"]);
          for (let j = 0; j < 30; j++) {
            const { result } = await call(signIn.cookie, "web.update_ui", [["state"], {}]);
            if (result.torrents[broken]?.state === "Error") return { key: "deluge" };
            await sleep(1_000);
          }
          throw new Error("Deluge's broken torrent never went into error");
        }
        await sleep(1000);
      }
      throw new Error("Deluge's web UI never connected to its daemon");
    },
  },
  glances: {
    image: "nicolargo/glances:latest",
    port: 61208,
    ready: "/api/4/status",
    env: { GLANCES_OPT: "-w --disable-webui" },
    // No password set: it takes any sign-in, as the definition allows.
    setup: () => ({ user: "glances", pass: PASS, open: true }),
  },
  pihole: {
    image: "ghcr.io/pi-hole/pihole:latest",
    port: 8053,
    ready: "/api/info/login",
    env: { FTLCONF_webserver_port: "8053", FTLCONF_webserver_api_password: PASS, FTLCONF_dns_port: "5353" },
    setup: () => ({ key: PASS }),
  },
  scrutiny: {
    image: "ghcr.io/analogj/scrutiny:master-omnibus",
    port: 8080,
    ready: "/api/health",
    setup: () => ({}),
  },
  audiobookshelf: {
    image: "ghcr.io/advplyr/audiobookshelf:latest",
    port: 13378,
    ready: "/healthcheck",
    env: { PORT: "13378" },
    // Its first run makes the root user; signing in gives that user's token.
    // Then a book of a minute's silence, made with the ffmpeg it comes with,
    // being listened to.
    setup: async (name, url) => {
      await post(`${url}/init`, { newRoot: { username: "root", password: PASS } });
      const signedIn = await post(`${url}/login`, { username: "root", password: PASS });
      const key = signedIn.user?.accessToken ?? signedIn.user?.token;
      const headers = { Authorization: `Bearer ${key}` };
      const book = "/audiobooks/H. G. Wells/The Time Machine";
      sh("docker", ["exec", name, "sh", "-c", `mkdir -p "${book}" && ffmpeg -loglevel error -f lavfi -i anullsrc -t 60 "${book}/01.mp3"`]);
      const { id } = await post(`${url}/api/libraries`, { name: "Audiobooks", mediaType: "book", folders: [{ fullPath: "/audiobooks" }] }, headers);
      await fetch(`${url}/api/libraries/${id}/scan`, { method: "POST", headers });
      let item;
      for (let i = 0; i < 60 && !item; i++) {
        if (i > 0) await sleep(1_000);
        item = (await call(`${url}/api/libraries/${id}/items?limit=1`, { headers })).results?.[0];
      }
      if (!item) throw new Error("Audiobookshelf's scan found no book");
      await post(`${url}/api/items/${item.id}/play`, { deviceInfo: { deviceId: "ctrlcenter-recipe", clientName: "CtrlCenter recipe" }, mediaPlayer: "html5", supportedMimeTypes: ["audio/mpeg"] }, headers);
      return { key };
    },
  },
  beszel: {
    image: "ghcr.io/henrygd/beszel/beszel:latest",
    port: 8090,
    ready: "/api/health",
    // Its first user, from the environment, as its docs' compose file does.
    env: { USER_EMAIL: "ctrlcenter@example.com", USER_PASSWORD: PASS },
    // A system with no agent at its address, which it finds down.
    setup: async (_, url) => {
      const { token, record } = await post(`${url}/api/collections/users/auth-with-password`, { identity: "ctrlcenter@example.com", password: PASS });
      const bearer = { Authorization: token };
      const { id } = await post(`${url}/api/collections/systems/records`, { name: "nas", host: "127.0.0.1", port: "9", users: [record.id] }, bearer);
      for (let i = 0; i < 60; i++) {
        const { status } = await fetch(`${url}/api/collections/systems/records/${id}`, { headers: bearer }).then((r) => r.json());
        if (status === "down") break;
        await sleep(1000);
      }
      return { user: "ctrlcenter@example.com", pass: PASS };
    },
  },
};

// A value a service writes to a file in its container on first start, read
// once it's there: the file can come a little after the web page answers.
async function fromFile(name, command) {
  for (let i = 0; i < 30; i++) {
    const out = spawnSync("docker", ["exec", name, "sh", "-c", command], { encoding: "utf8" }).stdout.trim();
    if (out) return out;
    await sleep(1000);
  }
  throw new Error(`nothing came of: ${command}`);
}

const basic = (user, pass) => ({ Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` });

// The nine added in #1131.
const TDARR_KEY = "tapi_ctrlcentercheck";
Object.assign(RECIPES, {
  sabnzbd: {
    image: "ghcr.io/linuxserver/sabnzbd:latest",
    port: 8080,
    ready: "/",
    // An NZB cut short, which it warns of.
    setup: async (name, url) => {
      const key = await fromFile(name, "grep -m1 '^api_key' /config/sabnzbd.ini | cut -d= -f2 | tr -d ' '");
      const form = new FormData();
      form.set("name", new Blob(['<?xml version="1.0"?><nzb xmlns="http://www.newzbin.com/DTD/2003/nzb"><file poster="a" date="1700000000" subject="x"><groups></groups>']), "cut-short.nzb");
      const api = `${url}/api?output=json&apikey=${key}`;
      await fetch(`${api}&mode=addfile`, { method: "POST", body: form });
      for (let i = 0; i < 30; i++) {
        const { warnings } = await (await fetch(`${api}&mode=warnings`)).json();
        if (warnings.length > 0) return { key };
        await sleep(1_000);
      }
      throw new Error("SABnzbd never warned of an NZB cut short");
    },
  },
  nzbget: {
    image: "ghcr.io/linuxserver/nzbget:latest",
    port: 6789,
    ready: "/",
    env: { NZBGET_USER: "ctrlcenter", NZBGET_PASS: PASS },
    // An NZB, which stays in its queue as no news server is set (#1368).
    setup: async (_, url) => {
      const nzb = `<?xml version="1.0" encoding="UTF-8"?><nzb xmlns="http://www.newzbin.com/DTD/2003/nzb"><file poster="ctrlcenter" date="1700000000" subject="&quot;sample.bin&quot; yEnc (1/1)"><groups><group>alt.binaries.test</group></groups><segments><segment bytes="734003200" number="1">sample@ctrlcenter</segment></segments></file></nzb>`;
      const params = ["sample.nzb", Buffer.from(nzb).toString("base64"), "", 0, false, false, "", 0, "SCORE", []];
      const made = await post(`${url}/jsonrpc`, { method: "append", params }, basic("ctrlcenter", PASS));
      if (!(made.result > 0)) throw new Error(`NZBGet's append: ${JSON.stringify(made)}`);
      return { user: "ctrlcenter", pass: PASS };
    },
  },
  bazarr: {
    image: "ghcr.io/linuxserver/bazarr:latest",
    port: 6767,
    ready: "/",
    // A provider it has put to rest, as it writes one down.
    files: {
      to: "/config",
      contents: {
        "config/config.yaml": "general:\n  enabled_providers:\n  - yifysubtitles\n  - gestdown\n",
        "config/throttled_providers.dat": "{'yifysubtitles': ('TooManyRequests', datetime.datetime(2050, 1, 1, 0, 0), '1 hour')}",
      },
    },
    setup: async (name) => ({ key: await fromFile(name, "sed -n '/^auth:/,/^[a-z]/p' /config/config/config.yaml | grep apikey | awk '{print $2}'") }),
  },
  komga: {
    image: "ghcr.io/gotson/komga:latest",
    port: 25600,
    ready: "/",
    // Its first user claims the server; that user then makes an API key.
    setup: async (_, url) => {
      await post(`${url}/api/v1/claim`, {}, { "X-Komga-Email": "ctrlcenter@example.com", "X-Komga-Password": PASS });
      const made = await post(`${url}/api/v2/users/me/api-keys`, { comment: "ctrlcenter" }, basic("ctrlcenter@example.com", PASS));
      // Its answers don't say its version, and its image's label is its
      // base's (Ubuntu's "26.04"): its actuator does.
      await post(
        `${url}/api/v1/libraries`,
        { name: "Comics", root: "/config", importComicInfoBook: true, importComicInfoSeries: true, importComicInfoCollection: true, importComicInfoReadList: true, importComicInfoSeriesAppendVolume: true, importEpubBook: true, importEpubSeries: true, importMylarSeries: true, importLocalArtwork: true, importBarcodeIsbn: true, scanForceModifiedTime: false, repairExtensions: false, convertToCbz: false, emptyTrashAfterScan: false, seriesCover: "FIRST", hashFiles: true, hashPages: false, hashKoreader: false, analyzeDimensions: true, scanInterval: "DISABLED", scanOnStartup: false, scanCbx: true, scanPdf: true, scanEpub: true, scanDirectoryExclusions: [] },
        { "X-API-Key": made.key }
      );
      const info = await fetch(`${url}/actuator/info`, { headers: { "X-API-Key": made.key } }).then((r) => r.json());
      return { key: made.key, version: info?.build?.version };
    },
  },
  tdarr: {
    image: "ghcr.io/haveagitgat/tdarr:latest",
    port: 8265,
    ready: "/api/v2/status",
    // Its sign-in on, its default (#1368), with the API key it's given to
    // start with.
    env: { internalNode: "false", auth: "true", authSecretKey: "ctrlcenter-check", seededApiKey: TDARR_KEY },
    setup: async (_, url) => {
      const none = await fetch(`${url}/api/v2/cruddb`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (none.status !== 401) throw new Error(`Tdarr let a request without a key in (HTTP ${none.status}): its sign-in isn't on`);
      return { key: TDARR_KEY };
    },
  },
  syncthing: {
    image: "ghcr.io/linuxserver/syncthing:latest",
    port: 8384,
    ready: "/rest/noauth/health",
    // A folder, and a device that never connects: the id in its own docs.
    setup: async (name, url) => {
      const key = await fromFile(name, "grep -o '<apikey>[^<]*' /config/config.xml | cut -d'>' -f2");
      await post(`${url}/rest/config/folders`, { id: "photos", label: "Photos", path: "/config/photos" }, { "X-API-Key": key });
      await post(`${url}/rest/config/devices`, { deviceID: "MFZWI3D-BONSGYC-YLTMRWG-C43ENR5-QXGZDMM-FZWI3DP-BONSGYY-LTMRWAD", name: "laptop" }, { "X-API-Key": key });
      return { key };
    },
  },
  netdata: {
    image: "ghcr.io/netdata/netdata:stable",
    port: 19999,
    ready: "/api/v1/info",
    // An alert raised at each level, one of them without the summary that an
    // older one of someone's own hasn't.
    files: {
      to: "/etc/netdata",
      contents: {
        // Without its own, which go by the machine it's run on.
        "netdata.conf": "[health]\n    enabled alarms = ctrlcenter_*\n",
        "health.d/ctrlcenter.conf": [["critical", "crit", "summary: The machine is up"], ["warning", "warn", ""]]
          .map(([name, level, summary]) => ` alarm: ctrlcenter_${name}\n    on: system.uptime\n  calc: $uptime\n units: seconds\n every: 1s\n  ${level}: $this > 0\n${summary && `${summary}\n`}  info: Up for this long\n`)
          .join("\n"),
      },
    },
    setup: async (_, url) => {
      for (let i = 0; i < 60; i++) {
        const { alarms } = await (await fetch(`${url}/api/v1/info`)).json();
        if (alarms?.critical > 0 && alarms.warning > 0) return {};
        await sleep(1_000);
      }
      throw new Error("Netdata never raised its alerts");
    },
  },
  technitium: {
    image: "technitium/dns-server:latest",
    port: 5380,
    ready: "/",
    env: { DNS_SERVER_ADMIN_PASSWORD: PASS },
    // A token that doesn't expire, as its Create Token makes.
    setup: async (_, url) => {
      const res = await fetch(`${url}/api/user/createToken?user=admin&pass=${PASS}&tokenName=ctrlcenter`);
      const made = await res.json();
      if (made.status !== "ok") throw new Error(`Technitium's createToken: ${made.errorMessage ?? made.status}`);
      return { key: made.token };
    },
  },
  changedetection: {
    image: "ghcr.io/dgtlmoon/changedetection.io:latest",
    port: 5000,
    ready: "/",
    setup: async (name) => ({
      key: await fromFile(name, `python3 -c "import json;print(json.load(open('/datastore/changedetection.json'))['settings']['application']['api_access_token'])" 2>/dev/null`),
    }),
  },
});

// --- The /metrics readers (#818) ---

// Traefik with its metrics on its one entrypoint, a service whose server
// answers (Traefik's own ping) and one whose server doesn't, each with a
// health check, so a server down has something to count.
const TRAEFIK_STATIC = `entryPoints:
  web:
    address: ":8081"
ping:
  entryPoint: web
metrics:
  prometheus:
    entryPoint: web
    addServicesLabels: true
providers:
  file:
    filename: /etc/traefik/dynamic.yml
`;
const TRAEFIK_DYNAMIC = `http:
  middlewares:
    to-ping:
      replacePath: { path: /ping }
  routers:
    up:
      rule: "PathPrefix(\`/up\`)"
      service: up
      middlewares: [to-ping]
    down:
      rule: "PathPrefix(\`/down\`)"
      service: down
  services:
    up:
      loadBalancer:
        healthCheck: { path: /ping, interval: 2s, timeout: 1s }
        servers: [{ url: "http://127.0.0.1:8081" }]
    down:
      loadBalancer:
        healthCheck: { path: /, interval: 2s, timeout: 1s }
        servers: [{ url: "http://127.0.0.1:9" }]
`;

// Caddy with its metrics on a site of their own, as the definition's hint
// says, an upstream that answers and one that doesn't.
const CADDYFILE = `{
	metrics
}
:9180 {
	handle /metrics {
		metrics
	}
	handle /up/* {
		reverse_proxy 127.0.0.1:9181
	}
	handle /down/* {
		reverse_proxy 127.0.0.1:9 {
			health_uri /
			health_interval 2s
		}
	}
}
:9181 {
	respond "up" 200
}
`;

// Requests through it, some answered, some failing, then a wait for its
// health checks to find the server that's down.
async function someTraffic(url, paths) {
  for (let i = 0; i < 5; i++) for (const p of paths) await fetch(`${url}${p}`).catch(() => {});
  await sleep(5000);
}

Object.assign(RECIPES, {
  traefik: {
    image: "traefik:latest",
    port: 8081,
    ready: "/ping",
    files: { to: "/etc/traefik", contents: { "traefik.yml": TRAEFIK_STATIC, "dynamic.yml": TRAEFIK_DYNAMIC } },
    setup: async (_, url) => {
      await someTraffic(url, ["/up", "/down", "/nowhere"]);
      return {};
    },
  },
  caddy: {
    image: "caddy:latest",
    port: 9180,
    ready: "/metrics",
    files: { to: "/etc/caddy", contents: { Caddyfile: CADDYFILE } },
    // Caddy brings its upstreams' health into its metrics every few
    // seconds, later than its health checks find them.
    setup: async (_, url) => {
      await someTraffic(url, ["/up/x", "/down/x", "/nowhere"]);
      for (let i = 0; i < 30; i++) {
        const metrics = await fetch(`${url}/metrics`).then((r) => r.text());
        if (/caddy_reverse_proxy_upstreams_healthy\{upstream="127\.0\.0\.1:9"\} 0/.test(metrics)) return {};
        await sleep(1000);
      }
      throw new Error("Caddy's metrics never said its down upstream was down");
    },
  },
  // Its host's root as node-exporter's documented run mounts it, here a
  // small tmpfs of its own rather than this machine's disk, and a host name
  // for Test connection to give.
  nodeexporter: {
    image: "quay.io/prometheus/node-exporter:latest",
    port: 9100,
    ready: "/metrics",
    flags: ["--hostname", "nas", "--tmpfs", "/host:size=64m"],
    args: ["--path.rootfs=/host"],
    setup: () => ({}),
  },
});

// A request that must succeed, for a recipe's setup: its JSON, or its text.
async function call(url, init = {}) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${url}: HTTP ${res.status} ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// Nextcloud signed in as its admin, then given what a household's has: an
// app password for CtrlCenter (what its sign-in hint asks for), a second
// person who has used it, a few files and a shared link. Its file count is
// kept by a background job, run here as its cron would.
async function nextcloudSetup(name, url) {
  const admin = { ...basic("admin", PASS), "OCS-APIRequest": "true" };
  const made = await call(`${url}/ocs/v2.php/core/getapppassword?format=json`, { headers: admin });
  const form = (fields) => ({ method: "POST", headers: { ...admin, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
  await call(`${url}/ocs/v2.php/cloud/users?format=json`, form({ userid: "household", password: PASS }));
  for (const [who, file] of [["admin", "notes.txt"], ["admin", "shopping.txt"], ["household", "recipes.md"]]) {
    await call(`${url}/remote.php/dav/files/${who}/${file}`, { method: "PUT", headers: basic(who, PASS), body: `${file}\n` });
  }
  await call(`${url}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json`, form({ path: "/notes.txt", shareType: "3" }));
  const cron = spawnSync("docker", ["exec", "-u", "www-data", name, "php", "-f", "/var/www/html/cron.php"], { encoding: "utf8" });
  if (cron.status !== 0) throw new Error(`Nextcloud's cron.php: ${cron.stderr.trim()}`);
  return { user: "admin", pass: made.ocs.data.apppassword };
}

// Emby through its first-run wizard, as its first page would, then an API
// key made as its Api Keys page makes one. Its libraries are given a few
// files each, with nothing in them (Emby lists a film by its folder and
// name), and someone is watching one of the films.
async function embySetup(name, url) {
  const api = `${url}/emby`;
  const json = (body, headers = {}) => ({ method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  await call(`${api}/Startup/Configuration`, json({ UICulture: "en-US", MetadataCountryCode: "US", PreferredMetadataLanguage: "en" }));
  await call(`${api}/Startup/User`, json({ Name: "admin", Password: PASS }));
  await call(`${api}/Startup/RemoteAccess`, json({ EnableRemoteAccess: false, EnableAutomaticPortMapping: false }));
  await call(`${api}/Startup/Complete`, { method: "POST" });
  const device = { "X-Emby-Authorization": 'Emby Client="CtrlCenter recipe", Device="recipe", DeviceId="ctrlcenter-recipe", Version="1.0"' };
  const { AccessToken: token, User: user } = await call(`${api}/Users/AuthenticateByName`, json({ Username: "admin", Pw: PASS }, device));
  const signedIn = { "X-Emby-Token": token };
  await call(`${api}/Auth/Keys?App=CtrlCenter`, { method: "POST", headers: signedIn });
  const key = (await call(`${api}/Auth/Keys`, { headers: signedIn })).Items.find((k) => k.AppName === "CtrlCenter").AccessToken;
  const files = [
    "movies/Sintel (2010)/Sintel (2010).mkv",
    "movies/Night of the Living Dead (1968)/Night of the Living Dead (1968).mkv",
    ...[1, 2, 3].map((n) => `tv/Example Show/Season 01/Example Show - S01E0${n}.mkv`),
    ...[1, 2, 3].map((n) => `music/The Example Band/First Album/0${n} - Song ${n}.mp3`),
  ];
  const made = spawnSync("docker", ["exec", name, "sh", "-c", `${files.map((f) => `mkdir -p "/data/${path.dirname(f)}" && head -c 4096 /dev/zero > "/data/${f}"`).join(" && ")} && chown -R abc:abc /data`], { encoding: "utf8" });
  if (made.status !== 0) throw new Error(`Emby's media folders: ${made.stderr.trim()}`);
  for (const [library, type, folder] of [["Movies", "movies", "/data/movies"], ["Shows", "tvshows", "/data/tv"], ["Music", "music", "/data/music"]]) {
    await call(`${api}/Library/VirtualFolders?name=${library}&collectionType=${type}&refreshLibrary=true`, json({ LibraryOptions: { PathInfos: [{ Path: folder }] } }, signedIn));
  }
  let movie;
  for (let i = 0; i < 60 && !movie; i++) {
    if (i > 0) await sleep(1000);
    movie = (await call(`${api}/Items?IncludeItemTypes=Movie&Recursive=true&Limit=1`, { headers: signedIn })).Items?.[0];
  }
  if (!movie) throw new Error("Emby's library scan found no films");
  const playback = await call(`${api}/Items/${movie.Id}/PlaybackInfo?UserId=${user.Id}`, { headers: signedIn });
  await call(`${api}/Sessions/Playing`, json({ ItemId: movie.Id, MediaSourceId: playback.MediaSources[0].Id, PlaySessionId: "ctrlcenter", PlayMethod: "DirectPlay", PositionTicks: 0 }, signedIn));
  // Its scan finishes the shows and the music a little after the films.
  for (let i = 0; i < 30; i++) {
    const counts = await call(`${api}/Items/Counts`, { headers: { "X-Emby-Token": key } });
    if (counts.SeriesCount > 0 && counts.SongCount > 0) break;
    await sleep(1000);
  }
  // An episode on a second device, which doesn't say how it plays: Emby
  // calls that DirectPlay (#1357).
  const second = { "X-Emby-Authorization": 'Emby Client="CtrlCenter recipe", Device="second", DeviceId="ctrlcenter-second", Version="1.0"' };
  const { AccessToken: other } = await call(`${api}/Users/AuthenticateByName`, json({ Username: "admin", Pw: PASS }, second));
  const [episode] = (await call(`${api}/Items?IncludeItemTypes=Episode&Recursive=true&Limit=1&SortBy=SortName`, { headers: signedIn })).Items;
  if (!episode) throw new Error("Emby's library scan found no episodes");
  await call(`${api}/Sessions/Playing`, json({ ItemId: episode.Id, PlaySessionId: "ctrlcenter-second", PositionTicks: 0 }, { "X-Emby-Token": other }));
  return { key };
}

// Prometheus scraping itself and a host that isn't there, with rules that
// raise a critical alert for it, a warning, and one that stays pending.
const PROMETHEUS_CONFIG = `global:
  scrape_interval: 5s
  evaluation_interval: 5s
rule_files:
  - rules.yml
scrape_configs:
  - job_name: prometheus
    static_configs:
      - targets: ["localhost:9090"]
  - job_name: garage-pi
    static_configs:
      - targets: ["127.0.0.1:9999"]
`;
const PROMETHEUS_RULES = `groups:
  - name: home
    rules:
      - alert: HostDown
        expr: up == 0
        labels:
          severity: critical
      - alert: ManySeries
        expr: prometheus_tsdb_head_series > 1
        labels:
          severity: warning
      - alert: NotYet
        expr: vector(1)
        for: 1h
`;

// Wait until its first scrapes and rules have run: a target down, and two
// alerts firing.
async function prometheusSetup(_, url) {
  for (let i = 0; i < 60; i++) {
    const alerts = await call(`${url}/api/v1/alerts`);
    if (alerts.data.alerts.filter((a) => a.state === "firing").length >= 2) return {};
    await sleep(1000);
  }
  throw new Error("Prometheus's alerts never fired");
}

// Grafana signed in as its admin, given a data source, two dashboards and
// three alert rules (one critical and one warning that fire, one that
// doesn't), then a Viewer service account's token, as its hint asks for.
async function grafanaSetup(_, url) {
  const admin = { ...basic("admin", PASS), "Content-Type": "application/json" };
  const send = (path, body, method = "POST") => call(`${url}${path}`, { method, headers: admin, body: JSON.stringify(body) });
  await send("/api/datasources", { name: "TestData", type: "grafana-testdata-datasource", access: "proxy" });
  await send("/api/folders", { uid: "home", title: "Home lab" });
  for (const title of ["Servers", "Network"]) await send("/api/dashboards/db", { dashboard: { title, panels: [] }, folderUid: "home" });
  const rule = (title, severity, expression) => ({
    title,
    condition: "A",
    for: "0s",
    noDataState: "OK",
    execErrState: "Error",
    labels: { severity },
    data: [{ refId: "A", datasourceUid: "__expr__", relativeTimeRange: { from: 600, to: 0 }, model: { type: "math", expression, refId: "A" } }],
  });
  await send(
    "/api/v1/provisioning/folder/home/rule-groups/home",
    { title: "home", interval: 10, rules: [rule("Disk full", "critical", "1 > 0"), rule("Running warm", "warning", "1 > 0"), rule("All quiet", "critical", "0 > 1")] },
    "PUT"
  );
  const account = await send("/api/serviceaccounts", { name: "CtrlCenter", role: "Viewer" });
  const { key } = await send(`/api/serviceaccounts/${account.id}/tokens`, { name: "CtrlCenter" });
  for (let i = 0; i < 90; i++) {
    const firing = await call(`${url}/api/alertmanager/grafana/api/v2/alerts?active=true`, { headers: admin });
    if (firing.length >= 2) return { key, version: (await call(`${url}/api/health`)).version };
    await sleep(1000);
  }
  throw new Error("Grafana's alerts never fired");
}

// Healthchecks' first project, as its superuser's (made from the
// environment), given a read-only API key as its API Access settings make
// one, and checks in every state: two up, one late (in its grace time),
// one down, a new one and a paused one. A check's state is worked out from
// when it last pinged, so the pings are set in the past.
const HEALTHCHECKS_SEED = `
from datetime import timedelta
from django.contrib.auth.models import User
from django.utils.timezone import now
from hc.accounts.models import Project
from hc.api.models import Check
user = User.objects.get(email="ctrlcenter@example.com")
project = Project.objects.filter(owner=user).first() or Project.objects.create(owner=user, name="Home lab")
key = project.set_api_key_readonly()
project.save()
day, hour, t = timedelta(days=1), timedelta(hours=1), now()
for name, status, ago in [("Nightly backup", "up", 5 * timedelta(minutes=1)), ("Photo sync", "up", hour), ("Certificate renewal", "up", day + hour / 2),
                          ("Offsite copy", "up", 3 * day), ("New job", "new", None), ("Old cron", "paused", None)]:
    Check.objects.create(project=project, name=name, status=status, timeout=day, grace=hour, last_ping=t - ago if ago else None)
print("KEY=" + key)
`;

async function healthchecksSetup(name) {
  for (let i = 0; i < 30; i++) {
    const out = spawnSync("docker", ["exec", "-w", "/app/healthchecks", name, "python3", "manage.py", "shell", "-c", HEALTHCHECKS_SEED], { encoding: "utf8" });
    const key = /KEY=(\S+)/.exec(out.stdout)?.[1];
    if (key) return { key };
    // Its superuser is made as it starts, a little after its page answers.
    await sleep(1000);
  }
  throw new Error("Healthchecks' project couldn't be set up");
}

// Gatus checking itself twice and a NAS that isn't there, behind its basic
// sign-in (the recipe's password, bcrypt-hashed and base64'd as its
// configuration takes it), on a port of its own.
const GATUS_CONFIG = `web:
  port: 8800
security:
  basic:
    username: ctrlcenter
    password-bcrypt-base64: "JDJiJDEwJDJiMGFvL2Z1WWVJZzhSU2ZIemEySE85RlIucnNLaFBxU3l0SXhRcnFLY3IybU1vUDRGRFR1"
endpoints:
  - name: Gatus itself
    group: Lab
    url: "http://127.0.0.1:8800/health"
    interval: 5s
    conditions:
      - "[STATUS] == 200"
  - name: NAS
    group: Lab
    url: "http://127.0.0.1:9/"
    interval: 5s
    conditions:
      - "[CONNECTED] == true"
  - name: Router
    url: "http://127.0.0.1:8800/health"
    interval: 5s
    conditions:
      - "[STATUS] == 200"
`;

// Wait until each endpoint has been checked once.
async function gatusSetup(_, url) {
  const signIn = { user: "ctrlcenter", pass: PASS };
  for (let i = 0; i < 60; i++) {
    const statuses = await call(`${url}/api/v1/endpoints/statuses`, { headers: basic(signIn.user, signIn.pass) });
    if (statuses.length === 3 && statuses.every((e) => e.results.length > 0)) return signIn;
    await sleep(1000);
  }
  throw new Error("Gatus never checked its endpoints");
}

// A one-page PDF, the smallest book Kavita reads.
const PDF = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj
trailer << /Root 1 0 R >>
%%EOF
`;

// Kavita's first user, its admin, signed in to make an Auth Key as its
// settings do, and a library of two series of PDFs, scanned.
async function kavitaSetup(name, url) {
  const json = (body, headers = {}) => ({ method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  await call(`${url}/api/Account/register`, json({ username: "admin", password: PASS, email: "ctrlcenter@example.com" }));
  const { token } = await call(`${url}/api/Account/login`, json({ username: "admin", password: PASS }));
  const signedIn = { Authorization: `Bearer ${token}` };
  const { key } = await call(`${url}/api/account/create-auth-key`, json({ name: "CtrlCenter", keyLength: 32 }, signedIn));
  const books = ["The Example Saga/The Example Saga Vol. 1.pdf", "The Example Saga/The Example Saga Vol. 2.pdf", "Another Story/Another Story Vol. 1.pdf"];
  const script = `${books.map((b) => `mkdir -p "/books/${path.dirname(b)}" && printf '%s' "$0" > "/books/${b}"`).join(" && ")} && chown -R abc:abc /books`;
  const made = spawnSync("docker", ["exec", name, "sh", "-c", script, PDF], { encoding: "utf8" });
  if (made.status !== 0) throw new Error(`Kavita's books: ${made.stderr.trim()}`);
  // A comics library (type 1), its metadata left alone (its form requires a
  // provider all the same: 4 is Comic Book Roundup).
  await call(
    `${url}/api/Library/create`,
    json(
      {
        id: 0,
        name: "Books",
        type: 1,
        folders: ["/books"],
        folderWatching: false,
        includeInDashboard: true,
        includeInSearch: true,
        manageCollections: false,
        manageReadingLists: false,
        allowScrobbling: false,
        allowMetadataMatching: false,
        enableMetadata: false,
        metadataProvider: 4,
        fileGroupTypes: [1, 2, 3, 4],
        excludePatterns: [],
      },
      signedIn
    )
  );
  for (let i = 0; i < 90; i++) {
    const stats = await call(`${url}/api/Stats/server/stats`, { headers: { "x-api-key": key } });
    if (stats.seriesCount >= 2) return { key };
    await sleep(1000);
  }
  throw new Error("Kavita's scan found no series");
}

// The least of IRC servers, run by BusyBox's nc in autobrr's own container:
// it welcomes the bot, lets it join, and answers its pings.
const IRCD = String.raw`#!/bin/sh
set -f
nick=bot
while IFS= read -r line; do
  set -- $(printf '%s' "$line" | tr -d '\r')
  case "$1" in
    CAP) [ "$2" = LS ] && printf ':fake CAP * LS :\r\n' ;;
    NICK) nick=$2 ;;
    USER) printf ':fake 001 %s :Welcome\r\n:fake 376 %s :End of MOTD\r\n' "$nick" "$nick" ;;
    PING) printf ':fake PONG fake %s\r\n' "$2" ;;
    JOIN) printf ':%s!bot@fake JOIN %s\r\n:fake 366 %s %s :End of NAMES\r\n' "$nick" "$2" "$nick" "$2" ;;
  esac
done
`;

// autobrr's first user, signed in to make an API key as its settings do,
// read-only to what the card reads. Then what it watches: Nyaa's announce
// channel on an IRC network that's up (the server above, which Nyaa's
// hosts name inside the container, so nothing reaches the real ones), and
// a network that's down; two filters on and one off. Then two announces,
// put through as its IRC page's "reprocess" does: one its test action
// approves, and one whose webhook can't be reached.
async function autobrrSetup(name, url) {
  const send = (method, body, cookie) => ({
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  await call(`${url}/api/auth/onboard`, send("POST", { username: "admin", password: PASS }));
  const login = await fetch(`${url}/api/auth/login`, send("POST", { username: "admin", password: PASS }));
  if (!login.ok) throw new Error(`autobrr's sign-in: HTTP ${login.status}`);
  const cookie = login.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const as = (method, body) => send(method, body, cookie);
  const { key } = await call(`${url}/api/keys`, as("POST", { name: "CtrlCenter", scopes: ["config:read", "releases:read", "filters:read", "irc:read"] }));
  const hosts = spawnSync("docker", ["exec", name, "sh", "-c", `printf '127.0.0.1 irc.rizon.net\\n127.0.0.1 nyaa.si\\n' >> /etc/hosts && printf '%s' "$0" > /ircd.sh && chmod +x /ircd.sh`, IRCD], { encoding: "utf8" });
  if (hosts.status !== 0) throw new Error(`autobrr's IRC server: ${hosts.stderr.trim()}`);
  spawnSync("docker", ["exec", "-d", name, "nc", "-lk", "-p", "6667", "-e", "/ircd.sh"]);

  const nyaa = (await call(`${url}/api/indexer/schema`, as("GET"))).find((d) => d.identifier === "nyaa");
  await call(`${url}/api/indexer`, as("POST", { ...nyaa, name: "Nyaa", enabled: true, settings: {} }));
  const network = (title, server, port) => ({
    name: title,
    enabled: true,
    server,
    port,
    tls: false,
    pass: "",
    nick: "ctrlcenter_bot",
    auth: { mechanism: "NONE", account: "", password: "" },
    invite_command: "",
    use_bouncer: false,
    bouncer_addr: "",
    bot_mode: false,
    channels: [{ name: "#nyaannounce", password: "", enabled: true }],
  });
  await call(`${url}/api/irc`, as("POST", network("Rizon", "irc.rizon.net", 6667)));
  await call(`${url}/api/irc`, as("POST", network("Offline network", "127.0.0.1", 6668)));

  // A filter is made off, as its Add form does, then saved with the rest.
  const blank = { enabled: false, resolutions: [], codecs: [], sources: [], containers: [], origins: [] };
  const filter = async (title, match, action) => {
    const { id } = await call(`${url}/api/filters`, as("POST", { ...blank, name: title }));
    if (!match) return;
    await call(
      `${url}/api/filters/${id}`,
      as("PUT", {
        ...blank,
        id,
        name: title,
        enabled: true,
        announce_types: ["NEW"],
        match_releases: match,
        indexers: [{ id: 1, name: "Nyaa", identifier: "nyaa" }],
        actions: [{ enabled: true, ...action }],
      })
    );
  };
  await filter("Anime in 1080p", "*1080p*", { name: "Test", type: "TEST" });
  await filter("Anime in 720p", "*720p*", { name: "Webhook", type: "WEBHOOK", webhook_host: "http://127.0.0.1:1/", webhook_method: "POST", webhook_type: "JSON", webhook_data: "{}" });
  await filter("Old shows");

  const withKey = { headers: { "X-API-Token": key } };
  for (let i = 0; ; i++) {
    const networks = await call(`${url}/api/irc`, withKey);
    if (networks.some((n) => n.name === "Rizon" && n.healthy)) break;
    if (i === 60) throw new Error("autobrr didn't join the IRC server's channel");
    await sleep(1000);
  }
  const rizon = (await call(`${url}/api/irc`, withKey)).find((n) => n.name === "Rizon");
  for (const msg of [
    "[Anime - English-translated] - [GROUP] Woah [1080p BD AV1] - (3.60GiB) - https://nyaa.si/view/000001/torrent",
    "[Anime - English-translated] - [GROUP] Something Else [720p] - (1.20GiB) - https://nyaa.si/view/000002/torrent",
  ])
    await call(`${url}/api/irc/network/${rizon.id}/channel/${encodeURIComponent("#nyaannounce")}/announce/process`, as("POST", { msg }));
  for (let i = 0; i < 60; i++) {
    const { daily } = await call(`${url}/api/release/stats/activity?days=7`, withKey);
    const total = (k) => daily.reduce((n, d) => n + d[k], 0);
    if (total("push_approved_count") >= 1 && total("push_error_count") >= 1) return { key };
    await sleep(1000);
  }
  throw new Error("autobrr's announces weren't pushed");
}

// Mealie's admin, made as it first starts with its documented default
// sign-in, adds a second person to its household, who makes the API token
// as their profile's API Tokens page does: the hint says anyone in the
// household can. The admin then adds three recipes, sorted into
// categories and tags.
async function mealieSetup(_, url) {
  const signIn = async (username, password) => (await call(`${url}/api/auth/token`, { method: "POST", body: new URLSearchParams({ username, password }) })).access_token;
  const send = (method, body, token) => ({ method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const admin = await signIn("changeme@example.com", "MyPassword");
  await call(`${url}/api/admin/users`, send("POST", { username: "sam", fullName: "Sam", email: "sam@example.com", password: PASS, group: "Home", household: "Family" }, admin));
  const { token: key } = await call(`${url}/api/users/api-tokens`, send("POST", { name: "CtrlCenter" }, await signIn("sam", PASS)));
  const organizer = async (kind, name) => {
    const { id, slug } = await call(`${url}/api/organizers/${kind}`, send("POST", { name }, admin));
    return { id, name, slug };
  };
  const [dinner, breakfast, baking] = [await organizer("categories", "Dinner"), await organizer("categories", "Breakfast"), await organizer("categories", "Baking")];
  const [quick, vegetarian] = [await organizer("tags", "Quick"), await organizer("tags", "Vegetarian")];
  for (const [name, category, tags] of [
    ["Tomato soup", dinner, [quick, vegetarian]],
    ["Pancakes", breakfast, [quick]],
    ["Lemon cake", baking, []],
  ]) {
    const slug = await call(`${url}/api/recipes`, send("POST", { name }, admin));
    await call(`${url}/api/recipes/${slug}`, send("PATCH", { recipeCategory: [category], tags }, admin));
  }
  // Its version ("v3.33.0") is on a page open to anyone; the statistics
  // don't say it.
  return { key, version: (await call(`${url}/api/app/about`)).version.replace(/^v(?=\d)/, "") };
}

// Gotify's admin makes a client, whose token CtrlCenter is given, and an
// application, which sends a message.
async function gotifySetup(_, url) {
  const admin = basic("admin", PASS);
  const { token: key } = await post(`${url}/client`, { name: "CtrlCenter" }, admin);
  const { token } = await post(`${url}/application`, { name: "Backup" }, admin);
  await post(`${url}/message`, { title: "Backup", message: "The nightly backup finished", priority: 5 }, { "X-Gotify-Key": token });
  // The one that sends can't read: its token is refused, as the hint says.
  const refused = await fetch(`${url}/message?limit=1`, { headers: { "X-Gotify-Key": token } });
  if (refused.ok) throw new Error("Gotify let an application's token read messages");
  return { key };
}

// The next services on the engine, from what home labs run most (#1116).
Object.assign(RECIPES, {
  nextcloud: {
    // Its official image (Docker Hub's), which installs itself from these,
    // with SQLite, before its web server starts; linuxserver's waits for
    // its web installer.
    image: "nextcloud:latest",
    port: 80,
    ready: "/status.php",
    env: { SQLITE_DATABASE: "nextcloud", NEXTCLOUD_ADMIN_USER: "admin", NEXTCLOUD_ADMIN_PASSWORD: PASS, NEXTCLOUD_TRUSTED_DOMAINS: "127.0.0.1" },
    setup: nextcloudSetup,
  },
  // A host name, which Emby takes for its own, for Test connection to give.
  emby: {
    image: "ghcr.io/linuxserver/emby:latest",
    port: 8096,
    ready: "/emby/System/Info/Public",
    flags: ["--hostname", "nas"],
    setup: embySetup,
  },
  prometheus: {
    // Prometheus publishes its image on Quay and Docker Hub only.
    image: "quay.io/prometheus/prometheus:latest",
    port: 9090,
    ready: "/-/ready",
    files: { to: "/etc/prometheus", contents: { "prometheus.yml": PROMETHEUS_CONFIG, "rules.yml": PROMETHEUS_RULES } },
    setup: prometheusSetup,
  },
  grafana: {
    // Grafana publishes its image on Docker Hub only. Its port moved from
    // 3000, which this machine's own services may hold.
    image: "grafana/grafana:latest",
    port: 3300,
    ready: "/api/health",
    env: { GF_SERVER_HTTP_PORT: "3300", GF_SECURITY_ADMIN_PASSWORD: PASS },
    setup: grafanaSetup,
  },
  healthchecks: {
    image: "ghcr.io/linuxserver/healthchecks:latest",
    port: 8000,
    ready: "/",
    // Its image listens on IPv6, which a cloud session doesn't have.
    env: { GUNICORN_CMD_ARGS: "--bind 0.0.0.0:8000", SITE_ROOT: "http://127.0.0.1:8000", SUPERUSER_EMAIL: "ctrlcenter@example.com", SUPERUSER_PASSWORD: PASS },
    setup: healthchecksSetup,
  },
  gatus: {
    // Its releases: `latest` is built from its main branch.
    image: "ghcr.io/twin/gatus:stable",
    port: 8800,
    ready: "/health",
    files: { to: "/config", contents: { "config.yaml": GATUS_CONFIG } },
    setup: gatusSetup,
  },
  kavita: {
    image: "ghcr.io/linuxserver/kavita:latest",
    port: 5000,
    ready: "/api/health",
    setup: kavitaSetup,
  },
  autobrr: {
    image: "ghcr.io/autobrr/autobrr:latest",
    port: 7474,
    ready: "/api/healthz/liveness",
    env: { AUTOBRR__HOST: "0.0.0.0" },
    setup: autobrrSetup,
  },
  mealie: {
    // Its official image, with SQLite. Its port moved from 9000, which
    // this machine's own services may hold, to the one its documented
    // compose file publishes.
    image: "ghcr.io/mealie-recipes/mealie:latest",
    port: 9925,
    ready: "/api/app/about",
    env: { API_PORT: "9925" },
    setup: mealieSetup,
  },
  gotify: {
    // Its port moved from 80, which this machine's own may hold.
    image: "ghcr.io/gotify/server:latest",
    port: 8070,
    ready: "/version",
    env: { GOTIFY_SERVER_PORT: "8070", GOTIFY_DEFAULTUSER_NAME: "admin", GOTIFY_DEFAULTUSER_PASS: PASS },
    setup: gotifySetup,
  },
});

// --- What's Up Docker (#1415) ---

// What it watches: a Docker and a registry of this recipe's own, answering
// what it asks of each, on its container's own loopback. Never this machine's
// Docker, whose containers would be in what's recorded. Two have a newer tag,
// one is up to date, and the registry has no such image as the fourth.
const WUD_DOCKER = `const http = require("node:http");
const { createHash } = require("node:crypto");
const RUNNING = { jellyfin: "10.10.0", paperless: "2.14.1", mealie: "3.0.0", immich: "2.1.0" };
const TAGS = { jellyfin: ["10.10.0", "10.11.2"], paperless: ["2.14.1", "2.15.0"], mealie: ["3.0.0"] };
const REGISTRY = "127.0.0.1:5001/";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const answer = (res, body, status = 200, headers = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};
const list = Object.entries(RUNNING).map(([name, tag]) => ({
  Id: sha(name), Names: ["/" + name], Image: REGISTRY + name + ":" + tag, ImageID: "sha256:" + sha(name + tag),
  State: "running", Status: "Up 2 hours", Labels: {}, Created: 1764547200,
}));
http.createServer((req, res) => {
  const at = decodeURIComponent(req.url.split("?")[0]).replace(/^\\/v[\\d.]+/, "");
  if (at === "/events") return res.writeHead(200, { "Content-Type": "application/json" }).flushHeaders();
  if (at === "/containers/json") return answer(res, list);
  const c = list.find((x) => at === "/containers/" + x.Id + "/json");
  if (c) return answer(res, { Id: c.Id, Name: c.Names[0], Image: c.ImageID, Created: "2026-12-01T00:00:00Z", State: { Status: "running", Running: true }, Config: { Image: c.Image, Labels: {}, Env: [] }, HostConfig: {}, NetworkSettings: { Networks: {} } });
  const image = list.find((x) => at === "/images/" + x.ImageID + "/json" || at === "/images/" + x.Image + "/json");
  if (image) return answer(res, { Id: image.ImageID, RepoTags: [image.Image], RepoDigests: [image.Image.split(":").slice(0, 2).join(":") + "@" + image.ImageID], Created: "2026-12-01T00:00:00Z", Architecture: "amd64", Os: "linux", Config: { Labels: {} } });
  answer(res, { message: "not here" }, 404);
}).listen(2375, "127.0.0.1");
const CONFIG = JSON.stringify({ architecture: "amd64", os: "linux", created: "2026-12-20T00:00:00Z", config: { Labels: {} }, rootfs: { type: "layers", diff_ids: [] } });
http.createServer((req, res) => {
  const [, , name, kind, ref] = decodeURIComponent(req.url.split("?")[0]).split("/");
  if (!name) return answer(res, {});
  if (!TAGS[name]) return answer(res, { errors: [{ code: "NAME_UNKNOWN" }] }, 404);
  if (kind === "tags") return answer(res, { name, tags: TAGS[name] });
  if (kind === "blobs") return answer(res, CONFIG);
  const type = "application/vnd.oci.image.manifest.v1+json";
  const manifest = JSON.stringify({ schemaVersion: 2, mediaType: type, config: { mediaType: "application/vnd.oci.image.config.v1+json", size: CONFIG.length, digest: "sha256:" + sha(CONFIG) }, layers: [], annotations: { tag: ref } });
  answer(res, manifest, 200, { "Content-Type": type, "Docker-Content-Digest": "sha256:" + sha(manifest) });
}).listen(5001, "127.0.0.1");
`;

// An account that only reads, as its Users page makes one, once it has
// checked what it watches.
async function wudSetup(_, url) {
  const admin = basic("admin", PASS);
  await post(`${url}/api/users`, { username: "ctrlcenter", password: PASS, role: "ro" }, admin);
  for (let i = 0; i < 60; i++) {
    const containers = await call(`${url}/api/containers`, { headers: admin });
    if (containers.filter((c) => c.updateAvailable).length === 2 && containers.some((c) => c.error)) return { user: "ctrlcenter", pass: PASS };
    await sleep(1_000);
  }
  throw new Error("What's Up Docker never found the two updates");
}

Object.assign(RECIPES, {
  wud: {
    image: "ghcr.io/getwud/wud:latest",
    port: 8071,
    ready: "/api/app",
    env: {
      WUD_SERVER_PORT: "8071",
      WUD_AUTH_ADMIN_USER: "admin",
      WUD_AUTH_ADMIN_PASSWORD: PASS,
      WUD_WATCHER_LOCAL_HOST: "127.0.0.1",
      WUD_WATCHER_LOCAL_PORT: "2375",
      WUD_REGISTRY_CUSTOM_LOCAL_URL: "http://127.0.0.1:5001",
    },
    files: { to: "/ctrlcenter", contents: { "docker.js": WUD_DOCKER } },
    flags: ["--entrypoint", "sh"],
    args: ["-c", "node /ctrlcenter/docker.js & exec /usr/bin/entrypoint.sh node dist/index"],
    setup: wudSetup,
  },
});

// --- Paperless-ngx, FreshRSS, Navidrome and PeaNUT (#1419) ---

// An inbox, and two scans put in its folder: one it reads, and one that isn't
// the PDF it says it is. Then a user who may see documents and tasks and no
// more, whose token is the one its profile page shows.
async function paperlessSetup(name, url) {
  const admin = basic("admin", PASS);
  await post(`${url}/api/tags/`, { name: "Inbox", is_inbox_tag: true, owner: null }, admin);
  sh("docker", ["exec", "-w", "/usr/src/paperless/consume", name, "sh", "-c", "printf 'Water bill' > water.txt && printf '%%PDF-1.4 cut short' > scan-0003.pdf"]);
  const seen = { user_permissions: ["view_document", "view_tag", "view_paperlesstask", "view_uisettings"] };
  await post(`${url}/api/users/`, { username: "ctrlcenter", password: PASS, is_active: true, ...seen }, admin);
  const { token } = await post(`${url}/api/token/`, { username: "ctrlcenter", password: PASS });
  for (let i = 0; i < 90; i++) {
    const { documents_total } = await call(`${url}/api/statistics/`, { headers: admin });
    const { count } = await call(`${url}/api/tasks/?acknowledged=false&status=failure`, { headers: admin });
    if (documents_total === 1 && count === 1) return { key: token };
    await sleep(1_000);
  }
  throw new Error("Paperless-ngx never took the two scans in");
}

// Two feeds of its own making, served by its own web server and fetched as its
// timer would, with articles from years ago: when the newest came in can't be
// taken for when it was written.
const FEED = `<?xml version="1.0"?><rss version="2.0"><channel><title>Example</title><link>http://127.0.0.1:8073/</link><description>Example</description>${[1, 2]
  .map((n) => `<item><title>Article ${n}</title><link>http://127.0.0.1:8073/${n}</link><guid>${n}</guid><pubDate>Tue, 0${n} Jan 2019 08:00:00 GMT</pubDate></item>`)
  .join("")}</channel></rss>`;
const OPML = `<?xml version="1.0"?><opml version="2.0"><head><title>x</title></head><body>${[1, 2].map((n) => `<outline type="rss" text="Example ${n}" xmlUrl="http://127.0.0.1:8073/ctrlcenter-${n}.xml"/>`).join("")}</body></opml>`;
async function freshrssSetup(name) {
  const inside = (script) => sh("docker", ["exec", name, "sh", "-c", script]);
  inside(`cat > /tmp/feeds.opml <<'EOF'\n${OPML}\nEOF\nfor n in 1 2; do cat > /var/www/FreshRSS/p/ctrlcenter-$n.xml <<'EOF'\n${FEED}\nEOF\ndone`);
  inside("./cli/import-for-user.php --user admin --filename /tmp/feeds.opml && ./cli/actualize-user.php --user admin");
  return { user: "admin", pass: PASS };
}

// Three songs of silence, a user who isn't an admin, and the admin playing one
// of them.
async function navidromeSetup(name, url) {
  const song = (n) => `ffmpeg -loglevel error -f lavfi -i anullsrc -t 30 -metadata title="Song ${n}" -metadata artist="The Example Band" -metadata album="First Album" "/music/First Album/0${n}.mp3"`;
  sh("docker", ["exec", "-u", "0", name, "sh", "-c", ['mkdir -p "/music/First Album"', ...[1, 2, 3].map(song)].join(" && ")]);
  const { token } = await post(`${url}/auth/login`, { username: "admin", password: PASS });
  await post(`${url}/api/user`, { userName: "ctrlcenter", name: "CtrlCenter", password: `${PASS} & more`, isAdmin: false }, { "X-ND-Authorization": `Bearer ${token}` });
  const rest = async (method, more = {}) => {
    const form = new URLSearchParams({ u: "admin", p: PASS, v: "1.16.1", c: "a player", f: "json", ...more });
    const { "subsonic-response": said } = await call(`${url}/rest/${method}`, { method: "POST", body: form });
    if (said.status !== "ok") throw new Error(`Navidrome's ${method}: ${said.error?.message}`);
    return said;
  };
  await rest("startScan", { fullScan: "true" });
  for (let i = 0; i < 60; i++) {
    const { scanStatus } = await rest("getScanStatus");
    if (!scanStatus.scanning && scanStatus.count === 3) {
      const { searchResult3 } = await rest("search3", { query: "Song 1" });
      await rest("scrobble", { id: searchResult3.song[0].id, submission: "false" });
      return { user: "ctrlcenter", pass: `${PASS} & more` };
    }
    await sleep(500);
  }
  throw new Error("Navidrome never found its songs");
}

// Four sample UPSes on NUT's own simulator, as nobody has one to plug in here:
// one on mains, one on a battery that's nearly empty, one whose battery wants
// replacing, and one whose driver never started.
const upses = Object.entries({
  office: "ups.status: OL CHRG\\nbattery.charge: 97\\nbattery.runtime: 2460\\nups.load: 18",
  rack: "ups.status: OB DISCHRG LB\\nbattery.charge: 14\\nbattery.runtime: 240\\nups.load: 61",
  cellar: "ups.status: OL RB\\nbattery.charge: 100\\nups.load: 7",
});
const NUT = [
  "cd /etc/nut && mkdir -p /run/nut",
  ...upses.map(([name, says]) => `printf 'device.model: Example ${name}\\n${says}\\n' > ${name}.dev`),
  `printf '${[...upses.map(([name]) => name), "garage"].map((name) => `[${name}]\\ndriver=dummy-ups\\nport=${name}.dev\\n`).join("")}' > ups.conf`,
  "echo 'LISTEN 0.0.0.0' > upsd.conf",
  ...upses.map(([name]) => `/usr/lib/nut/dummy-ups -a ${name} -u root`),
  "exec /usr/sbin/upsd -F -u root",
].join("\n");
async function peanutSetup(_, url) {
  const headers = basic("admin", PASS);
  for (let i = 0; i < 30; i++) {
    const all = await call(`${url}/api/v1/devices`, { headers }).catch(() => []);
    if (all.length === upses.length + 1) return { user: "admin", pass: PASS };
    await sleep(1_000);
  }
  throw new Error("PeaNUT never listed the four UPSes");
}

Object.assign(RECIPES, {
  peanut: {
    image: "docker.io/brandawg93/peanut:latest",
    port: 8074,
    ready: "/api/ping",
    env: { WEB_PORT: "8074", WEB_USERNAME: "admin", WEB_PASSWORD: PASS, NUT_HOST: "nut", NUT_PORT: "3493" },
    beside: { nut: { image: "docker.io/instantlinux/nut-upsd:latest", flags: ["--entrypoint", "sh"], args: ["-c", NUT] } },
    setup: peanutSetup,
  },
  navidrome: {
    image: "ghcr.io/navidrome/navidrome:latest",
    port: 4533,
    ready: "/ping",
    env: { ND_DEVAUTOCREATEADMINPASSWORD: PASS },
    setup: navidromeSetup,
  },
  paperless: {
    image: "ghcr.io/paperless-ngx/paperless-ngx:latest",
    port: 8072,
    ready: "/api/",
    env: {
      PAPERLESS_PORT: "8072",
      PAPERLESS_REDIS: "redis://broker:6379",
      PAPERLESS_SECRET_KEY: "ctrlcenter-checked-ctrlcenter-checked",
      PAPERLESS_ADMIN_USER: "admin",
      PAPERLESS_ADMIN_PASSWORD: PASS,
    },
    beside: { broker: { image: "docker.io/valkey/valkey:8" } },
    setup: paperlessSetup,
  },
  freshrss: {
    image: "ghcr.io/freshrss/freshrss:latest",
    port: 8073,
    ready: "/api/greader.php",
    env: {
      LISTEN: "0.0.0.0:8073",
      // It fetches from nothing on its own network unless told to.
      INTERNAL_HOST_ALLOWLIST: "127.0.0.1:8073",
      FRESHRSS_INSTALL: "--api-enabled --base-url http://127.0.0.1:8073 --db-type sqlite --default-user admin --auth-type form",
      FRESHRSS_USER: `--user admin --password ${PASS}-web --api-password ${PASS} --language en`,
    },
    setup: freshrssSetup,
  },
});

// --- Home Assistant (#651), a full integration ---

// Its configuration, before its first start: the demo integration's
// entities (update entities among them), a battery that's low, a sensor
// that's unavailable, and an automation whose trigger doesn't exist, which
// Home Assistant raises a repair for and leaves unavailable.
const HA_CONFIG = `default_config:
demo:
template:
  - sensor:
      - name: "Hallway sensor battery"
        unique_id: ctrlcenter_hallway_battery
        device_class: battery
        unit_of_measurement: "%"
        state: "12"
      - name: "Garage door sensor"
        unique_id: ctrlcenter_garage_door
        state: "{{ 1 }}"
        availability: "{{ false }}"
      - name: "Cellar temperature"
        unique_id: ctrlcenter_cellar
        device_class: temperature
        unit_of_measurement: "°C"
        state: "{{ 17.456789 }}"
      - name: "Next bin day"
        unique_id: ctrlcenter_bins
        device_class: timestamp
        state: "2030-01-02T06:30:00+00:00"
      - name: "Well level"
        unique_id: ctrlcenter_well
        unit_of_measurement: "m"
        state: "{{ none }}"
  - binary_sensor:
      - name: "Back door"
        unique_id: ctrlcenter_back_door
        device_class: door
        state: "{{ true }}"
automation:
  - id: ctrlcenter_porch
    alias: "Porch light at sunset"
    triggers:
      - trigger: sun
        event: sunset
    actions:
      - action: light.turn_on
        target:
          entity_id: light.bed_light
  - id: ctrlcenter_broken
    alias: "Broken automation"
    triggers:
      - trigger: not_a_trigger
    actions: []
`;

// A session on its WebSocket API, for what has no REST form: making a
// long-lived token.
async function haSocket(url, token, command) {
  const ws = new WebSocket(`${url.replace(/^http/, "ws")}/api/websocket`);
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Home Assistant's WebSocket API didn't answer")), 30_000);
      ws.addEventListener("message", (ev) => {
        const m = JSON.parse(ev.data);
        if (m.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: token }));
        else if (m.type === "auth_ok") ws.send(JSON.stringify({ ...command, id: 1 }));
        else if (m.type === "auth_invalid") reject(new Error(`Home Assistant refused the token: ${m.message}`));
        else if (m.id === 1) {
          clearTimeout(timer);
          if (m.success) resolve(m.result);
          else reject(new Error(`Home Assistant's ${command.type}: ${m.error?.message}`));
        }
      });
      ws.addEventListener("error", () => reject(new Error("Home Assistant's WebSocket API failed")));
    });
  } finally {
    ws.close();
  }
}

// Onboard it as its first page would (the owner, then the rest of the
// steps), wait until it has started, raise a notification as an
// automation would, and make the long-lived token CtrlCenter is given.
async function haSetup(_, url) {
  const client = `${url}/`;
  const { auth_code: code } = await post(`${url}/api/onboarding/users`, { client_id: client, name: "Owner", username: "owner", password: PASS, language: "en" });
  const res = await fetch(`${url}/auth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: client }) });
  if (!res.ok) throw new Error(`Home Assistant's /auth/token: HTTP ${res.status}`);
  const { access_token: token } = await res.json();
  const bearer = { Authorization: `Bearer ${token}` };
  await post(`${url}/api/onboarding/core_config`, {}, bearer);
  await post(`${url}/api/onboarding/analytics`, {}, bearer);
  await post(`${url}/api/onboarding/integration`, { client_id: client, redirect_uri: `${url}/?auth_callback=1` }, bearer);
  let config = {};
  for (let i = 0; i < 120 && config.state !== "RUNNING"; i++) {
    if (i > 0) await sleep(1000);
    config = await fetch(`${url}/api/config`, { headers: bearer }).then((r) => r.json());
  }
  if (config.state !== "RUNNING") throw new Error(`Home Assistant didn't finish starting: ${config.state}`);
  await post(
    `${url}/api/services/persistent_notification/create`,
    { notification_id: "ctrlcenter_leak", title: "Water leak in the laundry room", message: "The **laundry leak sensor** reported water. Check under the washing machine." },
    bearer
  );
  const key = await haSocket(url, token, { type: "auth/long_lived_access_token", client_name: "CtrlCenter", lifespan: 30 });
  return { key, version: config.version };
}

// The full integrations with a recipe: each has its own test, run as the
// catalogue's is, and its recording in lib/services/checked/.
Object.assign(RECIPES, {
  homeassistant: {
    image: "ghcr.io/home-assistant/home-assistant:stable",
    port: 8123,
    ready: "/api/onboarding",
    files: { to: "/config", contents: { "configuration.yaml": HA_CONFIG } },
    setup: haSetup,
    full: "lib/services/homeassistant.real.test.ts",
  },
});

// --- The three whose first run only their own pages do (#1125) ---

// Uptime Kuma is set up over its page's socket.io connection: this is as
// much of one as that takes, a call and its answer at a time. An answer's
// `ok: false` says why in `msg`.
async function kumaSocket(url, work) {
  const ws = new WebSocket(`${url.replace(/^http/, "ws")}/socket.io/?EIO=4&transport=websocket`);
  const waiting = new Map();
  let last = 0;
  try {
    const joined = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Uptime Kuma's socket didn't open")), 30_000);
      ws.addEventListener("error", () => reject(new Error("Uptime Kuma's socket failed")));
      ws.addEventListener("message", ({ data }) => {
        // Engine.IO's open and ping, then Socket.IO's events and answers. It
        // hears nothing before it says there's no user yet.
        if (data[0] === "0") ws.send("40");
        else if (data === "2") ws.send("3");
        else if (data.startsWith('42["setup"')) {
          clearTimeout(timer);
          resolve();
        } else if (data.startsWith("43")) {
          const [, id, answer] = /^43(\d+)(.*)$/s.exec(data);
          waiting.get(Number(id))?.(JSON.parse(answer)[0]);
        }
      });
    });
    await joined;
    await sleep(1000);
    return await work(
      (event, ...args) =>
        new Promise((resolve, reject) => {
          const id = last++;
          const timer = setTimeout(() => reject(new Error(`Uptime Kuma's ${event} didn't answer`)), 30_000);
          waiting.set(id, (answer) => {
            clearTimeout(timer);
            if (answer?.ok) resolve(answer);
            else reject(new Error(`Uptime Kuma's ${event}: ${answer?.msg}`));
          });
          ws.send(`42${id}${JSON.stringify([event, ...args])}`);
        })
    );
  } finally {
    ws.close();
  }
}

// Its first user, a monitor that's up (itself) and one that's down, both on
// a status page, whose address is what CtrlCenter is given.
async function kumaSetup(_, url) {
  await kumaSocket(url, async (call) => {
    await call("setup", "ctrlcenter", `${PASS}-1A`);
    await call("login", { username: "ctrlcenter", password: `${PASS}-1A`, token: "" });
    const monitor = (name, port) =>
      call("add", {
        type: "port",
        name,
        hostname: "127.0.0.1",
        port,
        interval: 20,
        retryInterval: 20,
        resendInterval: 0,
        maxretries: 0,
        timeout: 5,
        active: true,
        notificationIDList: {},
        accepted_statuscodes: ["200-299"],
        kafkaProducerBrokers: [],
        kafkaProducerSaslOptions: { mechanism: "None" },
        rabbitmqNodes: [],
        conditions: [],
      });
    const up = await monitor("Itself", 3001);
    const down = await monitor("Nothing there", 9);
    await call("addStatusPage", "Home", "home");
    const page = await fetch(`${url}/api/status-page/home`).then((r) => r.json());
    await call("saveStatusPage", "home", { ...page.config, domainNameList: [] }, "", [{ name: "Lab", monitorList: [{ id: up.monitorID }, { id: down.monitorID }] }]);
  });
  // Each monitor's first check, asked after a little late: it keeps an answer
  // for a minute, an empty one too.
  await sleep(6000);
  for (let i = 0; i < 90; i++) {
    const { heartbeatList = {} } = await fetch(`${url}/api/status-page/heartbeat/home`).then((r) => r.json());
    const beats = Object.values(heartbeatList);
    if (beats.length === 2 && beats.every((b) => b.length > 0)) return { url: `${url}/status/home` };
    await sleep(1000);
  }
  throw new Error("Uptime Kuma's monitors were never checked");
}

// The smallest PNG there is, for a photo.
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

// Its admin, signed up as its first page does, a photo, and a key that may
// read the statistics and nothing else.
async function immichSetup(_, url) {
  const admin = { email: "ctrlcenter@example.com", password: PASS };
  await post(`${url}/api/auth/admin-sign-up`, { ...admin, name: "CtrlCenter" });
  const { accessToken } = await post(`${url}/api/auth/login`, admin);
  const bearer = { Authorization: `Bearer ${accessToken}` };
  const photo = new FormData();
  const at = "2026-12-25T08:00:00.000Z";
  for (const [k, v] of Object.entries({ deviceAssetId: "ctrlcenter-1", deviceId: "ctrlcenter", fileCreatedAt: at, fileModifiedAt: at })) photo.set(k, v);
  photo.set("assetData", new Blob([PIXEL], { type: "image/png" }), "pixel.png");
  const sent = await fetch(`${url}/api/assets`, { method: "POST", headers: bearer, body: photo });
  if (!sent.ok) throw new Error(`Immich's /api/assets: HTTP ${sent.status} ${(await sent.text()).slice(0, 200)}`);
  const { major, minor, patch } = await fetch(`${url}/api/server/version`).then((r) => r.json());
  const { secret } = await post(`${url}/api/api-keys`, { name: "CtrlCenter", permissions: ["server.statistics"] }, bearer);
  // What it takes up is worked out after the photo is in.
  for (let i = 0; i < 60; i++) {
    const stats = await fetch(`${url}/api/server/statistics`, { headers: { "x-api-key": secret } }).then((r) => r.json());
    if (stats.photos > 0 && stats.usage > 0) break;
    await sleep(1000);
  }
  return { key: secret, version: `${major}.${minor}.${patch}` };
}

// A few lines of PHP inside Speedtest Tracker, with its own models: its image
// leaves out Laravel's `tinker`, which is for that.
const LARAVEL = 'require "vendor/autoload.php"; (require "bootstrap/app.php")->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap(); ';
const speedtestDo = (name, php) => sh("docker", ["exec", "-w", "/app/www", name, "s6-setuidgid", "abc", "php", "-r", LARAVEL + php]);

// A finished test, as its own sample data has it (running one needs a server
// out on the internet), and a token its API tokens page would make: one that
// may read results.
async function speedtestSetup(name) {
  speedtestDo(
    name,
    "\\App\\Models\\Result::create(['service' => 'ookla', 'ping' => 19.133, 'download' => 115625000, 'upload' => 113750000, 'download_bytes' => 230789788, 'upload_bytes' => 124297377, 'data' => ['type' => 'result'], 'status' => 'completed', 'scheduled' => false]);"
  );
  const key = speedtestDo(name, "echo \\App\\Models\\User::first()->createToken('CtrlCenter', ['results:read'])->plainTextToken;").split("\n").at(-1).trim();
  return { key };
}

Object.assign(RECIPES, {
  uptimekuma: {
    image: "ghcr.io/louislam/uptime-kuma:2",
    port: 3001,
    ready: "/api/entry-page",
    // Its database chosen, which its first page asks for otherwise.
    env: { UPTIME_KUMA_DB_TYPE: "sqlite" },
    setup: async (name, url) => ({ ...(await kumaSetup(name, url)), version: sh("docker", ["exec", name, "node", "-p", "require('/app/package.json').version"]) }),
  },
  immich: {
    image: "ghcr.io/immich-app/immich-server:release",
    port: 2283,
    ready: "/api/server/ping",
    env: { DB_HOSTNAME: "database", DB_USERNAME: "postgres", DB_PASSWORD: PASS, DB_DATABASE_NAME: "immich", REDIS_HOSTNAME: "redis" },
    // The two its own compose file puts beside it, by the names it gives
    // them. Its machine learning isn't needed for what's read.
    beside: {
      database: {
        image: "ghcr.io/immich-app/postgres:19-vectorchord1.5.0",
        env: { POSTGRES_USER: "postgres", POSTGRES_PASSWORD: PASS, POSTGRES_DB: "immich", POSTGRES_INITDB_ARGS: "--data-checksums" },
      },
      redis: { image: "docker.io/valkey/valkey:9" },
    },
    setup: immichSetup,
  },
  speedtest: {
    image: "ghcr.io/linuxserver/speedtest-tracker:latest",
    port: 80,
    ready: "/api/healthcheck",
    env: { APP_KEY: `base64:${Buffer.alloc(32, "c").toString("base64")}`, APP_URL: "http://127.0.0.1", DB_CONNECTION: "sqlite" },
    // Its web server doesn't start on a machine with no IPv6, as a cloud
    // session is, for the address it also listens on.
    started: (name) => fromFile(name, "f=/config/nginx/site-confs/default.conf; test -s $f && sed -i '/listen \\[::\\]/d' $f && echo done"),
    setup: speedtestSetup,
  },
});

// The catalogue's services with no recipe, and why: their pages say they
// haven't been checked against a running one. Each wants a way in.
export const UNCHECKED = {};

async function waitFor(url, seconds = 180) {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // not listening yet
    }
    await sleep(1000);
  }
  throw new Error(`${url} didn't answer within ${seconds} seconds`);
}

async function main(args) {
  if (args[0] === "--list" || args.length === 0) {
    console.log(Object.keys(RECIPES).join("\n"));
    return args.length === 0 ? 2 : 0;
  }
  const id = args[0];
  const recipe = RECIPES[id];
  if (!recipe) {
    console.error(`No recipe for "${id}": it knows ${Object.keys(RECIPES).join(", ")}.`);
    return 2;
  }
  const record = args.includes("--record");
  const keep = args.includes("--keep");
  const name = `ctrlcenter-real-${id}`;
  const url = `http://127.0.0.1:${recipe.port}`;

  // What it needs running beside it (Immich's database), each reached by its
  // name on a network of their own.
  const beside = Object.entries(recipe.beside ?? {}).map(([alias, r]) => ({ ...r, alias, name: `${name}-${alias}` }));
  const clear = () => {
    spawnSync("docker", ["rm", "-f", "-v", name, ...beside.map((b) => b.name)], { stdio: "ignore" });
    if (beside.length) spawnSync("docker", ["network", "rm", name], { stdio: "ignore" });
  };
  clear();
  console.log(`Starting ${recipe.image}…`);
  const envOf = (r) => Object.entries(r.env ?? {}).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
  const env = [...envOf(recipe), ...(beside.length ? ["--network", name] : [])];
  try {
    const platform = `linux/${process.arch === "arm64" ? "arm64" : "amd64"}`;
    // Registries limit pulls, and GitHub's runners share their addresses:
    // a refused pull is tried again, a little later each time.
    const pull = async (image) => {
      for (let attempt = 1; ; attempt++) {
        const pulled = spawnSync("docker", ["pull", "-q", "--platform", platform, image], { encoding: "utf8" });
        if (pulled.status === 0) return;
        if (attempt === 4) throw new Error(`its image couldn't be pulled: ${pulled.stderr.trim().split("\n").at(-1)}`);
        await sleep(attempt * 15_000);
      }
    };
    for (const { image } of [recipe, ...beside]) await pull(image);
    if (beside.length) sh("docker", ["network", "create", name]);
    for (const b of beside) sh("docker", ["run", "-d", "--platform", platform, "--name", b.name, "--network", name, "--network-alias", b.alias, ...envOf(b), ...(b.flags ?? []), b.image, ...(b.args ?? [])]);
    const port = `127.0.0.1:${recipe.port}:${recipe.port}`;
    // A service whose files go in before it first starts is made, given
    // them, then started.
    const started = recipe.files
      ? spawnSync("docker", ["create", "--platform", platform, "--name", name, "-p", port, ...env, ...(recipe.flags ?? []), recipe.image, ...(recipe.args ?? [])], { encoding: "utf8" })
      : spawnSync("docker", ["run", "-d", "--platform", platform, "--name", name, "-p", port, ...env, ...(recipe.flags ?? []), recipe.image, ...(recipe.args ?? [])], { encoding: "utf8" });
    if (started.status === 0 && recipe.files) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
      for (const [file, contents] of Object.entries(recipe.files.contents)) {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        fs.writeFileSync(path.join(dir, file), contents);
      }
      const copied = spawnSync("docker", ["cp", `${dir}/.`, `${name}:${recipe.files.to}`], { encoding: "utf8" });
      fs.rmSync(dir, { recursive: true, force: true });
      if (copied.status !== 0) throw new Error(`its files couldn't be copied in: ${copied.stderr.trim()}`);
      const begun = spawnSync("docker", ["start", name], { encoding: "utf8" });
      if (begun.status !== 0) throw new Error(`its image didn't start: ${begun.stderr.trim().split("\n").at(-1)}`);
    }
    if (started.status !== 0) {
      const lines = started.stderr.trim().split("\n");
      throw new Error(`its image didn't start: ${lines.find((l) => /error/i.test(l)) ?? lines.at(-1)}`);
    }
    await recipe.started?.(name);
    await waitFor(`${url}${recipe.ready}`);
    const login = await recipe.setup(name, url);
    const recording = path.join(recipe.full ? FULL_CHECKED : CHECKED, `${id}.json`);
    const run = spawnSync("npx", ["vitest", "run", recipe.full ?? "lib/services/catalog/real-service.test.ts", "--silent=false"], {
      cwd: ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        REAL_SERVICE: id,
        REAL_URL: login.url ?? url,
        REAL_KEY: login.key ?? "",
        REAL_USER: login.user ?? "",
        REAL_PASS: login.pass ?? "",
        // One set up to take any sign-in, so a wrong one isn't refused.
        REAL_OPEN: login.open ? "1" : "",
        REAL_IMAGE: recipe.image,
        // What the service or its image says it is, for a service whose
        // answers don't say (linuxserver's build suffix left off).
        REAL_IMAGE_VERSION: login.version ?? spawnSync("docker", ["image", "inspect", "--format", '{{ index .Config.Labels "org.opencontainers.image.version" }}', recipe.image], { encoding: "utf8" })
          .stdout.trim()
          .replace(/(-r\d+)?-ls\d+$/, "")
          .replace(/^v(?=\d)/, ""),
        REAL_COMPARE: fs.existsSync(recording) ? recording : "",
        REAL_RECORD: record ? recording : "",
      },
    });
    const said = /REAL (\{.*\})/.exec(run.stdout)?.[1];
    if (said) {
      const { probe, snapshot, read } = JSON.parse(said);
      console.log(`probe     ${probe.ok ? "ok" : "FAILED"}: ${probe.detail ?? probe.error ?? ""}`);
      for (const f of snapshot?.fields ?? []) console.log(`field     ${f.label}: ${f.value ?? "(nothing)"}`);
      for (const t of snapshot?.trouble ?? []) console.log(`trouble   ${typeof t === "string" ? t : JSON.stringify(t)}`);
      for (const t of snapshot?.news ?? []) console.log(`news      ${JSON.stringify(t)}`);
      // A full integration's: what it read of each part.
      for (const [part, value] of Object.entries(read ?? {})) console.log(`read      ${part}: ${value}`);
    }
    if (run.status !== 0) {
      console.log(run.stdout.split("\n").filter((l) => /FAIL|Error|expected|×/.test(l)).slice(0, 20).join("\n"));
      console.log(`FAIL  ${id} doesn't answer its ${recipe.full ? "client" : "definition"} as it should.`);
      return 1;
    }
    console.log(`ok    ${id} answers its ${recipe.full ? "client" : "definition"}${record ? `; recorded in ${path.relative(ROOT, recording)}` : ""}.`);
    if (keep) console.log(`It's running at ${login.url ?? url}${login.key ? `, key ${login.key}` : ""}${login.user ? `, sign in as ${login.user} / ${login.pass}` : ""}. Stop it with: docker rm -f ${[name, ...beside.map((b) => b.name)].join(" ")}`);
    return 0;
  } catch (e) {
    console.log(`FAIL  ${id}: ${e.message}`);
    // Its log's end and that of what runs beside it: one that waits for its
    // database says nothing of it.
    for (const c of [name, ...beside.map((b) => b.name)]) {
      const { stdout, stderr } = spawnSync("docker", ["logs", "--tail", "30", c], { encoding: "utf8" });
      console.log(`--- ${c}\n${stdout}${stderr}`);
    }
    return 1;
  } finally {
    if (!keep) clear();
  }
}

if (import.meta.filename === process.argv[1]) process.exit(await main(process.argv.slice(2)));
