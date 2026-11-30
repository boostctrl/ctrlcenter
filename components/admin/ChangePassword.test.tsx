import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "./Toast";
import ChangePassword from "./ChangePassword";

// The account's own password card (#423), on the account page, which is the
// one place for it (#578). It mentions ADMIN_PASSWORD only to the account
// that variable stands in for (#576).
describe("ChangePassword", () => {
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
});
