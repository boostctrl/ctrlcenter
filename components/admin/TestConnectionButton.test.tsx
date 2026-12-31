import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TestConnectionButton from "./TestConnectionButton";

const respond = (status: number, body: string) =>
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(body, { status }))
  );

function Probe() {
  return (
    <TestConnectionButton<{ ok: boolean }>
      endpoint="/api/test"
      label="Test"
      pendingLabel="Testing…"
      renderResult={(d) => <span>{d.ok ? "✓ Works" : "✗ Broken"}</span>}
    />
  );
}

describe("TestConnectionButton", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders the caller's result for a JSON reply", async () => {
    respond(200, JSON.stringify({ ok: true }));
    render(<Probe />);
    await userEvent.click(screen.getByRole("button", { name: "Test" }));
    expect(await screen.findByText("✓ Works")).toBeTruthy();
  });

  it("shows the server's error for a non-2xx", async () => {
    respond(401, JSON.stringify({ error: "Session expired" }));
    render(<Probe />);
    await userEvent.click(screen.getByRole("button", { name: "Test" }));
    expect(await screen.findByText("✗ Session expired")).toBeTruthy();
  });

  // #470: a 200 that isn't JSON (an auth proxy's sign-in page) settled on
  // nothing at all, neither ✓ nor ✗.
  it.each([
    ["an HTML page", "<!doctype html><title>Sign in</title>"],
    ["an empty body", ""],
    ["a bare JSON string", JSON.stringify("ok")],
  ])("fails visibly on a 200 with %s", async (_, body) => {
    respond(200, body);
    render(<Probe />);
    await userEvent.click(screen.getByRole("button", { name: "Test" }));
    expect(await screen.findByText("✗ Unexpected response")).toBeTruthy();
  });

  // #875: the button was disabled while it worked, which dropped the focus
  // to the page.
  it("keeps the focus on the button while it works, and after", async () => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => (answer = r))));
    render(<Probe />);
    const button = screen.getByRole("button", { name: "Test" });
    await userEvent.click(button);
    expect(button.textContent).toBe("Testing…");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(button);
    // A second press while it works sends nothing more.
    await userEvent.click(button);
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    answer(new Response(JSON.stringify({ ok: true })));
    await screen.findByText("✓ Works");
    expect(document.activeElement).toBe(button);
  });

  it("says nothing of an address the field no longer has, till it's tried", async () => {
    respond(200, JSON.stringify({ ok: false }));
    const Feed = ({ url }: { url: string }) => (
      <TestConnectionButton<{ ok: boolean }> endpoint="/api/test" body={{ url }} about={url} label="Test" pendingLabel="Testing…" renderResult={(d) => <span>{d.ok ? "✓ Works" : "✗ Broken"}</span>} />
    );
    const { rerender } = render(<Feed url="https://old.example" />);
    await userEvent.click(screen.getByRole("button", { name: "Test" }));
    await screen.findByText("✗ Broken");
    rerender(<Feed url="https://new.example" />);
    expect(screen.queryByText("✗ Broken")).toBeNull();
    respond(200, JSON.stringify({ ok: true }));
    await userEvent.click(screen.getByRole("button", { name: "Test" }));
    await screen.findByText("✓ Works");
  });
});
