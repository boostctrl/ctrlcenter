// Dashy, Homer and Heimdall (#544): their items become apps in their
// sections' groups, their links bookmarks, and Homer's smart cards for a
// service CtrlCenter connects to integrations.
import { SERVICE_META, type ServiceId } from "../services/ids";
import { proxmoxToken } from "../services/proxmox";
import { HTTP_CHECK, UNCHECKED, checkedAt, cutText, groupName, iconFor, isObject, text, webAddress, withRedirects, noteTwin, type ReadContext, PROXMOX_TLS_NOTE } from "./common";
import { emptyItems, type ImportCheck, type ImportItems } from "./types";

type Read = { as: string; items: ImportItems };

// An icon the way these dashboards name one: Dashy's "hl-plex" (its
// homelab set) and "sh-plex", a file under Homer's assets
// ("assets/tools/plex.png"), Material names ("mdi-printer"), Font Awesome's
// (none here: the item's own name is matched instead), or an address.
function dashboardIcon(raw: unknown, names: string[], ctx: ReadContext): string {
  const v = text(raw, 500);
  if (/^https?:\/\//i.test(v)) return v;
  if (/^(fa[bsrl]?|fas|far|fab)\s+fa-/i.test(v) || /^(favicon|generative)/i.test(v)) return iconFor("", names, ctx.icons);
  const file = v.split("/").pop() ?? "";
  return iconFor(file.replace(/^hl-/i, ""), names, ctx.icons);
}

// --- Dashy (conf.yml) ---

export function readDashy(doc: unknown, ctx: ReadContext): Read | null {
  if (!isObject(doc) || !Array.isArray(doc.sections)) return null;
  const out = emptyItems();
  const appConfig = isObject(doc.appConfig) ? doc.appConfig : {};
  const checkAll = appConfig.statusCheck === true;
  for (const section of doc.sections) {
    if (!isObject(section)) continue;
    const group = groupName(section.name, ctx);
    const items = Array.isArray(section.items) ? section.items : [];
    for (const item of items.flatMap((i) => (isObject(i) && Array.isArray(i.subItems) ? [i, ...i.subItems] : [i]))) {
      if (!isObject(item)) continue;
      const name = cutText(item.title, 80);
      const url = webAddress(item.url);
      if (!name) continue;
      if (!url) {
        out.skipped.push({ what: name, why: "Its address isn't a web address." });
        continue;
      }
      const checked = item.statusCheck === true || (checkAll && item.statusCheck !== false);
      const codes = text(item.statusCheckAcceptCodes, 100);
      const checkUrl = webAddress(item.statusCheckUrl);
      const own: ImportCheck = { ...HTTP_CHECK, ...(codes ? { expectStatus: `200-399, ${codes}` } : {}) };
      out.apps.push({
        ref: "",
        name,
        subtitle: text(item.description, 120),
        url,
        icon: dashboardIcon(item.icon, [name], ctx),
        group,
        ...(checked ? checkedAt(own, checkUrl ?? url, url, "Dashy") : { check: UNCHECKED }),
        ...(checked && !checkUrl && text(item.statusCheckUrl, 80) ? { note: `Dashy's statusCheckUrl, ${text(item.statusCheckUrl, 80)}, isn't a web address, so its own is checked.` } : {}),
      });
    }
    if (Array.isArray(section.widgets) && section.widgets.length > 0) {
      out.skipped.push({ what: `${group || "A section"}'s widgets`, why: "Dashy's widgets have no counterpart to bring in: add CtrlCenter's own on Admin → Boards & widgets." });
    }
  }
  if (Array.isArray(doc.pages) && doc.pages.length > 0) {
    out.skipped.push({ what: "Its other pages", why: "Each is a file of its own: bring those in too." });
  }
  return { as: "Dashy", items: out };
}

// --- Homer (config.yml) ---

// Homer's smart cards CtrlCenter has an integration for, and the field its
// key is in.
const HOMER_CARDS: Record<string, { type: ServiceId; key?: string }> = {
  sonarr: { type: "sonarr", key: "apikey" },
  radarr: { type: "radarr", key: "apikey" },
  seerr: { type: "seerr", key: "apikey" },
  tautulli: { type: "tautulli", key: "apikey" },
  plex: { type: "plex", key: "token" },
  portainer: { type: "portainer", key: "apikey" },
  truenasscale: { type: "truenas", key: "api_token" },
  // Its api_token is the whole header: PVEAPIToken=user@realm!name=secret.
  proxmox: { type: "proxmox", key: "api_token" },
  qbittorrent: { type: "qbittorrent" },
  adguardhome: { type: "adguard" },
  homeassistant: { type: "homeassistant", key: "apikey" },
};

export function readHomer(doc: unknown, ctx: ReadContext): Read | null {
  if (!isObject(doc) || !Array.isArray(doc.services)) return null;
  const out = emptyItems();
  for (const group of doc.services) {
    if (!isObject(group)) continue;
    const inGroup = groupName(group.name, ctx);
    for (const item of Array.isArray(group.items) ? group.items : []) {
      if (!isObject(item)) continue;
      const name = cutText(item.name, 80);
      if (!name) continue;
      const url = webAddress(item.url);
      const card = text(item.type, 40);
      if (card) homerCard(name, card, item, out);
      if (!url) {
        out.skipped.push({ what: name, why: "Its address isn't a web address." });
        continue;
      }
      // Homer's Ping card asks the address over HTTP; nothing else of Homer's
      // checks a service.
      const ping = card.toLowerCase() === "ping";
      const codes = Array.isArray(item.successCodes)
        ? item.successCodes.map((c) => text(c, 3)).filter(Boolean).join(", ")
        : text(item.successCodes, 100);
      out.apps.push({
        ref: "",
        name,
        subtitle: text(item.subtitle, 120),
        url,
        icon: dashboardIcon(item.logo || item.icon, [name], ctx),
        group: inGroup,
        // Homer's Ping asks from the browser, which follows redirects.
        check: ping ? { ...HTTP_CHECK, ...(codes ? { expectStatus: withRedirects(codes) } : {}) } : UNCHECKED,
      });
    }
  }
  for (const link of Array.isArray(doc.links) ? doc.links : []) {
    if (!isObject(link)) continue;
    const name = cutText(link.name, 80);
    const url = webAddress(link.url);
    if (name && url) out.bookmarks.push({ ref: "", name, url, icon: dashboardIcon(link.icon, [name], ctx), group: "Links" });
  }
  return { as: "Homer", items: out };
}

function homerCard(service: string, card: string, item: Record<string, unknown>, out: ImportItems) {
  const known = HOMER_CARDS[card.toLowerCase()];
  if (!known) {
    if (card.toLowerCase() !== "ping") out.skipped.push({ what: `${service}'s ${card} card`, why: "CtrlCenter has no integration for it." });
    return;
  }
  const label = SERVICE_META[known.type].label;
  const url = webAddress(item.endpoint) ?? webAddress(item.url);
  if (!url) return;
  const given = known.key ? text(item[known.key], 500) : "";
  // Proxmox VE's token ID and secret, apart.
  const token = known.type === "proxmox" ? proxmoxToken("", given) : null;
  const key = token ? token.secret : given;
  const byKey = SERVICE_META[known.type].credentials === "apiKey";
  const twin = out.integrations.find((i) => i.type === known.type && i.url === url);
  if (twin) return noteTwin(twin, service, "card", byKey && key && key !== twin.apiKey ? "key" : null);
  const note =
    byKey && !key
      ? "Add its key."
      : token && !token.id
        ? "Add its token ID."
        : !byKey
          ? "Add its sign-in: Homer's card had none."
          : [
              token && item.node !== undefined ? "Homer's card showed one node; CtrlCenter shows every node." : "",
              token && /^https:/i.test(url) ? PROXMOX_TLS_NOTE : "",
            ]
              .filter(Boolean)
              .join(" ");
  out.integrations.push({
    ref: "",
    type: known.type,
    name: service.toLowerCase() === label.toLowerCase() ? "" : cutText(service, 60),
    url,
    username: token?.id ?? "",
    password: "",
    apiKey: byKey ? key : "",
    ...(note ? { note } : {}),
  });
}

// --- Heimdall (HeimdallExport.json) ---

// Heimdall's export: a list of its tiles, each with a title, an address, a
// colour and its tags. It names no icon, so each is matched by its title.
export function readHeimdall(doc: unknown, ctx: ReadContext): Read | null {
  if (!Array.isArray(doc) || doc.length === 0) return null;
  if (!doc.every((i) => isObject(i) && "title" in i && "url" in i && ("colour" in i || "appid" in i))) return null;
  const out = emptyItems();
  for (const item of doc as Record<string, unknown>[]) {
    const name = cutText(item.title, 80);
    if (!name) continue;
    const url = webAddress(item.url);
    if (!url) {
      out.skipped.push({ what: name, why: "Its address isn't a web address." });
      continue;
    }
    const tags = Array.isArray(item.tags) ? item.tags.map((t) => text(t, Infinity)).filter(Boolean) : [];
    out.apps.push({
      ref: "",
      name,
      subtitle: text(item.description, 120).replace(/<[^>]*>/g, ""),
      url,
      icon: iconFor("", [name, text(item.appdescription, 80)], ctx.icons),
      group: tags[0] ? groupName(tags[0], ctx) : "",
      check: UNCHECKED,
    });
  }
  return { as: "Heimdall", items: out };
}
