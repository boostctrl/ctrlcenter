import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import ApiWidget from "./ApiWidget";

// A number card that has nothing to show (#1335).
describe("a number card that can't be read", () => {
  it("says what the error means, where it said only HTTP 404", () => {
    render(<ApiWidget title="Disk" result={{ view: null, error: "HTTP 404" }} />);
    expect(screen.getByText(/^HTTP 404 — nothing is at this address/)).toBeTruthy();
  });

  it("says a visitor's as it comes", () => {
    render(<ApiWidget title="Disk" result={{ view: null, error: "Unavailable" }} />);
    expect(screen.getByText("Unavailable")).toBeTruthy();
  });
});

// A text in a row ran on under the next card, over its own label, and a
// phone's page slid sideways. What a page does with these is the smoke test's.
describe("a card of rows", () => {
  const long = "A backup of the whole house's photographs and documents to the drive in the gar…";
  const rows = (value: string) => render(<ApiWidget title="Backup" result={{ view: { display: "kv", rows: [{ label: "What it copied last", value }] }, error: null }} />);

  it("keeps a long text beside its label, over as many lines as it needs", () => {
    rows(long);
    expect(screen.getByText(long).className).toContain("min-w-0");
    expect(screen.getByText(long).className).toContain("[overflow-wrap:anywhere]");
    expect(screen.getByText(long).className).not.toContain("shrink-0");
    expect(screen.getByText("What it copied last").className).not.toContain("truncate");
  });

  it("cuts a label short beside a figure, with the whole of it at hand", () => {
    rows("1.2 TiB");
    expect(screen.getByText("What it copied last").className).toContain("truncate");
    expect(screen.getByTitle("What it copied last")).toBeTruthy();
  });

  it("says how many more a list has than it shows", () => {
    const list = (more?: number) => <ApiWidget title="Backups" result={{ view: { display: "list", rows: [{ label: "Monday's", value: "" }], more }, error: null }} />;
    const { rerender } = render(list(1290));
    expect(screen.getByText("And 1,290 more.")).toBeTruthy();
    rerender(list());
    expect(screen.queryByText(/ more\./)).toBeNull();
  });

  it("keeps a word with no space in it in a card of one number", () => {
    render(<ApiWidget title="Backup" result={{ view: { display: "stat", label: "Path", value: "x".repeat(79), unit: "", tone: "ok" }, error: null }} />);
    expect(screen.getByText("x".repeat(79)).parentElement!.className).toContain("[overflow-wrap:anywhere]");
  });
});
