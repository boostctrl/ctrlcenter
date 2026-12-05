import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "./Toast";
import { ConfirmProvider } from "./Confirm";

// The importer has its own tests.
vi.mock("./ImportFrom", () => ({ default: () => null }));
const downloaded: string[] = [];
vi.mock("@/lib/download", () => ({ downloadJson: (name: string) => downloaded.push(name) }));

const { default: Backup } = await import("./Backup");

afterEach(() => {
  vi.unstubAllGlobals();
  downloaded.length = 0;
});

// #736: the Backup page says what an export holds, that it's done, and that
// a copy of the data folder needs its key.
describe("Backup", () => {
  it("says the export is done, and what it holds", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ apps: [] })));
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    screen.getByText(/announcements, themes, accounts and their preferences, incident notes/);
    screen.getByText(/Backing up the data folder instead\?/);
    expect(screen.queryByText(/Asks you to confirm your password/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Export" }));
    expect(downloaded).toEqual(["ctrlcenter-config.json"]);
    await screen.findByText("Exported as ctrlcenter-config.json");
  });
});
