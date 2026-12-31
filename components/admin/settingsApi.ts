import type { z } from "zod";
import type {
  boardLayoutUpdateSchema,
  boardsUpdateSchema,
  settingsInputSchema,
} from "@/lib/schema";
import type { Board, CardAudience, ThemeEntryConfig, WidgetInstance } from "@/lib/schema";
import type { BoardTemplateId } from "@/lib/board-templates";
import type { WidgetEditContext } from "@/lib/config/widgets";
import type { Arrangement, PageLayout } from "@/lib/layout-merge";
import type { ListPatch } from "@/lib/list-patch";
import type { MarkedIntegration } from "@/lib/schema";
import { apiErrorMessage } from "./apiError";
import { ChangedElsewhere, GoneElsewhere } from "./editor/changedElsewhere";
import { fetchWithReauth, refusedWords } from "./reauth";
import { notOurs, Unreached } from "./unreached";

// Save a partial settings update. /api/settings merges it key by key, so a
// caller sends only the sections it owns (the Bookmarks page its category
// order) and never reverts anything saved from another surface. Throws with the API's error message, or `fallback` (also
// for a network failure, so callers never show a raw "Failed to fetch").
// `keepalive` lets a save fired from a page unload still complete.
// PUT a JSON body; throws with the API's error message, or `fallback`.
async function putJson(
  url: string,
  body: unknown,
  fallback: string,
  keepalive?: boolean
): Promise<void> {
  await stored(await sendPut(url, body, fallback, keepalive), fallback);
}

async function sendPut(url: string, body: unknown, fallback: string, keepalive?: boolean): Promise<Response> {
  try {
    return await fetchWithReauth(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive,
    });
  } catch {
    throw new Unreached(fallback);
  }
}

async function stored(res: Response, fallback: string): Promise<void> {
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (notOurs(res.status, data)) throw new Unreached(fallback);
    throw new Error(res.status === 401 ? refusedWords() : apiErrorMessage(data, fallback));
  }
}

export async function saveSettingsPatch(
  // The PUT body as the API parses it, so fields the schema defaults may be
  // left out.
  patch: z.input<typeof settingsInputSchema>,
  { fallback = "Failed to save settings", keepalive }: {
    fallback?: string;
    keepalive?: boolean;
  } = {}
): Promise<void> {
  await putJson("/api/settings", patch, fallback, keepalive);
}

// Save what changed in the board list (#298, #396): the boards this form
// touched (names, visibility, icon, theme, and a layout when it changed),
// the ids it removed, the order when it changed. Answers with them all as
// they're stored then, changes made elsewhere included.
export async function saveBoards(
  patch: ListPatch<z.input<typeof boardsUpdateSchema>[number]>,
  { keepalive }: { keepalive?: boolean } = {}
): Promise<Board[] | null> {
  const fallback = "Failed to save boards";
  const res = await sendPut("/api/boards", patch, fallback, keepalive);
  await stored(res, fallback);
  const list: unknown = await res.json().catch(() => null);
  return Array.isArray(list) ? list : null;
}

// Add a board, empty or from a template with cards of its own (#827).
export async function createBoard(name: string, template: BoardTemplateId, tiles: CardAudience = "admin"): Promise<{ board: Board; widgets: WidgetInstance[] }> {
  let res: Response;
  try {
    res = await fetchWithReauth("/api/boards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, template, ...(tiles !== "admin" && { tiles }) }),
    });
  } catch {
    throw new Error("Couldn't add the board");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(res.status === 401 ? refusedWords() : apiErrorMessage(data, "Couldn't add the board"));
  return data as { board: Board; widgets: WidgetInstance[] };
}

// Save one board's arrangement from the layout editor, with the page-level
// scale and spacing. `was` is what it was changed from (#1314). Answers with
// the board as it's stored when it was changed elsewhere since: with this
// change in it too, or, `refused`, without it, as they can't both be kept.
// `pageWas` and `page` are the same for the scale and spacing (#1374).
type LayoutUpdate = z.input<typeof boardLayoutUpdateSchema>;
export async function saveBoardLayout(
  boardId: string,
  layout: Omit<LayoutUpdate, "was" | "pageWas">,
  { keepalive, was, pageWas }: { keepalive?: boolean } & Pick<LayoutUpdate, "was" | "pageWas"> = {}
): Promise<{ layout?: Arrangement; page?: PageLayout; refused?: boolean }> {
  const fallback = "Failed to save layout";
  const res = await sendPut(`/api/boards/${encodeURIComponent(boardId)}/layout`, { ...layout, was, pageWas }, fallback, keepalive);
  const answer = (await res.clone().json().catch(() => null)) as { layout?: Arrangement; page?: PageLayout } | null;
  const now = { ...(answer?.layout && { layout: answer.layout }), ...(answer?.page && { page: answer.page }) };
  if (res.status === 409 && answer?.layout) return { ...now, refused: true };
  await stored(res, fallback);
  return now;
}

