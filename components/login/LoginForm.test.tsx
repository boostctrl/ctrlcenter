import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import LoginForm from "./LoginForm";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

// Whose name the form starts with (#450): `admin` while that is the only
// account, nothing once there are more, the name used last in this browser
// over both.
describe("LoginForm", () => {
  beforeEach(() => window.localStorage.clear());

  // #715: the founding account's name is said only while it's the one
  // account. Once there are members, every one of them saw it (#450).
  it("prefills admin, and names the founding account, only while that is the one account", () => {
    const one = render(<LoginForm passwordConfigured singleAccount />);
    expect((screen.getByLabelText(/^Username/) as HTMLInputElement).value).toBe("admin");
    expect(screen.getByText(/founding account/)).toBeTruthy();
    // Nothing to type there, so focus starts in the password field.
    expect(document.activeElement).toBe(screen.getByLabelText(/^Password/));
    one.unmount();
    render(<LoginForm passwordConfigured singleAccount={false} />);
    expect((screen.getByLabelText(/^Username/) as HTMLInputElement).value).toBe("");
    expect(screen.queryByText(/founding account/)).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Username/));
  });

  // #1048: signed in already, the page says so above the form, which
  // doesn't take the focus from it.
  it("leaves the focus alone when someone is signed in already", async () => {
    window.localStorage.setItem("ctrlcenter:signin-name", "sam");
    render(<LoginForm passwordConfigured singleAccount signedIn />);
    await waitFor(() => expect((screen.getByLabelText(/^Username/) as HTMLInputElement).value).toBe("sam"));
    expect(document.activeElement).toBe(document.body);
  });

  it("starts with the name used last in this browser", async () => {
    window.localStorage.setItem("ctrlcenter:signin-name", "sam");
    render(<LoginForm passwordConfigured singleAccount={false} />);
    await waitFor(() => expect((screen.getByLabelText(/^Username/) as HTMLInputElement).value).toBe("sam"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/^Password/)));
  });

  // #763: a name typed on a slow first load, before the page came alive,
  // was put back to empty by the next render.
  it("keeps what was typed before the page came alive", async () => {
    window.localStorage.setItem("ctrlcenter:signin-name", "someone-else");
    const container = document.createElement("div");
    container.innerHTML = renderToString(<LoginForm passwordConfigured singleAccount={false} />);
    document.body.appendChild(container);
    const name = container.querySelector<HTMLInputElement>('input[autocomplete^="username"]')!;
    const password = container.querySelector<HTMLInputElement>('input[type="password"]')!;
    name.value = "sam";
    password.value = "pw";
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => {
        root = hydrateRoot(container, <LoginForm passwordConfigured singleAccount={false} />);
      });
      // Another render, as the first keystroke after hydration makes.
      fireEvent.change(password, { target: { value: "pw2" } });
      expect(name.value).toBe("sam");
      expect(password.value).toBe("pw2");
    } finally {
      act(() => root?.unmount());
      container.remove();
    }
  });

  // #764: the code field took over the password's input, so its autoFocus
  // never ran and focus was left on the page.
  it("focuses the code field once the password is accepted", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ totpRequired: true }), { status: 401 })));
    try {
      render(<LoginForm passwordConfigured singleAccount />);
      fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "pw" } });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
      const code = await screen.findByLabelText("Authentication code");
      await waitFor(() => expect(document.activeElement).toBe(code));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // The wrong password stayed in the field, nothing said so to a screen
  // reader, and the message named the password when the name was wrong.
  it("says a refused sign-in aloud, and selects the password for the next", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Wrong username or password" }, { status: 401 })));
    try {
      render(<LoginForm passwordConfigured singleAccount />);
      const password = screen.getByLabelText<HTMLInputElement>(/^Password/);
      fireEvent.change(password, { target: { value: "wrong" } });
      const send = screen.getByRole("button", { name: "Sign in" });
      send.focus();
      fireEvent.click(send);
      expect((await screen.findByRole("alert")).textContent).toBe("Wrong username or password");
      await waitFor(() => expect(document.activeElement).toBe(password));
      expect([password.selectionStart, password.selectionEnd]).toEqual([0, 5]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // #1400: the cursor left the field, and the wrong digits stayed.
  it("selects a wrong code, for the next to take its place", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ totpRequired: true, error: "Invalid code" }, { status: 401 })));
    try {
      render(<LoginForm passwordConfigured singleAccount />);
      fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "pw" } });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
      const code = (await screen.findByLabelText("Authentication code")) as HTMLInputElement;
      fireEvent.change(code, { target: { value: "123456" } });
      const send = code.closest("form")!.querySelector<HTMLButtonElement>("button[type=submit]")!;
      send.focus();
      fireEvent.click(send);
      await screen.findByText("Invalid code");
      await waitFor(() => expect(document.activeElement).toBe(code));
      expect([code.selectionStart, code.selectionEnd]).toEqual([0, 6]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says so and lets the form be sent again when the server can't be reached (#462)", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<LoginForm passwordConfigured singleAccount />);
      fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "pw" } });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
      await waitFor(() => expect(screen.getByText(/Couldn't reach CtrlCenter/)).toBeTruthy());
      const button = screen.getByRole("button", { name: "Sign in" }) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
