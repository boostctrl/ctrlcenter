"use client";

import type { SampleId } from "@/lib/notification-samples";
import TestConnectionButton from "./TestConnectionButton";

type Result = { results: { id: string; label: string; ok: boolean; detail: string }[] };

// What a status means here: "HTTP 401" alone said nothing of what to do.
const STATUS_WORDS: Record<string, string> = {
  "HTTP 400": "the service didn't take the message. Check the address, and that it's for this kind of channel.",
  "HTTP 401": "the service wants a sign-in, or refuses the one it was given. Check the key or token.",
  "HTTP 403": "the service refuses it. Check the key or token, and that it may post there.",
  "HTTP 404": "nothing at that address takes messages. Check it, to the last letter.",
  "HTTP 405": "that address doesn't take messages. Check that it's the webhook's own.",
  "HTTP 410": "that webhook has been deleted. Make a new one, and enter its address.",
};
export const failedWords = (detail: string): string => (STATUS_WORDS[detail] ? `${detail}: ${STATUS_WORDS[detail]}` : detail);

// "Send test" for one alert channel (#291): fires a synthetic down alert
// through the saved config so the admin can confirm the channel actually
// delivers, rather than waiting for a real outage. With `sample`, it is the
// preview's "Send sample" (#347): one of the sample inbound-webhook events
// through the same route, with the saved report options. Settings autosave,
// so the saved config is the form, except while an edit is still saving; the
// button waits that out so it never tests the old values.
export default function AlertTest({
  channel,
  sample,
  ready,
  saving,
  ariaLabel,
  onSent,
  about,
}: {
  channel: string;
  sample?: SampleId;
  ready: boolean;
  saving: boolean;
  ariaLabel?: string;
  // Once it's been tried: the channel's log has a line more, and what was
  // waiting for it may be on its way (#875).
  onSent?: () => void;
  // Where it sends: an address that failed had its result still there beside
  // the next one's "Saved" (#1547).
  about?: string;
}) {
  return (
    <TestConnectionButton<Result>
      endpoint="/api/alerts/test"
      body={sample ? { channel, sample } : { channel }}
      label={sample ? "Send sample" : "Send test"}
      ariaLabel={ariaLabel}
      pendingLabel="Sending…"
      disabled={!ready || saving}
      onDone={onSent}
      about={about}
      renderResult={(data) => {
        const r = data.results[0];
        if (!r) return <span className="text-xs text-status-down">✗ Not sent</span>;
        return (
          <span className={`text-xs ${r.ok ? "text-status-up" : "text-status-down"}`}>
            {r.ok ? `✓ Sent (${r.detail})` : `✗ Failed: ${failedWords(r.detail)}`}
          </span>
        );
      }}
    />
  );
}
