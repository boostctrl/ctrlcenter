// An app's and a bookmark's fields as their editors have them: what each is
// called there, and its value in words, for one that was changed here and
// elsewhere (#1529). By lib/item-merge.ts's names.
import { figuresOf, shownKeys } from "@/components/monitor/figures";
import { andList } from "@/lib/format";
import { joinTags } from "@/lib/item-merge";
import { RESPONSE_FIGURE } from "@/lib/schema";
import type { TileChoice } from "@/lib/services/ids";
import { withHttpScheme } from "@/lib/urls";
import { checkLabel, tagsOf, type AppDraft } from "../apps/appDraft";
import type { BookmarkDraft } from "../bookmarks/bookmarkDraft";
import type { FormField } from "./elsewhere";
import { visibilityNames } from "./visibility";

const text = (v: string, none = "Empty") => v.trim() || none;
const onOff = (on: boolean) => (on ? "On" : "Off");

export const BOOKMARK_FORM: Record<string, FormField<BookmarkDraft>> = {
  name: { label: "Name", holds: ["name"], says: (d) => text(d.name) },
  group: { label: "Group", holds: ["groupName"], says: (d) => text(d.groupName, "None") },
  url: { label: "URL", holds: ["url"], says: (d) => text(withHttpScheme(d.url)) },
  icon: { label: "Icon", holds: ["icon", "iconChosen"], says: (d) => d.icon.trim(), icon: true },
  who: { label: "Who sees it", holds: ["private", "audience", "some"], says: visibilityNames },
};

// What a check looks for, beside its kind.
function checkWords(d: AppDraft): string {
  const by = {
    http: d.expectStatus.trim() || "any response",
    keyword: `“${d.keyword}”`,
    json: d.jsonQuery.trim(),
    tcp: d.port.trim(),
    dns: [d.dnsName.trim(), d.port.trim() && `port ${d.port.trim()}`].filter(Boolean).join(", "),
  } as Partial<Record<AppDraft["checkType"], string>>;
  return [checkLabel(d.checkType), by[d.checkType]].filter(Boolean).join(" · ");
}

const FOR = { admin: "admins only", members: "members", public: "everyone" };
function figuresWords(d: AppDraft, choices: readonly TileChoice[]): string {
  const of = choices.find((c) => c.id === d.integration);
  const keys = shownKeys(of?.type ?? null, d.figures);
  if (keys.length === 0) return "None";
  const labels = of ? figuresOf(of.type) : [];
  const names = keys.map((k) => (k === RESPONSE_FIGURE ? "Response time" : (labels.find((f) => f.key === k)?.label ?? k)));
  return `${of ? `${of.label}: ` : ""}${andList(names)} · ${FOR[d.figuresFor]}`;
}

export const appForm = (choices: readonly TileChoice[]): Record<string, FormField<AppDraft>> => ({
  ...(BOOKMARK_FORM as Record<string, FormField<BookmarkDraft & AppDraft>> as Record<string, FormField<AppDraft>>),
  subtitle: { label: "Subtitle", holds: ["subtitle"], says: (d) => text(d.subtitle) },
  tags: {
    label: "Tags",
    holds: ["tags"],
    says: (d) => tagsOf(d).join(", ") || "None",
    join: (was, mine, now) => {
      const tags = joinTags(tagsOf(was), tagsOf(mine), tagsOf(now));
      return tags && { tags: tags.join(", ") };
    },
  },
  onBoards: { label: "On boards", holds: ["onBoards"], says: (d) => onOff(d.onBoards) },
  monitor: { label: "Monitor this app", holds: ["monitor"], says: (d) => onOff(d.monitor) },
  check: {
    label: "Check method",
    holds: ["checkType", "methodChosen", "expectStatus", "upMode", "keyword", "jsonQuery", "dnsName", "port"],
    says: checkWords,
  },
  checkUrl: { label: "Address to check", holds: ["checkUrl"], says: (d) => text(withHttpScheme(d.checkUrl), "The URL above") },
  certWarnDays: { label: "Certificate warning", holds: ["certWarnDays"], says: (d) => text(d.certWarnDays && `${d.certWarnDays.trim()} days`, "The usual") },
  interval: { label: "Interval", holds: ["interval"], says: (d) => text(d.interval && `${d.interval.trim()} min`, "The usual") },
  timeout: { label: "Timeout", holds: ["timeout"], says: (d) => text(d.timeout && `${d.timeout.trim()} s`, "The usual") },
  retries: { label: "Retries", holds: ["retries"], says: (d) => text(d.retries, "None") },
  mac: { label: "MAC address", holds: ["mac"], says: (d) => text(d.mac) },
  wakeAddress: { label: "Broadcast address", holds: ["wakeAddress"], says: (d) => text(d.wakeAddress, "The usual") },
  figures: { label: "Figures", holds: ["integration", "figures", "figuresFor"], says: (d) => figuresWords(d, choices) },
});
