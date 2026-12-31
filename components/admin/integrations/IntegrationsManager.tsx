"use client";

import { reachOf } from "@/lib/permissions";
import { tilesOfAny } from "@/lib/board-widgets";
import { withoutWidgets } from "@/lib/layout";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState, type Ref } from "react";
import { integrationDoc } from "@/lib/docs-site";
import type { MonitorSnapshot } from "@/lib/monitor";
import { SECRET_PLACEHOLDER, type Integration } from "@/lib/schema";
import { INTEGRATIONS_FULL, MAX_INTEGRATIONS, MAX_INTEGRATION_NAME } from "@/lib/schema/integrations";
import {
  GUARDS_NOTHING,
  LISTING_IDS,
  SERVICE_IDS,
  SERVICE_META,
  alertAfterMinutes,
  alertOverCount,
  credentialWord,
  guardedBy,
  integrationLabels,
  keepNumberedNames,
  type ServiceId,
  type ServiceMeta,
} from "@/lib/services/ids";
import { MAX_OFFLINE_ALLOWED } from "@/lib/services/unifi-devices";
import { lowerFirst } from "@/lib/services/catalog/schema";
import { answeredElsewhere, answeredWrong, newAddressSaid, sayError, serviceTrouble, wasAsked } from "@/lib/service-errors";
import { integrationPath } from "@/lib/admin-nav";
import { namesVariable, openPlace } from "@/lib/integration-open";
import { moveIntegration, orderIntegrations } from "@/lib/integration-order";
import { settingsCardId } from "@/lib/nav";
import { buttonClasses } from "@/lib/buttons";
import { newThemeId } from "@/lib/prefs";
import Icon from "@/components/Icon";
import { EmptyState } from "@/components/kit/states";
import { usePolling } from "@/components/usePolling";
import { usePointerReorder } from "@/components/usePointerReorder";
import { DragGhost } from "@/components/DragGhost";
import { useNow } from "@/components/useNow";
import { useViewerZone } from "@/components/PrefsProvider";
import CommandDeck from "@/components/monitor/CommandDeck";
import Complication from "@/components/monitor/Complication";
import { tileContent } from "@/components/monitor/glances";
import { worthALook } from "@/components/monitor/trouble";
import { LiveDot } from "@/components/monitor/kit";
import { useRovingFocus } from "@/components/useRovingFocus";
import { sinceLabel } from "@/components/monitor/state";
import { useAdmin, useFollow } from "../AdminContext";
import { useConfirm } from "../Confirm";
import { useToast } from "../Toast";
import { apiErrorMessage } from "../apiError";
import IntegrationTest from "../IntegrationTest";
import { createWidget, saveIntegrations } from "../settingsApi";
import { withShown } from "../boards/boardView";
import { Hint, NumberRow, SelectField, TextField, ToggleRow, fieldLabelClasses } from "../ui";
import { reorder } from "../useReorder";
import InPlaceEditor, { type EditorSection } from "../editor/InPlaceEditor";
import { PartlySaved, useItemEditor } from "../editor/useItemEditor";
import { ChangedElsewhere, GoneElsewhere } from "../editor/changedElsewhere";
import { changesIn, type Base } from "../editor/elsewhere";
import { NOT_ADDED, type Target } from "../editor/editorMachine";
import {
  asStored,
  blankIntegration,
  envVariableExample,
  boardsShowing,
  boardsWithSensors,
  hostOf,
  integrationPayload,
  integrationSummaries,
  isEnvReference,
  newIntegrationId,
  shownSecret,
  tileBoards,
  tileReach,
  tilesOf,
  typedSecret,
  validateIntegration,
  unchosenIntegration,
  type IntegrationDraft,
} from "./integrationDraft";
import { integrationShared } from "./integrationForm";
import OpensAtField from "./OpensAtField";
import ServicePicker from "./ServicePicker";
import { fetchConfirming } from "@/components/admin/reauth";

// The Integrations page (#586): every connected service live, as a grid of
// cards, and how each is connected, in the editor a card opens under its own
// row. It was a Monitor page and a Settings section, two pages apart.
//
// The cards read the shared snapshot (/api/monitor, polled, the same cache
// however many tabs are open); the editor edits one integration and stores
// it itself, then hands the result to the settings draft the other pages
// read (adoptIntegrations).

// Every few seconds (#531): each service's snapshot is only refetched once
// its own live rate has passed (lib/monitor.ts), so a quick poll costs the
// slow services nothing.
const REFRESH_MS = 5_000;

const isPlainHttp = (url: string) => /^http:\/\//i.test(url.trim());

// A credential that is stored arrives as a placeholder and shows blank; what
// is typed replaces it, and emptying the field keeps the stored one.
function SecretField({
  label,
  value,
  stored,
  hint,
  onChange,
  ref,
}: {
  label: string;
  value: string;
  // Whether the server holds one for this field.
  stored: boolean;
  hint?: string;
  onChange: (value: string) => void;
  ref?: Ref<HTMLInputElement>;
}) {
  const kept = value === SECRET_PLACEHOLDER;
  return (
    <TextField
      ref={ref}
      data-field="secret"
      label={label}
      // An environment reference is a name, not a secret: it reads as typed.
      type={isEnvReference(value) ? "text" : "password"}
      autoComplete="new-password"
      placeholder={kept ? "Stored. Type to replace it" : ""}
      value={shownSecret(value)}
      onChange={(e) => onChange(typedSecret(e.target.value, stored))}
      hint={hint}
    />
  );
}

// The credentials a save may change, the ones a service can turn down.
type SecretKey = "apiKey" | "password";
const SECRET_KEYS: SecretKey[] = ["apiKey", "password"];
// One typed in, as opposed to the stored one standing behind its
// placeholder, nothing, or an environment variable's name.
const typedIn = (v: string) => v !== "" && v !== SECRET_PLACEHOLDER && !isEnvReference(v);

// What the form calls a credential: a key, a token or a password, as its
// field's label does (Home Assistant's access token, Plex's token, #651).
const secretWord = (type: ServiceId, field: SecretKey) => (field === "apiKey" ? credentialWord(type) : "password");

// The user's field by its label on the form ("a new key's user" read as a
// possessive, so plain "user" without one).
const userWord = (type: ServiceId) => {
  const meta = SERVICE_META[type];
  return lowerFirst(meta.credentials === "userPass" ? (meta.usernameLabel ?? "Username") : (meta.keyUserLabel ?? "User"));
};

// What a save can be turned down for: a key or password typed, or the user
// or address changed around the one stored (#1099, #1159), which took the
// integration down as a wrong key would, and said "Saved".
type HeldField = SecretKey | "username" | "url";
const isSecret = (field: HeldField): field is SecretKey => field === "apiKey" || field === "password";
const heldWord = (type: ServiceId, field: HeldField) => (field === "url" ? "address" : field === "username" ? userWord(type) : secretWord(type, field));

// What "How to connect" says it covers besides the address: "address and
// token", or "address, and any sign-in" where the form may be left blank
// (metrics behind no sign-in, #818's try-out).
function connectWhat(meta: ServiceMeta, word: string): string {
  if (meta.credentials === "none") return "address";
  const what = meta.credentials === "apiKey" ? word : "sign-in";
  return meta.keyOptional ? `address, and any ${what}` : `address and ${what}`;
}

// What the service said of the sign-in a save would store (#975): it took
// it, it turned it down (in its words, "Invalid API key"), or it couldn't
// be reached, or it answered but not as it should (a 502, a page it
// couldn't read). Null when the check couldn't run: none of which says the
// key is wrong. Only a refusal stops a save, and at a new address anything
// but the service's answer (#1159); the rest is for what Connect says once
// it's added (#1083; #1138: a 502 was added with no word of it, where a
// timeout said it couldn't be reached).
// `unconfirmed`: "Confirm it's you" was closed, so the stored key wasn't
// sent, and a save would only ask it again.
type SignIn =
  | { answer: "taken" }
  | { answer: "refused" | "unreachable" | "other" | "unconfirmed"; error: string }
  | null;
async function askSignIn(i: Integration): Promise<SignIn> {
  try {
    const res = await fetchConfirming("/api/monitor/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service: i.type,
        integration: i.id,
        url: i.url,
        username: i.username,
        password: i.password,
        apiKey: i.apiKey,
        allowInsecureTls: i.allowInsecureTls,
      }),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: unknown; reauthRequired?: boolean } | null;
    if (res.status === 403 && body?.reauthRequired) return { answer: "unconfirmed", error: apiErrorMessage(body, "it wasn't confirmed") };
    if (!res.ok) return null;
    if (body?.ok === true) return { answer: "taken" };
    if (body?.ok !== false || typeof body.error !== "string") return null;
    const trouble = serviceTrouble(body.error);
    return { answer: trouble, error: body.error };
  } catch {
    return null;
  }
}
const refusalOf = (s: SignIn) => (s?.answer === "refused" ? s.error : null);

