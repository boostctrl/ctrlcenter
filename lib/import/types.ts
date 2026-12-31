// Importing another dashboard's or monitor's setup (#544): what a file
// becomes, shown before anything is saved. Each source's reader turns its
// files into these; the admin picks which to keep, and the server merges
// those into the config. Safe on the client.
import type { CheckType } from "../status";
import type { ServiceId } from "../services/ids";
import type { AlertType, ChannelType } from "../schema/alerts";
import type { AdminPageId } from "../admin-nav";

// How an imported app is checked.
export type ImportCheck = {
  monitor: boolean;
  checkType: CheckType;
  // Where it asks, when that isn't the app's own address (#1406).
  checkUrl?: string;
  port?: number;
  keyword?: string;
  // The name a DNS check asks for (#780).
  dnsName?: string;
  jsonQuery?: string;
  expectStatus?: string;
  // Minutes between checks, seconds before one gives up, and tries before
  // it counts as down: only where the source set them.
  interval?: number;
  timeout?: number;
  retries?: number;
  // Days' warning before an https address's certificate expires (#779).
  certWarnDays?: number;
};

// How a note for one of the same name elsewhere ends, before what else it says.
export const TICK_TO_ADD = "tick it to add this one as well.";

// Every item has `ref`, its place in this preview, by which the admin's
// picks come back, and `exists` when something like it is there already
// (it starts unpicked). `elsewhere`: only its name is there, at another
// address, so it may be another thing and doesn't count as here already
// (#1138). `held`: it starts unpicked too, as it won't work as it comes,
// which its note says (#914). `note` says what changed on the way in.
type Item = { ref: string; exists?: boolean; elsewhere?: boolean; held?: boolean; note?: string };

export type ImportedApp = Item & {
  // Shown to everyone where it came from (Flame's public items, #756): the
  // preview can offer to keep it so.
  everyone?: boolean;
  name: string;
  subtitle: string;
  url: string;
  icon: string;
  group: string;
  check: ImportCheck;
  // False for a check alone, on no board (#662): a monitor's, not a tile.
  onBoards?: boolean;
  // The app here that its check goes on (#1396), and nothing else of it:
  // `instead` where that app has another check, which it would replace, so it
  // starts unpicked.
  onto?: { id: string; name: string; instead?: boolean };
};

export type ImportedBookmark = Item & { name: string; url: string; icon: string; group: string; everyone?: boolean };

export type ImportedIntegration = Item & {
  type: ServiceId;
  name: string;
  url: string;
  username: string;
  password: string;
  apiKey: string;
  // What's left to add before it can be read (its key, a password), of what
  // its note says: kept to be read once it's in (#1419).
  todo?: string;
};

export type ImportedChannel = Item & {
  type: ChannelType;
  name: string;
  format?: AlertType;
  url?: string;
  token?: string;
  chatId?: string;
  userKey?: string;
  smtp?: { host: string; port: number; secure: boolean; user: string; pass: string; from: string; to: string };
};

// Something in a file that isn't brought in, and why. `page`: the admin
// page where it can be set up by hand, for a link to it (#914).
export type ImportSkip = { what: string; why: string; page?: AdminPageId };

// What a file was read as ("Homepage services"), or why it couldn't be.
// `notes`: what the admin should know about how it came in (Flame's, #756).
export type ImportFileRead = { name: string; as: string | null; error?: string; notes?: string[] };

export type ImportItems = {
  apps: ImportedApp[];
  bookmarks: ImportedBookmark[];
  integrations: ImportedIntegration[];
  channels: ImportedChannel[];
  skipped: ImportSkip[];
};

// `integrationRoom`: how many more integrations the config has room for,
// so the preview can say when more are picked (#657).
// `layoutGroups`: a Homepage file's groups, in its order, when it has more
// than one, so the preview can offer to lay the home board out as Homepage
// had it, a card per group (#778); empty otherwise.
// `icons`: the images that came with the files (a Flame zip's uploads,
// #756), by the key an item's icon names them by (`imported:<key>`), each as
// a data address. Only those an item uses.
export type ImportPreview = ImportItems & {
  files: ImportFileRead[];
  integrationRoom: number;
  layoutGroups: string[];
  icons: Record<string, string>;
  // A group whose apps the preview offers a card for on the home page
  // (Flame's apps, #756), when the home page doesn't show them already.
  cardFor?: string;
};

// A file to read: its name and its text, or for a file that isn't text (a
// Flame database or a zip of its folder, #756), its bytes in base64.
export type ImportFile = { name: string; text: string; data?: string };

export const MAX_IMPORT_FILES = 10;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
// A database or a zip: a Flame data folder with its icons fits.
export const MAX_IMPORT_BINARY_BYTES = 5 * 1024 * 1024;
// The extensions read as bytes rather than text.
export const BINARY_IMPORT = /\.(sqlite3?|db|zip)$/i;
// An item's icon that came with the files: `imported:<key>`.
export const IMPORTED_ICON = "imported:";

// The most one import brings in of each (#657): the preview lists no more,
// and the server takes no more. Integrations are capped by the config's own
// MAX_INTEGRATIONS too, which one import may fill.
export const MAX_IMPORT_APPS = 1000;
export const MAX_IMPORT_BOOKMARKS = 2000;
export const MAX_IMPORT_INTEGRATIONS = 64;
export const MAX_IMPORT_CHANNELS = 50;

// The codes an imported app is up on when its source named none: a success
// or a redirect, as one added by hand starts (#710). The preview says so
// (#874).
export const IMPORT_UP_OK = "200-399";

export const emptyItems = (): ImportItems => ({ apps: [], bookmarks: [], integrations: [], channels: [], skipped: [] });

// The groups the board apps are in, in the order they came (#778): a card
// for each is Homepage's layout. One group or none needs no offer.
export function cardGroups(apps: { group: string; onBoards?: boolean }[]): string[] {
  const seen = new Map<string, string>();
  for (const a of apps) {
    const name = a.group.trim();
    if (a.onBoards === false || !name || seen.has(name.toLowerCase())) continue;
    seen.set(name.toLowerCase(), name);
  }
  return seen.size > 1 ? [...seen.values()] : [];
}
