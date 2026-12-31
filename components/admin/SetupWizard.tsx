"use client";

// The first-run setup (#304): five short, skippable steps after the first
// admin sign-in on a fresh install — where you are, your first apps, status
// checks and alerts, two-factor authentication (#367), a theme. Each step saves ordinary config through the
// usual admin APIs, so everything stays editable in the admin (or
// config.yaml) afterwards. Moving on records the step reached
// (settings.setupStep), so a reload or a sign-out resumes there (#681).
// Finishing or skipping records settings.setupComplete and the setup never
// shows again.
import { noteSkipped } from "./SetupSkipped";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { Settings } from "@/lib/schema";
import { alertChannelSchema, type AlertType } from "@/lib/schema";
import { DEFAULT_THEME_NAME, packByRef, packDesign, packKey, packLightAccents, packScene, packWallpaper, type ThemePack } from "@/lib/theme";
import { packType, recordOwnType, siteOwnType } from "@/lib/theme-schedule";
import { ThemeTile } from "@/components/theme-builder/ThemeTile";
import { useWornType } from "@/components/theme-builder/wornType";
import { PackPreview } from "@/components/theme-builder/PackPreview";
import { SETUP_STEPS, appNameFromUrl, parsePasted } from "@/lib/setup";
import { addressKey } from "@/lib/discovery";
import CitySearch from "./CitySearch";
import TwoFactor from "./TwoFactor";
import ReauthDialog from "./ReauthDialog";
import { Button, Hint, SelectField, TextArea, TextField, ToggleRow, fieldLabelClasses } from "./ui";
import { saveSettingsPatch } from "./settingsApi";
import { ADMIN_HOME, adminPage } from "@/lib/admin-nav";
import { settingsCardId } from "@/lib/nav";

// Where finishing the last step goes.
const SETUP_DONE = "/?setup=done";
import { NO_ZONES, getBrowserZones, subscribeZonesNever } from "./settings/zones";
import { UP_OK } from "./apps/appDraft";
import { CHOSEN } from "@/components/ChipGroup";
import { useRovingFocus } from "@/components/useRovingFocus";

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const STEPS = SETUP_STEPS;

// The example config's apps, for "start from a few examples": placeholders to
// point at your own services later, unmonitored until you do.
const EXAMPLE_APPS = [
  { name: "File Storage", subtitle: "Nextcloud", url: "https://files.example.com", icon: "nextcloud" },
  { name: "Password Manager", subtitle: "Vaultwarden", url: "https://vault.example.com", icon: "vaultwarden" },
  { name: "Media Server", subtitle: "Jellyfin", url: "https://media.example.com", icon: "jellyfin" },
  { name: "Photos", subtitle: "PhotoPrism", url: "https://photos.example.com", icon: "photoprism" },
  { name: "Service Status", subtitle: "Uptime Kuma", url: "https://status.example.com", icon: "uptime-kuma" },
  { name: "Web Search", subtitle: "SearXNG", url: "https://search.example.com", icon: "searxng" },
];

// In the order they're offered: what someone new has an address for first.
// "A JSON webhook" was the one chosen, which said nothing to them.
const ALERT_LABELS: Record<AlertType, string> = {
  discord: "Discord",
  slack: "Slack",
  ntfy: "ntfy",
  generic: "A JSON webhook",
};
const ALERTS_OFFERED = Object.keys(ALERT_LABELS) as AlertType[];

// An app that's here already, for the apps step: its name, and its address as
// addressKey compares one.
export type AppHere = { name: string; address: string };

type StepProps = {
  settings: Settings;
  // Save this step and move on; resolves to an error message, or null.
  onSave: (save: () => Promise<void>) => Promise<void>;
  saving: boolean;
  // Finish here and open the importer (#740): the admin's pages send a
  // setup that isn't finished back to it.
  onImport: () => void;
};

// How this tab's steps were left, kept for a reload.
const LEFT_KEY = "ctrlcenter:setup-left";

