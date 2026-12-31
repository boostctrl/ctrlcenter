// The security checklist (#367): the facts that decide whether this
// deployment is in a safe state for a public port, judged into rows an admin
// can act on. `securityChecklist` is pure (tests pin every row);
// `collectSecurityFacts` gathers the facts from config, env and the session
// list. Settings → Security shows the rows; boot logs the red ones.
//
// No network probes and no guess at "is this exposed to the internet": the
// rows state what the app can see and let the admin judge.

import { feedsMedia, mediaOpenTo } from "./media-access";
import { accessOf, type Access } from "./permissions";
import { accountsOf, foundingAccount, passwordConfigured } from "./accounts";
import { boardName, type Config } from "./schema";
import { integrationLabels } from "./services/ids";
import { persistedSessionSecret } from "./session-secret";
import { getIdleHours, listSessions, sessionsPersisted } from "./sessions";
import { TRUSTED_PROXIES, TRUSTED_PROXY_HOPS, isCloudflareAddress, productionEntry } from "./rate-limit";
import { NO_PASSWORD_MESSAGE } from "./auth";
import { credentialStatus, type CredentialStatus } from "./config-crypto";
import { oldConfigCopies, type OldCopy } from "./old-config-copies";
import { BEFORE } from "./config/copies";
import { formatInZone } from "./datetime";
import { readConfigOnDisk } from "./config";
import { expandEnvRefs } from "./secrets";
import { isPlainHttp } from "./urls";
import { tileShownTo, visibleTo } from "./visibility";
import { signInAddresses, type SignInAddresses } from "./security-events";
import { integrationSettings } from "./admin-nav";
import { activeCalendars, boardsWithCards, settingsCardId } from "./nav";

// A row's sentence starts with a capital: "The Home board is for everyone".
const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export type ChecklistLevel = "ok" | "warn" | "bad";

export type ChecklistRow = {
  id: string;
  level: ChecklistLevel;
  // What the row is about, and the state with the fix when there is one.
  title: string;
  detail: string;
  // Where it's put right, when that's one thing's own settings (#1482).
  href?: string;
  // An old copy of the config the row offers to delete (#888), by name, and
  // for config.yaml.bak what it was kept before (#960).
  file?: string;
  fileFrom?: OldCopy["from"];
  // Several, in one row (#960), each with a line of its own: a row each
  // took a paragraph, three of them a screen and a half of a phone's page,
  // and an item each on the Overview.
  files?: OldCopyLine[];
  // What it found, a line each, that leads to where that's changed (#1101):
  // as one paragraph it was a phone's screen, and led to the first alone.
  places?: ChecklistPlace[];
};

// `links` where it's several things with a page each, such as the boards.
export type ChecklistPlace = { title: string; href?: string; links?: { title: string; href: string }[]; detail: string };

export type OldCopyLine = { name: string; from?: OldCopy["from"]; detail: string };

// `forwarded` is null when the app couldn't tell how the sign-in arrived (#383).
export type SessionFact = { ip: string | null; https: boolean; forwarded: boolean | null };