// Save what changed in the integration list (#300, #396). `was` has the ones in
// `upsert` as they were when this page changed them (#1529): what was changed
// elsewhere since stays, and it answers with them as they're stored then. A
// new one is in `upsert` alone.
export async function saveIntegrations(
  patch: ListPatch<MarkedIntegration> & { was?: MarkedIntegration[] },
  { keepalive }: { keepalive?: boolean } = {}
): Promise<MarkedIntegration[]> {
  const fallback = "Failed to save integrations";
  const res = await sendPut("/api/integrations", patch, fallback, keepalive);
  const answer = (await res.clone().json().catch(() => null)) as { changed?: string[]; now?: unknown } | null;
  if (res.status === 404 && patch.was) throw new GoneElsewhere();
  if (res.status === 409 && answer?.changed) throw new ChangedElsewhere(answer.changed, answer.now as MarkedIntegration);
  await stored(res, fallback);
  return Array.isArray(answer?.now) ? (answer.now as MarkedIntegration[]) : [];
}

// One widget edited in place from the layout editor (#303): the instance as
// stored (secrets included) with what its editor offers to pick from.
export async function fetchWidgetForEditing(id: string): Promise<WidgetEditContext> {
  let res: Response;
  try {
    res = await fetchWithReauth(`/api/widgets/${encodeURIComponent(id)}`);
  } catch {
    throw new Error("Couldn't load the widget");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(apiErrorMessage(data, "Couldn't load the widget"));
  return data as WidgetEditContext;
}

// Save that one widget; the others stay exactly as stored.
export async function saveWidget(widget: WidgetInstance, { keepalive }: { keepalive?: boolean } = {}): Promise<void> {
  await putJson(`/api/widgets/${encodeURIComponent(widget.id)}`, widget, "Failed to save the widget", keepalive);
}

// Delete a widget and its rows on every board (#318). `onlyOn`: not when a
// board other than that one shows it (#1313). `undo`: a name for the removal
// it's one of, for undoRemove.
export async function deleteWidget(id: string, { keepalive, onlyOn, as, undo }: { keepalive?: boolean; onlyOn?: string; as?: string; undo?: string } = {}): Promise<void> {
  const only = new URLSearchParams({ ...(onlyOn !== undefined && { onlyOn }), ...(as !== undefined && { as }), ...(undo !== undefined && { undo }) }).toString();
  let res: Response;
  try {
    res = await fetchWithReauth(`/api/widgets/${encodeURIComponent(id)}${only && `?${only}`}`, { method: "DELETE", keepalive });
  } catch {
    throw new Error("Couldn't remove the widget");
  }
  // One that's gone already, as from another tab, is as asked for.
  if (!res.ok && res.status !== 404) {
    const data = await res.json().catch(() => null);
    throw new Error(apiErrorMessage(data, "Couldn't remove the widget"));
  }
}

// The widgets of one removal back (#1527). Answers with every widget and board
// as they're stored then.
export async function undoRemove(undo: string): Promise<{ widgets: WidgetInstance[]; boards: Board[] }> {
  let res: Response;
  try {
    res = await fetchWithReauth("/api/widgets/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ undo }) });
  } catch {
    throw new Error("CtrlCenter didn't answer");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(res.status === 401 ? refusedWords() : apiErrorMessage(data, "Something went wrong"));
  return data as { widgets: WidgetInstance[]; boards: Board[] };
}

// Delete a board and the cards on no other one (#827), at once. Answers with
// the ids of those that went.
export async function deleteBoardAndCards(id: string): Promise<string[]> {
  let res: Response;
  try {
    res = await fetchWithReauth(`/api/boards/${encodeURIComponent(id)}?cards=own`, { method: "DELETE" });
  } catch {
    throw new Error("Couldn't delete the board");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(res.status === 401 ? refusedWords() : apiErrorMessage(data, "Couldn't delete the board"));
  return (data as { widgets: string[] }).widgets;
}

// Add a widget of a type, with its defaults (the palette, #303).
// `integration`: the one a tile is for (#1186).
export const createWidget = (type: string, integration?: string): Promise<WidgetInstance> => postWidget({ type, ...(integration ? { integration } : {}) }, "Couldn't add the widget");
// A copy of a widget, with everything it's set to (#830).
export const duplicateWidget = (id: string): Promise<WidgetInstance> => postWidget({ copyOf: id }, "Couldn't copy the widget");

async function postWidget(body: { type: string; integration?: string } | { copyOf: string }, fallback: string): Promise<WidgetInstance> {
  let res: Response;
  try {
    res = await fetchWithReauth("/api/widgets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(fallback);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(apiErrorMessage(data, fallback));
  return data as WidgetInstance;
}

// Save what changed in the theme gallery (#1346). Called by the admin frame's autosave, so
// an edit still saves after the Themes page is left (#584).
export async function saveThemes(patch: ListPatch<ThemeEntryConfig>, opts?: { keepalive?: boolean }): Promise<void> {
  // Said after "Couldn't save", which it only said again (#1371).
  await putJson("/api/themes", patch, "Try again in a moment.", opts?.keepalive);
}
