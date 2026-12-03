import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "./Toast";
import type { ImportPreview } from "@/lib/import/types";

vi.mock("@/components/Icon", () => ({ default: () => null }));
const { default: ImportFrom } = await import("./ImportFrom");

// Bringing in another dashboard's setup (#544): read, shown, picked, added.
const PREVIEW: ImportPreview = {
  files: [{ name: "Pasted text", as: "Homepage services" }],
  apps: [
    { ref: "app:0", name: "Plex", subtitle: "", url: "https://plex.lan", icon: "plex", group: "Media", check: { monitor: true, checkType: "http" } },
    { ref: "app:1", name: "Wiki", subtitle: "", url: "https://wiki.lan", icon: "", group: "", check: { monitor: false, checkType: "http" }, exists: true },
  ],
  bookmarks: [],
  integrations: [
    { ref: "integration:0", type: "sonarr", name: "", url: "http://sonarr:8989", username: "", password: "", apiKey: "k", note: "A note." },
  ],
  channels: [],
  skipped: [{ what: "Grafana", why: "Its address is a Homepage variable." }],
};

let sent: { url: string; body: unknown }[];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body ?? "null")) });
      if (url === "/api/config/import/preview") return Response.json(PREVIEW);
      return Response.json({ apps: 1, bookmarks: 0, integrations: 1, channels: 0 });
    })
  );
  vi.stubGlobal("location", { ...window.location, reload: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

describe("Bring in from another dashboard (#544)", () => {
  it("reads what's pasted, shows it with what's new picked, and adds the picks", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    expect(screen.getByRole("button", { name: "Read" })).toHaveProperty("disabled", true);
    await user.type(screen.getByLabelText("Or paste a file"), "- Media: x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    expect(sent[0]).toEqual({ url: "/api/config/import/preview", body: { files: [{ name: "Pasted text", text: "- Media: x" }] } });

    await screen.findByText("Pasted text");
    const apps = screen.getByRole("group", { name: /Apps/ });
    const plex = within(apps).getByRole("checkbox", { name: /Plex/ }) as HTMLInputElement;
    const wiki = within(apps).getByRole("checkbox", { name: /Wiki/ }) as HTMLInputElement;
    // What's here already starts unpicked, and says so.
    expect([plex.checked, wiki.checked]).toEqual([true, false]);
    expect(within(apps).getByText("already here")).toBeTruthy();
    expect(screen.getByText("A note.")).toBeTruthy();
    expect(screen.getByText(/Not brought in: 1/)).toBeTruthy();

    // A group's box picks or drops all of it.
    const integrations = screen.getByRole("group", { name: /Integrations/ });
    await user.click(within(integrations).getAllByRole("checkbox")[0]);
    expect(screen.getByRole("button", { name: "Add 1 item" })).toBeTruthy();
    await user.click(within(integrations).getAllByRole("checkbox")[0]);
    await user.click(screen.getByRole("button", { name: "Add 2 items" }));
    expect(sent[1].url).toBe("/api/config/import");
    expect(sent[1].body).toEqual({
      apps: [PREVIEW.apps[0]],
      bookmarks: [],
      integrations: PREVIEW.integrations,
      channels: [],
    });
    await screen.findByText(/Added 1 app, 1 integration/);
  });
});
