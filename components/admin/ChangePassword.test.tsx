import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "./Toast";
import ChangePassword from "./ChangePassword";
import ReauthDialog from "./ReauthDialog";
import { requestReauth } from "./reauth";

// The account's own password card (#423), on the account page, which is the
// one place for it (#578). It mentions ADMIN_PASSWORD only to the account
// that variable stands in for (#576).
describe("ChangePassword", () => {
  it("keeps the password form and its contents when Escape dismisses reauthentication", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ChangePassword />
        <ReauthDialog />
      </ToastProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Change password" }));
    await user.type(screen.getByLabelText("Current password"), "old-secret");
    let result: Promise<boolean>;
    act(() => {
      result = requestReauth();
    });
    await screen.findByRole("dialog", { name: "Confirm it's you" });
    await user.keyboard("{Escape}");
    expect(await result!).toBe(false);
    expect(screen.queryByRole("dialog", { name: "Confirm it's you" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Change password" })).toBeTruthy();
    expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe("old-secret");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Change password" })).toBeNull();
  });
  it("speaks to the account on its own page, with no mention of the admin", async () => {
    render(
      <ToastProvider>
        <ChangePassword />
      </ToastProvider>
    );
    expect(screen.getByText("Your password")).toBeTruthy();
    expect(screen.queryByText(/ADMIN_PASSWORD/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByRole("dialog", { name: "Change password" })).toBeTruthy();
    expect(screen.getByLabelText("Current password")).toBeTruthy();
  });

  // #489: Escape closed the popover but left both passwords typed in it.
  it("clears the fields when Escape closes it, as Cancel does", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ChangePassword />
      </ToastProvider>
    );
    await user.click(screen.getByRole("button", { name: "Change password" }));
    await user.type(screen.getByLabelText("Current password"), "old-secret");
    await user.type(screen.getByLabelText("New password (min 12 characters)"), "new-secret");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Change password" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("New password (min 12 characters)") as HTMLInputElement).value).toBe("");
  });

  it("explains ADMIN_PASSWORD only to the account it stands in for (#576)", () => {
    render(
      <ToastProvider>
        <ChangePassword envPassword />
      </ToastProvider>
    );
    expect(screen.getByText("Your password")).toBeTruthy();
    expect(screen.getByText(/environment variable for now/)).toBeTruthy();
    expect(screen.getByText("ADMIN_PASSWORD")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Set a password" })).toBeTruthy();
    // Nothing reads as one shared portal password any more.
    expect(screen.queryByText("Admin password")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset password" })).toBeNull();
  });

  // #909: the dialog was titled "Set a password", with "Change password"
  // on its button and as its name; and once set, the card still spoke of
  // ADMIN_PASSWORD until the page loaded again.
  describe("setting the first one", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("says what went wrong in the dialog, and keeps what was typed", async () => {
      const user = userEvent.setup();
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Current password is incorrect" }, { status: 403 })));
      render(
        <ToastProvider>
          <ChangePassword />
        </ToastProvider>
      );
      await user.click(screen.getByRole("button", { name: "Change password" }));
      const dialog = screen.getByRole("dialog");
      await user.type(screen.getByLabelText("Current password"), "wrong");
      await user.type(screen.getByLabelText("New password (min 12 characters)"), "my-own-password-1");
      await user.type(screen.getByLabelText("Confirm new password"), "my-own-password-1{Enter}");
      const said = await screen.findByRole("alert");
      expect(said.textContent).toBe("Current password is incorrect");
      expect(dialog.contains(said)).toBe(true);
      expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe("wrong");
    });

    it("is named one way, says ADMIN_PASSWORD then stops working, and is a change once set", async () => {
      const user = userEvent.setup();
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
      const changed = vi.fn();
      render(
        <ToastProvider>
          <ChangePassword envPassword onChanged={changed} />
        </ToastProvider>
      );
      expect(screen.getByText(/no longer signs you in/)).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Set a password" }));
      const dialog = screen.getByRole("dialog", { name: "Set a password" });
      expect(dialog.querySelector('button[type="submit"]')?.textContent).toBe("Set password");
      // The current one is the environment's, and the field says so.
      expect(screen.getByLabelText("Current password").getAttribute("aria-describedby")).toBeTruthy();
      expect(screen.getByText("The ADMIN_PASSWORD you signed in with.")).toBeTruthy();
      await user.type(screen.getByLabelText("Current password"), "from-the-env-file");
      await user.type(screen.getByLabelText("New password (min 12 characters)"), "my-own-password-1");
      await user.type(screen.getByLabelText("Confirm new password"), "my-own-password-1");
      await user.click(screen.getByRole("button", { name: "Set password" }));
      expect(await screen.findByText("Password set. ADMIN_PASSWORD no longer signs you in")).toBeTruthy();
      expect(changed).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByText(/environment variable for now/)).toBeNull();
      expect(screen.getByText("Change the password you sign in with.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Change password" })).toBeTruthy();
    });
  });
});
