// The populated instance's configuration: a home lab in use, for the persona
// audits, the try-outs and `npm run look`. It starts from the README
// screenshots' configuration and adds what a household has on its boards.
//
// Every kind of widget is on show in it (#848): what isn't here is never
// looked at before it ships. lib/sample-home.test.ts holds it to that.
import fs from "node:fs";
import path from "node:path";
import * as YAML from "js-yaml";
import { fakeIntegrations, fakeSources } from "../../../scripts/fake-services.mjs";

const SAMPLE = path.resolve(import.meta.dirname, "..", "..", "..", "scripts", "screenshots.yaml");
// The date some days from now in Chicago, the sample site's zone.
const day = (offset) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(Date.now() + offset * 86_400_000);

// `base`: where the sample services answer.
export function populatedConfig(base) {
  const config = YAML.load(fs.readFileSync(SAMPLE, "utf8"));
  const sources = fakeSources(base);
  const countdown = config.widgets.find((w) => w.id === "countdown");
  if (countdown)
    countdown.items = [
      { label: "Domain renewal", date: day(7) },
      { label: "Server maintenance", date: day(14) },
    ];
  // Two of a kind, as a heavy *arr user runs them: a 4K Sonarr beside the HD
  // one, answered by the same sample service.
  const integrations = fakeIntegrations(base);
  const sonarr = integrations.find((i) => i.type === "sonarr");
  config.integrations = [...integrations, { ...sonarr, id: "sonarr-4k", name: "Sonarr 4K" }];
  // Something that is always down, wherever this runs: the sample apps
  // point at public sites, which are up from a networked machine. Its icon
  // reads at a row's size: Synology's is its wordmark (#1074).
  config.apps.push({
    id: "old-nas",
    name: "Old NAS",
    subtitle: "Backups",
    url: "http://127.0.0.1:9",
    icon: "openmediavault",
    group: "infrastructure",
  });

  // The widgets the screenshots do without.
  config.widgets.push(
    { id: "clock", type: "clock" },
    { id: "weather", type: "weather" },
    { id: "status", type: "status" },
    { id: "family", type: "calendar", url: sources.calendar.ordinary },
    { id: "news", type: "feed", title: "Local news", urls: [sources.news.ordinary] },
    { id: "server", type: "systemStats", title: "This server" },
    { id: "sonarr-tile", type: "integration", integration: "sonarr", visibility: "public" },
    {
      id: "power",
      type: "api",
      title: "Power",
      url: sources.json,
      fields: [{ label: "Now", path: "$.watts", unit: "W" }],
      visibility: "public",
    }
  );
  // The home board, with the calendar and the news a household keeps there.
  const rows = config.boards[0].layout.sections;
  rows.splice(rows.findIndex((r) => r.widget === "favorites") + 1, 0, { widget: "family", span: 12 }, { widget: "news", span: 12 });
  config.boards.push(
    // A wall tablet's board, opened with ?kiosk as its ambient view.
    {
      id: "kitchen",
      name: "Kitchen",
      visibility: "public",
      kiosk: "ambient",
      layout: {
        sections: ["headerCard", "family", "news", "this-week", "countdown", "clocks", "favorites"].map((widget) => ({ widget, span: 8 })),
      },
    },
    // One of everything.
    {
      id: "everything",
      name: "Everything",
      visibility: "public",
      layout: { sections: config.widgets.map((w) => ({ widget: w.id, span: 8 })) },
    }
  );
  return config;
}
