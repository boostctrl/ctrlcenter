// Config migrations, keyed on the file's `schemaVersion` (#288). migrateConfig
// runs the ordered MIGRATIONS chain below: the frozen pre-2.0 shape migration
// (#152) described next, then 3.0's `v2 → v3` (lib/config-migrate-v3.ts),
// then 3.5's retirement of the search widget (lib/config-migrate-search.ts),
// then 3.7's webhook per integration (lib/config-migrate-webhooks.ts).
//
// One-time migration of pre-2.0 config shapes (#152). Everything the 1.x line
// accepted but 2.0 no longer stores lives here, applied structurally to the
// raw YAML object BEFORE zod parses it — the schemas themselves only know the
// current shape. readConfigInternal (lib/config/store.ts) runs this on every read
// and persists the rewrite once (after snapshotting the original file to
// config.yaml.bak); replaceConfig runs it on imported files so a pre-2.0
// backup stays restorable.
//
// The rewrite is deliberately surgical: only the legacy keys below are
// touched, and nothing is laundered through the schemas — unknown keys and
// rows the lenient read would drop stay in the file byte-for-byte. An
// unprompted background rewrite must never destroy data an admin didn't ask
// to change.
//
// Ledger of what migrates (each entry names the release that deprecated it):
// - settings.feed.url            → folded into feed.urls   (deprecated 1.9.6, #107)
// - settings.feed (single object)→ settings.feeds list      (superseded 2.1, #167)
// - layout spans on the 12-grid  → doubled onto 24 columns (superseded 1.3)
// - layout section `width` enum  → mapped to a 24-col span (superseded 1.3)
// - layout section `spaceBelow`  → moved to `space.bottom` (superseded 1.8.1)
// The d7 status windows deprecated in #117 were API payload, not config, and
// went with no migration to run. #1256 brought them back, as a range of the
// Status page.

import { GRID_COLUMNS, MAX_WIDGET_SPACE } from "./layout";
import { CONFIG_SCHEMA_VERSION } from "./schema/config";
import { migrateV2toV3 } from "./config-migrate-v3";
import { retireSearchWidget } from "./config-migrate-search";
import { adoptLegacyWebhooks } from "./config-migrate-webhooks";

// The pre-2.1 single feed card's id in the 2.x list.
const FEED_DEFAULT_ID = "feed";

// The 1.3 grid was 12 columns; spans saved against it double onto today's 24.
// A `columns` marker on the persisted layout says which grid the spans were
// saved against (absent = 12).
const LEGACY_GRID_COLUMNS = 12;

