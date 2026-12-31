import { useState } from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChipGroup } from "@/components/ChipGroup";
import { useFocusTrap } from "./useFocusTrap";

function Dialog() {
  const ref = useFocusTrap<HTMLDivElement>(true);
  return (
    <div ref={ref} role="dialog" aria-label="Choose">
      <button type="button">Close</button>
      <ChipGroup
        label="Size"
        options={[
          { value: "s", label: "Small" },
          { value: "m", label: "Medium" },
          { value: "l", label: "Large" },
        ]}
        value="m"
        onChange={() => {}}
      />
    </div>
  );
}

// #795: a group with one Tab stop ends the dialog on a choice that isn't
// its last, which the trap took for the last Tab stop, so Tab left it.
describe("useFocusTrap", () => {
  it("goes round from a group's one Tab stop at the dialog's end", async () => {
    // jsdom lays nothing out; the trap counts only what's drawn.
    const drawn = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetParent")!;
    Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get: () => document.body });
    const user = userEvent.setup();
    render(
      <>
        <Dialog />
        <button type="button">Behind</button>
      </>
    );
    screen.getByRole("button", { name: "Medium" }).focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Medium" }));
    Object.defineProperty(HTMLElement.prototype, "offsetParent", drawn);
  });

  // With a field that takes the focus as the dialog opens, that field was
  // what the focus went "back" to once it had closed, so it was lost.
  it.each([["one that's drawn when it opens", true], ["one that's always there", false]])("gives the focus back to what opened %s", async (_what, mounted) => {
    function Asks({ open, close }: { open: boolean; close: () => void }) {
      const ref = useFocusTrap<HTMLDivElement>(open);
      return open ? (
        <div ref={ref} role="dialog" aria-label="Asks">
          <input aria-label="Password" autoFocus />
          <button type="button" onClick={close}>Cancel</button>
        </div>
      ) : null;
    }
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Open</button>
          {(!mounted || open) && <Asks open={open} close={() => setOpen(false)} />}
        </>
      );
    }
    const user = userEvent.setup();
    render(<Page />);
    for (let times = 0; times < 2; times++) {
      await user.click(screen.getByRole("button", { name: "Open" }));
      expect(document.activeElement).toBe(screen.getByLabelText("Password"));
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open" }));
    }
  });
});
