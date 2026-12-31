// What an older release doesn't have of a newer one's config, by where people
// are told so (#1467): the site's Going back notes, which upgrade-check.mjs
// --back holds what's really dropped against.
import fs from "node:fs";
import path from "node:path";

const PAGE = path.resolve(import.meta.dirname, "../site/src/content/docs/start/upgrading.md");
export const goingBack = (page = fs.readFileSync(PAGE, "utf8")) => page.split(/^## /m).find((s) => s.startsWith("Going back")) ?? "";

// Each thing going back drops, as upgrade-check.mjs names it, and words of the
// notes that tell people. A release that adds something to the config adds
// both: what's dropped and isn't here, or isn't there, is wrong.
/** @type {[RegExp, string][]} */
export const SAID = [
  // From 3.10 to 3.9.
  [/^auth\.permissions:/, "3.9 doesn't have them"],
  [/^settings\.media\.leaveOut:/, "but not *Choose libraries*"],
  [/^apps\[[\w-]+\]\.(integration|figures|figuresFor):/, "loses the figures on its card"],
  [/^apps\[[\w-]+\]\.checkUrl:/, "not at its *Address to check*"],
  [/^widgets\[[\w-]+\]\.view:/, "An integration's list is its tile again"],
  [/^integrations\[[\w-]+\]\.openUrl:/, "its *Open* leads to the address CtrlCenter reads"],
  [/^settings\.weekStart:/, "Weeks start on Sunday"],
  [/^settings\.openApps:/, "apps open in a new tab"],
  [/^settings\.hideFromSearchEngines:/, "3.9 stops asking"],
  [/^settings\.statusDefaultRange:/, "opens on the last day"],
  [/^widgets\[[\w-]+\]\.parts:/, "a *System stats* card shows"],
  [/^widgets\[[\w-]+\]\.(fields\[\d+\]|list)\.format:/, "bare numbers on an API card"],
  [/^widgets\[[\w-]+\]\.fullArticles:/, "doesn't fetch full articles"],
  [/^integrations\[[\w-]+\]\.(alertOn\[\d+\]|alertOver):/, "alerts that are new in 3.10 stop"],
  [/^widgets\[[\w-]+\]\.visibility:/, "3.9 doesn't know who a card is for"],
  [/^widgets\[.*"type":"todo"/, "*To-do list*"],
  [/^widgets\[.*"type":"attention"/, "*Needs a look*"],
  [/^widgets\[.*"type":"sensors"/, "*Home Assistant sensors*"],
  [/^integrations\[.*"type":"gotify"/, "Gotify"],
  [/^integrations\[.*"type":"wud"/, "What's Up Docker"],
  [/^integrations\[.*"type":"paperless"/, "Paperless-ngx"],
  [/^integrations\[.*"type":"freshrss"/, "FreshRSS"],
  [/^integrations\[.*"type":"navidrome"/, "Navidrome"],
  [/^integrations\[.*"type":"peanut"/, "PeaNUT"],
];

// Of what's dropped, what the notes tell of and what they don't.
export function told(dropped, notes, table = SAID) {
  const said = [];
  const unsaid = [];
  for (const line of dropped) {
    const words = table.find(([path]) => path.test(line))?.[1];
    if (words && notes.includes(words)) said.push(`${line.slice(0, line.indexOf(":"))} ("${words}")`);
    else unsaid.push(words ? `${line} (the notes don't say "${words}")` : line);
  }
  return { said, unsaid };
}
