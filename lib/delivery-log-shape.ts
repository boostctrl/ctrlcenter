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

export const RECENT_PER_CHANNEL = 20;
export const SKIPPED_PER_CHANNEL = 10;
