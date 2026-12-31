"use client";

import { useSyncExternalStore } from "react";
import { EMBED_ALLOWS, type EmbedAllow } from "@/lib/schema";
import { embedOrigin, embedProblem } from "@/lib/embed";
import { addressProblem, isWebAddress, withHttpScheme } from "@/lib/urls";
import { Hint, TextField, ToggleRow } from "../../ui";
import type { InstanceEditorProps } from "./index";

const ALLOWS: Record<EmbedAllow, { label: string; hint: string }> = {
  scripts: { label: "Run its scripts", hint: "Nearly every app needs this one to show anything." },
  storage: { label: "Keep its cookies and settings", hint: "Most apps need it as well, to remember who signed in." },
  forms: { label: "Send forms", hint: "To sign in, or search, inside the card." },
  popups: { label: "Open new tabs", hint: "For links in it that open elsewhere." },
};

const never = () => () => {};

// An embed card's fields in its editor (#1439): the page, and what it may do
// in its frame.
export default function EmbedSettings({ w, onChange }: InstanceEditorProps<"embed">) {
  const here = useSyncExternalStore(never, () => window.location.origin, () => "");
  const typed = w.url.trim() !== "";
  const wrong = !typed ? null : isWebAddress(w.url) ? embedProblem(w.url) : addressProblem("The address", w.url);
  const own = here !== "" && embedOrigin(w.url) === here;
  // Typed without its http(s), it's the one this dashboard can show.
  const secure = here.startsWith("https:");
  const full = (url: string) => (secure && !/^https?\b/i.test(url.trim()) ? withHttpScheme(url).replace(/^http:/, "https:") : withHttpScheme(url));
  return (
    <>
      <TextField label="Card title" placeholder="Solar panels" maxLength={60} value={w.title} onChange={(e) => onChange({ title: e.target.value })} />
      <TextField
        label="Page address"
        type="url"
        placeholder="https://grafana.home.lan/d/solar?kiosk"
        maxLength={2000}
        value={w.url}
        onChange={(e) => onChange({ url: e.target.value })}
        onBlur={() => full(w.url) !== w.url && onChange({ url: full(w.url) })}
      />
      <p role="status" className="text-sm text-ink-70 empty:hidden">
        {wrong ??
          (own
            ? "That’s this dashboard’s own address, and its own pages aren’t shown in a card."
            : typed && secure && /^http:/i.test(w.url.trim())
              ? "This dashboard is on https, and a browser doesn’t show a page on http inside it. Use the page’s https address."
              : "")}
      </p>
      <Hint>
        Each person&apos;s own browser opens it, so it has to be reachable from there. Everyone who sees the card can read this address, with any key or token in it.
      </Hint>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm text-ink-70">What the page may do</legend>
        {EMBED_ALLOWS.map((allow) => (
          <ToggleRow
            key={allow}
            label={ALLOWS[allow].label}
            hint={allow === "storage" && own ? "Not for a page at this dashboard’s own address: with its scripts, it could act as whoever is looking." : ALLOWS[allow].hint}
            checked={w.allow.includes(allow) && !(allow === "storage" && own)}
            disabled={allow === "storage" && own}
            onChange={(on) => onChange((prev) => ({ allow: EMBED_ALLOWS.filter((a) => (a === allow ? on : prev.allow.includes(a))) }))}
          />
        ))}
      </fieldset>
      <Hint>
        Tick only what the page needs. It never gets to send the dashboard elsewhere, or to save files. How tall it is, you set on the board: drag the card&apos;s lower edge.
      </Hint>
    </>
  );
}