function readLeft(): Record<number, "done" | "skipped"> | null {
  try {
    const kept: unknown = JSON.parse(window.sessionStorage.getItem(LEFT_KEY) ?? "null");
    if (!kept || typeof kept !== "object") return null;
    return Object.fromEntries(Object.entries(kept).filter(([, how]) => how === "done" || how === "skipped"));
  } catch {
    return null;
  }
}

function keepLeft(left: Record<number, "done" | "skipped"> | null) {
  try {
    if (left) window.sessionStorage.setItem(LEFT_KEY, JSON.stringify(left));
    else window.sessionStorage.removeItem(LEFT_KEY);
  } catch {
    // Blocked storage: the list says neither after a reload.
  }
}

// The importer's card, on the Backup page.
const IMPORTER = `${adminPage("backup").href}#${settingsCardId("Bring in from another dashboard")}`;

export default function SetupWizard({
  settings,
  packs,
  twoFactorEnabled,
  apps = [],
}: {
  settings: Settings;
  packs: ThemePack[];
  twoFactorEnabled: boolean;
  // Those an earlier visit to the setup added.
  apps?: readonly AppHere[];
}) {
  const router = useRouter();
  const [step, setStep] = useState(Math.min(settings.setupStep ?? 0, STEPS.length - 1));
  // The steps come to so far stay on the page, out of sight, as they were
  // left: drawn again, Back offered two-factor once it was on (#384) and put
  // Default over the theme picked (#1308), and what was saved or pasted was as
  // the page had loaded (#1371).
  const [seen, setSeen] = useState<readonly number[]>([step]);
  if (!seen.includes(step)) setSeen([...seen, step]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const reached = useRef(settings.setupStep);
  // How each step was left on this visit, saved or skipped, for the step
  // list: a skipped step read "(done)" (#871, #910). One passed on an
  // earlier visit isn't known, and says neither.
  const [left, setLeft] = useState<Record<number, "done" | "skipped">>({});

  // Each new step's heading takes focus, so a screen reader hears where it is.
  // Opened, it does when focus is on nothing: Continue setup on the home
  // page left it there, a link that had gone (#910).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      if (document.activeElement === null || document.activeElement === document.body) headingRef.current?.focus({ preventScroll: true });
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  // The list's words outlast a reload in this tab (#1400).
  useEffect(() => {
    const kept = readLeft();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of browser storage after mount
    if (kept) setLeft((was) => ({ ...kept, ...was }));
  }, []);
  useEffect(() => {
    if (Object.keys(left).length > 0) keepLeft(left);
  }, [left]);

  async function finish(to: string) {
    setSaving(true);
    setError(null);
    try {
      await saveSettingsPatch({ setupComplete: true }, { fallback: "Couldn't finish the setup" });
      keepLeft(null);
      // Skipped whole, the Overview offers the way back (#1400).
      if (to === ADMIN_HOME) noteSkipped(reached.current ?? 0);
      router.push(to);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't finish the setup");
      setSaving(false);
    }
  }

  // The setup ends on the dashboard it made (#687), with a word on where the
  // admin is. Skipping it altogether goes to the Overview (#591): someone
  // who'd rather set things up by hand.
  const next = (how: "done" | "skipped") => (step === STEPS.length - 1 ? finish(SETUP_DONE) : advance(step + 1, how));

  // Record the step reached before showing it, so leaving now comes back
  // here. Going Back records nothing: the furthest step is where it resumes.
  async function advance(to: number, how: "done" | "skipped") {
    setSaving(true);
    setError(null);
    try {
      if (to > (reached.current ?? -1)) {
        await saveSettingsPatch({ setupStep: to }, { fallback: "Couldn't save your progress" });
        reached.current = to;
      }
      // Saved once, it stays saved though skipped after Back.
      setLeft((was) => ({ ...was, [step]: was[step] === "done" ? "done" : how }));
      setStep(to);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save your progress");
    }
    setSaving(false);
  }

  async function onSave(save: () => Promise<void>) {
    setSaving(true);
    setError(null);
    try {
      await save();
      setSaving(false);
      await next("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that");
      setSaving(false);
    }
  }

  const props: StepProps = { settings, onSave, saving, onImport: () => void finish(IMPORTER) };

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-6 px-6 pt-12 pb-24">
      <ReauthDialog />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Set up CtrlCenter</h1>
          <p className="mt-1 text-sm text-ink-60">
            A few quick choices to get your dashboard going. Skip anything — it&apos;s all in the admin later.
          </p>
        </div>
        <Button variant="ghost" type="button" disabled={saving} onClick={() => finish(ADMIN_HOME)}>
          Skip setup
        </Button>
      </div>

      <ol className="flex gap-2" aria-label="Setup steps">
        {STEPS.map((name, i) => (
          <li key={name} className="flex-1">
            <span
              aria-current={i === step ? "step" : undefined}
              className={`block h-1.5 rounded-full ${i <= step ? "bg-[var(--accent-from)]" : "bg-fg/15"}`}
            />
            <span className="sr-only">
              {name}
              {i < step && left[i] ? ` (${left[i]})` : ""}
            </span>
          </li>
        ))}
      </ol>

      <section aria-labelledby="setup-step-title" className="glass-card flex flex-col gap-5 p-6">
        <div>
          <p className="text-xs font-medium tracking-wide text-ink-55 section-label">
            Step {step + 1} of {STEPS.length}
          </p>
          <h2 id="setup-step-title" ref={headingRef} tabIndex={-1} className="mt-1 text-xl font-semibold outline-none">
            {STEPS[step]}
          </h2>
        </div>
        {STEPS.map(
          (name, i) =>
            seen.includes(i) && (
              <div key={name} hidden={i !== step}>
                <StepShown value={i === step}>
                  {i === 0 && <LocationStep {...props} />}
                  {i === 1 && <AppsStep {...props} here={apps} />}
                  {i === 2 && <AlertsStep {...props} />}
                  {i === 3 && <SecurityStep {...props} atFirst={twoFactorEnabled} />}
                  {i === 4 && <ThemeStep {...props} packs={packs} />}
                </StepShown>
              </div>
            )
        )}
        {error && (
          <p role="alert" className="text-sm text-status-down">
            {error}
          </p>
        )}
        {/* On a phone Back and Skip share a row, and the step's own action
            is a row of its own under them (#726); wider, they line up with
            the action at the end. */}
        <div className="grid grid-cols-2 gap-2 border-t border-fg/10 pt-4 sm:flex sm:items-center sm:gap-3">
          {step > 0 && (
            <Button variant="ghost" type="button" disabled={saving} onClick={() => setStep(step - 1)}>
              Back
            </Button>
          )}
          <span aria-hidden className="hidden sm:block sm:flex-1" />
          <Button variant="ghost" type="button" disabled={saving} onClick={() => void next("skipped")} className={step > 0 ? "" : "col-span-2"}>
            {step === STEPS.length - 1 ? "Skip and finish" : "Skip this step"}
          </Button>
          <Button type="submit" form="setup-step" disabled={saving} className="col-span-2">
            {saving ? "Saving…" : step === STEPS.length - 1 ? "Save and finish" : "Save and continue"}
          </Button>
        </div>
      </section>
    </main>
  );
}

