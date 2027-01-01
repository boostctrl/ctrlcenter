import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import ReauthDialog from "./ReauthDialog";
import { refusedWords, requestReauth } from "./reauth";
import { PrefsProvider } from "@/components/PrefsProvider";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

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

// #915, #960: the password and then the code were asked for, and nothing said
// what for.
describe("ReauthDialog with an authenticator", () => {
  const answers = (...all: [number, unknown][]) => {
    const sent = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => {
      const [status, body] = all.length > 1 ? all.shift()! : all[0];
      return Response.json(body, { status });
    });
    vi.stubGlobal("fetch", sent);
    return sent;
  };

  it("asks for its code alone, says what for, and sends no password", async () => {
    const sent = answers([401, { error: "That code didn't match", totpRequired: true }], [200, { ok: true }]);
    render(<ReauthDialog />);
    let settled: Promise<boolean> = Promise.resolve(false);
    act(() => {
      settled = requestReauth(true, "confirm", { what: "Making new recovery codes" });
    });
    const field = await screen.findByLabelText<HTMLInputElement>("Authentication code");
    expect(screen.getByText(/^Making new recovery codes needs a code from your authenticator, or a recovery code, so/)).toBeDefined();
    expect(screen.queryByLabelText("Password")).toBeNull();
    fireEvent.change(field, { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByText("That code didn't match");
    // Gone, as it works no second time.
    expect(field.value).toBe("");
    fireEvent.change(field, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await settled).toBe(true);
    expect(sent.mock.calls.map(([url, init]) => [url, init?.body])).toEqual([
      ["/api/reauth", '{"totp":"000000"}'],
      ["/api/reauth", '{"totp":"123456"}'],
    ]);
  });

  it("asks for the password once the authenticator is off elsewhere", async () => {
    const sent = answers([401, { error: "Enter your password", totpRequired: false }], [200, { ok: true }]);
    render(<ReauthDialog />);
    let settled: Promise<boolean> = Promise.resolve(false);
    act(() => {
      settled = requestReauth(true, "confirm", {});
    });
    fireEvent.change(await screen.findByLabelText("Authentication code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "pw" } });
    expect(screen.queryByLabelText("Authentication code")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await settled).toBe(true);
    expect(sent.mock.lastCall?.[1]?.body).toBe('{"password":"pw"}');
  });

  it("turns into a sign-in when the wrong codes have ended the session", async () => {
    const sent = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) =>
      url === "/api/reauth"
        ? Response.json({ error: "Too many wrong codes, so you've been signed out. Sign in again to carry on.", totpRequired: true, signedOut: true }, { status: 401 })
        : url === "/api/auth/providers"
          ? Response.json({ oidc: null })
          : Response.json({ ok: true })
    );
    vi.stubGlobal("fetch", sent);
    render(<ReauthDialog />);
    let settled: Promise<boolean> = Promise.resolve(false);
    act(() => {
      settled = requestReauth(true, "confirm", { what: "Making new recovery codes", passkey: true });
    });
    fireEvent.change(await screen.findByLabelText("Authentication code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByRole("dialog", { name: "Your session ended" });
    screen.getByText(/you've been signed out/);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse" } });
    fireEvent.change(screen.getByLabelText("Authentication code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await settled).toBe(true);
    expect(sent.mock.calls.at(-1)?.[0]).toBe("/api/login");
    expect(sent.mock.calls.at(-1)?.[1]?.body).toBe('{"password":"correct horse","totp":"123456"}');
  });

  it("goes on to the code when a sign-in's password was right, with nothing said to be wrong", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/login" ? Response.json({ error: "Enter your authentication code", totpRequired: true }, { status: 401 }) : url === "/api/account" ? Response.json({ error: "Unauthorized" }, { status: 401 }) : Response.json({})
      )
    );
    render(<ReauthDialog />);
    act(() => void requestReauth(false, "signin"));
    fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const field = await screen.findByLabelText("Authentication code");
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(screen.queryByText("Enter your authentication code")).toBeNull();
    // Sent with a code that's wrong, it says so.
    fireEvent.change(field, { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText("Enter your authentication code");
    act(() => screen.getByRole("button", { name: "Cancel" }).click());
  });

  it("asks no password then of an account that has none", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url === "/api/reauth" ? Response.json({ error: "Too many wrong codes, so you've been signed out.", totpRequired: true, signedOut: true }, { status: 401 }) : Response.json({ oidc: null })
    ));
    render(<ReauthDialog />);
    act(() => void requestReauth(true, "confirm", { passkey: true, password: false }));
    fireEvent.change(await screen.findByLabelText("Authentication code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByRole("dialog", { name: "Your session ended" });
    screen.getByRole("button", { name: "Sign in with a passkey" });
    expect([screen.queryByLabelText("Password"), screen.queryByLabelText("Authentication code"), screen.queryByRole("button", { name: "Sign in" })]).toEqual([null, null, null]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  });

  it("offers it beside a passkey or a provider, to an account with no password too", async () => {
    render(<ReauthDialog />);
    act(() => void requestReauth(true, "confirm", { provider: "Nextcloud", passkey: true, password: false, what: "Adding a passkey" }));
    await screen.findByLabelText("Authentication code");
    expect(screen.getByText(/^Adding a passkey needs you to confirm it's you, with a passkey, through Nextcloud or with a code from your authenticator, so/)).toBeDefined();
    expect(screen.getByText("or with a code")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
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

// #1403: a save refused with 401 opened "Your session ended" whoever they
// were by then, and checked the founding admin's password.
describe("ReauthDialog when a request is refused as signed out", () => {
  // Who the browser turns out to be signed in as, and the page's dialog.
  const page = (now: { id: string; role: string } | null, admin = true) => {
    const asked = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) =>
      url === "/api/account" ? Response.json(now ?? {}, { status: now ? 200 : 401 }) : url === "/api/login" ? Response.json({ ok: true }) : Response.json({ oidc: null })
    );
    vi.stubGlobal("fetch", asked);
    const { unmount } = render(
      <PrefsProvider
        defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }}
        weatherEnabled={false}
        defaultTheme={{ mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a5f3fc", accentTo: "#4ade80" }}
        account={{ id: "sam", name: "Sam", admin }}
      >
        <ReauthDialog />
      </PrefsProvider>
    );
    let settled!: Promise<boolean>;
    act(() => void (settled = requestReauth(false, "signin")));
    return { asked, settled, unmount };
  };

  it("says so to an admin made a member, with nothing to sign in with", async () => {
    const { settled } = page({ id: "sam", role: "member" });
    await screen.findByRole("dialog", { name: "You're no longer an admin" });
    expect(screen.queryByLabelText("Password")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(await settled).toBe(false);
    // And beside what wasn't saved, where it said to sign in again.
    expect(refusedWords()).toBe("You're no longer an admin, so this can't be saved.");
  });

  it("signs back in as the account the page is for, where nobody or someone else is signed in", async () => {
    for (const now of [null, { id: "kim", role: "member" }]) {
      const { asked, settled, unmount } = page(now);
      await screen.findByRole("dialog", { name: "Your session ended" });
      fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse" } });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
      expect(await settled).toBe(true);
      const sent = asked.mock.calls.find(([url]) => url === "/api/login")?.[1]?.body;
      expect(JSON.parse(String(sent))).toEqual({ username: "sam", password: "correct horse" });
      expect(refusedWords()).toMatch(/^You've been signed out/);
      unmount();
    }
  });

  // The sign-in page takes one, and here only a password got back to the edit.
  it("signs back in with a passkey, if it's this account's", async () => {
    for (const [id, ok] of [["sam", true], ["kim", false]] as const) {
      let who: string | null = null;
      const { asked, settled, unmount } = page(null);
      const before = asked.getMockImplementation()!;
      asked.mockImplementation(async (url, init) => {
        if (url === "/api/auth/passkey/options") return Response.json({ challenge: "c" });
        if (url === "/api/auth/passkey") {
          who = id;
          return Response.json({ ok: true });
        }
        return url === "/api/account" && who ? Response.json({ id: who, role: "admin" }) : before(url, init);
      });
      webAuthn.startAuthentication.mockResolvedValueOnce({ id: "cred-1" });
      await screen.findByRole("dialog", { name: "Your session ended" });
      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Password")));
      fireEvent.click(screen.getByRole("button", { name: "Sign in with a passkey" }));
      if (ok) expect(await settled).toBe(true);
      else {
        await screen.findByText(/^That passkey is another account's/);
        // Nor is the next save theirs.
        expect(asked.mock.calls.filter(([url]) => url === "/api/logout")).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(await settled).toBe(false);
      }
      unmount();
    }
  });

  it("signs back in through the provider, if it's this account's, and can tell", async () => {
    for (const [now, says] of [[{ id: "sam", role: "admin" }, null], [{ id: "kim", role: "admin" }, /^That sign-in is another account's/], [null, /^Couldn't tell whose sign-in that was/]] as const) {
      let done = false;
      const { asked, settled, unmount } = page(null);
      const before = asked.getMockImplementation()!;
      asked.mockImplementation(async (url, init) => {
        if (url === "/api/auth/providers") return Response.json({ oidc: { label: "Nextcloud" } });
        return url === "/api/account" && done && now ? Response.json(now) : before(url, init);
      });
      vi.stubGlobal("open", vi.fn(() => ({ closed: false })));
      fireEvent.click(await screen.findByRole("button", { name: /Nextcloud/ }));
      done = true;
      act(() => void window.dispatchEvent(new MessageEvent("message", { origin: window.location.origin, data: { type: "ctrlcenter:oidc", ok: true } })));
      if (!says) expect(await settled).toBe(true);
      else {
        await screen.findByText(says);
        // Nor is the next save theirs.
        expect(asked.mock.calls.filter(([url]) => url === "/api/logout")).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(await settled).toBe(false);
      }
      unmount();
    }
  });

  // A wrong two-factor code is a 401 too: it opened "Your session ended".
  it("asks nothing of someone signed in as they were, whose answer says what was wrong", async () => {
    for (const admin of [true, false]) {
      const { settled, unmount } = page({ id: "sam", role: admin ? "admin" : "member" }, admin);
      expect(await settled).toBe(false);
      expect(screen.queryByRole("dialog")).toBeNull();
      unmount();
    }
  });

  it("lets go of what waits on it when it leaves the page", async () => {
    const { settled, unmount } = page(null);
    unmount();
    expect(await settled).toBe(false);
  });
});