export type SecurityFacts = {
  // The enabled admin accounts a password alone signs in to, with no
  // authenticator (#1089). The founding admin's alone was read before. One
  // with no password (a provider's) isn't named: it has no password to
  // guess.
  adminsWithoutTwoFactor: string[];
  // A password set in the portal (stored hash) / the ADMIN_PASSWORD env var.
  passwordStored: boolean;
  passwordEnv: boolean;
  sessionSecret: "env" | "volume" | "password";
  sessionsPersisted: boolean;
  trustedProxyHops: number;
  // TRUSTED_PROXIES (#675): whether it names Cloudflare, and what in it
  // isn't an address or a range.
  trustedProxies: { cloudflare: boolean; bad: string[] };
  // Whether the server runs from the Docker image's entry
  // (scripts/server-entry.mjs), the only place that can tell a proxied
  // sign-in from a direct one (#383).
  productionEntry: boolean;
  // The live sessions' sign-in facts; empty at boot, when the rows that
  // need them are left out.
  sessions: SessionFact[];
  // What the security log's sign-ins say of their addresses (#1069):
  // whether the latest came with one, and when the latest that didn't was,
  // in the last 30 days. Left out at boot.
  signInAddresses?: SignInAddresses;
  // The labels of the integrations with "Allow actions from the dashboard" on.
  actionsOn: string[];
  idleHours: number;
  // The credentials in config.yaml (#370): where the key comes from, and how
  // many are encrypted, still plaintext, or under a key that isn't here.
  credentials: CredentialStatus;
  // The old copies beside it that still hold credentials in plaintext
  // (#888). Left out where not read.
  oldCopies?: OldCopy[];
  // The zone their dates are said in, the site's.
  timeZone?: string;
  // Signing in from the reverse proxy's headers (#504), and the addresses
  // they're believed from.
  forwardAuth: { enabled: boolean; proxies: string[] };
  // Signing in through a provider (#504), and whether its address is plain
  // http (#558).
  provider: { enabled: boolean; http: boolean };
  // Whether any enabled admin account can sign in with a password, and
  // whether any has a passkey: the ways in that need neither the provider
  // nor the proxy (#570). `localPasskey`: one made at localhost, the one
  // address of the app's own where a browser allows a passkey without the
  // proxy's https (#661).
  adminFallback: { password: boolean; passkey: boolean; localPasskey: boolean };
  // Whether search engines are asked not to list the site (#1421).
  hiddenFromSearch: boolean;
  // Whether any TrueNAS integration is set up, and the labels of those
  // reached over plain http (#560).
  // `id`: the one's, when there's one.
  truenas: { enabled: boolean; http: string[]; id?: string };
  // The same of Unraid (#1357).
  unraid: { enabled: boolean; http: string[]; id?: string };
  // What a signed-out visitor sees (#785): how many apps and bookmarks are
  // for everyone, and the boards that are and have a card on them (an empty
  // one is only its editors', #1193). Left out at boot.
  // `calendars`: how many calendars' events they get, on a card or the calendar
  // page. `media`: the Media page (#840) is on, open to everyone and fed by an
  // integration; `releases`: and one of those is a Sonarr or Radarr, whose
  // episodes and films the calendar page (#839) lists for them too, where
  // that's theirs to open (`calendar`). `tiles`: what a tile they get says
  // besides counts, which their permission set gives (#1183); the health is
  // on an app's card too, when its figures are for them (#1231).
  everyone?: { apps: number; bookmarks: number; boards: { id: string; name: string }[]; calendars?: number; media?: boolean; releases?: boolean; calendar?: boolean; tiles?: ("playing" | "health")[] };
};

// A loopback or private-range address — one a plain-HTTP sign-in from is a
// LAN habit rather than a public exposure. Null (unknown) counts as private:
// the app can't tell, so it doesn't accuse.
export function isPrivateIp(ip: string | null): boolean {
  if (!ip) return true;
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(v4);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      a === 0
    );
  }
  const lower = ip.toLowerCase();
  return lower === "::1" || lower === "::" || /^f[cd]/.test(lower) || lower.startsWith("fe80:");
}

