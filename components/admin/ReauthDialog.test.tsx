import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import ReauthDialog from "./ReauthDialog";
import { requestReauth } from "./reauth";

// The "Confirm it's you" dialog for a session from a provider (#504): the
// provider's button, the password only when the account has one, and the
// popup's answer settling it.
afterEach(() => vi.unstubAllGlobals());

// #857: it opened behind the change password dialog, which asks for it.
describe("ReauthDialog asked for by another dialog", () => {
  it("opens outside whatever it's mounted in, in front of it", async () => {
    const { container } = render(<ReauthDialog />);
    act(() => void requestReauth(false));
    const dialog = await screen.findByRole("dialog", { name: "Confirm it's you" });
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.className).toContain("z-[70]");
    act(() => screen.getByRole("button", { name: "Cancel" }).click());
  });
});

describe("ReauthDialog with a provider", () => {
  it("offers the provider and the password, and settles when the popup reports success", async () => {
    render(<ReauthDialog />);
    const fakePopup = { closed: false };
    vi.stubGlobal("open", vi.fn(() => fakePopup));
    let settled: Promise<boolean> = Promise.resolve(false);
    act(() => {
      settled = requestReauth(false, "confirm", { provider: "Nextcloud" });
    });
    const button = await screen.findByRole("button", { name: "Confirm with Nextcloud" });
    expect(screen.getByText(/through Nextcloud or with your password/)).toBeDefined();
    expect(screen.getByLabelText("Password")).toBeDefined();
    fireEvent.click(button);
    expect(window.open).toHaveBeenCalledWith("/api/auth/oidc/start?purpose=reauth&popup=1", "ctrlcenter-oidc", expect.any(String));
    // The popup's last page posts the outcome back.
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { origin: window.location.origin, data: { type: "ctrlcenter:oidc", ok: true } }));
    });
    expect(await settled).toBe(true);
  });

  it("leaves the password out for an account that has none, and says why a confirmation failed", async () => {
    render(<ReauthDialog />);
    vi.stubGlobal("open", vi.fn(() => ({ closed: false })));
    act(() => {
      void requestReauth(false, "confirm", { provider: "Nextcloud", password: false });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Confirm with Nextcloud" }));
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", { origin: window.location.origin, data: { type: "ctrlcenter:oidc", ok: false, error: "mismatch" } })
      );
    });
    await waitFor(() => expect(screen.getByText(/different account/)).toBeDefined());
    // Requests share one dialog until it settles.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  });

  it("ignores a message from another origin", async () => {
    render(<ReauthDialog />);
    vi.stubGlobal("open", vi.fn(() => ({ closed: false })));
    act(() => {
      void requestReauth(false, "confirm", { provider: "Nextcloud" });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Confirm with Nextcloud" }));
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { origin: "https://evil.test", data: { type: "ctrlcenter:oidc", ok: true } }));
    });
    expect(screen.getByRole("dialog")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  });
});

// With a passkey (#676): offered first when the account has one for this
// address and the browser can use it; the browser's answer goes to the
// confirmation route, and the dialog settles.
const webAuthn = vi.hoisted(() => ({ supported: true, startAuthentication: vi.fn() }));
vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => webAuthn.supported,
  startAuthentication: (o: unknown) => webAuthn.startAuthentication(o),
}));

describe("ReauthDialog with a passkey", () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("confirms with the passkey and settles", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === "/api/reauth/passkey/options" ? json(200, { challenge: "c", allowCredentials: [{ id: "cred-1" }] }) : json(200, { ok: true })
    );
    vi.stubGlobal("fetch", fetchMock);
    webAuthn.startAuthentication.mockResolvedValueOnce({ id: "cred-1" });
    render(<ReauthDialog />);
    let settled: Promise<boolean> = Promise.resolve(false);
    act(() => {
      settled = requestReauth(false, "confirm", { passkey: true, password: true });
    });
    const button = await screen.findByRole("button", { name: "Confirm with a passkey" });
    expect(screen.getByText(/with a passkey or with your password/)).toBeDefined();
    expect(screen.getByLabelText("Password")).toBeDefined();
    fireEvent.click(button);
    expect(await settled).toBe(true);
    expect(webAuthn.startAuthentication).toHaveBeenCalledWith({ optionsJSON: { challenge: "c", allowCredentials: [{ id: "cred-1" }] } });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/reauth/passkey", expect.objectContaining({ body: JSON.stringify({ response: { id: "cred-1" } }) }));
  });

  it("offers only the passkey to an account with no password, and says why it didn't take", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url === "/api/reauth/passkey/options" ? json(200, { challenge: "c" }) : json(401, { error: "That passkey isn't one of your account's." })
    ));
    webAuthn.startAuthentication.mockResolvedValueOnce({ id: "cred-x" });
    render(<ReauthDialog />);
    act(() => {
      void requestReauth(false, "confirm", { passkey: true, password: false });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Confirm with a passkey" }));
    expect(screen.queryByLabelText("Password")).toBeNull();
    await waitFor(() => expect(screen.getByText("That passkey isn't one of your account's.")).toBeDefined());
    // Cancelled at the browser's prompt: no error.
    webAuthn.startAuthentication.mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm with a passkey" }));
    await waitFor(() => expect(screen.queryByText(/isn't one of your account's/)).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  });

  it("isn't offered where the browser can't use one", async () => {
    webAuthn.supported = false;
    render(<ReauthDialog />);
    act(() => {
      void requestReauth(false, "confirm", { passkey: true, password: true });
    });
    await screen.findByLabelText("Password");
    expect(screen.queryByRole("button", { name: "Confirm with a passkey" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    webAuthn.supported = true;
  });
});
