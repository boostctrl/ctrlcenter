import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "./Toast";
import TwoFactor from "./TwoFactor";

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
});
