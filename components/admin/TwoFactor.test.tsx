import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "./Toast";

const saved: [string, string][] = [];
vi.mock("@/lib/download", () => ({ downloadText: (name: string, text: string) => saved.push([name, text]) }));
const { default: TwoFactor } = await import("./TwoFactor");

const SECRET = "JBSWY3DPEHPK3PXP";
const URI = `otpauth://totp/CtrlCenter:sam?secret=${SECRET}&issuer=CtrlCenter`;

afterEach(() => vi.unstubAllGlobals());

// Setting up two-factor on the phone that holds the authenticator app
// (#731): it can't scan its own screen, so it opens the app from a link or
// copies the key whole.
describe("TwoFactor setup", () => {
  it("offers the authenticator link and copies the key without its spaces", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ secret: SECRET, otpauthUri: URI, qr: "data:image/png;base64,AA==" }))
    );
    render(
      <ToastProvider>
        <TwoFactor enabled={false} onChange={() => {}} />
      </ToastProvider>
    );
    await user.click(screen.getByRole("button", { name: "Enable" }));
    const open = await screen.findByRole("link", { name: "Open in an authenticator app" });
    expect(open.getAttribute("href")).toBe(URI);
    screen.getByText("JBSW Y3DP EHPK 3PXP");
    await user.click(screen.getByRole("button", { name: "Copy the key" }));
    expect(await navigator.clipboard.readText()).toBe(SECRET);
    screen.getByRole("button", { name: "Copied" });
  });

  // #790: the recovery codes copy, or save as a file, in one go.
  it("copies the recovery codes whole, and downloads them", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "POST" && String(init.body ?? "").includes("code")
          ? Response.json({ ok: true, recoveryCodes: ["aaaa-1111", "bbbb-2222"], signedOut: 2 })
          : Response.json({ secret: SECRET, otpauthUri: URI, qr: "data:image/png;base64,AA==" })
      )
    );
    render(
      <ToastProvider>
        <TwoFactor enabled={false} onChange={() => {}} />
      </ToastProvider>
    );
    await user.click(screen.getByRole("button", { name: "Enable" }));
    await user.type(await screen.findByLabelText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Activate" }));
    // The focus goes to them, not to the page, saying what they are (#915).
    const heading = await screen.findByRole("heading", { name: "Save your recovery codes" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    // The account's other sessions ended with it (#1112), and it says so.
    screen.getByText(/Your 2 other sessions were signed out\. Sign in there again, with a code from now on\./);
    expect(heading.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(heading.getAttribute("aria-describedby")!)?.textContent).toMatch(/won't be\s+shown again\. There are 2, listed below\./);
    expect(screen.getByRole("list", { name: "Your 2 recovery codes" }).children).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Copy all" }));
    const copied = await navigator.clipboard.readText();
    expect(copied).toContain("aaaa-1111\nbbbb-2222\n");
    // It says which site they're for, and says it copied them.
    expect(copied).toMatch(/^CtrlCenter two-factor recovery codes for localhost/);
    expect(screen.getByRole("status").textContent).toBe("Copied all 2 codes. Paste them somewhere safe.");
    await user.click(screen.getByRole("button", { name: "Download" }));
    expect(saved).toEqual([["ctrlcenter-recovery-codes-localhost.txt", copied]]);
    expect(screen.getByRole("status").textContent).toBe("Downloaded as a text file. Keep it somewhere safe.");
  });

  // #1101: a wrong code's message wasn't announced.
  it("says a wrong code where a screen reader hears it", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "POST" && String(init.body ?? "").includes("code")
          ? Response.json({ error: "That code didn't match. Try the current one." }, { status: 400 })
          : Response.json({ secret: SECRET, otpauthUri: URI, qr: "data:image/png;base64,AA==" })
      )
    );
    render(
      <ToastProvider>
        <TwoFactor enabled={false} onChange={() => {}} />
      </ToastProvider>
    );
    await user.click(screen.getByRole("button", { name: "Enable" }));
    await user.type(await screen.findByLabelText("6-digit code"), "000000");
    await user.click(screen.getByRole("button", { name: "Activate" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/didn't match/);
    // The next code typed takes its place.
    const code = screen.getByLabelText<HTMLInputElement>("6-digit code");
    expect(document.activeElement).toBe(code);
    expect([code.selectionStart, code.selectionEnd]).toEqual([0, 6]);
  });
});

// #915: the only way to new ones was to turn the factor off and on again.
describe("the recovery codes there are", () => {
  const show = (left: number | undefined, over: { enabled?: boolean; required?: boolean } = {}) =>
    render(
      <ToastProvider>
        <TwoFactor enabled onChange={() => {}} codesLeft={left} {...over} />
      </ToastProvider>
    );

  it("says how many are left, and makes new ones in their place", async () => {
    const user = userEvent.setup();
    const asked = vi.fn<typeof fetch>(async () => Response.json({ ok: true, recoveryCodes: ["cccc-3333", "dddd-4444"] }));
    vi.stubGlobal("fetch", asked);
    show(1);
    screen.getByText("1 recovery code left.");
    await user.click(screen.getByRole("button", { name: "New recovery codes" }));
    // Nothing's done until it's said what it does.
    expect(asked).not.toHaveBeenCalled();
    screen.getByText(/the ones you have stop working/);
    await user.click(screen.getByRole("button", { name: "Make new codes" }));
    const heading = await screen.findByRole("heading", { name: "Save your new recovery codes" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(asked.mock.calls[0]).toEqual(["/api/2fa/recovery-codes", { method: "POST" }]);
    screen.getByText(/The ones you had no longer work\./);
    expect(screen.getByRole("list", { name: "Your 2 recovery codes" }).children).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: /I've saved/ }));
    screen.getByText("2 recovery codes left.");
  });

  it("says so where it couldn't, and leaves the count", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Too many attempts. Try again later." }, { status: 429 })));
    show(7);
    await user.click(screen.getByRole("button", { name: "New recovery codes" }));
    await user.click(screen.getByRole("button", { name: "Make new codes" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Too many attempts. Try again later.");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    screen.getByText("7 recovery codes left.");
  });

  it("has them where an admin requires the factor, and not while it's off", () => {
    const { unmount } = show(0, { required: true });
    screen.getByText(/^No recovery codes left: make new ones/);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["New recovery codes"]);
    unmount();
    show(0, { enabled: false });
    expect(screen.queryByText(/recovery codes left/i)).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Enable"]);
  });
});
