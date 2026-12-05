import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ToastProvider } from "./Toast";
import SecurityChecklist from "./SecurityChecklist";

afterEach(() => vi.unstubAllGlobals());

// #737: each row leads to where it's set or explained.
describe("SecurityChecklist", () => {
  it("links each row to where it's fixed", async () => {
    const row = (id: string, title: string) => ({ id, level: "warn", title, detail: "" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          rows: [row("https", "HTTPS"), row("proxy", "Reverse proxy"), row("secret", "Session secret"), row("totp", "Two-factor authentication"), row("credentials", "Stored credentials"), row("unknown", "Something new")],
        })
      )
    );
    render(
      <ToastProvider>
        <SecurityChecklist version={0} />
      </ToastProvider>
    );
    expect((await screen.findByRole("link", { name: "HTTPS" })).getAttribute("href")).toBe("/help/security#deployment");
    expect(screen.getByRole("link", { name: "Reverse proxy" }).getAttribute("href")).toBe("/help/security#deployment");
    const secret = screen.getByRole("link", { name: /^Session secret/ });
    expect(secret.getAttribute("href")).toBe("https://github.com/boostctrl/ctrlcenter#environment-variables");
    expect(secret.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("link", { name: "Two-factor authentication" }).getAttribute("href")).toBe("/account?section=sign-in");
    expect(screen.getByRole("link", { name: "Stored credentials" }).getAttribute("href")).toBe("/admin/security#settings-card-stored-credentials");
    // A row it doesn't know stays plain text.
    expect(screen.queryByRole("link", { name: "Something new" })).toBeNull();
    screen.getByText("Something new");
  });
});
