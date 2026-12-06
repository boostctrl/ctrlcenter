// What a channel's delivery log holds (#567), and how much of it: safe on
// the client, which shows it; the log itself is lib/delivery-log.ts.

export type DeliveryOutcome = "sent" | "retrying" | "failed" | "waiting" | "dropped" | "held" | "skipped";

// One delivery as the channel's log keeps it. `ref` ties it to a delivery
// waiting to be tried again (#565), so each later try updates its line
// rather than adding one.
export type DeliveryEntry = {
  at: number;
  what: string;
  outcome: DeliveryOutcome;
  detail: string;
  ref?: string;
};

export type ChannelLog = { recent: DeliveryEntry[]; skipped: DeliveryEntry[] };

// A dropped delivery's detail when the channel couldn't take it, as against
// one it no longer wanted (switched off, narrowed, quiet hours): the
// Overview tells a failing channel by these (#753).
export const GAVE_UP = "after an hour: ";
export const TOO_MANY = "too many waiting to be tried again";

export const RECENT_PER_CHANNEL = 20;
export const SKIPPED_PER_CHANNEL = 10;
