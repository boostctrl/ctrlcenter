// What a Needs a look card is sent of the integrations (#1230), for the page
// and the server alike (lib/widgets/attention.ts builds it).

// How many lines the card has room for, the apps' among them. The rest are
// counted.
export const ATTENTION_LISTED = 8;

// How bad: broken or out of reach; its last reading kept while it can't be
// read, amber as the Monitor's dot for it is; or worth a look.
export type AttentionLevel = "down" | "stale" | "warn";

// `out`, that it can't be reached, where what's wrong with another is what it
// said; `alerts`, an alert channel's, which no page of integrations has;
// `more`, how much else is wrong with the same one, for the admin; `pressing`,
// that it goes ahead of an app that's down: a drive or a pool, an alert its
// service raised, a VPN guard. `href`, where the admin puts it right.
export type AttentionLine = {
  level: AttentionLevel;
  name: string;
  says: string;
  out?: true;
  alerts?: true;
  more?: number;
  pressing?: true;
  href?: string;
};

// `lines`, the worst first and no more than the card can show; `beyond`, how
// many more there are; `of`, how many integrations it read; `waiting`,
// whether some haven't answered yet.
export type AttentionIntegrations = { lines: AttentionLine[]; beyond: number; of: number; waiting: boolean };
