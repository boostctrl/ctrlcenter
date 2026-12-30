import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance, type WidgetInstance } from "@/lib/schema";
import type { WidgetType } from "@/lib/layout";
import WhoSeesCard, { whoSeesWords } from "./WhoSeesCard";

// Who sees a card (#1235), wherever it's edited.
function setup(type: WidgetType, boards?: string[]) {
  let latest: WidgetInstance = newInstance(type, "x");
  function Harness() {
    const [w, setW] = useState(latest);
    return <WhoSeesCard w={w} boards={boards} onChange={(visibility) => setW((latest = { ...latest, visibility } as WidgetInstance))} />;
  }
  const { container } = render(<Harness />);
  return { user: userEvent.setup(), stored: () => latest.visibility, text: () => container.textContent };
}

describe("WhoSeesCard", () => {
  it("starts at everyone, and says who gets it as it's kept to fewer", async () => {
    const { user, stored, text } = setup("notes", ["Home", "Kitchen"]);
    const field = screen.getByRole("combobox", { name: "Who sees it" });
    expect((field as HTMLSelectElement).value).toBe("public");
    expect(text()).toContain("Whoever can open a board with it gets this card. It's on Home and Kitchen: who sees it changes on both.");
    await user.selectOptions(field, "Members");
    expect(stored()).toBe("members");
    expect(text()).toContain("Anyone signed in who can open a board with it gets this card. A visitor or a wall screen isn't told it's there.");
    await user.selectOptions(field, "Admins only");
    expect(stored()).toBe("admin");
    expect(text()).toContain("Only admins get this card. Nobody else is told it's there.");
    // Said, not left out: a save that says nothing keeps what's stored.
    await user.selectOptions(field, "Everyone");
    expect(stored()).toBe("public");
  });

  it("says what else goes with it, and what doesn't", () => {
    const words = (type: WidgetType, visibility: "admin" | "members" | "public" = "members") => whoSeesWords({ type, visibility } as WidgetInstance);
    expect(words("calendar")).toContain("told it's there, nor of its events on the calendar page.");
    expect(words("countdown", "admin")).toContain("told it's there, nor of its dates on the calendar page.");
    expect(words("feed")).toContain("told it's there, nor of its stories on the Reading page.");
    expect(words("apps")).toContain("Its apps go by their own Who sees it");
    expect(words("mediaFilms")).toMatch(/^Only those signed in whom the Media page is for get this card/);
    expect(words("mediaFilms", "public")).toMatch(/^Whoever the Media page is for/);
  });

  it("leaves the kinds that ask it in their own settings to them", () => {
    for (const type of ["integration", "sensors", "api", "attention"] as const) expect(setup(type).text()).toBe("");
  });
});
