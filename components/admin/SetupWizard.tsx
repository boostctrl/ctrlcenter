"use client";

// The first-run setup (#304): five short, skippable steps after the first
// admin sign-in on a fresh install — where you are, your first apps, status
// checks and alerts, two-factor authentication (#367), a theme. Each step saves ordinary config through the
// usual admin APIs, so everything stays editable in the admin (or
// config.yaml) afterwards. Moving on records the step reached
// (settings.setupStep), so a reload or a sign-out resumes there (#681).
// Finishing or skipping records settings.setupComplete and the setup never
// shows again.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { Settings } from "@/lib/schema";
import { alertChannelSchema, ALERT_TYPES, type AlertType } from "@/lib/schema";
import { packByRef, packDesign, packKey, packScene, type ThemePack } from "@/lib/theme";
import { PackPreview } from "@/components/theme-builder/PackPreview";
import { ThemeTile } from "@/components/theme-builder/ThemeTile";
import { SETUP_DONE_HREF, appNameFromUrl, parsePasted } from "@/lib/setup";
import Icon from "@/components/Icon";
import CitySearch from "./CitySearch";
import TwoFactor from "./TwoFactor";
import ReauthDialog from "./ReauthDialog";
import { Button, Hint, SelectField, TextArea, TextField, ToggleRow, fieldLabelClasses } from "./ui";
import { saveSettingsPatch } from "./settingsApi";
import { ADMIN_HOME } from "@/lib/admin-nav";
import { NO_ZONES, getBrowserZones, subscribeZonesNever } from "./settings/zones";
import { UP_OK } from "./apps/appDraft";

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const STEPS = ["Location and time", "Your first apps", "Status and alerts", "Protect the portal", "A theme"] as const;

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

const ALERT_LABELS: Record<AlertType, string> = {
  generic: "A JSON webhook",
  discord: "Discord",
  slack: "Slack",
  ntfy: "ntfy",
};

type StepProps = {
  settings: Settings;
  // Save this step and move on; resolves to an error message, or null.
  onSave: (save: () => Promise<void>) => Promise<void>;
  saving: boolean;
};