// A refusal as the footer and the question about leaving say it: "It
// refused the new key." The question leads with the service's name
// ("Sonarr has changes that can't be saved."), and named it again here
// (#975's try-out). What the service said is in the alert by the field,
// once: the footer said it too, and Test connection a third time (#651's
// try-out).
const heldLine = (type: ServiceId, { field, error }: { field: HeldField; error: string }, isNew: boolean) =>
  field !== "url"
    ? `It refused the ${isNew ? "" : "new "}${heldWord(type, field)}.`
    : serviceTrouble(error) === "refused"
      ? "It refused the sign-in at the new address."
      : serviceTrouble(error) === "unreachable"
        ? "Nothing answers at the new address."
        : "The new address doesn't answer as it should.";

// Which service a check asked, and as whom (#1083): a refusal stands for
// that sign-in alone. One of a user or an address is of the key beside it
// and the certificate's switch too.
const askedOf = (d: Integration | IntegrationDraft, field: HeldField) =>
  JSON.stringify([
    d.type,
    d.url.trim(),
    d.username,
    ...(isSecret(field) ? [] : [...SECRET_KEYS.map((k) => (d[k] === SECRET_PLACEHOLDER ? "" : d[k])), d.allowInsecureTls]),
  ]);

// What a service said against a change to how it's read, and which part of
// it: the key or password typed (`typed`), or else the user or address
// changed around the one stored. A new address has to answer as the service
// does: a mistyped port took it down as surely as another service's (#1159's
// try-out), and one that's only off for now has Save it anyway. Null where
// it's taken, can't be reached where it was before (which says nothing of a
// new user or key) or the check couldn't run. A refusal
// at a new address tells nothing where the sign-in wasn't sent whole: a key
// or user an environment holds goes only to the address saved.
type Down = { field: HeldField; error: string };
async function askAbout(next: Integration, before: Integration | undefined, typed: SecretKey | undefined): Promise<Down | null> {
  const heard = await askSignIn(next);
  // Closed, "Confirm it's you" isn't asked a second time by the save.
  if (heard?.answer === "unconfirmed") throw new Error(heard.error);
  const moved = before !== undefined && next.url !== before.url;
  if ((heard?.answer === "other" || heard?.answer === "unreachable") && moved && wasAsked(heard.error)) return { field: "url", error: heard.error };
  if (heard?.answer !== "refused") return null;
  if (moved && (isEnvReference(next.username) || !SECRET_KEYS.some((k) => next[k] !== "" && !isEnvReference(next[k])))) return null;
  if (typed) return { field: typed, error: heard.error };
  return { field: next.username !== before?.username ? "username" : "url", error: heard.error };
}

// What's saved of a change turned down: the rest, a rename not lost with
// it (#1099), and all it was asked with as it was: a new user, or a new
// address, beside the key before is a sign-in nobody tried, turned down
// from then on.
function withoutDown(next: Integration, before: Integration | undefined, field: HeldField): Integration {
  if (!before) return isSecret(field) ? { ...next, [field]: "" } : next;
  return { ...next, url: before.url, username: before.username, apiKey: before.apiKey, password: before.password, allowInsecureTls: before.allowInsecureTls };
}

const isService = (type: string | undefined): type is ServiceId => (SERVICE_IDS as readonly (string | undefined)[]).includes(type);

// A service found on a server (#543) whose integration the admin chose to
// set up: its type, address and name, to start a new one from.
export type FoundConnection = { type: ServiceId; url: string; name: string };

// Whether a new integration's connection answers, as Test connection asks:
// the reason it doesn't, or null.
async function connectionProblem(d: IntegrationDraft): Promise<string | null> {
  let res: Response;
  try {
    res = await fetchConfirming("/api/monitor/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service: d.type,
        url: d.url,
        username: d.username,
        password: d.password,
        apiKey: d.apiKey,
        allowInsecureTls: d.allowInsecureTls,
      }),
    });
  } catch {
    return "the server couldn't be reached.";
  }
  const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: unknown } | null;
  // The check itself refused, which says nothing of the service (#658).
  if (res.status === 401) return "your sign-in has ended: sign in again, then add it.";
  if (!res.ok) return `the connection couldn't be checked: ${apiErrorMessage(body, `HTTP ${res.status}`)}`;
  return body?.ok ? null : `the connection check didn't pass${typeof body?.error === "string" && body.error ? `: ${sayError(body.error)}` : "."}`;
}