const list = (names: string[]) =>
  names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export function securityChecklist(f: SecurityFacts): ChecklistRow[] {
  const rows: ChecklistRow[] = [];

  const without = f.adminsWithoutTwoFactor;
  rows.push(
    without.length === 0
      ? {
          id: "totp",
          level: "ok",
          title: "Two-factor authentication",
          detail: "On for every admin: signing in as one needs a code from their authenticator app.",
        }
      : {
          id: "totp",
          level: "bad",
          title: "Two-factor authentication",
          detail: `Off for ${list(without)}: a password alone signs in as ${without.length === 1 ? "that admin" : "each of them"}. Turn it on under My account → Sign-in${without.length === 1 ? "" : ", signed in as each of them,"} before exposing the portal.`,
        }
  );

  rows.push(
    f.passwordStored
      ? { id: "password", level: "ok", title: "Admin password", detail: "Set in the portal, so it can be changed here without a restart." }
      : f.passwordEnv
        ? {
            id: "password",
            level: "warn",
            title: "Admin password",
            detail: "The admin password is still the one from ADMIN_PASSWORD in your .env, which is only a starting point. Set your own under My account → Sign-in, so it can be changed without a restart and doesn't sit in the container's environment. From then on the one in .env no longer works.",
          }
        : { id: "password", level: "bad", title: "Admin password", detail: NO_PASSWORD_MESSAGE }
  );

  if (f.sessions.length > 0) {
    const plain = f.sessions.filter((s) => !s.https);
    const exposed = plain.filter((s) => !isPrivateIp(s.ip));
    rows.push(
      exposed.length > 0
        ? {
            id: "https",
            level: "bad",
            title: "HTTPS",
            detail: `A session signed in over plain HTTP from ${exposed[0].ip}. Put the portal behind HTTPS before it faces the internet.`,
          }
        : plain.length > 0
          ? {
              id: "https",
              level: "warn",
              title: "HTTPS",
              detail: "Sessions sign in over plain HTTP. Fine on a trusted network; use HTTPS before exposing the portal.",
            }
          : { id: "https", level: "ok", title: "HTTPS", detail: "Every session signed in over HTTPS." }
    );

    // Judged only from the sign-ins whose arrival is known (#383): Next fills
    // X-Forwarded-For in on every request, so only the production entry can
    // tell, and a session from before it recorded that is unknown too.
    const known = f.sessions.filter((s) => s.forwarded !== null);
    const direct = known.filter((s) => s.forwarded === false);
    const proxied = known.filter((s) => s.forwarded === true);
    // A sign-in from one of Cloudflare's servers (#675): the app is behind
    // Cloudflare and takes its servers for the visitors.
    const viaCloudflare = f.sessions.filter((s) => isCloudflareAddress(s.ip));
    if (f.trustedProxyHops >= 1 && direct.length > 0) {
      rows.push({
        id: "proxy",
        level: "bad",
        title: "Reverse proxy",
        detail: `TRUSTED_PROXY_HOPS is ${f.trustedProxyHops} but a sign-in arrived with no X-Forwarded-For header, so the app looks directly reachable: a client can forge that header to dodge the login throttle. Set TRUSTED_PROXY_HOPS=0, or put the proxy in front.`,
      });
    } else if (viaCloudflare.length > 0 && !f.trustedProxies.cloudflare) {
      rows.push({
        id: "proxy",
        level: "warn",
        title: "Reverse proxy",
        detail: `A session signed in from ${viaCloudflare[0].ip}, one of Cloudflare's servers: the app takes them for visitors. Each new one reads as a new address in the security alerts, and the login throttle counts them instead of the people behind them. Set TRUSTED_PROXIES=cloudflare.`,
      });
    } else if (known.length === 0) {
      // Not knowing doesn't accuse, but the setting decides whether the
      // login throttle works, so it's worth a look.
      rows.push({
        id: "proxy",
        level: "warn",
        title: "Reverse proxy",
        detail: f.productionEntry
          ? "Can't tell yet whether sign-ins come through a proxy: the open sessions began before the app recorded that. Sign out and back in to check."
          : `Can't tell whether sign-ins come through a proxy: the app sees that only when run from the Docker image. Make sure TRUSTED_PROXY_HOPS (now ${f.trustedProxyHops}) is 0 if the portal is reached directly, or the number of proxies in front.`,
      });
    } else if (f.trustedProxyHops === 0 && proxied.length > 0) {
      // Raising the setting while the portal is also reached directly would
      // let a direct client forge its address, so the advice waits for that.
      rows.push({
        id: "proxy",
        level: "warn",
        title: "Reverse proxy",
        detail: `Sign-ins arrive with X-Forwarded-For but TRUSTED_PROXY_HOPS is 0, so every client behind the proxy shares one login throttle. Set it to the number of proxies in front${direct.length > 0 ? ", once the portal can be reached only through them" : ""}.`,
      });
    } else {
      rows.push({
        id: "proxy",
        level: "ok",
        title: "Reverse proxy",
        detail:
          f.trustedProxyHops === 0
            ? "Reached directly, and the login throttle counts each client by its own address."
            : `Behind ${f.trustedProxyHops === 1 ? "a reverse proxy" : `${f.trustedProxyHops} proxies`}${f.trustedProxies.cloudflare ? " with Cloudflare in front" : ""}, and the login throttle counts each client by the address it reports.`,
      });
    }
  }

  // A sign-in with no address (#1069) can't be called new, so no warning
  // of a sign-in from a new address can go out: said here instead of once
  // per sign-in. While the latest has none, it's the setting; when one
  // among others that had an address has none, it may have come past the
  // proxy, so it stays in view for the 30 days a new address is judged
  // over, rather than going with the admin's next sign-in.
  const addresses = f.signInAddresses;
  if (addresses?.lastKnown === false) {
    rows.push({
      id: "addresses",
      level: "warn",
      title: "Sign-in addresses",
      detail: `${
        f.productionEntry
          ? `The last sign-in came with no address, so CtrlCenter can't warn of a sign-in from a new one: TRUSTED_PROXY_HOPS (now ${f.trustedProxyHops}) counts more proxies than it came through. Set it to the number of proxies in front.`
          : `The last sign-in came with no address, so CtrlCenter can't warn of a sign-in from a new one. Run it from the Docker image, which can always tell; outside it, behind a proxy, set TRUSTED_PROXY_HOPS (now ${f.trustedProxyHops}) to the number of proxies in front.`
      } Sign out and back in to check.`,
    });
  } else if (addresses?.lastUnknownAt != null) {
    const on = new Date(addresses.lastUnknownAt).toISOString().slice(0, 10);
    rows.push({
      id: "addresses",
      level: "warn",
      title: "Sign-in addresses",
      detail: `A sign-in on ${on} came with no address, though the latest had one, so no warning of a new address could go out for it. If Recent activity doesn't show it as someone you know, check how it reached CtrlCenter: one that comes past the proxy has no address. This goes 30 days after it.`,
    });
  }

  if (f.trustedProxies.bad.length > 0) {
    rows.push({
      id: "trusted-proxies",
      level: "warn",
      title: "Trusted proxies",
      detail: `TRUSTED_PROXIES has ${f.trustedProxies.bad.map((b) => `"${b}"`).join(", ")}, which ${f.trustedProxies.bad.length === 1 ? "isn't" : "aren't"} an address, a range or cloudflare, so ${f.trustedProxies.bad.length === 1 ? "it is" : "they are"} left out.`,
    });
  }

  rows.push(
    f.sessionSecret === "password"
      ? {
          id: "secret",
          level: "bad",
          title: "Session secret",
          detail: "Falls back to the admin password because the config volume can't be written. Set SESSION_SECRET, or make the volume writable, so a captured cookie can't be used to guess the password.",
        }
      : {
          id: "secret",
          level: "ok",
          title: "Session secret",
          detail: f.sessionSecret === "env" ? "Set with SESSION_SECRET." : "A random secret kept in the config volume.",
        }
  );

  // Only when provider sign-in is on: whether it is over https (#558). The
  // ID token is taken on the strength of the TLS connection, so over plain
  // http anyone on the network path could answer for the provider.
  if (f.provider.enabled) {
    rows.push(
      f.provider.http
        ? {
            id: "provider",
            level: "warn",
            title: "Sign-in provider",
            detail: "Reached over plain http, so anyone on the network between CtrlCenter and the provider could answer for it and sign in to any connected account. Use its https address.",
          }
        : { id: "provider", level: "ok", title: "Sign-in provider", detail: "Reached over https." }
    );
  }

  // Only when forward-auth is on: whether the headers can ever be believed.
  if (f.forwardAuth.enabled) {
    rows.push(
      !f.productionEntry
        ? {
            id: "forward",
            level: "warn",
            title: "Sign-in from proxy headers",
            detail: "On, but outside the Docker image the app can't see which address a request came from, so the headers are never believed.",
          }
        : f.forwardAuth.proxies.length === 0
          ? {
              id: "forward",
              level: "warn",
              title: "Sign-in from proxy headers",
              detail: "On, but no proxy address is set, so the headers are never believed. Add the address your reverse proxy connects from in Admin → Sign-in methods.",
            }
          : {
              id: "forward",
              level: "ok",
              title: "Sign-in from proxy headers",
              detail: `Believed only from ${f.forwardAuth.proxies.join(", ")}: anyone reaching the app another way can't sign in with them.`,
            }
    );
  }

  // Only with a provider or the proxy signing people in: whether an admin
  // can still get in when that is down (#570). A provider that is down
  // leaves the app at its usual address, where a password or a passkey
  // works. A proxy that is down leaves only the app's own address, and a
  // passkey belongs to the address it was made at, so there a password
  // counts, and a passkey only if made at localhost: a browser allows none
  // at a plain-http address, or at an IP. The proxy signs people in only
  // when its headers are believed (the row above); otherwise it's no way
  // in to lose (#661).
  const proxySignsIn = f.forwardAuth.enabled && f.productionEntry && f.forwardAuth.proxies.length > 0;
  if (proxySignsIn || f.provider.enabled) {
    const { password, passkey, localPasskey } = f.adminFallback;
    rows.push(
      proxySignsIn && !password && !localPasskey
        ? {
            id: "fallback",
            level: "warn",
            title: "Signing in without the proxy",
            detail:
              "No admin account has a password, so nobody can administer the portal while the reverse proxy is down: reached at its own address, a passkey made at the proxy's address doesn't work. Set a password for an admin in Admin → Accounts & groups.",
          }
        : !password && !passkey
          ? {
              id: "fallback",
              level: "warn",
              title: "Signing in without the provider",
              detail:
                "No admin account has a password or a passkey, so nobody can administer the portal while the sign-in provider is down. Add a passkey under My account → Sign-in, or set a password for an admin in Admin → Accounts & groups.",
            }
          : {
              id: "fallback",
              level: "ok",
              title: proxySignsIn ? "Signing in without the proxy" : "Signing in without the provider",
              detail: proxySignsIn
                ? password
                  ? "An admin has a password, so can still sign in at the app's own address while the reverse proxy is down."
                  : "An admin has a passkey made at localhost, so can still sign in there, on the app's own machine, while the reverse proxy is down."
                : `An admin has a ${password ? "password" : "passkey"}, so can still sign in while the sign-in provider is down.`,
            }
    );
  }

  const c = f.credentials;
  const n = (k: number) => `${k} stored credential${k === 1 ? "" : "s"}`;
  rows.push(
    c.unreadable > 0
      ? {
          id: "credentials",
          level: "bad",
          title: "Stored credentials",
          detail: `${n(c.unreadable)} can't be opened with the current key, so ${c.unreadable === 1 ? "it doesn't" : "they don't"} work. Bring back the key ${c.unreadable === 1 ? "it was" : "they were"} saved with (config.key, or CONFIG_KEY as CONFIG_KEY_PREVIOUS), or enter ${c.unreadable === 1 ? "it" : "them"} again. An account's two-factor is turned off and set up again, and a push check gets a new address when it's saved.`,
        }
      : c.source === "none"
        ? {
            id: "credentials",
            level: "warn",
            title: "Stored credentials",
            detail: "Kept in plaintext: the config volume can't hold an encryption key. Set CONFIG_KEY, or make the volume writable.",
          }
        : c.plaintext > 0
          ? {
              id: "credentials",
              level: "warn",
              title: "Stored credentials",
              detail: `${n(c.plaintext)} still in plaintext in config.yaml, encrypted at the next save. Encrypt them now below.`,
            }
          : {
              id: "credentials",
              level: "ok",
              title: "Stored credentials",
              detail: `Encrypted in config.yaml with ${c.source === "env" ? "the key in CONFIG_KEY" : "a key kept in config.key beside it"}.`,
            }
  );

  // An old copy still holding credentials in plain text, or one that can't
  // be read to tell (#888): said, with when it was written, which tells two
  // 2.x copies apart, and deleted only when the admin presses its button.
  // Several are one row, a line each (#960).
  const copyRow = oldCopyRow(f.oldCopies ?? [], n, f.timeZone ?? "UTC");
  if (copyRow) rows.push(copyRow);

  rows.push(
    f.sessionsPersisted
      ? { id: "sessions", level: "ok", title: "Session list", detail: "Kept in the config volume, so ending a session survives a restart." }
      : {
          id: "sessions",
          level: "warn",
          title: "Session list",
          detail: "Can't be written to the config volume: sessions end when the server restarts, and the list below is this process's only.",
        }
  );

  rows.push(
    f.actionsOn.length === 0
      ? { id: "actions", level: "ok", title: "Dashboard actions", detail: "No integration allows actions from the dashboard." }
      : without.length === 0
        ? {
            id: "actions",
            level: "ok",
            title: "Dashboard actions",
            detail: `On for ${list(f.actionsOn)}, behind each admin's two-factor authentication.`,
          }
        : {
            id: "actions",
            level: "ok",
            title: "Dashboard actions",
            detail: `On for ${list(f.actionsOn)}, for the admins with two-factor authentication on, or signed in with a passkey.`,
          }
  );

  // What anyone who reaches the site sees (#785), said here for whoever asks,
  // but never a worry (#1008): what's for everyone is the admin's own choice,
  // and an amber row would stay on the Overview for as long as they keep it.
  // A session signed in from outside the private ranges says the site is
  // reached from the internet, so the row says that too.
  if (f.everyone) {
    const { apps, bookmarks, boards, calendars = 0, media = false, releases = false, calendar = true, tiles = [] } = f.everyone;
    const places: NonNullable<ChecklistRow["places"]> = [];
    // The lists open on the ones it counts: their filter finds who sees one.
    const keep = (n: number) => `To keep ${n === 1 ? "it" : "some"} for members, choose Select, then Who sees them.`;
    if (apps > 0)
      places.push({
        title: apps === 1 ? "1 app" : `${apps} apps`,
        href: "/admin/apps?filter=everyone#your-apps",
        detail: `On the status page too, if ${apps === 1 ? "it's" : "they're"} checked. ${keep(apps)}`,
      });
    if (bookmarks > 0)
      places.push({ title: bookmarks === 1 ? "1 bookmark" : `${bookmarks} bookmarks`, href: "/admin/bookmarks?filter=everyone", detail: keep(bookmarks) });
    if (boards.length > 0)
      places.push({
        title: boards.length === 1 ? "1 board" : `${boards.length} boards`,
        links: boards.map((b) => ({ title: b.name, href: `/admin/boards?board=${encodeURIComponent(b.id)}` })),
        detail: `Without what's for members on ${boards.length === 1 ? "it. To keep it" : "them. To keep one"} for members, choose Who can open it in its Board settings.`,
      });
    // Said apart from the boards: it tells whoever looks when nobody's home.
    if (calendars > 0)
      places.push({
        title: calendars === 1 ? "What's on 1 calendar" : `What's on ${calendars} calendars`,
        href: "/admin/boards",
        detail: `On ${calendars === 1 ? "its card" : "their cards"}${calendar ? " and the Calendar page" : ""}: each event's name, time and place, so when you're away too. To keep ${calendars === 1 ? "it" : "one"} for members, choose Who sees it in its card's settings.`,
      });
    if (media)
      places.push({
        title: "The Media page",
        href: `/admin/general#${settingsCardId("Media page")}`,
        detail: `The titles and posters of what your media servers have, and what's coming to them${
          releases ? ", which the calendar page lists too" : ""
        }. To keep it for members, choose Who sees it.`,
      });
    if (tiles.length > 0)
      places.push({
        title: "More than counts from integrations",
        href: "/admin/people?view=permissions",
        detail: `A tile${tiles.includes("health") ? " or an app's figures" : ""} for everyone also says ${tiles.map((t) => (t === "playing" ? "what's playing" : "how healthy a service says it is")).join(" and ")}. To keep that for members, untick it for everyone.`,
      });
    const outside = f.sessions.some((s) => !isPrivateIp(s.ip));
    rows.push({
      id: "everyone",
      level: "ok",
      title: "Signed-out visitors",
      ...(places.length === 0
        ? { detail: `See no apps, bookmarks, boards or Media page. Other pages, such as ${calendar ? "Calendar and " : ""}Status, still open for them, with the announcements you post.` }
        : {
            detail: `Anyone who reaches the site sees ${places.length === 1 ? "this" : "these"} without signing in.${
              outside ? " Someone has signed in from outside your network, so that may include the internet." : ""
            }`,
            places,
          }),
    });
  }

  // Only once someone has signed in from outside the network, as a search
  // engine might come from there too (#1421). A choice, not a fault: a public
  // status page may well be one to find.
  if (f.sessions.some((s) => !isPrivateIp(s.ip))) {
    rows.push({
      id: "search-engines",
      level: "ok",
      title: "Search engines",
      detail: f.hiddenFromSearch
        ? "Asked not to list this site, which someone has signed in to from outside your network."
        : "May list this site, which someone has signed in to from outside your network. To ask them not to, turn that on under Site on the General page.",
    });
  }

  // Only with a TrueNAS integration: whether its key goes over https (#560).
  // TrueNAS 25.04 and later revoke a key that signs in to their WebSocket API
  // over http; CtrlCenter reads REST there, which doesn't (#1091).
  if (f.truenas.enabled) {
    rows.push(
      f.truenas.http.length > 0
        ? {
            id: "truenas",
            level: "warn",
            title: "TrueNAS",
            ...(f.truenas.id ? { href: integrationSettings(f.truenas.id) } : {}),
            detail: `${list(f.truenas.http)} ${f.truenas.http.length === 1 ? "is" : "are"} reached over plain http, so the API key crosses the network readable. TrueNAS 25.04 and later revoke a key that signs in to their WebSocket API over http, as another tool may; CtrlCenter reads the older REST API there instead, which later versions of TrueNAS remove. Use the https address.`,
          }
        : { id: "truenas", level: "ok", title: "TrueNAS", detail: "Reached over https." }
    );
  }

  // And with an Unraid (#1357), whose key may start and stop containers.
  if (f.unraid.enabled) {
    rows.push(
      f.unraid.http.length > 0
        ? {
            id: "unraid",
            level: "warn",
            title: "Unraid",
            ...(f.unraid.id ? { href: integrationSettings(f.unraid.id) } : {}),
            detail: `${list(f.unraid.http)} ${f.unraid.http.length === 1 ? "is" : "are"} reached over plain http, so the API key crosses the network readable. In Unraid, turn on Use SSL/TLS (Settings → Management Access), then use the https address, with Allow self-signed certificate on if Unraid made its certificate itself.`,
          }
        : { id: "unraid", level: "ok", title: "Unraid", detail: "Reached over https." }
    );
  }

  rows.push(
    f.idleHours <= 24
      ? {
          id: "idle",
          level: "ok",
          title: "Idle timeout",
          detail: `An unused session ends after ${f.idleHours === 1 ? "an hour" : `${f.idleHours} hours`}.`,
        }
      : {
          id: "idle",
          level: "warn",
          title: "Idle timeout",
          detail: `An unused session lasts up to ${Math.round(f.idleHours / 24)} days. A day or less is safer on a public port.`,
        }
  );

  return rows;
}

