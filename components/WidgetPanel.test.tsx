import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance } from "@/lib/schema";
import { ConfirmProvider } from "./admin/Confirm";
import WidgetPanel from "./WidgetPanel";

// Removing a widget for good from its settings panel (#318).
const notes = { ...newInstance("notes", "notes-2"), content: "hi" };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json({ widget: notes, groups: [], tags: [], integrations: [], boards: ["Home", "Media"] });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function setup() {
  const onRemoved = vi.fn();
  render(
    <ConfirmProvider>
      <WidgetPanel id="notes-2" label="Notes 2" onClose={vi.fn()} onSaved={vi.fn()} onRemoved={onRemoved} />
    </ConfirmProvider>
  );
  return { onRemoved };
}

describe("WidgetPanel Remove", () => {
  it("names the boards it comes off, says Undo can't bring it back, then deletes it", async () => {
    const user = userEvent.setup();
    const { onRemoved } = setup();
    await user.click(await screen.findByRole("button", { name: "Remove widget" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Home, Media");
    expect(dialog.textContent).toMatch(/Undo can't bring it back/);
    await user.click(within(dialog).getByRole("button", { name: "Remove widget" }));
    await vi.waitFor(() => expect(onRemoved).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledWith("/api/widgets/notes-2", { method: "DELETE" });
  });

  it("does nothing when the confirmation is cancelled", async () => {
    const user = userEvent.setup();
    const { onRemoved } = setup();
    await user.click(await screen.findByRole("button", { name: "Remove widget" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(onRemoved).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  });
});

// The manual option beside the panel's autosave (#589), as on the admin's
// pages.
describe("WidgetPanel Save now", () => {
  const puts = () => fetchMock.mock.calls.filter(([url, init]) => url === "/api/widgets/notes-2" && init?.method === "PUT");

  it("has nothing to do until the widget is changed, then sends it at once", async () => {
    const user = userEvent.setup();
    setup();
    const saveNow = (await screen.findByRole("button", { name: "Save now" })) as HTMLButtonElement;
    expect(saveNow.disabled).toBe(true);
    screen.getByText("Changes save as you make them");
    await user.type(screen.getByRole("textbox", { name: "Card title" }), "!");
    expect(saveNow.disabled).toBe(false);
    await user.click(saveNow);
    // At once: well inside the pause the autosave would have waited out.
    await vi.waitFor(() => expect(puts()).toHaveLength(1), { timeout: 300 });
    expect(JSON.parse(String(puts()[0][1].body))).toEqual({ ...notes, title: `${notes.title}!` });
    await vi.waitFor(() => expect(saveNow.disabled).toBe(true));
    screen.getByText("Saved");
  });
});