// Pre-1.3 section widths (the old 6-column grid) and their 24-column spans.
const WIDTH_TO_SPAN: Record<string, number> = {
  full: 24,
  twoThirds: 16,
  half: 12,
  third: 8,
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isSpan(v: unknown): v is number {
  return (
    typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= GRID_COLUMNS
  );
}

// One side's spacing value, mirroring the schema's bounds.
function isSpaceValue(v: unknown): v is number {
  return (
    typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_WIDGET_SPACE
  );
}

// Whether a row's `space` object carries at least one valid side — the same
// test the old schema fold used to decide that `space` wins over `spaceBelow`.
function hasValidSpace(v: unknown): boolean {
  if (!isRecord(v)) return false;
  return ["top", "right", "bottom", "left"].some((side) => isSpaceValue(v[side]));
}

// Fold the pre-2.1 single `settings.feed` object into the `settings.feeds`
// list (#167) as one instance keyed FEED_DEFAULT_ID, and stamp that id onto
// the layout's placed feed entry so the card binds to the migrated instance.
// The even-older single `url` (pre-1.9.6) is folded into `urls` on the way —
// it only wins when `urls` has no usable entry, matching the old feedUrls()
// fallback. Runs while `settings.feed` is a record and `settings.feeds` isn't
// already an array, so it's idempotent (a second pass sees `feed` gone).
function migrateFeed(settings: Record<string, unknown>): boolean {
  const feed = settings.feed;
  if (!isRecord(feed) || Array.isArray(settings.feeds)) return false;
  const { url, urls, ...rest } = feed;
  const hasUrls =
    Array.isArray(urls) && urls.some((u) => typeof u === "string" && u.trim() !== "");
  const nextUrls = hasUrls
    ? urls
    : typeof url === "string" && url.trim() !== ""
      ? [url]
      : Array.isArray(urls)
        ? urls
        : [];
  settings.feeds = [{ ...rest, id: FEED_DEFAULT_ID, urls: nextUrls }];
  delete settings.feed;
  // Bind the placed feed layout entry (there's at most one pre-2.1) to the
  // migrated instance so it keeps its position/size instead of being re-added.
  if (isRecord(settings.layout) && Array.isArray(settings.layout.sections)) {
    settings.layout = {
      ...settings.layout,
      sections: settings.layout.sections.map((row) =>
        isRecord(row) && row.id === "feed" && typeof row.instanceId !== "string"
          ? { ...row, instanceId: FEED_DEFAULT_ID }
          : row
      ),
    };
  }
  return true;
}

// Double spans saved against the 12-column grid onto today's 24 and stamp the
// `columns` marker. Runs BEFORE the width fold below: widths map straight to
// 24-based spans and must not be doubled. Only plausible 12-based spans are
// touched — anything else is left for the schema's validation, exactly as the
// old parse-time preprocess behaved.
function migrateLayoutColumns(layout: Record<string, unknown>): boolean {
  if (layout.columns === GRID_COLUMNS || !Array.isArray(layout.sections)) {
    return false;
  }
  layout.sections = layout.sections.map((row) => {
    if (!isRecord(row)) return row;
    const span = row.span;
    return typeof span === "number" &&
      Number.isInteger(span) &&
      span >= 1 &&
      span <= LEGACY_GRID_COLUMNS
      ? { ...row, span: span * 2 }
      : row;
  });
  layout.columns = GRID_COLUMNS;
  return true;
}

// Rewrite one layout section row: map a legacy `width` to its span (a valid
// explicit span wins) and move a legacy `spaceBelow` into `space.bottom` (a
// `space` object with any valid side wins whole). Both keys come off the row
// regardless, so their presence alone marks the row as changed.
function migrateSectionRow(row: Record<string, unknown>): {
  row: Record<string, unknown>;
  changed: boolean;
} {
  let changed = false;
  let next = row;
  if ("width" in next) {
    const { width, ...rest } = next;
    const mapped =
      typeof width === "string" && Object.hasOwn(WIDTH_TO_SPAN, width)
        ? WIDTH_TO_SPAN[width]
        : undefined;
    if (!isSpan(rest.span) && mapped !== undefined) {
      rest.span = mapped;
    }
    next = rest;
    changed = true;
  }
  if ("spaceBelow" in next) {
    const { spaceBelow, ...rest } = next;
    if (!hasValidSpace(rest.space) && isSpaceValue(spaceBelow)) {
      rest.space = { bottom: spaceBelow };
    }
    next = rest;
    changed = true;
  }
  return { row: next, changed };
}

// Migrate every pre-2.0 shape in a raw (pre-zod) config object. Pure and
// idempotent: the input is never mutated, a second pass over the output
// reports `changed: false`, and everything that isn't a legacy key — unknown
// fields, malformed rows the lenient read would drop — is carried through
// untouched.
export function migrateConfigShape(raw: unknown): {
  value: unknown;
  changed: boolean;
} {
  if (!isRecord(raw) || !isRecord(raw.settings)) {
    return { value: raw, changed: false };
  }
  let changed = false;
  const settings = { ...raw.settings };

  if (migrateFeed(settings)) changed = true;

  if (isRecord(settings.layout)) {
    const layout = { ...settings.layout };
    let layoutChanged = migrateLayoutColumns(layout);
    if (Array.isArray(layout.sections)) {
      const sections = layout.sections.map((row) => {
        if (!isRecord(row)) return row;
        const result = migrateSectionRow(row);
        if (result.changed) layoutChanged = true;
        return result.row;
      });
      if (layoutChanged) layout.sections = sections;
    }
    if (layoutChanged) {
      settings.layout = layout;
      changed = true;
    }
  }

  return changed ? { value: { ...raw, settings }, changed } : { value: raw, changed };
}

// --- The versioned chain (#288) ---------------------------------------------

// A file stamped with a newer schema than this build reads — typically after
// rolling back from a later release. Reading it anyway would drop every key
// the older schema doesn't know and re-stamp the file as the old version on the
// next save, so it is refused with instructions instead.
export class NewerConfigError extends Error {
  constructor(readonly found: number) {
    super(
      `config.yaml was written by a newer CtrlCenter (config schema ${found}); ` +
        `this version reads up to schema ${CONFIG_SCHEMA_VERSION}. Upgrade ` +
        `CtrlCenter, or restore the backup the upgrade saved next to config.yaml.`
    );
    this.name = "NewerConfigError";
  }
}

type MigrationResult = { value: unknown; changed: boolean };

export type MigrationStep = {
  // The schema version the step brings a file up to.
  to: number;
  // Whether it runs for a file stamped `version`.
  appliesTo: (version: number) => boolean;
  run: (raw: unknown) => MigrationResult;
};

// The ordered chain. Steps run in order on the raw (pre-zod) object, each
// pure and idempotent like migrateConfigShape.
export const MIGRATIONS: readonly MigrationStep[] = [
  // Frozen: the 1.x/2.0 heuristics above. They detect by shape, not version,
  // because 2.1 changed the feed shape (#167) after files were already being
  // stamped 2 — so a v2 file can still carry a pre-2.1 shape, and the step runs
  // for everything stamped 2 or lower. Files stamped 3+ never pay for it.
  { to: 2, appliesTo: (v) => v <= 2, run: migrateConfigShape },
  // 3.0: widget instances (#297) and boards (#298). Also offered to files
  // stamped 3, for configs written by 3.0 pre-release builds before boards;
  // it's a no-op on any file that already has them.
  { to: 3, appliesTo: (v) => v <= 3, run: migrateV2toV3 },
  // 3.5: the search widget retires into the site bar (#640). After the
  // step above, which still gives a 2.x file one.
  { to: 3, appliesTo: (v) => v <= 3, run: retireSearchWidget },
  // 3.7: each Sonarr, Radarr and Seerr integration has its own inbound
  // webhook (#801); the one set up for its type moves to the first of them.
  { to: 3, appliesTo: (v) => v <= 3, run: adoptLegacyWebhooks },
];

// The schema a raw config claims; unstamped files predate the field (≤ 2.9)
// and are treated as version 1.
export function configVersion(raw: unknown): number {
  const v = isRecord(raw) ? raw.schemaVersion : undefined;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : 1;
}

// Bring a raw config up to CONFIG_SCHEMA_VERSION. Pure: the input isn't
// mutated. `changed` means a step actually rewrote something — the file then
// gets persisted (after a .bak snapshot) and stamped with the highest version
// a changing step reached; merely being unstamped doesn't force a rewrite.
// Throws NewerConfigError for a file from a newer release.
export function migrateConfig(
  raw: unknown,
  steps: readonly MigrationStep[] = MIGRATIONS
): MigrationResult {
  if (!isRecord(raw)) return { value: raw, changed: false };
  const version = configVersion(raw);
  if (version > CONFIG_SCHEMA_VERSION) throw new NewerConfigError(version);
  let value: unknown = raw;
  let reached = 0;
  for (const step of steps) {
    if (!step.appliesTo(version)) continue;
    const result = step.run(value);
    if (result.changed) {
      value = result.value;
      reached = Math.max(reached, step.to);
    }
  }
  if (reached === 0) return { value: raw, changed: false };
  return {
    value: { ...(value as Record<string, unknown>), schemaVersion: Math.max(version, reached) },
    changed: true,
  };
}

