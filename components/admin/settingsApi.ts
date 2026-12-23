import type { z } from "zod";
import type {
  boardLayoutUpdateSchema,
  boardsUpdateSchema,
  settingsInputSchema,
} from "@/lib/schema";
import type { Board, ThemeEntryConfig, WidgetInstance } from "@/lib/schema";
import type { BoardTemplateId } from "@/lib/board-templates";
import type { WidgetEditContext } from "@/lib/config/widgets";
import type { ListPatch } from "@/lib/list-patch";
import { apiErrorMessage } from "./apiError";
import { fetchWithReauth } from "./reauth";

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
  let res: Response;
  try {
    res = await fetchWithReauth(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive,
    });
  } catch {
    throw new Error(fallback);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(res.status === 401 ? SIGNED_OUT : apiErrorMessage(data, fallback));
  }
}

// What a save reports when the session is gone and the admin declined to
// sign in again (#399): the draft is still on the page.
export const SIGNED_OUT = "You've been signed out. Sign in again to save your changes.";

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
// the ids it removed, the order when it changed.
export async function saveBoards(
  patch: ListPatch<z.input<typeof boardsUpdateSchema>[number]>,
  { keepalive }: { keepalive?: boolean } = {}
): Promise<void> {
  await putJson("/api/boards", patch, "Failed to save boards", keepalive);
}

// Add a board, empty or from a template with cards of its own (#827).
export async function createBoard(name: string, template: BoardTemplateId): Promise<{ board: Board; widgets: WidgetInstance[] }> {
  let res: Response;
  try {
    res = await fetchWithReauth("/api/boards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, template }),
    });
  } catch {
    throw new Error("Couldn't add the board");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(res.status === 401 ? SIGNED_OUT : apiErrorMessage(data, "Couldn't add the board"));
  return data as { board: Board; widgets: WidgetInstance[] };
}

// Save one board's arrangement from the layout editor, with the page-level
// scale and spacing.
export async function saveBoardLayout(
  boardId: string,
  layout: z.input<typeof boardLayoutUpdateSchema>,
  { keepalive }: { keepalive?: boolean } = {}
): Promise<void> {
  await putJson(
    `/api/boards/${encodeURIComponent(boardId)}/layout`,
    layout,
    "Failed to save layout",
    keepalive
  );
}

// Save what changed in the integration list (#300, #396).
export async function saveIntegrations(
  patch: ListPatch<unknown>,
  { keepalive }: { keepalive?: boolean } = {}
): Promise<void> {
  await putJson("/api/integrations", patch, "Failed to save integrations", keepalive);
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

// Delete a widget and its rows on every board (#318).
export async function deleteWidget(id: string): Promise<void> {
  let res: Response;
  try {
    res = await fetchWithReauth(`/api/widgets/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch {
    throw new Error("Couldn't remove the widget");
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(apiErrorMessage(data, "Couldn't remove the widget"));
  }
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
  if (!res.ok) throw new Error(res.status === 401 ? SIGNED_OUT : apiErrorMessage(data, "Couldn't delete the board"));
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

// The theme gallery, saved whole. Called by the admin frame's autosave, so
// an edit still saves after the Themes page is left (#584).
export async function saveThemes(entries: ThemeEntryConfig[], opts?: { keepalive?: boolean }): Promise<void> {
  const res = await fetch("/api/themes", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(entries),
    keepalive: opts?.keepalive,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(apiErrorMessage(data, "Failed to save themes"));
  }
}