export default function IntegrationsManager({
  initial,
  initialEdit,
  initialSection,
  initialAdd,
  connect,
}: {
  initial: MonitorSnapshot;
  initialEdit?: string;
  // ?section= (#800): the editor opens on that section, as the Apps page's does.
  initialSection?: string;
  // ?add= (#735): the editor of a new one opens, with the service it names
  // chosen (#1505), or none.
  initialAdd?: string;
  connect?: FoundConnection;
}) {
  const { draft: settings, items, twoFactorEnabled, permissions } = useAdmin();
  const { integrations, adoptIntegrations, storeSettings } = settings;
  const toast = useToast();
  const confirm = useConfirm();
  const labels = integrationLabels(integrations);
  // Where Open leads (#1409), as far as a browser can tell: an address in
  // the environment is the server's to read.
  const placeOf = (i: Integration) => openPlace(i, integrations, items.apps);

  const [snapshot, setSnapshot] = useState(initial);
  // When the shown snapshot last came back, for the freshness read: null on
  // the server render and the first client paint so neither it nor the
  // relative dates ("in 3d") can mismatch on hydration.
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const clock = useNow(5_000);
  const now = updatedAt === null ? null : Math.max(clock, updatedAt);
  // An *arr's week is the viewer's last seven days (#752).
  const { timezone } = useViewerZone();
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const res = await fetch("/api/monitor", { signal });
      if (!res.ok) return;
      const next = (await res.json()) as MonitorSnapshot;
      if (signal.aborted || !Array.isArray(next)) return;
      setSnapshot(next);
      setUpdatedAt(Date.now());
    } catch {
      // Network blip — the next poll will try again.
    }
  }, []);
  // Seeded with server data, so the first poll waits a full interval; a save
  // asks for one at once, so a card shows what was just changed.
  const refresh = usePolling(load, REFRESH_MS, { immediate: false });
  useEffect(() => {
    const raf = requestAnimationFrame(() => setUpdatedAt(Date.now()));
    return () => cancelAnimationFrame(raf);
  }, []);

  // A key or password the service turned down (#975): typed over the one
  // stored, which autosave used to replace at once, so a typo took the
  // integration down. It isn't stored; the editor says so, loudly, and
  // offers the one before back. `sent` is what each integration's last
  // save sent of its credentials, so one already taken isn't checked again,
  // and `accepted` one the admin chose to save all the same. A new one,
  // filled in by hand, is asked the same before it's added (#1083), under
  // its draft's blank id. A refusal is said while the form still asks the
  // same service with it, as whom it asked, and isn't asked again then:
  // each ask is another failed sign-in, and qBittorrent shuts an address
  // out after five. Kept in a ref too, for a save that runs before the next
  // render (the page going away).
  // A user or an address changed on its own is asked about too, with the
  // key stored (#1099, #1159): one it turns down, or that reaches something
  // else, isn't saved either.
  type Refusal = { id: string; field: HeldField; value: string; error: string; asked: string };
  const [refused, setRefusedState] = useState<Refusal | null>(null);
  // The draft whose name a paste didn't fit, cut at the limit (#1159), and
  // whether the change under way is that paste's: the next edit forgets it.
  const [nameCut, setNameCut] = useState<string | null>(null);
  const pasting = useRef(false);
  const refusedRef = useRef<Refusal | null>(null);
  const setRefused = (next: Refusal | null | ((r: Refusal | null) => Refusal | null)) => {
    refusedRef.current = typeof next === "function" ? next(refusedRef.current) : next;
    setRefusedState(refusedRef.current);
  };
  // What the service already said of this sign-in, if it turned it down.
  const knownRefusal = (id: string, field: SecretKey, i: Integration) => {
    const r = refusedRef.current;
    return r && r.id === id && r.field === field && r.value === i[field] && r.asked === askedOf(i, field) ? r.error : null;
  };
  // The same of a user or an address, whichever it was.
  const knownHeld = (id: string, i: Integration) => {
    const r = refusedRef.current;
    return r && r.id === id && !isSecret(r.field) && r.asked === askedOf(i, r.field) ? { field: r.field as "username" | "url", error: r.error } : null;
  };
  // Whether the page is still here to say a refusal: a save can finish
  // after it's gone (Back to another page).
  const present = useRef(true);
  useEffect(() => {
    present.current = true;
    return () => {
      present.current = false;
    };
  }, []);
  const sent = useRef<Record<string, Partial<Record<SecretKey, string>>>>({});
  const accepted = useRef<{ id: string; field: HeldField; value: string; asked: string } | null>(null);
  // The ones being disconnected.
  const dropped = useRef(new Set<string>());
  const secretInput = useRef<HTMLInputElement>(null);
  const userInput = useRef<HTMLInputElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  // Once a new one is added, what was said of it is done with.
  const forgetNew = () => {
    setRefused((r) => (r?.id === "" ? null : r));
    if (accepted.current?.id === "") accepted.current = null;
  };

  // Its tiles went off every board with it, on the server.
  const dropTiles = (id: string) => {
    const tiles = tilesOfAny(settings.widgets, new Set([id]));
    if (tiles.size === 0) return;
    settings.adoptWidgets((list) => list.filter((w) => !tiles.has(w.id)));
    settings.adoptBoards((list) => list.map((b) => ({ ...b, layout: withoutWidgets(b.layout, tiles) })));
  };

  // How an integration that others can change meanwhile is stored (#1529): the
  // server gets what was changed here in it as it was when its editor opened,
  // and answers with it as it's stored then, what was changed elsewhere with it.
  // Another of its type named for it ("Audiobookshelf 2") keeps that name when a
  // rename would renumber it (#916), here as there.
  type From = Base<IntegrationDraft, IntegrationDraft>;
  const shared = integrationShared(integrations);
  const taken = (item: IntegrationDraft) => adoptIntegrations((list) => keepNumberedNames(list, list.map((i) => (i.id === item.id ? item : i))));
  const store = async (next: Integration, from: From | undefined, opts?: { keepalive?: boolean; leaving?: boolean }): Promise<IntegrationDraft> => {
    try {
      const [now] = await saveIntegrations(
        from ? { upsert: [{ ...from.item, ...changesIn(shared, next, from.draft) }], was: [from.item] } : { upsert: [next] },
        { keepalive: opts?.keepalive }
      );
      const item = now ?? asStored(next);
      taken(item);
      return item;
    } catch (e) {
      const elsewhere = e instanceof ChangedElsewhere || e instanceof GoneElsewhere;
      // With no editor left to ask in.
      if (elsewhere && (opts?.leaving || !present.current)) toast(`Your last change to ${from?.item.name || SERVICE_META[next.type].label} isn't saved. ${e.message}`, "error");
      if (e instanceof ChangedElsewhere) taken(e.now as IntegrationDraft);
      throw e;
    }
  };

  const editor = useItemEditor<IntegrationDraft, IntegrationDraft>({
    basePath: "/admin/integrations",
    initialEdit,
    initialSection,
    // A service found (?connect=) opens its own new one, filled in.
    initialAdd: initialAdd && !connect ? { seed: isService(initialAdd) ? blankIntegration(initialAdd) : undefined } : undefined,
    draftOf: (target) => {
      // None is chosen until someone chooses (#1505).
      if (target.kind === "new") return isService(target.at) ? blankIntegration(target.at) : unchosenIntegration();
      return integrations.find((i) => i.id === target.id) ?? null;
    },
    stored: integrationPayload,
    shared: {
      ...shared,
      itemOf: (id) => integrations.find((i) => i.id === id),
      onGone: (id) => {
        dropTiles(id);
        adoptIntegrations((list) => list.filter((i) => i.id !== id));
      },
      againNote: (d) =>
        [
          SECRET_KEYS.some((k) => d[k] === SECRET_PLACEHOLDER) && `Its ${credentialWord(d.type)} went with it: once it's added again, type that in.`,
          tilesOf(d.id, settings.widgets).length > 0 && "Its tiles are gone from your boards.",
          items.apps.some((a) => a.integration === d.id) && "Its figures are gone from your apps' cards.",
        ]
          .filter(Boolean)
          .join(" ") || null,
      // Its stored key is gone, and its inbound webhook's address with it.
      again: async (id, d) => {
        const { webhook: _, ...next } = integrationPayload(d);
        void _;
        const [now] = await saveIntegrations({ upsert: [{ ...next, id, password: shownSecret(next.password), apiKey: shownSecret(next.apiKey) }], was: [] });
        dropTiles(id);
        taken(now);
        void refresh();
        return now;
      },
    },
    // Another service chosen, with nothing typed: still a blank form.
    untouched: (d) => JSON.stringify(integrationPayload(d)) === JSON.stringify(integrationPayload(blankIntegration(d.type))),
    // Past the limit, a new one says so when it's added, as the server's
    // refusal said only "Too big" (#1136).
    validate: (d, target) =>
      target.kind === "new" && integrations.length >= MAX_INTEGRATIONS ? INTEGRATIONS_FULL : validateIntegration(d, target.kind === "new"),
    // A new address, username, key or password, or a switch that changes
    // what they reach, is saved only once it's finished: Close, Save now or
    // Ctrl/⌘+S. Its save asks "Confirm it's
    // you" (#366), and on a pause the question took the keyboard
    // mid-address (#1164) or mid-key (#1167); a key is tried against the
    // service then too, where a pause tried half of it (#1099). One the
    // service turned down isn't, as it isn't sent again: the rest saves
    // on a pause, with the key before. Test connection asks on its own
    // before it sends a saved key somewhere new (#1158).
    hold: (d, saved) => {
      const next = integrationPayload(d);
      const before = integrationPayload(saved);
      // Turned down already, with all it was asked with: not sent again.
      const known = knownHeld(d.id, next) !== null || SECRET_KEYS.some((k) => knownRefusal(d.id, k, next) !== null);
      const changed = [
        next.url !== before.url && !known ? "address" : null,
        next.username !== before.username && !known ? userWord(d.type) : null,
        // The switches the server asks about too (changesTarget in
        // app/api/integrations): the certificate's either way, actions only
        // turned on (#1164's review).
        next.allowInsecureTls !== before.allowInsecureTls && !known ? "certificate setting" : null,
        next.allowActions && !before.allowActions ? "actions setting" : null,
        namesVariable(next.openUrl) && next.openUrl !== before.openUrl ? "address to open" : null,
        namesVariable(next.portsHost) && next.portsHost !== before.portsHost ? "address for its ports" : null,
        // An environment variable's name too, as the save asks all the
        // same; not a field emptied to keep the stored one.
        ...SECRET_KEYS.map((k) =>
          next[k] !== before[k] && next[k] !== SECRET_PLACEHOLDER && !known ? secretWord(d.type, k) : null
        ),
      ].filter((w) => w !== null);
      if (changed.length === 0) return null;
      const what = changed.length === 1 ? changed[0] : `${changed.slice(0, -1).join(", ")} and ${changed.at(-1)}`;
      return `With a new ${what}, this saves when you press Save now or Close.`;
    },
    save: async (id, d, opts) => {
      let next = integrationPayload(d);
      const before = integrations.find((i) => i.id === id);
      const typed = SECRET_KEYS.find((k) => typedIn(next[k]) && next[k] !== sent.current[id]?.[k]);
      const around = before !== undefined && (next.username !== before.username || next.url !== before.url);
      const yes = accepted.current;
      const anyway =
        yes?.id === id && (isSecret(yes.field) ? yes.field === typed && yes.value === next[yes.field] : yes.asked === askedOf(next, yes.field));
      if ((typed || around) && !anyway) {
        const gone = opts?.leaving || !present.current;
        const known = (typed && knownRefusal(id, typed, next)) || null;
        // Leaving the page, with no time to ask the service, one not asked
        // about yet is saved as typed; so is a user or an address, which
        // the editor, gone, couldn't say anything of.
        const down =
          knownHeld(id, next) ??
          (typed && known ? { field: typed, error: known } : opts?.keepalive || (gone && !typed) ? null : await askAbout(next, before, typed));
        // Disconnected while it was asked, a save would bring it back.
        if (dropped.current.has(id)) throw new Error("it's being disconnected");
        if (down) {
          const rest = withoutDown(next, before, down.field);
          if (opts?.leaving || !present.current) {
            // The editor is gone and can't say so.
            next = rest;
          } else {
            const kept = !before || JSON.stringify(integrationPayload(before)) !== JSON.stringify(rest) ? await store(rest, opts?.from) : undefined;
            setRefused({ id, field: down.field, value: next[down.field], error: down.error, asked: askedOf(next, down.field) });
            // What's stored now, for what's held next (#1167's review).
            const { url, username, allowInsecureTls } = rest;
            // One typed and stored earlier in this editor is as typed still.
            const as = (k: SecretKey) => (d[k] !== "" && d[k] === sent.current[id]?.[k] ? d[k] : rest[k]);
            throw new PartlySaved(heldLine(d.type, down, false), { ...d, url, username, apiKey: as("apiKey"), password: as("password"), allowInsecureTls }, kept);
          }
        }
      }
      let item: IntegrationDraft;
      try {
        item = await store(next, opts?.from, opts);
      } catch (e) {
        // "Save it anyway" was for this save: one that failed leaves the
        // alert saying it isn't saved, and a rename mustn't then save it.
        // Asked which to keep (#1529), it's this save still.
        if (!(e instanceof ChangedElsewhere)) accepted.current = null;
        throw e;
      }
      sent.current[id] = { apiKey: next.apiKey, password: next.password };
      setRefused((r) => (r?.id === id ? null : r));
      void refresh();
      return item;
    },
    add: async (d) => {
      const typed = integrationPayload(d);
      const id = newIntegrationId(
        d.type,
        integrations.map((i) => i.id),
        newThemeId().slice(0, 6)
      );
      // As its card will be named: a second unnamed Portainer is
      // "Portainer 2" (#1103).
      const name = typed.name || integrationLabels([...integrations, asStored({ ...typed, id })])[id] || SERVICE_META[d.type].label;
      // What the service said, for what's said once it's added (#1083):
      // "connected" only of one that answered. Nothing, when it wasn't
      // asked (no key typed, or an environment variable's name).
      let said: string | null = null;
      // One started from a service found (#543) is kept only once it
      // answers: its address was guessed, and its key is what's typed. Not
      // where a variable holds it, which is read only once it's saved (#1506).
      if (checkFirst.current && ![typed.username, typed.password, typed.apiKey].some(isEnvReference)) {
        const problem = await connectionProblem(d);
        if (problem) throw new Error(problem);
        said = `${name} connected`;
      } else {
        // One filled in by hand is asked about its key or password as a
        // changed one is (#1083): one the service turns down isn't added
        // unless the admin says so, and one that can't be reached yet is.
        const field = SECRET_KEYS.find((k) => typedIn(typed[k]));
        const taken = accepted.current?.id === d.id && accepted.current.field === field && accepted.current.value === typed[field];
        if (field && taken) {
          // Added anyway: only one it turned down is offered to be.
          said = `${name} added, but it refused the ${secretWord(d.type, field)}`;
        } else if (field) {
          const known = knownRefusal(d.id, field, typed);
          const heard = known ? null : await askSignIn(typed);
          const error = known ?? refusalOf(heard);
          if (error) {
            setRefused({ id: d.id, field, value: typed[field], error, asked: askedOf(d, field) });
            // The keyboard to the field, the alert under it, as with a key
            // changed on one already added (#975): Connect, pressed, was
            // held off while the service was asked, and the focus fell to
            // the page, its next Tab past the form to the deck.
            secretInput.current?.focus();
            throw new Error(heldLine(d.type, { field, error }, true));
          }
          said =
            heard?.answer === "taken"
              ? `${name} connected`
              : heard?.answer === "unreachable"
                ? `${name} added; it can't be reached yet`
                : heard?.answer === "other" && answeredElsewhere(heard.error)
                  ? `${name} added, but its address doesn't answer as ${SERVICE_META[d.type].label} does`
                  : heard?.answer === "other" && answeredWrong(heard.error)
                    ? `${name} added; it answers, but not as it should yet`
                    : null;
        }
      }
      const next = { ...typed, id };
      const [now] = await saveIntegrations({ upsert: [next], was: [] });
      forgetNew();
      adoptIntegrations((list) => [...list, now ?? asStored(next)]);
      void refresh();
      toast(said ?? `${name} added`);
      return { id };
    },
  });
  const { target, draft, state } = editor;
  // The draft as it is now, for an answer that comes back after it may have
  // changed (a slow Test connection, #651's review).
  const latestDraft = useRef(draft);
  useEffect(() => {
    latestDraft.current = draft;
  }, [draft]);
  const openId = target?.kind === "item" ? target.id : null;
  // Whether the new one open came from a service found, and so is checked
  // before it's added.
  const checkFirst = useRef(false);
  // Turned down after Save now, the keyboard goes to the field it's about,
  // the alert under it, as a new one's does: the next Tab was Close's, past
  // Save it anyway. Close's own question keeps it.
  const refusedOn = refused && refused.id !== "" ? refused.asked : null;
  useEffect(() => {
    if (refusedOn === null || !document.activeElement?.hasAttribute("data-editor-save")) return;
    const field = refusedRef.current?.field;
    (field === "url" ? urlInput : field === "username" ? userInput : secretInput).current?.focus();
  }, [refusedOn]);
  const open = (next: Target, anchor?: Element | null) => {
    checkFirst.current = false;
    editor.requestOpen(next, { anchor });
  };

  // A link from before the cards opened their own editor named a card by its
  // title (#settings-card-sonarr-4k): open that integration's editor. One
  // from a service found (#543) opens a new one, filled in.
  const requestOpen = editor.requestOpen;
  useEffect(() => {
    if (connect) {
      checkFirst.current = true;
      requestOpen(
        { kind: "new", at: connect.type },
        { seed: { ...blankIntegration(connect.type), url: connect.url, name: connect.name } }
      );
      return;
    }
    const hash = window.location.hash.slice(1);
    if (!hash.startsWith("settings-card-") || initialEdit) return;
    const named = integrations.find((i) => settingsCardId(labels[i.id]) === hash);
    if (named) requestOpen({ kind: "item", id: named.id });
    // Once, for the address the page was opened at.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function disconnect(id: string) {
    const label = labels[id] ?? "this service";
    const tiles = tilesOfAny(settings.widgets, new Set([id]));
    // Its figures go from the cards of the apps that showed them too (#1231).
    const carded = items.apps.some((a) => a.integration === id);
    const goes = [tiles.size > 0 && "its tile goes from your boards", carded && "its figures go from your apps' cards"].filter(Boolean).join(", and ");
    // A card of its sensors stays, with what was picked for it (#1233).
    const sensors = settings.widgets.some((w) => w.type === "sensors" && w.integration === id);
    const onBoards = `${goes ? ` ${goes[0].toUpperCase()}${goes.slice(1)}.` : ""}${sensors ? " A card of its sensors shows nothing until you connect it again." : ""}`;
    const ok = await confirm({
      title: `Disconnect ${label}?`,
      // Its own inbound webhook goes too (#801).
      message: integrations.find((i) => i.id === id)?.webhook?.enabled
        ? `Its connection settings go with it, and so does its inbound webhook: the address pasted into it stops working.${onBoards} The service itself isn't touched.`
        : `Its connection settings go with it.${onBoards} The service itself isn't touched.`,
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (!ok) return;
    dropped.current.add(id);
    try {
      await saveIntegrations({ remove: [id] });
    } catch (e) {
      dropped.current.delete(id);
      toast(e instanceof Error ? e.message : "Couldn't disconnect it", "error");
      return;
    }
    editor.dropIfOpen(id);
    adoptIntegrations((list) => list.filter((i) => i.id !== id));
    dropTiles(id);
    void refresh();
    toast(`${label} disconnected`);
  }

  // The cards: every integration, in the admin's order once they have moved
  // one, else by its type's group and the order added (#671), each with its
  // entry in the snapshot when it has one yet (one just connected waits for
  // the next read).
  const byId = new Map(snapshot.map((e) => [e.id, e]));
  // A move shows at once, while it is stored.
  const [moving, setMoving] = useState<string[] | null>(null);
  const ordered = orderIntegrations(integrations, moving ?? settings.settings.integrationOrder);
  const cards = ordered.map((i) => {
    const entry = byId.get(i.id);
    // Amber when its trouble is all worth a look (#804), and a problem too.
    const content = entry ? { ...tileContent(entry, now, "admin", timezone), warn: worthALook(entry, now) } : null;
    return {
      integration: i,
      entry,
      content,
      problem: !!content && (content.state === "unreachable" || content.state === "stale" || content.alert === true || content.warn),
    };
  });
  const problems = cards.filter((c) => c.problem).length;
  // Every card, the red and amber ones, or the ones a deck total adds up
  // (#797), under that total's name.
  type View = "all" | "problems" | { label: string; ids: readonly string[] };
  const [view, setViewState] = useState<View>("all");
  // Problems is kept in the address (#1100), so a reload keeps it; a
  // total's view names cards that may be gone by then, so it isn't.
  const setView = (next: View) => {
    setViewState(next);
    const url = new URL(window.location.href);
    if (next === "problems") url.searchParams.set("show", "problems");
    else url.searchParams.delete("show");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  };
  const inView = (c: (typeof cards)[number]) =>
    view === "all" ? true : view === "problems" ? c.problem : view.ids.includes(c.integration.id);
  // Opened at ?show=problems, from the Overview's rows (#936): Problems on.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- once, from the address it opened at
    if (new URLSearchParams(window.location.search).get("show") === "problems") setViewState("problems");
  }, []);
  // The deck's "and N more" (#936): the Problems filter, and the reader
  // taken to it, keyboard focus and all. A total of several does the same
  // with the cards it adds up (#797).
  const cardsHeading = useRef<HTMLHeadingElement>(null);
  const showView = (next: View) => {
    setView(next);
    setPinned(null);
    requestAnimationFrame(() => {
      cardsHeading.current?.closest("section")?.scrollIntoView({ block: "start" });
      cardsHeading.current?.focus({ preventScroll: true });
    });
  };
  // One Tab stop for All, Problems and a total's chip, on the one shown,
  // and the arrows within them (#1087), as ChipGroup's.
  const viewRove = useRovingFocus();
  const showProblems = () => showView("problems");
  const showSums = (label: string, ids: readonly string[]) => showView({ label, ids });
  // The card last opened stays whatever the view (rule 5 of #585).
  const [pinned, setPinned] = useState<string | null>(null);
  const kept = cards.filter((c) => inView(c) || c.integration.id === openId || c.integration.id === pinned);
  // The red ones first under Problems (#1539): the status line counts those,
  // and its press opened a list where they stood among the amber.
  const amber = (c: (typeof cards)[number]) => !!c.content?.warn;
  const shown = view === "problems" ? [...kept.filter((c) => !amber(c)), ...kept.filter(amber)] : kept;
  const looks = cards.filter((c) => c.problem && amber(c)).length;
  // The snapshot as the deck reads it: the integrations there are now, in
  // the cards' order.
  const live = ordered.flatMap((i) => byId.get(i.id) ?? []);

  // Move a card (#671), by dragging it or from its editor: every card's place
  // is stored, so the order is the admin's from then on.
  async function move(from: number, to: number) {
    if (from === to || to < 0 || to >= ordered.length) return;
    const next = moveIntegration(ordered, from, to);
    setMoving(next);
    try {
      await storeSettings((s) => ({ ...s, integrationOrder: next }));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't move it", "error");
    } finally {
      setMoving(null);
    }
  }

  // Dragging a card by its grip, on a mouse or a touch screen (a long press
  // there): with every card on show and no editor open, so where it lands is
  // plain to see. The editor's Move earlier and Move later do the same from
  // the keyboard.
  const gridRef = useRef<HTMLDivElement>(null);
  const canDrag = view === "all" && !target && ordered.length > 1;
  const pointer = usePointerReorder({
    enabled: canDrag,
    gridRef,
    cellAttr: "data-card",
    onMove: (_id, from, to) => void move(from, to),
  });
  const drag = pointer.drag;
  const display = drag && drag.from !== null && drag.to !== null ? reorder(shown, drag.from, drag.to) : shown;
  const dragged = drag ? cards.find((c) => c.integration.id === drag.id) : undefined;

  function configure(id: string, anchor: Element | null) {
    if (openId === id) {
      editor.requestClose();
      return;
    }
    setPinned(id);
    open({ kind: "item", id }, anchor);
  }

  const set = editor.update;

  // Show or hide the integration's tile on a board (#588). Its first tile
  // is made here; a board's rows save with the boards.
  const making = useRef(new Map<string, Promise<string>>());
  const wanted = useRef(new Set<string>());
  const [makingTiles, setMaking] = useState<ReadonlySet<string>>(new Set());
  async function setTile(id: string, boardId: string, on: boolean) {
    const mine = tilesOf(id, settings.widgets);
    const place = `${id} ${boardId}`;
    if (!on) {
      // Off again while its first tile is being made: it stays off.
      setMaking((s) => new Set([...s].filter((x) => x !== place)));
      wanted.current.delete(place);
      settings.updateBoardRows(boardId, (rows) => rows.map((r) => (mine.some((w) => w.id === r.widget) ? { ...r, hidden: true } : r)));
      return;
    }
    let tileId = mine[0]?.id;
    if (!tileId) {
      // Its first tile, made once however many boards are switched on
      // meanwhile (#1186): the others wait for it. Their switches read on.
      wanted.current.add(place);
      setMaking((s) => new Set(s).add(place));
      try {
        let made = making.current.get(id);
        if (!made) {
          made = createWidget("integration", id).then((w) => {
            settings.adoptWidgets((list) => [...list, w]);
            return w.id;
          });
          making.current.set(id, made);
        }
        tileId = await made;
      } catch (e) {
        toast(e instanceof Error ? e.message : "Couldn't make the tile", "error");
        return;
      } finally {
        making.current.delete(id);
        setMaking((s) => new Set([...s].filter((x) => x !== place)));
      }
    }
    if (mine.length === 0 && !wanted.current.delete(place)) return;
    const shownId = tileId;
    settings.updateBoardRows(boardId, (rows) => withShown(rows, shownId, "integration", true));
  }

  // For a service that isn't listed (#1505): an API card at the end of the
  // home board, for admins until it says otherwise, open in Boards & widgets,
  // as Add widget there makes one. With something typed for another service,
  // the way there asks about that first, and Add widget is what's left to press.
  const follow = useFollow();
  const makingCard = useRef(false);
  async function addApiCard() {
    if (state.dirty) return follow("/admin/boards");
    if (makingCard.current) return;
    makingCard.current = true;
    try {
      const card = await createWidget("api");
      settings.adoptWidgets((list) => [...list, card]);
      settings.updateBoardRows(settings.boards[0].id, (rows) => withShown(rows, card.id, "api", true));
      if (present.current) follow(`/admin/boards?edit=${encodeURIComponent(card.id)}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't add the card", "error");
    } finally {
      makingCard.current = false;
    }
  }

  const stored = openId ? integrations.find((i) => i.id === openId) : undefined;
  const editorNode = target && draft ? renderEditor() : null;

  function renderEditor() {
    if (!target || !draft) return null;
    const isNew = target.kind === "new";
    const meta = SERVICE_META[draft.type];
    const label = isNew ? draft.name.trim() || meta.label : (labels[draft.id] ?? meta.label);
    // What it's called with a name, as its card numbers it: a second
    // "Mealie" is "Mealie 2", which the Name field says (#1159).
    const calledWith = (name: string) => {
      const id = isNew ? "\u0000new" : draft.id;
      const list = isNew ? [...integrations, { id, type: draft.type, name }] : integrations.map((i) => (i.id === id ? { ...i, name } : i));
      return integrationLabels(list)[id] ?? (name.trim() || meta.label);
    };
    const typedName = draft.name.trim();
    const numbered = typedName && calledWith(draft.name) !== typedName ? calledWith(draft.name) : null;
    const entry = openId ? byId.get(openId) : undefined;
    const content = entry ? tileContent(entry, now, "admin", timezone) : null;
    const onBoards = isNew ? [] : boardsShowing(draft.id, settings.widgets, settings.boards);
    const summaries = integrationSummaries(draft, onBoards, isNew ? [] : boardsWithSensors(draft.id, settings.widgets, settings.boards));
    // The pre-3.0 variable still applies to the integration with the type's
    // own id (the one a 2.x config migrated to).
    const legacy = draft.id === draft.type ? meta.legacyEnv : null;
    // What this one stands guard over (Gluetun and the qBittorrent behind
    // it, #205): the candidates, and the one in effect.
    const guardable = meta.guards ? integrations.filter((i) => i.type === meta.guards) : [];
    const guarded = guardedBy(draft, integrations);
    // Sonarr's and Radarr's inbound webhooks pass on health issues (#204),
    // and downloads that fail or need someone (#1398), too: with a switch
    // here on as well, each would arrive twice. Each has its own (#801), or
    // the one its type had before.
    const inbound = settings.settings.webhooks;
    const relayedHealth =
      (draft.type === "sonarr" || draft.type === "radarr") && inbound.enabled && (draft.webhook ?? inbound[draft.type]).enabled;
    const place = ordered.findIndex((i) => i.id === draft.id);
    const swap = (by: number) => void move(place, place + by);
    // The key or password the service turned down, while it's still the
    // one in the field (#975), and what was stored before it. A new one's
    // (#1083) too. Either while the form asks the same service with it.
    const turnedDown =
      refused?.id === draft.id && (refused.field === "url" ? draft.url.trim() : draft[refused.field]) === refused.value && refused.asked === askedOf(draft, refused.field)
        ? refused
        : null;
    const turnedInput = turnedDown && !isSecret(turnedDown.field) ? (turnedDown.field === "url" ? urlInput : userInput) : secretInput;
    const before = turnedDown && !isNew ? (stored?.[turnedDown.field] ?? "") : "";
    // A new address the service doesn't answer at, beside one it does where
    // it refused the sign-in.
    const elsewhere =
      turnedDown?.field === "url" && serviceTrouble(turnedDown.error) !== "refused" ? newAddressSaid(meta.label, turnedDown.error) : null;
    const turnedWhy = !turnedDown || /^Sign-in refused\b/.test(turnedDown.error) ? "" : elsewhere ? elsewhere.why : sayError(turnedDown.error);

    // What a new one starts with. Keyed, so the box keeps the keyboard as the
    // rest of the form comes under it.
    const service = (
      <Fragment key="service">
        {integrations.length >= MAX_INTEGRATIONS && (
          // Said as the form opens, not once it's filled in (Mealie's
          // try-out, #1116).
          <p role="status" className="rounded-lg border border-status-warning/30 bg-status-warning/10 px-3 py-2.5 text-sm text-ink-90">
            {INTEGRATIONS_FULL}
          </p>
        )}
        <ServicePicker
          value={draft.unchosen ? null : draft.type}
          connected={(t) => integrations.filter((i) => i.type === t).length}
          onChoose={(t) => set({ ...blankIntegration(t), name: draft.name, url: draft.url })}
          onApiCard={() => void addApiCard()}
        />
      </Fragment>
    );

    // The user a key belongs to, or a token's ID, beside the key.
    const keyUserField = meta.keyUserHint ? (
      <TextField
        ref={userInput}
        data-field="username"
        label={meta.keyUserLabel ?? "Key's user"}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder={meta.keyUserPlaceholder ?? "truenas_admin"}
        hint={meta.keyUserHint}
        value={draft.username}
        onChange={(e) => set({ ...draft, username: e.target.value })}
      />
    ) : null;

    const sections: EditorSection[] = [
      {
        id: "connection",
        label: "Connection",
        summary: summaries.connection,
        dot: content?.state === "unreachable" ? "bg-status-down" : content?.state === "stale" ? "bg-status-warning-mark" : undefined,
        content: (
          <>
            {isNew && service}
            {!isNew && (
              <ToggleRow
                label="Turned on"
                hint="Off keeps its settings and stops reading from the service."
                checked={draft.enabled}
                onChange={(enabled) => set({ ...draft, enabled })}
              />
            )}
            {entry?.error && draft.enabled && (
              <p role="status" className="rounded-lg border border-status-down/30 bg-status-down/10 px-3 py-2 text-xs text-ink-90">
                {sayError(entry.error)}
              </p>
            )}
            {/* Where to find the address and key this form asks for (#860). */}
            <Hint>
              <Link
                href={integrationDoc(draft.type)}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-ink-80"
              >
                How to connect {meta.label}
                <span className="sr-only"> (opens in a new tab)</span>
              </Link>{" "}
              says where to find its {connectWhat(meta, credentialWord(draft.type))}.
            </Hint>
            <div className="grid gap-4 @[520px]:grid-cols-2">
              <TextField
                label="Name"
                placeholder={calledWith("")}
                value={draft.name}
                maxLength={MAX_INTEGRATION_NAME}
                // The limit said up front, not only once a pasted name is
                // cut (#1173: "…4K Librar"), and that it was, at the limit
                // (#1159: "…Raspberry Pi, t").
                hint={
                  nameCut === draft.id && draft.name.length >= MAX_INTEGRATION_NAME
                    ? `${MAX_INTEGRATION_NAME} characters, the most a name takes: anything past them was left off.`
                    : numbered
                      ? `Another integration is called ${typedName}, so this one shows as ${numbered}.`
                      : `Up to ${MAX_INTEGRATION_NAME} characters. Its tiles show it to everyone who gets them.`
                }
                onPaste={(e) => {
                  const input = e.currentTarget;
                  const kept = input.value.length - ((input.selectionEnd ?? 0) - (input.selectionStart ?? 0));
                  pasting.current = true;
                  setNameCut(kept + e.clipboardData.getData("text").length > MAX_INTEGRATION_NAME ? draft.id : null);
                }}
                onChange={(e) => {
                  if (!pasting.current) setNameCut(null);
                  pasting.current = false;
                  set({ ...draft, name: e.target.value });
                }}
              />
              <TextField
                ref={urlInput}
                data-field="address"
                label={meta.urlLabel}
                placeholder={meta.placeholder}
                inputMode="url"
                autoCapitalize="off"
                spellCheck={false}
                hint={
                  meta.httpWarning && isPlainHttp(draft.url) ? <span className="text-status-warning">{meta.httpWarning}</span> : undefined
                }
                value={draft.url}
                onChange={(e) => set({ ...draft, url: e.target.value })}
              />
            </div>
            {meta.credentials === "userPass" ? (
              <div className="grid gap-4 @[520px]:grid-cols-2">
                <TextField
                  ref={userInput}
                  data-field="username"
                  label={meta.usernameLabel ?? "Username"}
                  type={meta.usernameLabel === "Email" ? "email" : "text"}
                  autoComplete="off"
                  value={draft.username}
                  onChange={(e) => set({ ...draft, username: e.target.value })}
                />
                <SecretField
                  ref={secretInput}
                  label={meta.passwordLabel ?? "Password"}
                  value={draft.password}
                  stored={stored?.password === SECRET_PLACEHOLDER}
                  onChange={(password) => set({ ...draft, password })}
                />
                {meta.signInHint && (
                  <div className="@[520px]:col-span-2">
                    <Hint>{meta.signInHint}</Hint>
                  </div>
                )}
              </div>
            ) : meta.credentials === "none" ? (
              // Nothing to sign in with (a Docker socket proxy, #650): what
              // the proxy needs set, and where the host's ports are reached.
              <>
                {meta.signInHint && <Hint>{meta.signInHint}</Hint>}
                {meta.portsHostHint && (
                  <TextField
                    label="Address of its published ports"
                    placeholder="192.168.1.10"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    hint={meta.portsHostHint}
                    value={draft.portsHost ?? ""}
                    onChange={(e) => set({ ...draft, portsHost: e.target.value })}
                  />
                )}
              </>
            ) : meta.keyUserHint ? (
              // The key and the user it belongs to (TrueNAS, #230), or a
              // token's ID and then its secret, as Proxmox VE shows them
              // (#651).
              <div className="grid gap-4 @[520px]:grid-cols-2">
                {meta.keyUserFirst && keyUserField}
                <SecretField
                  ref={secretInput}
                  label={meta.keyLabel ?? "API key"}
                  value={draft.apiKey}
                  stored={stored?.apiKey === SECRET_PLACEHOLDER}
                  hint={meta.keyHint}
                  onChange={(apiKey) => set({ ...draft, apiKey })}
                />
                {!meta.keyUserFirst && keyUserField}
              </div>
            ) : (
              <SecretField
                ref={secretInput}
                label={meta.keyLabel ?? "API key"}
                value={draft.apiKey}
                stored={stored?.apiKey === SECRET_PLACEHOLDER}
                hint={meta.keyHint}
                onChange={(apiKey) => set({ ...draft, apiKey })}
              />
            )}
            {meta.guards && (
              <SelectField
                label={`${SERVICE_META[meta.guards].label} behind it`}
                value={guarded?.id ?? ""}
                onChange={(e) => set({ ...draft, guards: e.target.value || GUARDS_NOTHING })}
                hint={
                  guardable.length === 0
                    ? `Connect a ${SERVICE_META[meta.guards].label} and it is watched from here: its page and its alerts say when it moves data without the VPN.`
                    : `The one whose traffic runs through this tunnel. ${meta.label} then says when it moves data while the tunnel is down, or from an address that isn't the VPN's.`
                }
              >
                {guardable.map((i) => (
                  <option key={i.id} value={i.id}>
                    {labels[i.id]}
                  </option>
                ))}
                <option value="">None</option>
              </SelectField>
            )}
            {meta.insecureTls && (
              <ToggleRow
                label="Allow self-signed certificate"
                hint={
                  meta.insecureTlsHint ??
                  "Skip checking its HTTPS certificate. Leave off unless the service uses a certificate of its own making (self-signed)."
                }
                checked={draft.allowInsecureTls}
                onChange={(allowInsecureTls) => set({ ...draft, allowInsecureTls })}
              />
            )}
            {turnedDown && (
              // Said where the key was typed, and at once (#975): the
              // footer's "Couldn't save" was easy to miss beside it. A new
              // one's the same (#1083), with "Couldn't add".
              <div role="alert" className="rounded-lg border border-status-down/30 bg-status-down/10 px-3 py-2.5 text-sm text-ink-90">
                <p className="[overflow-wrap:anywhere]">
                  <strong className="font-semibold">
                    {elsewhere
                      ? `The new address ${elsewhere.lead}`
                      : turnedDown.field !== "url"
                        ? `${label} refused the ${isNew ? "" : "new "}${heldWord(draft.type, turnedDown.field)}`
                        : `${label} refused the sign-in at the new address`}
                  </strong>
                  {/* The lighter integrations' own "Sign-in refused — check
                      the API token" says the heading again (Mealie's
                      try-out, #1116): said once. */}
                  {turnedWhy === "" ? "." : `: ${turnedWhy}${/[.?!]$/.test(turnedWhy) ? "" : "."}`}{" "}
                  {isNew ? (
                    NOT_ADDED
                  ) : (
                    <>
                      It isn&apos;t saved
                      {before !== "" ? `, so ${label} is still read ${turnedDown.field === "url" ? "at" : turnedDown.field === "username" ? "as" : "with"} the ${heldWord(draft.type, turnedDown.field)} before${isSecret(turnedDown.field) && stored?.url !== draft.url.trim() ? ", at the address before" : ""}` : ""}.
                    </>
                  )}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {before !== "" && (
                    <button
                      type="button"
                      onClick={() => {
                        set({ ...draft, [turnedDown.field]: before });
                        turnedInput.current?.focus();
                      }}
                      className={buttonClasses("ghost", "sm")}
                    >
                      Put back the {heldWord(draft.type, turnedDown.field)} before
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      accepted.current = { id: draft.id, field: turnedDown.field, value: turnedDown.value, asked: turnedDown.asked };
                      // Once added, the editor closes and the new card
                      // takes the keyboard; once saved, the alert goes,
                      // so the field takes it.
                      if (isNew) {
                        void editor.addNow();
                        return;
                      }
                      editor.saveNow();
                      turnedInput.current?.focus();
                    }}
                    className={buttonClasses("ghost", "sm")}
                  >
                    {isNew ? "Add it anyway" : "Save it anyway"}
                  </button>
                </div>
              </div>
            )}
            <IntegrationTest
              service={draft.type}
              integration={draft.id}
              url={draft.url}
              username={draft.username}
              password={draft.password}
              apiKey={draft.apiKey}
              allowInsecureTls={draft.allowInsecureTls}
              // A key or password it turned down is the form's to say, once,
              // by the field, and isn't sent again by Connect or a save: each
              // send is another failed sign-in (#651's try-out). Any other
              // answer ends a refusal said before: the service may have been
              // given the key in between (#651's review).
              refusedHere={turnedDown !== null}
              onAnswer={(error, sent) => {
                // What it said can start or end a key's hold, as a key
                // turned down isn't sent again (#1167's review).
                const recheck = () => {
                  if (!isNew) editor.recheck();
                };
                if (error === null) {
                  setRefused((r) => (r?.id === draft.id ? null : r));
                  recheck();
                  return false;
                }
                const asked = integrationPayload({ ...draft, ...sent });
                const field = SECRET_KEYS.find((k) => typedIn(asked[k]));
                if (!field) return false;
                setRefused({ id: draft.id, field, value: asked[field], error, asked: askedOf(asked, field) });
                recheck();
                // Said by the field only while the field still holds what was
                // sent: typed over during a slow test, the alert there wouldn't
                // show, and Test connection says it itself.
                const now = latestDraft.current;
                return !!now && now.id === draft.id && now[field] === asked[field] && askedOf(now, field) === askedOf(asked, field);
              }}
            />
            {meta.credentials !== "none" && (
              <Hint>
                A {credentialWord(draft.type)} is stored
                encrypted and never shown again{isNew ? "" : "; leave the field blank to keep the one saved"}. Any field can name an environment variable instead: write{" "}
                {/* A long name breaks where it must: on a phone it ran off the editor's edge (#916). */}
                <code className="[overflow-wrap:anywhere]">{`\${${envVariableExample(label, draft.type, meta.credentials)}}`}</code> and set that
                variable for the container.
                {legacy && <> The {legacy} variable, if set, wins over this field.</>}
              </Hint>
            )}
            <OpensAtField
              key={draft.id}
              meta={meta}
              isNew={isNew}
              address={draft.url}
              value={draft.openUrl ?? ""}
              at={placeOf({ ...draft, openUrl: undefined })}
              apps={items.apps}
              onChange={(openUrl) => set({ ...draft, openUrl })}
            />
          </>
        ),
      },
    ];
    if (!meta.alertConditions) {
      // Nothing of its own to alert on: an Alerts tab that says so, where
      // there was none and nothing said why (#916).
      sections.push({
        id: "alerts",
        label: "Alerts",
        summary: "None to set",
        content: (
          <Hint>
            {meta.label} reports nothing here to alert on. To hear when it can&apos;t be reached, give it an{" "}
            <Link href="/admin/apps" className="underline underline-offset-2 hover:text-ink-80">
              app
            </Link>{" "}
            whose uptime check watches the same address.
          </Hint>
        ),
      });
    } else {
      sections.push({
        id: "alerts",
        label: "Alerts",
        summary: summaries.alerts,
        content: (
          <div role="group" aria-labelledby="integration-alert-on" className="flex flex-col gap-3">
            <span id="integration-alert-on" className={fieldLabelClasses}>
              Send an alert when
            </span>
            {meta.alertConditions.map((c) => {
              const on = draft.alertOn?.includes(c.id) ?? false;
              return (
                <Fragment key={c.id}>
                  <ToggleRow
                    label={c.label}
                    hint={c.hint}
                    checked={on}
                    onChange={(next) => {
                      const rest = (draft.alertOn ?? []).filter((id) => id !== c.id);
                      const alertOn = next ? [...rest, c.id] : rest;
                      set({ ...draft, alertOn: alertOn.length > 0 ? alertOn : undefined });
                    }}
                  />
                  {on && c.after && (
                    <NumberRow
                      label={c.after.label}
                      min={c.after.min}
                      max={c.after.max}
                      value={alertAfterMinutes(draft, c.id)}
                      onChange={(minutes) => set({ ...draft, alertAfter: { ...draft.alertAfter, [c.id]: minutes } })}
                    />
                  )}
                  {on && c.over && (
                    <NumberRow
                      label={c.over.label}
                      min={c.over.min}
                      max={c.over.max}
                      value={alertOverCount(draft, c.id)}
                      onChange={(count) => set({ ...draft, alertOver: { ...draft.alertOver, [c.id]: count } })}
                    />
                  )}
                </Fragment>
              );
            })}
            {relayedHealth && (
              <p className="rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-xs text-ink-70">
                {meta.label}&apos;s{" "}
                <Link href="/admin/webhooks" className="underline underline-offset-2 hover:text-ink-90">
                  inbound webhook
                </Link>{" "}
                is on, and passes on its health issues, and downloads that fail or need you, as they happen. With a
                switch above on as well, you may hear of the same thing twice.
              </p>
            )}
            <Hint>
              A warning, then a cleared warning when it&apos;s over, through your{" "}
              <Link href="/admin/alerts" className="underline underline-offset-2 hover:text-ink-80">
                alert channels
              </Link>
              . Read from the service once a minute; while the service can&apos;t be reached these send nothing. To hear
              of that, give it an app whose uptime check watches the same address.
              {draft.type === "seerr" && (
                <>
                  {" "}To hear of each new request, turn on its{" "}
                  <Link href="/admin/webhooks" className="underline underline-offset-2 hover:text-ink-80">
                    inbound webhook
                  </Link>
                  .
                </>
              )}
            </Hint>
            {settings.settings.siteUrl.trim() === "" && (
              <Hint>
                They have no link to press: for one to {meta.label}&apos;s page here, set the Site address under{" "}
                <Link href="/admin/general" className="underline underline-offset-2 hover:text-ink-80">
                  General
                </Link>
                .
              </Hint>
            )}
          </div>
        ),
      });
    }
    sections.push({
      id: "dashboard",
      label: "Page and tile",
      summary: summaries.dashboard,
      content: (
        <>
          {meta.offlineAllowed && (
            <NumberRow
              label="Devices allowed offline"
              hint="This many of its devices can be offline before its tile, the Overview and its alert call it trouble. For Wi-Fi cameras and other gear that comes and goes."
              min={0}
              max={MAX_OFFLINE_ALLOWED}
              value={draft.offlineAllowed ?? 0}
              onChange={(offlineAllowed) => set({ ...draft, offlineAllowed })}
            />
          )}
          {meta.actions && (
            <ToggleRow
              label="Allow actions from the dashboard"
              hint={
                twoFactorEnabled
                  ? `Off by default: its page stays read-only. When on, admins with two-factor authentication can act on this service from its page. Every action is logged.${meta.actionsHint ? ` ${meta.actionsHint}` : ""}`
                  : (
                      <>
                        Needs two-factor authentication on your own account: turn it on under{" "}
                        <Link href="/account?section=sign-in" className="underline underline-offset-2 hover:text-fg">
                          My account → Sign-in
                        </Link>
                        , or sign in with a passkey. Until then you can turn actions off here, but not on, and can&apos;t run them.
                        {meta.actionsHint ? ` ${meta.actionsHint}` : null}
                      </>
                    )
              }
              checked={draft.allowActions}
              disabled={!twoFactorEnabled && !draft.allowActions}
              onChange={(allowActions) => set({ ...draft, allowActions })}
            />
          )}
          <div role="group" aria-label="As a tile on a board" className="flex flex-col gap-2.5 text-sm">
            <span className={fieldLabelClasses}>As a tile on a board</span>
            {isNew ? (
              <p className="text-ink-70">Add it first; then it can go on a board from here.</p>
            ) : (
              <>
                {tileBoards(draft.id, settings.widgets, settings.boards).map((b) => (
                  <ToggleRow
                    key={b.id}
                    label={`Show on the ${b.name} board`}
                    hint={tileReach(b.who, b.wall, b.shared, permissions ? reachOf(permissions, "counts") : undefined)}
                    checked={b.shown || makingTiles.has(`${draft.id} ${b.id}`)}
                    onChange={(on) => void setTile(draft.id, b.id, on)}
                  />
                ))}
                <Hint>
                  {/* Its name too, to whoever gets it (#1165's try-outs: "Grandma's Plex on the old Dell" reached a visitor). */}
                  A tile at the end of the board, as its card here, named as above. Set to Members or Everyone, others get it too, name and all, each
                  with what they have under{" "}
                  <Link href="/admin/people?view=permissions" className="underline underline-offset-2 hover:text-ink-80">
                    Permissions
                  </Link>
                  : counts and states, and a few safe details such as what&apos;s playing.
                  Who sees it, and its width and place, are on{" "}
                  <Link href="/admin/boards" className="underline underline-offset-2 hover:text-ink-80">
                    Boards &amp; widgets
                  </Link>
                  {LISTING_IDS.includes(draft.type) ? ", and so is showing it as a list." : "."}
                </Hint>
              </>
            )}
          </div>
          {!isNew && ordered.length > 1 && (
            <div className="flex flex-col gap-1.5 text-sm">
              <span className={fieldLabelClasses}>Its place among your services</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => swap(-1)} disabled={place <= 0} className={buttonClasses("ghost", "sm")}>
                  Move earlier
                </button>
                <button
                  type="button"
                  onClick={() => swap(1)}
                  disabled={place === ordered.length - 1}
                  className={buttonClasses("ghost", "sm")}
                >
                  Move later
                </button>
                <span className="text-xs text-ink-50">
                  {place + 1} of {ordered.length}
                </span>
              </div>
            </div>
          )}
        </>
      ),
    });

    // With no service chosen there's nothing else to ask for, or to say.
    const shownSections: EditorSection[] = draft.unchosen
      ? [{ id: "connection", label: "Connection", summary: "No service chosen", content: <>{service}</> }]
      : sections;

    return (
      <InPlaceEditor
        label={isNew ? "Connect a service" : `Configure ${label}`}
        icon={
          draft.unchosen ? (
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-ink-60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M12 5v14 M5 12h14" />
            </svg>
          ) : (
            <Icon icon={meta.icon} name={meta.label} size={24} />
          )
        }
        // What it will be called once typed, as its messages say (#1099).
        title={draft.unchosen ? "New service" : isNew ? draft.name.trim() || `New ${meta.label}` : label}
        statusLine={
          isNew ? (
            "It gets a card once connected."
          ) : (
            <>
              {content && (
                <LiveDot
                  state={content.state === "stale" ? "stale" : content.state === "live" ? "live" : "unreachable"}
                  warn={!!entry && worthALook(entry, now)}
                  // Red as its card's dot is (#936).
                  alert={content.alert === true}
                />
              )}
              <span className="truncate">
                {label === meta.label ? meta.tagline : `${meta.label} · ${meta.tagline}`}
                {hostOf(draft.url) ? ` · ${hostOf(draft.url)}` : ""}
              </span>
            </>
          )
        }
        listName="Integrations"
        noun="service"
        addLabel="Connect"
        deleteLabel="Disconnect"
        state={state}
        elsewhere={editor.elsewhere}
        adding={editor.adding}
        section={shownSections.some((s) => s.id === editor.section) ? editor.section : "connection"}
        onSection={editor.setSection}
        onClose={editor.requestClose}
        onSaveNow={editor.saveNow}
        onAdd={() => void editor.addNow()}
        onDelete={target.kind === "item" ? () => void disconnect(target.id) : undefined}
        onKeepEditing={editor.keepEditing}
        onDiscard={editor.discard}
        sections={shownSections}
      />
    );
  }

  const connectOne = (
    <button type="button" data-new-item="" onClick={(e) => open({ kind: "new" }, e.currentTarget)} className={buttonClasses("primary", "sm")}>
      Connect a service
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <div data-steps-aside className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* The freshness read: live, and how long ago the last refresh came
            back. Its room is there from the start: on a phone it put the
            button on a line of its own a moment after the page came, and the
            list went down with it (#1427). */}
        <span className={`page-control inline-flex shrink-0 items-center gap-2 rounded-full border border-fg/10 bg-fg/5 px-3 py-1 text-xs whitespace-nowrap ${updatedAt === null || now === null ? "invisible" : ""}`}>
          <LiveDot state={updatedAt !== null && now !== null && now - updatedAt > 3 * REFRESH_MS ? "stale" : "live"} />
          <span className="font-medium text-ink-80">Live</span>
          <span className="text-ink-50">· updated {sinceLabel(updatedAt !== null && now !== null ? now - updatedAt : 0)}</span>
        </span>
        <span className="flex-1" />
        {cards.length > 0 && (
          <div role="group" aria-label="Show" {...viewRove.props} className="flex flex-wrap gap-1">
            {viewRove.hint}
            {(
              [
                ["all", "all", `All ${cards.length}`],
                ["problems", "problems", `Problems ${problems}`],
                // The ones a deck total adds up, while they're shown (#797).
                ...(typeof view === "object"
                  ? [["sums", view, `${view.label} ${cards.filter((c) => view.ids.includes(c.integration.id)).length}`] as const]
                  : []),
              ] as const
            ).map(([id, to, text]) => (
              <button
                key={id}
                type="button"
                data-rove-item
                aria-pressed={view === to}
                onClick={() => {
                  setView(to);
                  setPinned(null);
                }}
                // Drawn as chosen as it's said to be: a total's chip is its
                // view, not its key, and was drawn as not chosen.
                className={`page-control marks-chosen min-h-11 min-w-11 rounded-full border px-2.5 py-1 text-xs transition-colors md:not-pointer-coarse:min-h-0 md:not-pointer-coarse:min-w-0 ${
                  view === to ? "border-fg/25 bg-fg/10 font-medium text-fg" : "border-fg/10 text-ink-70 hover:bg-fg/5 hover:text-fg"
                }`}
              >
                {text}
              </button>
            ))}
          </div>
        )}
        {connectOne}
      </div>

      {/* A new one's form under the button that opened it, not under every
          card, some 2,500px down on a full page (#881). */}
      {target?.kind === "new" && editorNode}

      <div data-steps-aside>
        <CommandDeck snapshot={live} now={now} onShowProblems={showProblems} onShowSums={showSums} />
      </div>

      {/* The cards, up to three across (the admin's own width allows no
          more). The editor a card opens follows it
          in the markup and spans every column; the grid is dense, so the
          cards after it fill the rest of the opened card's row and the editor
          sits under that row, whatever the column count. */}
      <section aria-labelledby="integration-cards" className="@container scroll-mt-20">
        {/* Shown once the cards are filtered (#1100): the chips above may be
            scrolled away after a total's jump, so it says what's shown here,
            with the way back to all of them. */}
        <div className={view === "all" ? "contents" : "mb-3 flex flex-wrap items-center gap-x-3 gap-y-1"}>
          <h2 id="integration-cards" ref={cardsHeading} tabIndex={-1} className={view === "all" ? "sr-only outline-none" : "text-base font-semibold text-ink-90 outline-none"}>
            {view === "problems" ? "Problems" : view === "all" ? "Services" : view.label}
          </h2>
          {view !== "all" && (
            <>
              <span className="text-sm text-ink-50">
                {cards.filter(inView).length} of {cards.length}
                {view === "problems" && looks > 0 && looks < problems && ` · ${looks} only worth a look`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setView("all");
                  setPinned(null);
                  // The button goes with the filter: the keyboard stays here.
                  requestAnimationFrame(() => cardsHeading.current?.focus({ preventScroll: true }));
                }}
                className={buttonClasses("ghost", "sm")}
              >
                Show all
              </button>
            </>
          )}
        </div>
        {cards.length === 0 && target?.kind !== "new" && (
          <EmptyState inset title="No services yet" action={connectOne}>
            Connect one, and what it reports is here and can go on your boards.
          </EmptyState>
        )}
        {cards.length > 0 && shown.length === 0 && (
          <p className="rounded-[var(--surface-radius)] border border-dashed border-fg/15 px-5 py-6 text-sm text-ink-60">
            {view === "problems" ? "Nothing needs attention." : "None of these is connected now."}
          </p>
        )}
        <div ref={gridRef} className="grid grid-flow-row-dense grid-cols-1 gap-3 @[40rem]:grid-cols-2 @[60rem]:grid-cols-3">
          {display.map(({ integration: i, entry, content }) => {
            const label = labels[i.id];
            const isOpen = i.id === openId;
            const dim = !content || content.state === "disabled" || content.state === "unconfigured";
            const index = shown.findIndex((c) => c.integration.id === i.id);
            return (
              <Fragment key={i.id}>
                <article
                  aria-label={label}
                  data-card={i.id}
                  data-row={i.id}
                  // On a phone the open editor is the page; its own card
                  // steps aside with the rest.
                  data-steps-aside
                  className={`glass-card flex flex-col [--surface-lift:0px] ${
                    isOpen ? "border-[color-mix(in_srgb,var(--accent-from)_45%,transparent)]" : ""
                  } ${dim ? "[--surface-bg:transparent] [--surface-border-style:dashed] [--surface-shadow:0_0_transparent]" : ""} ${
                    drag?.id === i.id ? "opacity-40" : ""
                  }`}
                >
                  <CardFace label={label} content={content} />
                  <div className="flex items-center gap-2 border-t border-fg/10 px-3 py-2">
                    {canDrag && (
                      // Not a button: the keyboard moves a card from its
                      // editor, so the grip is only for a pointer.
                      <span
                        aria-hidden
                        title="Drag to move"
                        data-grip
                        onPointerDown={(e) => pointer.begin(e, i.id, index, e.currentTarget.closest<HTMLElement>("[data-card]"))}
                        className="-ml-1 inline-flex h-7 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-ink-50 transition-colors hover:bg-fg/5 hover:text-fg"
                      >
                        <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor">
                          <circle cx="2.5" cy="3" r="1.4" />
                          <circle cx="7.5" cy="3" r="1.4" />
                          <circle cx="2.5" cy="8" r="1.4" />
                          <circle cx="7.5" cy="8" r="1.4" />
                          <circle cx="2.5" cy="13" r="1.4" />
                          <circle cx="7.5" cy="13" r="1.4" />
                        </svg>
                      </span>
                    )}
                    {editor.flashId === i.id && (
                      <span role="status" className="saved-tag text-xs font-semibold text-status-up">
                        Saved
                      </span>
                    )}
                    <span className="flex-1" />
                    {entry?.configured && (
                      <Link href={integrationPath(i.id)} aria-label={`Open ${label}`} className={buttonClasses("ghost", "sm")}>
                        Open
                      </Link>
                    )}
                    <button
                      type="button"
                      data-row-open
                      aria-label={isOpen ? `Close ${label}` : `Configure ${label}`}
                      aria-expanded={isOpen}
                      onClick={(e) => configure(i.id, e.currentTarget.closest("[data-card]"))}
                      className={buttonClasses("ghost", "sm")}
                    >
                      {isOpen ? "Close" : "Configure"}
                    </button>
                  </div>
                </article>
                {isOpen && <div className="col-span-full">{editorNode}</div>}
              </Fragment>
            );
          })}
        </div>
        {drag && dragged && (
          <DragGhost
            drag={drag}
            label={labels[dragged.integration.id]}
            node={
              <div className="glass-card flex h-full flex-col [--surface-lift:0px]">
                <CardFace label={labels[dragged.integration.id]} content={dragged.content} />
              </div>
            }
          />
        )}
      </section>

    </div>
  );
}

// What a card shows of its service: its live reading, or a wait for the first.
function CardFace({ label, content }: { label: string; content: ReturnType<typeof tileContent> | null }) {
  return content ? (
    <Complication bare label={label} {...content} />
  ) : (
    <Complication bare label={label} state="unconfigured" center="…" caption="" lines={["Waiting for its first reading"]} />
  );
}
