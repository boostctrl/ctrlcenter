import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { ChipGroup, ChipToggles } from "./ChipGroup";

// #795: each chip was a Tab stop of its own, and the arrows did nothing.
// One Tab stop for the row now, on the chosen chip, and the arrows move.
function Mode({ initial = "dark", onChange = () => {} }: { initial?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <button type="button">Before</button>
      <ChipGroup
        label="Mode"
        options={[
          { value: "system", label: "System" },
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
        value={value}
        onChange={(v) => {
          setValue(v);
          onChange(v);
        }}
        offLabel={(v) => v}
      />
      <button type="button">After</button>
    </>
  );
}

describe("ChipGroup", () => {
  it("is one Tab stop, on the chosen chip", async () => {
    const user = userEvent.setup();
    render(<Mode />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Before" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Dark" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "After" }));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Dark" }));
  });

  it("moves with the arrows, round the row, and picks only on Enter or Space", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Mode onChange={onChange} />);
    screen.getByRole("button", { name: "Dark" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "System" }));
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Light" }));
    await user.keyboard("{Home}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "System" }));
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Dark" }));
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Light" }));
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("light");
    expect(screen.getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("gives the stop back to the chosen chip once the keyboard leaves", async () => {
    const user = userEvent.setup();
    render(<Mode />);
    screen.getByRole("button", { name: "Dark" }).focus();
    await user.keyboard("{ArrowRight}");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "After" }));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Dark" }));
  });

  it("puts the stop on the first chip when none is chosen", () => {
    render(<Mode initial="hourly" />);
    const tabbable = screen.getAllByRole("button").filter((b) => b.tabIndex === 0).map((b) => b.textContent);
    expect(tabbable).toEqual(["Before", "System", "After"]);
  });

  // #824: at 320px with large text the last chip was cut off by the row.
  it("lets the chips take a second line, and stays within what it's in", () => {
    const { unmount } = render(<Mode />);
    expect(screen.getByRole("group", { name: "Mode" }).className).toMatch(/\bflex-wrap\b/);
    unmount();
    render(<ChipGroup label="Mode" shrink options={[{ value: "a", label: "A" }]} value="a" onChange={() => {}} />);
    expect(screen.getByRole("group", { name: "Mode" }).className).toMatch(/\bmax-w-full shrink-0\b/);
  });

  // #824: "1h" was 31px across on a phone, and small text narrowed more.
  // The width is held by the label, 44px with the chip's padding: on the
  // chip it stood in for the width of its words, so chips sharing a row
  // shrank under them and overlapped (the review's 5).
  it("makes each chip a finger's target on a phone, across as well as down, and no narrower than its words", () => {
    const PAD: Record<string, number> = { "px-1.75": 1.75, "px-2.5": 2.5, "px-3": 3, "px-4": 4 };
    for (const size of ["2xs", "xs", "snug", "sm", "md", "lg"] as const) {
      const { unmount } = render(
        <ChipGroup label="Mode" size={size} equal options={[{ value: "a", label: "1h" }, { value: "b", label: "Standard" }]} value="a" onChange={() => {}} />
      );
      for (const chip of within(screen.getByRole("group", { name: "Mode" })).getAllByRole("button")) {
        expect(chip.className).toMatch(/\bmin-h-11\b/);
        // And on a tablet (#1340): only a mouse gets a shorter one.
        expect(chip.className).toMatch(/\bmd:not-pointer-coarse:min-h-0\b/);
        expect(chip.className).not.toMatch(/\bmd:min-h-0\b/);
        // No minimum of its own across: its words are it.
        expect(chip.className).not.toMatch(/(^|\s)(md:)?min-w-/);
        const label = chip.firstElementChild as HTMLElement;
        expect(label.textContent).toBe(chip.textContent);
        const pad = PAD[chip.className.match(/\bpx-[\d.]+/)![0]];
        // 44px less the padding as it is, which a compact page has less of.
        expect(label.className).toContain(`min-w-[calc(2.75rem-var(--spacing)*${2 * pad})]`);
        expect(label.className).toMatch(/\bmd:min-w-0\b/);
      }
      unmount();
    }
  });

  it("says the arrows move between the chips", () => {
    render(<Mode />);
    const group = screen.getByRole("group", { name: "Mode" });
    const hint = document.getElementById(group.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe("Arrow keys move between them.");
  });

  // #1389: Customize's Just for me and For everyone, a choice of one.
  it("is a radio group where asked, whose arrows choose as they move", async () => {
    const user = userEvent.setup();
    function Side() {
      const [value, setValue] = useState<"me" | "everyone">("me");
      return (
        <ChipGroup
          radio
          label="Who sees your changes"
          options={[
            { value: "me", label: "Just for me" },
            { value: "everyone", label: "For everyone" },
          ]}
          value={value}
          onChange={setValue}
        />
      );
    }
    render(<Side />);
    const group = screen.getByRole("radiogroup", { name: "Who sees your changes" });
    expect(group.getAttribute("aria-describedby")).toBeNull();
    const [me, everyone] = within(group).getAllByRole("radio");
    expect(me.getAttribute("aria-checked")).toBe("true");
    expect(me.hasAttribute("aria-pressed")).toBe(false);
    expect(everyone.tabIndex).toBe(-1);
    me.focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(everyone);
    expect(everyone.getAttribute("aria-checked")).toBe("true");
    expect(me.getAttribute("aria-checked")).toBe("false");
  });
});

// #958: a chip that was on was only a shade darker than the rest, which in
// light mode was hard to tell apart.
describe("ChipToggles", () => {
  it("ticks the chips that are on, and only those", () => {
    render(
      <ChipToggles
        label="Groups"
        options={[
          { value: "family", label: "family" },
          { value: "ops", label: "ops" },
        ]}
        selected={["ops"]}
        onChange={() => {}}
      />
    );
    const on = screen.getByRole("button", { name: "ops" });
    const off = screen.getByRole("button", { name: "family" });
    expect(on.getAttribute("aria-pressed")).toBe("true");
    expect(on.querySelector("svg")).not.toBeNull();
    expect(off.querySelector("svg")).toBeNull();
  });
});
