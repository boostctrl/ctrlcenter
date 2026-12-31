import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Sessions from "./Sessions";
import { ToastProvider } from "./Toast";

// Ending this very session from the list signs this browser out as Sign out
// does (#1109): a full load, and the mark that has pages brought back by Back
// load again rather than show the account.
describe("Sessions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("signs this browser out with a full load and the sign-out mark when the current session ends", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "DELETE") return Response.json({ ok: true });
        return Response.json({
          sessions: [{ id: "s1", current: true, userAgent: "", createdAt: 1, lastSeenAt: 1 }],
          idleHours: 24,
        });
      })
    );
    render(
      <ToastProvider>
        <Sessions own idleControl={false} signIn="/login" />
      </ToastProvider>
    );
    await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("/login"));
    expect(localStorage.getItem("ctrlcenter:signed-out-at")).not.toBeNull();
  });

  it("tells how many are left as they're ended, one or all the others", async () => {
    const line = (id: string, current = false) => ({ id, current, userAgent: "", createdAt: 1, lastSeenAt: 1 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "DELETE") return Response.json({ ok: true });
        if (init?.method === "POST") return Response.json({ ended: 2 });
        return Response.json({ sessions: [line("s1", true), line("s2"), line("s3"), line("s4")], idleHours: 24 });
      })
    );
    const count = vi.fn();
    render(
      <ToastProvider>
        <Sessions own idleControl={false} signIn="/login" onCount={count} />
      </ToastProvider>
    );
    await userEvent.click((await screen.findAllByRole("button", { name: "Sign out" }))[1]);
    await vi.waitFor(() => expect(count).toHaveBeenLastCalledWith(3));
    await userEvent.click(screen.getByRole("button", { name: "Sign out everywhere else" }));
    await vi.waitFor(() => expect(count).toHaveBeenLastCalledWith(1));
  });
});