// Each step is a form, the one shown with id "setup-step"; the footer's
// primary button submits it.
const StepShown = createContext(false);
// A step's form. Only its own submit saves the step: a dialog inside it is
// portaled to <body> but React passes the dialog's submit up through the
// step all the same, and the two-factor dialog's Activate once moved the
// setup on before its recovery codes showed (#699).
function StepForm({ onSubmit, children }: { onSubmit: () => void; children: React.ReactNode }) {
  return (
    <form
      id={useContext(StepShown) ? "setup-step" : undefined}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (e.target !== e.currentTarget) return;
        onSubmit();
      }}
    >
      {children}
    </form>
  );
}

function LocationStep({ settings, onSave }: StepProps) {
  // The browser's own zone (read after hydration, so the server's can't
  // differ from it), used unless one is typed or was already chosen.
  const detected = useSyncExternalStore(subscribeZonesNever, browserZone, () => "");
  const [timezone, setTimezone] = useState(settings.timezone !== "UTC" ? settings.timezone : "");
  // `name` is the city's, kept with the location (#741); the device's
  // position has none.
  const [place, setPlace] = useState<{ latitude: number; longitude: number; label: string; name: string } | null>(null);
  const [units, setUnits] = useState(settings.weather.units);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const zones = useSyncExternalStore(subscribeZonesNever, getBrowserZones, () => NO_ZONES);

  function locateMe() {
    if (!navigator.geolocation) {
      setLocateError("This browser can't share its location — search for your city instead.");
      return;
    }
    setLocating(true);
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPlace({
          latitude: Math.round(pos.coords.latitude * 1e4) / 1e4,
          longitude: Math.round(pos.coords.longitude * 1e4) / 1e4,
          label: "Your current location",
          name: "",
        });
        setLocating(false);
      },
      () => {
        setLocateError("Couldn't get your location — search for your city instead.");
        setLocating(false);
      },
      { timeout: 10_000 }
    );
  }

  return (
    <StepForm
      onSubmit={() =>
        onSave(() =>
          saveSettingsPatch(
            {
              timezone: timezone.trim() || detected || "UTC",
              weather: {
                units,
                ...(place ? { enabled: true, latitude: place.latitude, longitude: place.longitude, place: place.name } : {}),
              },
            },
            { fallback: "Couldn't save the location" }
          )
        )
      }
    >
      <Hint>
        Used for the weather and for showing times in your time zone. On a first visit, a visitor&apos;s browser asks
        ipwho.is where it roughly is, for weather of its own: turn that off later under Admin → General.
      </Hint>
      <div className="flex flex-col gap-2">
        <span className={fieldLabelClasses}>Where you are</span>
        {/* The city's time zone fills an empty field, and is offered over
            one that differs (#684). */}
        <CitySearch
          label="Where you are"
          onSelect={(latitude, longitude, label, zone) => {
            setPlace({ latitude, longitude, label, name: label });
            if (zone && !timezone.trim()) setTimezone(zone);
          }}
          zone={{ current: timezone.trim() || detected, onUse: setTimezone }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="sm" type="button" disabled={locating} onClick={locateMe}>
            {locating ? "Locating…" : "Use my location"}
          </Button>
          {place && (
            <span className="text-sm text-ink-70" aria-live="polite">
              {place.label} ({place.latitude}, {place.longitude})
            </span>
          )}
        </div>
        {locateError && <p className="text-xs text-status-down">{locateError}</p>}
      </div>
      <TextField
        label="Time zone"
        list="setup-zones"
        value={timezone}
        placeholder={detected || "UTC"}
        onChange={(e) => setTimezone(e.target.value)}
        hint="An IANA name like Europe/Berlin. Leave it empty to use this browser's, shown grayed out."
      />
      <datalist id="setup-zones">
        {zones.map((z) => (
          <option key={z} value={z} />
        ))}
      </datalist>
      <SelectField label="Units" value={units} onChange={(e) => setUnits(e.target.value as typeof units)}>
        <option value="metric">Metric (°C)</option>
        <option value="imperial">Imperial (°F)</option>
      </SelectField>
    </StepForm>
  );
}

