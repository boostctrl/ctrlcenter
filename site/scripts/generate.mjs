// Writes the pages that come from the app itself, so they can't fall behind
// it: the guide (the in-app Help's topics) and a page per integration (what
// the admin's form says about it). They land in src/content/docs/guide/ and
// integrations/, which git ignores: edit app/help/topics/, lib/services/, or
// an integration's own notes in src/notes/integrations/<id>.md instead.
//
// Needs the app's packages (npm ci at the repository's root).
import fs from "node:fs";
import path from "node:path";
import { runnerImport } from "vite";
import { toMarkdown, slugOf } from "./to-markdown.mjs";

const SITE = path.resolve(import.meta.dirname, "..");
const ROOT = path.resolve(SITE, "..");
const DOCS = path.join(SITE, "src", "content", "docs");
const NOTES = path.join(SITE, "src", "notes", "integrations");

const { module: app } = await runnerImport(path.join(SITE, "scripts", "app-source.ts"), {
  root: ROOT,
  configFile: false,
  logLevel: "error",
  css: { postcss: {} },
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${ROOT}/` },
      { find: "next/link", replacement: path.join(SITE, "scripts", "next-link.tsx") },
    ],
  },
});

function fresh(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

// YAML takes a JSON string as it is.
const page = (front, body) =>
  `---\n${Object.entries(front)
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join("\n")}\n---\n\n${body.trim()}\n`;

// --- The guide ---

// A Help section's anchor, as the site spells it.
const anchors = {};
for (const t of app.HELP_TOPICS) {
  anchors[t.id] = {};
  toMarkdown(app.TOPIC_BODIES[t.id](), { Part: app.Part, onPart: (title) => (anchors[t.id][app.helpAnchor(title)] = slugOf(title)) });
}

// Where a link in the Help goes from the site: another topic, or a page of
// this site. A page of the reader's own CtrlCenter has no address here, so
// its link becomes bold words.
function link(href) {
  const help = /^\/help\/([a-z0-9-]+)(?:#(.+))?$/.exec(href);
  if (help) return `/guide/${help[1]}/${help[2] ? `#${anchors[help[1]]?.[help[2]] ?? help[2]}` : ""}`;
  if (href === "/help") return "/";
  if (href.startsWith("/")) return null;
  // The app links here by the site's full address.
  const here = "https://boostctrl.github.io/ctrlcenter/";
  return href.startsWith(here) ? `/${href.slice(here.length)}` : href;
}

const guide = path.join(DOCS, "guide");
fresh(guide);
for (const [i, t] of app.HELP_TOPICS.entries()) {
  const body = toMarkdown(app.TOPIC_BODIES[t.id](), { Part: app.Part, link });
  fs.writeFileSync(
    path.join(guide, `${t.id}.md`),
    page(
      {
        title: t.title,
        description: t.line,
        editUrl: "https://github.com/boostctrl/ctrlcenter/tree/develop/app/help/topics",
        sidebar: { order: i },
      },
      `${t.line}\n\n${t.admin ? `In CtrlCenter: **Admin → ${t.admin.label}**\n\n` : ""}${body}`
    )
  );
}

// --- The integrations ---

const integrations = path.join(DOCS, "integrations");
fresh(integrations);

const seconds = (ms) => (ms < 60_000 ? `every ${ms / 1000} seconds` : ms === 60_000 ? "once a minute" : `every ${ms / 60_000} minutes`);
// A command's option, which Markdown would turn into a dash.
const options = (text) => text.replace(/(?<=^|\s)--[a-z-]+/g, "`$&`");

// Whether a lighter integration was checked against the real service
// (scripts/real-service.mjs), from its recording in lib/services/catalog/checked/,
// or a full one, from its own in lib/services/checked/ (#651).
const fullRecording = (id) => path.join(ROOT, "lib", "services", "checked", `${id}.json`);
function checkedLine(id, label, file = path.join(ROOT, "lib", "services", "catalog", "checked", `${id}.json`)) {
  if (!fs.existsSync(file)) return `It was built from ${label}'s documentation, and hasn't been checked against a running ${label} yet.`;
  const { version: said, date, untried = [] } = JSON.parse(fs.readFileSync(file, "utf8"));
  const version = said.replace(/^v(?=\d)/, "");
  const day = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  // A version, or the image's tag where it has none ("master-omnibus").
  const what = /^\d/.test(version) ? `${label} ${version}, run from its own image,` : `${label}'s \`${version}\` image`;
  // A new service has nothing in it: a count over an empty list was read,
  // but not what it counts.
  const names = untried.length < 2 ? untried.join("") : `${untried.slice(0, -1).join(", ")} and ${untried.at(-1)}`;
  const empty = untried.length === 0 ? "" : ` It had nothing in it yet, so ${names} ${untried.length === 1 ? "was only read from an empty list" : "were only read from empty lists"}.`;
  return `Checked against ${what} on ${day}.${empty}`;
}

function integrationPage(id) {
  const m = app.SERVICE_META[id];
  const notesFile = path.join(NOTES, `${id}.md`);
  const notes = fs.existsSync(notesFile) ? fs.readFileSync(notesFile, "utf8").trim() : "";
  const lite = m.lite ? app.LITE_CATALOG[id] : null;
  const out = [m.intro, ""];

  if (lite) {
    out.push("It's a **lighter integration**: a card with its numbers, a page with its last day, its problems and alerts, and a link to the service.", "");
  }

  out.push("## Connect it", "");
  out.push("1. In CtrlCenter, open **Admin → Integrations** and press **Connect a service**.", `2. Pick **${m.label}**.`);
  let step = 3;
  out.push(`${step++}. **${m.urlLabel}:** the address CtrlCenter's server reaches it at, such as \`${m.placeholder}\`.`);
  if (m.credentials === "apiKey") {
    const key = m.keyLabel ?? "API key";
    const user = () => out.push(`${step++}. **${m.keyUserLabel ?? "Key's user"}:** ${m.keyUserHint}`);
    if (m.keyUserHint && m.keyUserFirst) user();
    out.push(`${step++}. **${key}${m.keyOptional ? " (optional)" : ""}:** ${m.keyHint ?? `${m.label}'s ${key}.`}`);
    if (m.keyUserHint && !m.keyUserFirst) user();
  } else if (m.credentials === "userPass") {
    out.push(`${step++}. **${m.usernameLabel ?? "Username"} and password${m.keyOptional ? " (optional)" : ""}:** ${m.signInHint ? options(m.signInHint) : `the sign-in you use for ${m.label}'s own page.`}`);
  } else {
    out.push(`${step++}. **No key or password.** ${m.signInHint ?? `${m.label} answers without one.`}`);
  }
  if (m.insecureTls)
    out.push(
      m.insecureTlsHint
        ? `${step++}. **Allow self-signed certificate:** ${m.insecureTlsHint}`
        : `${step++}. If its https certificate is self-signed, turn on **Allow self-signed certificate**.`
    );
  out.push(`${step++}. Press **Test connection**, then **Connect**.`, "");
  if (m.httpWarning) out.push(`:::caution\n${m.httpWarning}\n:::`, "");

  if (notes) out.push(notes, "");
  // A full integration run for real says so after its notes.
  if (!lite && fs.existsSync(fullRecording(id))) out.push(checkedLine(id, m.label, fullRecording(id)), "");

  if (lite) {
    out.push("## What it shows", "", ...lite.fields.map((f) => `- ${f.label}${f.format === "rate" ? " (speed)" : f.format === "perSecond" ? " (a second)" : f.format === "since" ? " (how long ago)" : ""}`), "");
    out.push(checkedLine(id, m.label), "");
  }

  // The keys an app's `figures` takes, with who gets each: a table of the
  // app's own list, so it can't fall behind.
  const who = { health: "Those with *Health*", admin: "Admins" };
  const figures = app.figuresOf(id);
  const first = figures.length > app.DEFAULT_COUNT ? `The first ${app.DEFAULT_COUNT} are what it shows` : figures.length > 1 ? "It shows them all" : "It shows it";
  out.push(
    "## On an app's card",
    "",
    `An app can show up to ${app.MAX_FIGURES} of these on its card, by [its settings](/reference/config/#figures-on-its-card) or under **Figures** in its editor. ${first} unless you pick:`,
    "",
    "| Key | Figure | Who can be shown it |",
    "| --- | --- | --- |",
    ...figures.map((f) => `| \`${f.key}\` | ${f.label} | ${who[f.for] ?? "Anyone its figures are for"} |`),
    ""
  );

  if (m.alertConditions?.length) {
    out.push("## Alerts", "", "Off until you turn them on, under **Alerts** in the integration's settings:", "");
    for (const c of m.alertConditions) {
      const after = c.after ? ` It waits ${c.after.minutes} minutes unless you change it.` : "";
      const over = c.over ? ` The number is ${c.over.count} unless you change it.` : "";
      out.push(`- **${c.label}.** ${c.hint}${after}${over}`);
    }
    out.push("", "They go out through your [alert channels](/guide/alerts/).", "");
  }

  if (m.actions) {
    out.push(
      "## Actions",
      "",
      `${m.label} is read-only until you turn on **Allow actions from the dashboard** in its settings, which needs two-factor sign-in.${m.actionsHint ? ` ${m.actionsHint}` : ""} See [Actions from the page](/guide/integrations/#actions-from-the-page).`,
      ""
    );
  }

  const yaml = [`integrations:`, `  - id: ${id}`, `    type: ${id}`, `    url: "${m.placeholder}"`];
  // The variable the form suggests for it, named as the form names it.
  const secret = app.envVariableExample(m.label, id, m.credentials);
  if (m.credentials === "apiKey") yaml.push(`    apiKey: "\${${secret}}"`);
  if (m.keyUserHint) yaml.push(`    username: ${m.keyUserPlaceholder ?? "truenas_admin"}`);
  if (m.credentials === "userPass") yaml.push(`    username: ${m.usernameLabel === "Email" ? "ctrlcenter@example.com" : id === "glances" ? "glances" : "ctrlcenter"}`, `    password: "\${${secret}}"`);
  if (m.alertConditions?.length) yaml.push(`    alertOn: [${m.alertConditions.map((c) => c.id).join(", ")}]`);
  out.push("## In config.yaml", "", "```yaml title=\"config.yaml\"", ...yaml, "```", "");
  if (m.credentials !== "none") {
    out.push("`${…}` reads that variable from the container's environment, so the secret stays out of the file. [More on that](/reference/environment/#your-own-variables).", "");
  }

  out.push(`While a page showing it is open, CtrlCenter refreshes it ${seconds(m.liveMs)}.`, "");
  return page(
    {
      title: m.label,
      // What the page has: no sign-in or alerts for a service without them
      // (Mealie's try-out, #1116: "the alerts it can send" of one with none).
      description: `Connect ${m.label} to CtrlCenter: ${[
        m.credentials === "none" ? "where its address goes" : "where its address and sign-in go",
        "what it shows",
        ...(m.alertConditions?.length ? ["the alerts it can send"] : []),
      ]
        .join(", ")
        .replace(/, ([^,]*)$/, ", and $1")
        .replace(/^([^,]*), and /, "$1 and ")}.`,
      editUrl: `https://github.com/boostctrl/ctrlcenter/tree/develop/site/src/notes/integrations`,
    },
    out.join("\n")
  );
}

const ids = [...app.FULL_SERVICE_IDS, ...app.LITE_IDS];
for (const id of ids) fs.writeFileSync(path.join(integrations, `${id}.md`), integrationPage(id));

const byName = (a, b) => app.SERVICE_META[a].label.localeCompare(app.SERVICE_META[b].label);
const table = (group) =>
  [
    "| Service | What it's for | In CtrlCenter |",
    "| --- | --- | --- |",
    ...ids
      .filter((id) => app.SERVICE_META[id].group === group)
      .sort(byName)
      .map((id) => {
        const m = app.SERVICE_META[id];
        return `| [${m.label}](/integrations/${id}/) | ${m.tagline} | ${m.actions ? "A card, a page and actions" : "A card and a page"} |`;
      }),
  ].join("\n");
fs.writeFileSync(
  path.join(integrations, "index.md"),
  page(
    {
      title: "Integrations",
      description: `The ${ids.length} services CtrlCenter connects to, and how to connect each one.`,
      editUrl: false,
      sidebar: { label: "All integrations", order: -1 },
    },
    `An integration shows what a service itself reports: storage, containers, streams, network clients, blocked ads. CtrlCenter connects to ${ids.length} services, and to as many of each as you run, up to ${app.MAX_INTEGRATIONS} in all.

Connect one in **Admin → Integrations → Connect a service**. Only admins see them, unless you [put a tile on a board for everyone](/guide/integrations/#who-can-see-it), and they're read-only unless you say otherwise.

${app.MONITOR_GROUPS.map((g) => `## ${g}\n\n${table(g)}`).join("\n\n")}

## Not on the list?

- **Show a number from it anyway.** An [API widget](/guide/boards/) reads any JSON address and puts a value, a gauge or a list on a board, with alerts.
- **Ask for it.** [Open a feature request](https://github.com/boostctrl/ctrlcenter/issues/new?template=feature.yml) naming the service and what you'd like to see from it.

*Connect a service* offers both when it finds nothing for the name you typed.
`
  )
);

// --- config.yaml's JSON schema ---

// Each release's, at the one address the reference gives for the top of the
// file (#1422). It's made here, so there's no copy of it to fall behind.
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
fs.writeFileSync(path.join(SITE, "public", path.basename(app.CONFIG_SCHEMA_URL)), JSON.stringify(app.configJsonSchema(version, fs.readFileSync(path.join(DOCS, "reference", "config.md"), "utf8"))));

// --- Pages that are the repository's own files ---

const REPO = "https://github.com/boostctrl/ctrlcenter";
const project = path.join(DOCS, "project");
fresh(project);

function repoPage(file, as, title, description) {
  const text = fs
    .readFileSync(path.join(ROOT, file), "utf8")
    // Its own title is the page's.
    .replace(/^# .*\n+/, "")
    // Links to other files in the repository, which are pages here or on GitHub.
    .replace(/\]\((?!https?:|#|\/)([^)\s]+)\)/g, (_, target) => {
      if (target === "SECURITY.md") return "](/project/security/)";
      if (target === "CONTRIBUTING.md") return "](/project/contributing/)";
      return `](${REPO}/blob/develop/${target})`;
    });
  fs.writeFileSync(path.join(project, `${as}.md`), page({ title, description, editUrl: `${REPO}/edit/develop/${file}` }, text));
}
repoPage("SECURITY.md", "security", "Security", "Report a vulnerability, and run CtrlCenter safely: what to set, what it connects to, and opening it to the internet.");
repoPage("CONTRIBUTING.md", "contributing", "Contributing", "Pick something to work on, run CtrlCenter from its source, and open a pull request.");

// Whose code the site itself is served with (CLAUDE.md, "Third-party
// licences"). What else it's built with stays on the machine that builds it.
const served = ["@astrojs/starlight", "astro", "astro-expressive-code"];
const notices = served.map((name) => {
  const dir = path.join(SITE, "node_modules", name);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  if (pkg.license !== "MIT") throw new Error(`${name} is now under ${pkg.license}: see CLAUDE.md, "Third-party licences".`);
  return { name, version: pkg.version, license: pkg.license, text: fs.readFileSync(path.join(dir, "LICENSE"), "utf8").trim() };
});
fs.writeFileSync(
  path.join(project, "licences.md"),
  page(
    { title: "Licences", description: "CtrlCenter's own licence, and the open source software this site is served with.", editUrl: false },
    `CtrlCenter and these pages are under the [MIT licence](${REPO}/blob/develop/LICENSE). What ships inside CtrlCenter is listed in its third-party notices: **Help → Upgrading**, in the app.

This site is served with code from:

${notices.map((n) => `## ${n.name}\n\nVersion ${n.version}, ${n.license}.\n\n\`\`\`text\n${n.text}\n\`\`\``).join("\n\n")}
`
  )
);

// What the sidebar lists, for astro.config.mjs.
const sidebar = {
  guide: app.HELP_GROUPS.map((g) => ({
    label: g.title,
    items: app.HELP_TOPICS.filter((t) => t.group === g.id).map((t) => `guide/${t.id}`),
  })),
  integrations: app.MONITOR_GROUPS.map((g) => ({
    label: g,
    items: ids.filter((id) => app.SERVICE_META[id].group === g).sort(byName).map((id) => `integrations/${id}`),
  })),
};
fs.mkdirSync(path.join(SITE, "src", "generated"), { recursive: true });
fs.writeFileSync(path.join(SITE, "src", "generated", "sidebar.json"), `${JSON.stringify(sidebar, null, 2)}\n`);

// The screenshots the pages show, from the ones `npm run screenshots` takes.
fs.cpSync(path.join(ROOT, "docs", "screenshots"), path.join(SITE, "src", "assets", "screenshots"), { recursive: true });
// And the one a link to the site shows, where its address doesn't change.
fs.copyFileSync(path.join(ROOT, "docs", "screenshots", "dashboard.png"), path.join(SITE, "public", "dashboard.png"));

console.log(`Generated ${app.HELP_TOPICS.length} guide pages and ${ids.length + 1} integration pages.`);
// Vite's module runner keeps the process alive.
process.exit(0);
