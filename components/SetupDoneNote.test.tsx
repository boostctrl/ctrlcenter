import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const { default: SetupDoneNote } = await import("./SetupDoneNote");

// The note on the dashboard the setup just built (#687): what to do next,
// with the way to the admin's Overview, until dismissed.
describe("SetupDoneNote", () => {
  it("points to the Overview and to editing the dashboard, and goes when dismissed", async () => {
    const user = userEvent.setup();
    render(<SetupDoneNote here="/" />);
    const note = screen.getByRole("region", { name: "Your dashboard is ready" });
    expect(note.textContent).toMatch(/Edit this dashboard/);
    expect(screen.getByRole("link", { name: "Open the Overview" }).getAttribute("href")).toBe("/admin");
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("region", { name: "Your dashboard is ready" })).toBeNull();
    // The address loses ?setup=done, so a reload doesn't bring it back.
    expect(router.replace).toHaveBeenCalledWith("/", { scroll: false });
  });
});