async function addApp(app: Record<string, unknown>) {
  let res: Response;
  try {
    res = await fetch("/api/apps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(app),
    });
  } catch {
    throw new Error("Couldn't add the apps");
  }
  if (!res.ok) throw new Error(`Couldn't add ${String(app.name)}`);
}

function AppsStep({ onSave, onImport, saving, here }: StepProps & { here: readonly AppHere[] }) {
  const [text, setText] = useState("");
  const [examples, setExamples] = useState(false);
  // What this step has already added, so a retry after one add fails picks up
  // where it stopped instead of adding the earlier apps a second time (#464).
  const added = useRef(new Set<string>());
  const [count, setCount] = useState(0);
  const { urls: pasted, skipped, names: given, repeated } = parsePasted(text);
  // Added on an earlier visit, whatever it's called there: the setup resumed
  // after this step said nothing of them, and added each a second time.
  const known = (url: string) => {
    const address = addressKey(url);
    return address === null ? undefined : here.find((a) => a.address === address);
  };
  const already = pasted.flatMap((url) => known(url) ?? []);
  const urls = pasted.filter((url) => !known(url));
  const names = urls.map((url) => given[url] ?? appNameFromUrl(url));
  const addOnce = async (key: string, app: Record<string, unknown>) => {
    if (added.current.has(key)) return;
    // Starting on a success or a redirect, as an app added in the editor
    // does (#569).
    await addApp({ expectStatus: UP_OK, ...app });
    added.current.add(key);
  };
  return (
    <StepForm
      onSubmit={() =>
        onSave(async () => {
          const icons = await iconsFor(names);
          try {
            for (const [i, url] of urls.entries()) await addOnce(`url:${url}`, { name: names[i], url, ...(icons[i] ? { icon: icons[i] } : {}) });
            if (examples)
              for (const app of EXAMPLE_APPS) if (!known(app.url)) await addOnce(`example:${app.name}`, { ...app, monitor: false });
          } finally {
            setCount(added.current.size);
          }
        })
      }
    >
      {/* Who will see them, said where they're added (#805): a member's,
          as a new app is (#720), so a signed-out home page isn't a surprise. */}
      <p className="text-sm text-ink-70">Seen by everyone who signs in. Change who sees each one under Apps.</p>
      <TextArea
        label="Paste your apps' addresses"
        rows={5}
        placeholder={"http://jellyfin.lan:8096\nAdGuard Home http://192.168.1.2"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        hint="One per line, with its name before or after it if you like. Without one, each is named after its address, or its port when that's well known, with its icon when the name has one. Rename any of them later."
      />
      <div aria-live="polite" className="flex flex-col gap-1 empty:hidden">
        {urls.length > 0 && (
          <p className="text-sm text-ink-70">
            {urls.length === 1 ? "1 app" : `${urls.length} apps`}: {names.join(", ")}
          </p>
        )}
        {skipped.length > 0 && (
          <p className="text-sm text-ink-60">
            {skipped.length === 1 ? "Skipped, not an address: " : `Skipped ${skipped.length}, not addresses: `}
            {skipped.slice(0, 3).map((t, i) => (
              <span key={i}>
                {i > 0 && ", "}
                <q className="[overflow-wrap:anywhere]">{t.length > 60 ? `${t.slice(0, 60)}…` : t}</q>
              </span>
            ))}
            {skipped.length > 3 && ` and ${skipped.length - 3} more`}
          </p>
        )}
        {/* A line given twice was left out without a word (#871). */}
        {repeated.length > 0 && (
          <p className="text-sm text-ink-60">
            {repeated.length === 1 ? "Listed more than once, added once: " : `${repeated.length} listed more than once, each added once: `}
            {repeated.slice(0, 3).map((t, i) => (
              <span key={t}>
                {i > 0 && ", "}
                <q className="[overflow-wrap:anywhere]">{t.length > 60 ? `${t.slice(0, 60)}…` : t}</q>
              </span>
            ))}
            {repeated.length > 3 && ` and ${repeated.length - 3} more`}
          </p>
        )}
        {already.length > 0 && (
          <p className="text-sm text-ink-60">
            Here already, so not added again: {already.map((a) => a.name).join(", ")}. Change a name later, under Apps.
          </p>
        )}
        {/* Come back to with Back (#1371), or on another visit, it adds none
            a second time. */}
        {here.length + count > 0 && <p className="text-sm text-ink-60">{here.length + count === 1 ? "1 app is" : `${here.length + count} apps are`} added already. Saving again adds only what&apos;s new.</p>}
      </div>
      <ToggleRow
        label="Also add a few examples"
        hint="Nextcloud, Jellyfin, PhotoPrism and friends, at placeholder addresses to change later."
        checked={examples}
        onChange={setExamples}
      />
      {/* For someone moving from another dashboard (#740), who found no way
          to the importer from here. */}
      <div className="flex flex-col items-start gap-2 border-t border-fg/10 pt-4">
        <p className="text-sm text-ink-60">
          Moving from Homepage, Dashy, Homer, Heimdall, Flame or Uptime Kuma? Bring in their apps, bookmarks, checks and
          alert channels from their files instead.
        </p>
        <Button variant="ghost" type="button" disabled={saving} onClick={onImport}>
          Finish setup and open the importer
        </Button>
      </div>
    </StepForm>
  );
}

// An icon for each pasted app, by its name (#685), as the icon set has
// them; none when the server can't say, which is no reason to stop.
async function iconsFor(names: string[]): Promise<string[]> {
  if (names.length === 0) return [];
  const res = await fetch("/api/setup/icons", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ names }),
  }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { icons?: unknown } | null;
  return res?.ok && Array.isArray(body?.icons) ? body.icons.map((i) => (typeof i === "string" ? i : "")) : [];
}

