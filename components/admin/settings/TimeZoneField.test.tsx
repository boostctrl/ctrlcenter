import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TimeZoneField } from "./TimeZoneField";

function mount() {
  const onChange = vi.fn();
  function Held() {
    const [zone, setZone] = useState("America/New_York");
    return <TimeZoneField value={zone} onChange={(z) => (onChange(z), setZone(z))} />;
  }
  render(<Held />);
  return { onChange, field: screen.getByRole<HTMLInputElement>("combobox", { name: "Default time zone" }), user: userEvent.setup() };
}

describe("the site's time zone", () => {
  it("is stored once it's a zone, not while it's half typed", async () => {
    const { onChange, field, user } = mount();
    await user.clear(field);
    await user.type(field, "Asia/Toky");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    await user.type(field, "o");
    expect(onChange.mock.calls).toEqual([["Asia/Tokyo"]]);
    await user.tab();
    expect(field.value).toBe("Asia/Tokyo");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes back to the one it had when it's left empty, and says so of one there isn't", async () => {
    const { onChange, field, user } = mount();
    await user.clear(field);
    await user.tab();
    expect(field.value).toBe("America/New_York");
    await user.clear(field);
    await user.type(field, "Middle/Earth");
    await user.tab();
    expect(screen.getByRole("alert").textContent).toBe("There's no time zone called that, so it's still America/New_York. Pick one from the list.");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(onChange).not.toHaveBeenCalled();
  });
});
