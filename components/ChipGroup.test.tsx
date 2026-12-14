import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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

  it("says the arrows move between the chips", () => {
    render(<Mode />);
    const group = screen.getByRole("group", { name: "Mode" });
    const hint = document.getElementById(group.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe("Arrow keys move between them.");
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