// The row for the old copies of the config (#888), or none: one copy's whole
// story in a row of its own, several in one row with a line each (#960).
function oldCopyRow(copies: OldCopy[], n: (k: number) => string, timeZone: string): ChecklistRow | null {
  if (copies.length === 0) return null;
  const v2 = (c: OldCopy) => c.name.startsWith("config.v2.bak");
  // One of those under Backup (#1413).
  const dated = (c: OldCopy) => c.name.startsWith("config-copies/");
  const on = (c: OldCopy) => formatInZone(new Date(c.modified), timeZone, { month: "short", day: "numeric", year: "numeric" });
  // What config.yaml.bak was kept before, where it was noted (#960): "an
  // import or a format change" left the admin to guess.
  const before = (c: OldCopy): string => {
    if (dated(c)) return BEFORE[c.from ?? "save"];
    if (c.from === "import") return "an import";
    if (c.from === "upgrade") return "an upgrade rewrote it in a newer format";
    if (c.from === "save") return "a save that left out what CtrlCenter couldn't read in it";
    return "an import, an upgrade or a save";
  };
  const kept = (c: OldCopy) => `kept on ${on(c)} from ${v2(c) ? "the upgrade to 3.0 to go back to" : `before ${before(c)}`}`;
  const from = (c: OldCopy) => (c.from ? { fileFrom: c.from } : {});
  const accounts = (k: number) => (k === 1 ? "that account's" : "those accounts'");

  if (copies.length === 1) {
    const [copy] = copies;
    const what = `${v2(copy) ? "The 2.x config" : "The copy of config.yaml"}, ${kept(copy)},`;
    const keep = v2(copy) ? "Delete it if you won't go back to 2.x." : `Delete it if you won't go back to that copy${dated(copy) ? "" : "; the next import makes a new one"}.`;
    if (copy.plaintext === null) {
      return {
        id: `copy:${copy.name}`,
        level: "warn",
        title: `${copy.name} can't be read`,
        file: copy.name,
        ...from(copy),
        detail: `${what} isn't a config CtrlCenter can read, so it can't tell whether it holds passwords or keys in plain text. Open it to see. ${keep}`,
      };
    }
    const k = copy.plaintext;
    const them = k === 1 ? "it" : "them";
    const twoFactor =
      copy.twoFactor > 0
        ? ` ${copy.twoFactor === 1 ? "One is a two-factor secret" : `${copy.twoFactor} are two-factor secrets`}: if anyone may have had a copy, turn ${accounts(copy.twoFactor)} two-factor off and on again for a new one, as deleting the file can't reach a copy already made.`
        : "";
    return {
      id: `copy:${copy.name}`,
      level: "warn",
      title: `${copy.name} holds credentials in plain text`,
      file: copy.name,
      ...from(copy),
      detail: `${what} holds ${n(k)} in plain text, from before ${k === 1 ? "it was" : "they were"} encrypted, and a copy of the config folder carries ${them}.${twoFactor} ${keep}`,
    };
  }

  const unreadable = copies.filter((c) => c.plaintext === null).length;
  const twoFactor = copies.some((c) => c.twoFactor > 0);
  const holds = (c: OldCopy) => {
    if (c.plaintext === null) return "it can't be read as a config, so there's no telling what it holds";
    const secrets =
      c.twoFactor === 0 ? "" : c.plaintext === 1 ? ", a two-factor secret" : c.twoFactor === 1 ? ", one of them a two-factor secret" : `, ${c.twoFactor} of them two-factor secrets`;
    return `${n(c.plaintext)} in plain text${secrets}`;
  };
  return {
    id: "copies",
    level: "warn",
    title:
      unreadable === 0
        ? `${copies.length} old copies of the config hold credentials in plain text`
        : unreadable === copies.length
          ? `${copies.length} old copies of the config can't be read`
          : `${copies.length} old copies of the config need a look`,
    detail: `Encrypting the stored credentials covers config.yaml alone: the copies beside it keep what they were written with, and a copy of the config folder carries them.${
      twoFactor
        ? " Where one holds a two-factor secret and anyone may have had a copy, turn that account's two-factor off and on again for a new one, as deleting the file can't reach a copy already made."
        : ""
    }${unreadable > 0 ? ` ${unreadable === 1 ? "The one" : "Those"} that can't be read may hold passwords or keys: open ${unreadable === 1 ? "it" : "them"} to see.` : ""} Delete each one you won't go back to.`,
    files: copies.map((c) => ({
      name: c.name,
      ...(c.from ? { from: c.from } : {}),
      detail: `${v2(c) ? "The 2.x config, " : ""}${v2(c) ? kept(c) : capitalize(kept(c))}: ${holds(c)}.`,
    })),
  };
}

// The integrations of a type that are on and have an address, and those of
// them on plain http, by their labels; a `${NAME}` address as it's used.
export function httpFacts(type: "truenas" | "unraid", integrations: Config["integrations"]): SecurityFacts["truenas"] {
  const labels = integrationLabels(integrations);
  const on = integrations.filter((i) => i.type === type && i.enabled && i.url.trim() !== "");
  const http = on.filter((i) => isPlainHttp(expandEnvRefs(i.url)));
  return { enabled: on.length > 0, http: http.map((i) => labels[i.id]), ...(http.length === 1 ? { id: http[0].id } : {}) };
}

// Gather the facts from the config, the environment and (unless `sessions`
// is false, as at boot) the live session list.
// Whether the Media page shows signed-out visitors anything, by the rule
// the page and the menu go by: it's theirs to open and something feeds it
// (an integration chosen for it, switched on and set up); and whether one
// of those is an *arr, whose releases the calendar lists too. A chosen one
// switched off feeds neither, so it isn't counted (a visitor gets the
// page's "not found").
export function publicMedia(config: { auth: Config["auth"]; settings: Pick<Config["settings"], "media">; integrations: Config["integrations"] }): { media: boolean; releases: boolean } {
  const { media } = config.settings;
  const access = accessOf(config, null);
  if (!mediaOpenTo(media, access, config.integrations)) return { media: false, releases: false };
  return { media: true, releases: access.can.has("calendarPage") && config.integrations.some((i) => feedsMedia(media, i) && (i.type === "sonarr" || i.type === "radarr")) };
}

export async function collectSecurityFacts(
  config: Pick<Config, "auth" | "integrations" | "settings"> & Partial<Pick<Config, "apps" | "bookmarks" | "boards" | "widgets">>,
  opts: { sessions?: boolean } = {}
): Promise<SecurityFacts> {
  const labels = integrationLabels(config.integrations);
  const sessionSecret: SecurityFacts["sessionSecret"] = process.env.SESSION_SECRET
    ? "env"
    : (await persistedSessionSecret())
      ? "volume"
      : "password";
  return {
    adminsWithoutTwoFactor: accountsOf(config.auth)
      .filter((u) => u.role === "admin" && u.enabled && !u.totp.enabled && passwordConfigured(u))
      .map((u) => u.id),
    passwordStored: Boolean(foundingAccount(config.auth).passwordHash),
    passwordEnv: Boolean(process.env.ADMIN_PASSWORD),
    sessionSecret,
    sessionsPersisted: await sessionsPersisted(),
    trustedProxyHops: TRUSTED_PROXY_HOPS,
    trustedProxies: { cloudflare: TRUSTED_PROXIES.cloudflare, bad: TRUSTED_PROXIES.bad },
    productionEntry: productionEntry(),
    sessions:
      opts.sessions === false
        ? []
        : (await listSessions()).map((s) => ({ ip: s.ip, https: s.https, forwarded: s.forwarded })),
    signInAddresses: opts.sessions === false ? undefined : await signInAddresses(),
    actionsOn: config.integrations.filter((i) => i.allowActions).map((i) => labels[i.id]),
    idleHours: await getIdleHours(),
    credentials: await credentialStatus(await readConfigOnDisk()),
    oldCopies: await oldConfigCopies(),
    timeZone: config.settings.timezone,
    forwardAuth: {
      enabled: config.settings.signIn.forwardAuth.enabled,
      proxies: config.settings.signIn.forwardAuth.proxies,
    },
    provider: {
      enabled: config.settings.signIn.oidc.enabled,
      http: /^http:\/\//i.test(config.settings.signIn.oidc.issuer.trim()),
    },
    adminFallback: adminFallback(config.auth),
    hiddenFromSearch: config.settings.hideFromSearchEngines,
    truenas: httpFacts("truenas", config.integrations),
    unraid: httpFacts("unraid", config.integrations),
    everyone:
      config.apps && config.bookmarks && config.boards && config.widgets
        ? {
            apps: visibleTo(config.apps, null).length,
            bookmarks: visibleTo(config.bookmarks, null).length,
            boards: visibleTo(boardsWithCards(config.boards, config.widgets, null), null).map((b) => ({ id: b.id, name: boardName(b) })),
            calendars: new Set(activeCalendars({ settings: config.settings, widgets: config.widgets, boards: config.boards }, null).map((c) => c.url.trim())).size,
            ...publicMedia(config),
            calendar: accessOf(config, null).can.has("calendarPage"),
            tiles: beyondCounts(config.widgets, config.apps, accessOf(config, null)),
          }
        : undefined,
  };
}

// What a visitor's tiles, and their apps' figures, say besides counts.
function beyondCounts(widgets: Config["widgets"], apps: Config["apps"], access: Access): ("playing" | "health")[] {
  const tile = widgets.some((w) => w.type === "integration" && tileShownTo(w, access));
  const figures = visibleTo(apps, null).some((a) => a.integration !== undefined && tileShownTo({ visibility: a.figuresFor ?? "admin" }, access));
  return (["playing", "health"] as const).filter((p) => access.can.has(p) && (tile || (figures && p === "health")));
}

// Which ways in the enabled admin accounts have between them that need
// neither a provider nor the proxy (#570). ADMIN_PASSWORD counts for the
// founding account while it stands in for its password.
export function adminFallback(auth: Config["auth"]): SecurityFacts["adminFallback"] {
  const admins = accountsOf(auth).filter((u) => u.role === "admin" && u.enabled);
  const local = (rpId: string) => rpId === "localhost" || rpId.endsWith(".localhost");
  return {
    password: admins.some((u) => passwordConfigured(u)),
    passkey: admins.some((u) => u.passkeys.length > 0),
    localPasskey: admins.some((u) => u.passkeys.some((p) => local(p.rpId.toLowerCase()))),
  };
}