export default function SetupWizard({
  settings,
  packs,
  twoFactorEnabled,
}: {
  settings: Settings;
  packs: ThemePack[];
  twoFactorEnabled: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState(Math.min(settings.setupStep ?? 0, STEPS.length - 1));
  // Held here rather than in its step (#384): Back and Next remount the step,
  // which would forget the factor just turned on and offer it again.
  const [twoFactor, setTwoFactor] = useState(twoFactorEnabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const reached = useRef(settings.setupStep);

  // Each new step's heading takes focus, so a screen reader hears where it is.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  async function finish(to: string) {
    setSaving(true);
    setError(null);
    try {
      await saveSettingsPatch({ setupComplete: true }, { fallback: "Couldn't finish the setup" });
      router.push(to);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't finish the setup");
      setSaving(false);
    }
  }

  // The setup ends on the dashboard it built (#687), with a note pointing to
  // the Overview, where what is left to look at is (#591).
  const next = () => (step === STEPS.length - 1 ? finish(SETUP_DONE_HREF) : advance(step + 1));

  // Record the step reached before showing it, so leaving now comes back
  // here. Going Back records nothing: the furthest step is where it resumes.
  async function advance(to: number) {
    setSaving(true);
    setError(null);
    try {
      if (to > (reached.current ?? -1)) {
        await saveSettingsPatch({ setupStep: to }, { fallback: "Couldn't save your progress" });
        reached.current = to;
      }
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
      await next();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that");
      setSaving(false);
    }
  }

  const props: StepProps = { settings, onSave, saving };

  return (
    <main id="main-content" className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-6 px-6 pt-12 pb-24">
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
              {i < step ? " (done)" : ""}
            </span>
          </li>
        ))}
      </ol>

      <section aria-labelledby="setup-step-title" className="glass-card flex flex-col gap-5 p-6">
        <div>
          <p className="text-xs font-medium tracking-wide text-ink-55 uppercase">
            Step {step + 1} of {STEPS.length}
          </p>
          <h2 id="setup-step-title" ref={headingRef} tabIndex={-1} className="mt-1 text-xl font-semibold outline-none">
            {STEPS[step]}
          </h2>
        </div>
        {step === 0 && <LocationStep {...props} />}
        {step === 1 && <AppsStep {...props} />}
        {step === 2 && <AlertsStep {...props} />}
        {step === 3 && <SecurityStep {...props} enabled={twoFactor} onChange={setTwoFactor} />}
        {step === 4 && <ThemeStep {...props} packs={packs} />}
        {error && (
          <p role="alert" className="text-sm text-status-down">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-fg/10 pt-4">
          {step > 0 && (
            <Button variant="ghost" type="button" disabled={saving} onClick={() => setStep(step - 1)}>
              Back
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="ghost" type="button" disabled={saving} onClick={next}>
            {step === STEPS.length - 1 ? "Skip and finish" : "Skip this step"}
          </Button>
          <Button type="submit" form="setup-step" disabled={saving}>
            {saving ? "Saving…" : step === STEPS.length - 1 ? "Save and finish" : "Save and continue"}
          </Button>
        </div>
      </section>
    </main>
  );
}

// Each step is a form with id "setup-step"; the footer's primary button
// submits it.
// A step's form. Only its own submit saves the step: a dialog inside it is
// portaled to <body> but React passes the dialog's submit up through the
// step all the same, and the two-factor dialog's Activate once moved the
// setup on before its recovery codes showed (#699).
function StepForm({ onSubmit, children }: { onSubmit: () => void; children: React.ReactNode }) {
  return (
    <form
      id="setup-step"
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
  const [place, setPlace] = useState<{ latitude: number; longitude: number; label: string } | null>(null);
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
                ...(place ? { enabled: true, latitude: place.latitude, longitude: place.longitude } : {}),
              },
            },
            { fallback: "Couldn't save the location" }
          )
        )
      }
    >
      <Hint>Used for the weather and for showing times in your time zone.</Hint>
      <div className="flex flex-col gap-2">
        <span className={fieldLabelClasses}>Where you are</span>
        {/* The city's time zone fills an empty field, and is offered over
            one that differs (#684). */}
        <CitySearch
          label="Where you are"
          onSelect={(latitude, longitude, label, zone) => {
            setPlace({ latitude, longitude, label });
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
        hint="An IANA name like Europe/Berlin. Leave it empty to use this browser's, shown greyed out."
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

// The icon set's icon for each name ("" for none), asked of the server
// (#685); null when it couldn't answer, and the apps keep their letters.
async function iconsFor(names: string[]): Promise<Record<string, string> | null> {
  if (names.length === 0) return {};
  try {
    const res = await fetch(`/api/apps/icons?${new URLSearchParams(names.map((n) => ["name", n]))}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { icons?: unknown };
    const found = data.icons && typeof data.icons === "object" ? (data.icons as Record<string, unknown>) : {};
    return Object.fromEntries(names.map((n) => [n, typeof found[n] === "string" ? found[n] : ""]));
  } catch {
    return null;
  }
}

// What a skipped line is shown as: its start, if it's long.
const quoted = (line: string) => `“${line.length > 40 ? `${line.slice(0, 39)}…` : line}”`;

function AppsStep({ onSave }: StepProps) {
  const [text, setText] = useState("");
  const [examples, setExamples] = useState(false);
  // The icon for each name asked about so far (#685).
  const [icons, setIcons] = useState<Record<string, string>>({});
  // What this step has already added, so a retry after one add fails picks up
  // where it stopped instead of adding the earlier apps a second time (#464).
  const added = useRef(new Set<string>());
  const { urls, skipped } = parsePasted(text);
  const names = urls.map(appNameFromUrl);
  // The names not asked about yet, asked once the typing stops.
  const unasked = [...new Set(names.filter((n) => !(n in icons)))].join("\n");
  useEffect(() => {
    if (!unasked) return;
    let live = true;
    const timer = setTimeout(async () => {
      const found = await iconsFor(unasked.split("\n"));
      if (live && found) setIcons((had) => ({ ...had, ...found }));
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [unasked]);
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
          // Saved before the preview asked: ask now.
          const found = { ...icons, ...(await iconsFor(unasked ? unasked.split("\n") : [])) };
          for (const url of urls) {
            const name = appNameFromUrl(url);
            await addOnce(`url:${url}`, { name, url, ...(found[name] ? { icon: found[name] } : {}) });
          }
          if (examples)
            for (const app of EXAMPLE_APPS) await addOnce(`example:${app.name}`, { ...app, monitor: false });
        })
      }
    >
      <TextArea
        label="Paste your apps' addresses"
        rows={5}
        placeholder={"http://jellyfin.lan:8096\nhttps://nextcloud.example.com"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        hint="One per line. Each becomes an app named after its address, with its icon when the icon set has one. Rename it or change the icon later."
      />
      {(urls.length > 0 || skipped.length > 0) && (
        <div className="flex flex-col gap-2 text-sm text-ink-70" aria-live="polite">
          {urls.length > 0 && (
            <>
              <p>{urls.length === 1 ? "1 app" : `${urls.length} apps`}:</p>
              <ul aria-label="Apps to add" className="flex flex-wrap gap-2">
                {urls.map((url, i) => (
                  <li key={url} className="flex items-center gap-2 rounded-lg border border-fg/10 bg-fg/5 py-1 pr-2.5 pl-1.5">
                    <Icon icon={icons[names[i]] ?? ""} name={names[i]} size={20} />
                    <span className="text-ink-80">{names[i]}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {skipped.length > 0 && <p className="text-ink-60">Skipped what isn&apos;t a web address: {skipped.map(quoted).join(", ")}.</p>}
        </div>
      )}
      <ToggleRow
        label="Also add a few examples"
        hint="Nextcloud, Jellyfin, PhotoPrism and friends, at placeholder addresses to change later."
        checked={examples}
        onChange={setExamples}
      />
    </StepForm>
  );
}

// The channel the alerts step adds. Saving the step again replaces it, as a
// setup resumed after the step (#681) can (#713): two channels of one id
// would share one stored address and one delivery log.
const SETUP_CHANNEL = "setup-webhook";

function AlertsStep({ settings, onSave }: StepProps) {
  const [statusChecks, setStatusChecks] = useState(settings.statusChecks);
  const [format, setFormat] = useState<AlertType>("generic");
  const [url, setUrl] = useState("");
  return (
    <StepForm
      onSubmit={() =>
        onSave(() =>
          saveSettingsPatch(
            {
              statusChecks,
              ...(statusChecks && url.trim()
                ? {
                    alerts: {
                      enabled: true,
                      channels: [
                        ...settings.alerts.channels.filter((c) => c.id !== SETUP_CHANNEL),
                        alertChannelSchema.parse({ id: SETUP_CHANNEL, type: "webhook", format, url: url.trim() }),
                      ],
                    },
                  }
                : {}),
            },
            { fallback: "Couldn't save the status settings" }
          )
        )
      }
    >
      <ToggleRow
        label="Status checks"
        hint="The server checks each app's address and shows whether it's up. Leave off if your apps aren't reachable from it."
        checked={statusChecks}
        onChange={setStatusChecks}
      />
      {statusChecks && (
        <div className="flex flex-col gap-3">
          <Hint>Optionally, get told when an app goes down — more channels (email, Telegram…) are in the admin, on Alerts.</Hint>
          <SelectField label="Send alerts to" value={format} onChange={(e) => setFormat(e.target.value as AlertType)}>
            {ALERT_TYPES.map((t) => (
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
  enabled,
  onChange,
}: StepProps & { enabled: boolean; onChange: (enabled: boolean) => void }) {
  return (
    <StepForm onSubmit={() => onSave(async () => undefined)}>
      <p className="text-sm text-ink-70">
        If this portal will be reachable from the internet, add a second factor
        now: a code from an authenticator app at sign-in, so the password
        alone isn&apos;t enough. Dashboard actions on integrations need it too.
        You can do this later from My account.
      </p>
      <TwoFactor enabled={enabled} onChange={onChange} />
      {enabled && <Hint>Done — keep the recovery codes somewhere safe.</Hint>}
    </StepForm>
  );
}

function ThemeStep({ settings, onSave, packs }: StepProps & { packs: ThemePack[] }) {
  // By the pack's gallery key, as the admin records it (#446).
  const [chosen, setChosen] = useState(() => {
    const pack = packByRef(packs, settings.theme.preset);
    return pack ? packKey(pack) : "";
  });
  const preview = packByRef(packs, chosen);
  return (
    <StepForm
      onSubmit={() => {
        const pack = packByRef(packs, chosen);
        if (!pack) return void onSave(async () => {});
        // As the admin's Site look page applies a pack: both modes from it.
        return void onSave(() =>
          saveSettingsPatch(
            {
              theme: {
                ...settings.theme,
                preset: packKey(pack),
                design: pack.design,
                scene: pack.scene,
                accentFrom: pack.dark.accentFrom,
                accentTo: pack.dark.accentTo,
                accentFromLight: undefined,
                accentToLight: undefined,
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
                font: pack.font ?? settings.theme.font,
                headingFont: pack.headingFont,
                headingFontLight: undefined,
                density: undefined,
                densityLight: undefined,
                status: pack.status,
                statusLight: pack.statusLight,
                wallpaper: pack.wallpaper,
                wallpaperLight: pack.wallpaperLight,
              },
            },
            { fallback: "Couldn't save the theme" }
          )
        );
      }}
    >
      <Hint>The look everyone sees. Visitors can still pick their own on My account.</Hint>
      {/* Each theme's design over its scene, dark and light, as the admin's
          gallery shows them (#686): a theme is more than its colours. */}
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {packs.map((p) => (
          <button
            key={packKey(p)}
            type="button"
            role="radio"
            aria-checked={chosen === packKey(p)}
            onClick={() => setChosen(packKey(p))}
            className={`flex flex-col gap-2 rounded-xl border p-2 text-left text-sm transition-colors ${
              chosen === packKey(p) ? "border-[var(--accent-from)] ring-2 ring-[var(--accent-from)]/40" : "border-fg/10 hover:border-fg/30"
            }`}
          >
            <span className="grid grid-cols-2 gap-1">
              <ThemeTile design={packDesign(p, true)} scene={packScene(p, true)} colors={p.dark} mode="dark" />
              <ThemeTile design={packDesign(p, false)} scene={packScene(p, false)} colors={p.light} mode="light" />
            </span>
            <span className="font-medium text-ink-80">{p.name}</span>
          </button>
        ))}
      </div>
      {preview && (
        // The chosen theme as the dashboard will look in it, as the admin's
        // Site look page previews one.
        <figure aria-label={`${preview.name}, dark and light`} className="flex flex-col gap-2">
          <figcaption className="text-sm text-ink-70">
            <span className="font-medium text-ink-80">{preview.name}</span>, as your dashboard will look in it:
          </figcaption>
          <div className="grid gap-2 sm:grid-cols-2">
            <PackPreview pack={preview} mode="dark" />
            <PackPreview pack={preview} mode="light" />
          </div>
        </figure>
      )}
    </StepForm>
  );
}