// The channel the alerts step adds. Saving the step again replaces it, as a
// setup resumed after the step (#681) can (#713): two channels of one id
// would share one stored address and one delivery log.
const SETUP_CHANNEL = "setup-webhook";

function AlertsStep({ settings, onSave }: StepProps) {
  const [statusChecks, setStatusChecks] = useState(settings.statusChecks);
  const [format, setFormat] = useState<AlertType>(ALERTS_OFFERED[0]);
  const [url, setUrl] = useState("");
  // Whether one was saved here: emptied after Back, it's taken away again.
  const saved = useRef(false);
  const others = settings.alerts.channels.filter((c) => c.id !== SETUP_CHANNEL);
  return (
    <StepForm
      onSubmit={() =>
        onSave(async () => {
          const to = url.trim();
          await saveSettingsPatch(
            {
              statusChecks,
              ...(statusChecks && to
                ? { alerts: { enabled: true, channels: [...others, alertChannelSchema.parse({ id: SETUP_CHANNEL, type: "webhook", format, url: to })] } }
                : statusChecks && saved.current
                  ? { alerts: { enabled: settings.alerts.enabled, channels: others } }
                  : {}),
            },
            { fallback: "Couldn't save the status settings" }
          );
          if (statusChecks) saved.current = to !== "";
        })
      }
    >
      {/* The alert fields show once checks are on: the hint says so, as
          the step's name promises alerts (#963). */}
      <ToggleRow
        label="Status checks"
        hint="The server checks each app's address and shows whether it's up. Turn them on to choose where alerts go when one goes down, too. Leave off if your apps aren't reachable from it."
        checked={statusChecks}
        onChange={setStatusChecks}
      />
      {statusChecks && (
        <div className="flex flex-col gap-3">
          <Hint>Optionally, get told when an app goes down — more channels (email, Telegram…) are in the admin, on Alerts.</Hint>
          <SelectField label="Send alerts to" value={format} onChange={(e) => setFormat(e.target.value as AlertType)}>
            {ALERTS_OFFERED.map((t) => (
              <option key={t} value={t}>
                {ALERT_LABELS[t]}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Webhook URL"
            type="url"
            placeholder="https://…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            hint="Leave empty for no alerts."
          />
        </div>
      )}
    </StepForm>
  );
}

// Two-factor authentication, offered right after the first sign-in (#367):
// the one thing that makes a public port defensible. Enrolment runs through
// the same card as the account page; the step itself saves nothing.
function SecurityStep({
  onSave,
  atFirst,
}: StepProps & { atFirst: boolean }) {
  const [enabled, setEnabled] = useState(atFirst);
  return (
    <StepForm onSubmit={() => onSave(async () => undefined)}>
      <p className="text-sm text-ink-70">
        If this portal will be reachable from the internet, add a second factor
        now: a code from an authenticator app at sign-in, so the password
        alone isn&apos;t enough. Dashboard actions on integrations need it too.
        You can do this later from My account.
      </p>
      <TwoFactor enabled={enabled} onChange={setEnabled} />
      {/* On since an earlier visit, its codes may never have been saved: the
          page may have been closed while they showed. */}
      {enabled && (
        <Hint>
          {atFirst
            ? "It's on. If you didn't save its recovery codes, disable it and enable it again, with a code from your app, for new ones."
            : "Done — keep the recovery codes somewhere safe."}
        </Hint>
      )}
    </StepForm>
  );
}

function ThemeStep({ settings, onSave, packs }: StepProps & { packs: ThemePack[] }) {
  // None is the one the site wears.
  const [held, onPick] = useState<string | null>(null);
  // By the pack's gallery key, as the admin records it (#446). What the
  // site wears now is chosen to start with: its pack, or Default on a fresh
  // install, which names none (#964).
  const [current] = useState(() => {
    const pack = packByRef(packs, settings.theme.preset ?? DEFAULT_THEME_NAME);
    return pack ? packKey(pack) : "";
  });
  const chosen = held ?? current;
  const typeOf = useWornType();
  const picked = chosen ? packByRef(packs, chosen) : null;
  // The radio pattern its role promises (#795): one Tab stop, on the theme
  // chosen, and the arrow keys choose the next or the one before.
  const radios = useRovingFocus({ select: true, hint: false });
  // On a phone the preview sits under the picked tile's row, two tiles to a
  // row, where it's seen after a tap (#792): above the grid, it was two
  // screens up from a tile near the end. Wider, it's above them, and stays in
  // sight there where the window has the height (#1308): with the later
  // themes it had scrolled away. For the eye alone: a screen reader came to
  // its sample words in the middle of the list, and the theme's name is on
  // its tile.
  const at = packs.findIndex((p) => packKey(p) === chosen);
  const rowEnd = Math.min(packs.length - 1, at - (at % 2) + 1);
  // The tile pressed, held where it was as the preview moves from a row
  // above it to its own, and the preview brought up when it's below the
  // screen.
  const grid = radios.props.ref;
  const pressed = useRef<{ key: string; top: number } | null>(null);
  useLayoutEffect(() => {
    const held = pressed.current;
    pressed.current = null;
    const tile = held && grid.current?.querySelector<HTMLElement>(`[data-pack="${CSS.escape(held.key)}"]`);
    if (!held || !tile) return;
    const moved = tile.getBoundingClientRect().top - held.top;
    if (moved) window.scrollBy(0, moved);
    const preview = grid.current?.querySelector<HTMLElement>("[data-setup-preview]");
    const below = preview ? preview.getBoundingClientRect().bottom - window.innerHeight : 0;
    if (below > 0) {
      const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      window.scrollBy({ top: Math.min(below, tile.getBoundingClientRect().top - 8), behavior: smooth ? "smooth" : "auto" });
    }
  }, [chosen, grid]);
  return (
    <StepForm
      onSubmit={() => {
        const pack = packByRef(packs, chosen);
        // The one already worn is no change: applying it again would only
        // undo the admin's own touches to it.
        if (!pack || chosen === current) return void onSave(async () => {});
        // As the admin's Site look page applies a pack: both modes from it.
        // Its fonts and type settings go over the site's own, which are
        // kept beside them where they differ (#1289): a first run can come
        // after a config.yaml with fonts of its own.
        const own = siteOwnType(settings.theme, packs);
        return void onSave(() =>
          saveSettingsPatch(
            {
              theme: recordOwnType({
                ...settings.theme,
                preset: packKey(pack),
                design: pack.design,
                scene: pack.scene,
                accentFrom: pack.dark.accentFrom,
                accentTo: pack.dark.accentTo,
                ...packLightAccents(pack),
                background: pack.dark.background,
                foreground: pack.dark.foreground,
                presetLight: undefined,
                designLight: pack.designLight,
                sceneLight: pack.sceneLight,
                backgroundLight: pack.light.background,
                foregroundLight: pack.light.foreground,
                tune: pack.tune,
                tuneLight: undefined,
                sceneIntensity: undefined,
                sceneMotion: undefined,
                sceneIntensityLight: undefined,
                sceneMotionLight: undefined,
                // The theme's fonts and how its type is set, light mode's
                // too, where it has them (#1265, #824); the site's own
                // where it doesn't, by the rule Site look goes by.
                ...packType(own, pack),
                status: pack.status,
                statusLight: pack.statusLight,
                wallpaper: pack.wallpaper,
                wallpaperLight: pack.wallpaperLight,
              }, own, pack, undefined),
            },
            { fallback: "Couldn't save the theme" }
          )
        );
      }}
    >
      <Hint>The look everyone sees. Visitors can still pick their own in their settings.</Hint>
      {!picked && <p className="text-sm text-ink-60">Pick one to see it, dark and light.</p>}
      <div role="radiogroup" aria-label="Theme" {...radios.props} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {packs.flatMap((p, i) => {
          const tile = (
            <button
              key={packKey(p)}
              type="button"
              data-rove-item
              role="radio"
              aria-checked={chosen === packKey(p)}
              data-pack={packKey(p)}
              onClick={(e) => {
                pressed.current = { key: packKey(p), top: e.currentTarget.getBoundingClientRect().top };
                onPick(packKey(p));
              }}
              // Three to a row, clear of the preview over them when the
              // keyboard comes to one (WCAG 2.4.11).
              className={`flex flex-col gap-2 rounded-xl border p-2 text-left text-sm transition-colors sm:w-[calc((100%-var(--spacing)*4)/3-0.1px)] sm:[@media(min-height:36rem)]:scroll-mt-72 ${
                chosen === packKey(p) ? "border-[var(--accent-from)] ring-2 ring-[var(--accent-from)]/40" : "border-fg/10 hover:border-fg/30"
              }`}
            >
              {/* Each mode's card in its design over its scene, as the
                  admin's gallery shows them. */}
              <span aria-hidden className="grid grid-cols-2 gap-1">
                <ThemeTile design={packDesign(p, true)} scene={packScene(p, true)} wallpaper={packWallpaper(p, true)} colors={p.dark} mode="dark" type={typeOf(p, "dark")} />
                <ThemeTile design={packDesign(p, false)} scene={packScene(p, false)} wallpaper={packWallpaper(p, false)} colors={p.light} mode="light" type={typeOf(p, "light")} />
              </span>
              <span className={`rounded font-medium text-ink-80 ${chosen === packKey(p) ? CHOSEN : ""}`}>{p.name}</span>
            </button>
          );
          if (!picked || i !== rowEnd) return [tile];
          // The chosen theme as the dashboard would wear it (#686): its
          // design, scene, colors and fonts, dark and light. Keyed the same
          // after any row, so it's moved rather than drawn again; first when
          // wider, by its order alone. The tiles are a flex row there, as
          // something in a grid sticks only within its own row.
          return [
            tile,
            <div key="preview" data-setup-preview aria-hidden className="col-span-2 grid gap-2 sm:top-2 sm:z-10 sm:order-first sm:-mx-1.5 sm:mb-1 sm:w-[calc(100%+var(--spacing)*3)] sm:grid-cols-2 sm:gap-1.5 sm:rounded-xl sm:bg-[var(--background)] sm:p-1.5 sm:[@media(min-height:36rem)]:sticky">
              <PackPreview pack={picked} mode="dark" />
              <PackPreview pack={picked} mode="light" />
            </div>,
          ];
        })}
      </div>
    </StepForm>
  );
}
