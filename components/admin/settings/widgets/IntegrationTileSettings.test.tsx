import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { newInstance, type InstanceOf } from "@/lib/schema";
import type { ResolvedSets } from "@/lib/permissions";
import IntegrationTileSettings from "./IntegrationTileSettings";
import { tileWords } from "./tileWords";

const tile = (integration: string, visibility: InstanceOf<"integration">["visibility"]): InstanceOf<"integration"> => ({
  ...newInstance("integration", "tile-1"),
  integration,
  visibility,
});
const show = (integration: string, visibility: InstanceOf<"integration">["visibility"] = "admin", boards?: string[]) =>
  render(
    <IntegrationTileSettings
      w={tile(integration, visibility)}
      boards={boards}
      label="Tile"
      onChange={() => {}}
      groups={[]}
      tags={[]}
      integrations={[
        { id: "sonarr", type: "sonarr", label: "Sonarr", health: true },
        { id: "immich", type: "immich", label: "Immich", lite: true },
        { id: "plex", type: "plex", label: "Plex", plays: true },
        { id: "recipes", type: "mealie", label: "Family recipes" },
        { id: "sonarr-2", type: "sonarr", label: "Sonarr 4K", health: true },
      ]}
    />
  );

// #916: a lighter integration's tile was said to open its page, which it
// hasn't.
describe("an integration tile's editor", () => {
  // #1181: setting a tile to Members from Kitchen quietly took it from
  // visitors on Everything.
  it("says Who sees it changes on every board it's on", () => {
    const { container, unmount } = show("sonarr", "members", ["Kitchen", "Everything"]);
    expect(container.textContent).toContain("It's on Kitchen and Everything: who sees it changes on both.");
    unmount();
    const three = show("sonarr", "public", ["Home", "Kitchen", "Everything"]);
    expect(three.container.textContent).toContain("It's on Home, Kitchen and Everything: who sees it changes on all of them.");
    three.unmount();
    const one = show("sonarr", "public", ["Kitchen"]);
    expect(one.container.textContent).not.toContain("It's on");
  });
  // #1159: 53 names in the order they were connected, and "Family recipes"
  // didn't say it's a Mealie.
  it("lists them grouped as Connect a service does, a renamed one with its service", () => {
    const { container } = show("sonarr");
    const picker = screen.getByLabelText("Integration");
    expect([...picker.querySelectorAll("optgroup")].map((g) => [g.label, [...g.querySelectorAll("option")].map((o) => o.textContent)])).toEqual([
      ["Media", ["Plex", "Immich"]],
      ["Downloads", ["Sonarr", "Sonarr 4K"]],
      ["Household", ["Family recipes (Mealie)"]],
    ]);
    expect(container.querySelector("select")).toBe(picker);
  });
  it("says a lighter one's tile opens the service itself", () => {
    show("immich");
    expect(screen.getByText("Only admins, signed in, see this tile; it opens Immich itself.")).toBeTruthy();
  });
  it("says a full one's opens its page", () => {
    show("sonarr");
    expect(screen.getByText("Only admins, signed in, see this tile; it opens the integration's page.")).toBeTruthy();
  });

  // #1165: "Only me" read as the admin alone, though every admin sees it.
  it("offers admins, members or everyone, and says what members see", () => {
    show("plex", "members");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(expect.arrayContaining(["Admins only", "Members", "Everyone"]));
    expect(
      screen.getByText(
        "Anyone signed in gets this tile: what's playing, how many streams and whether they're transcoding, never who's watching or the server's name. An admin sees all of it; a visitor doesn't get it."
      )
    ).toBeTruthy();
  });
  it("tells members of another kind only counts and states", () => {
    show("immich", "members");
    expect(
      screen.getByText(
        "Anyone signed in gets this tile: counts and states, and how many things are worth a look, naming none. An admin sees all of it; a visitor doesn't get it."
      )
    ).toBeTruthy();
  });
  // #1165's second try-out: Sonarr's hint read as Everyone's.
  it("tells members of Sonarr or Radarr how many health problems too", () => {
    show("sonarr", "members");
    expect(screen.getByText(/^Anyone signed in gets this tile: counts and states, and how many health problems, never what they are\./)).toBeTruthy();
  });
  // The maintainer's ladder (#1178): each sees a tile for everyone at
  // their level, so it gives a member no less than Members does.
  it("says each sees a tile for everyone at their level", () => {
    show("plex", "public");
    expect(
      screen.getByText(
        "Everyone gets this tile, each at their level: a visitor counts and states only — no names, titles, hosts or errors; anyone signed in what's playing, how many streams and whether they're transcoding, never who's watching or the server's name; an admin all of it."
      )
    ).toBeTruthy();
  });

  // #1183: what each sees is the admin's to change, and the words follow.
  it("says what each gets by the permission sets", () => {
    const words = (visibility: "members" | "public", sets: Partial<ResolvedSets>) =>
      tileWords(visibility, { label: "Plex", plays: true }, { everyone: [], members: [], groups: {}, ...sets });
    expect(words("public", { everyone: ["counts"], members: ["counts", "playing"] })).toMatch(/^Everyone gets this tile, each at their level: a visitor counts and states only — .*; anyone signed in what's playing,/);
    expect(words("public", { everyone: ["counts"], members: ["counts"] })).toBe("Everyone gets this tile: counts and states only — no names, titles, hosts or errors. An admin sees all of it.");
    expect(words("public", { members: ["counts", "health"] })).toBe(
      "Anyone signed in gets this tile: counts and states, and how many things are worth a look, naming none. An admin sees all of it; a visitor doesn't get it, as only members have Counts and states."
    );
    expect(words("members", { members: ["playing"], groups: { ops: ["counts"] } })).toBe("Only admins and the groups with Counts and states get this tile: members don't have it.");
    expect(words("public", { members: ["playing"] })).toBe("Only admins get this tile for now: nobody else has Counts and states.");
  });
});
