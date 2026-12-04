import { describe, it, expect } from "vitest";
import { moveIntegration, orderIntegrations } from "./integration-order";
import type { ServiceId } from "./services/ids";

// The order of the Integrations page's cards (#671).
const list = (pairs: [string, ServiceId][]) => pairs.map(([id, type]) => ({ id, type }));
const ids = (l: { id: string }[]) => l.map((i) => i.id);

// In the order they were added: media, network, storage, network, media.
const added = list([
  ["sonarr", "sonarr"],
  ["adguard", "adguard"],
  ["truenas", "truenas"],
  ["npm", "npm"],
  ["plex", "plex"],
]);

describe("the Integrations page's order", () => {
  it("goes by the type's group, then the order added, until the admin moves a card", () => {
    expect(ids(orderIntegrations(added, []))).toEqual(["adguard", "npm", "truenas", "sonarr", "plex"]);
  });

  it("follows the admin's order once there is one, whatever the groups", () => {
    expect(ids(orderIntegrations(added, ["plex", "adguard", "sonarr", "npm", "truenas"]))).toEqual([
      "plex",
      "adguard",
      "sonarr",
      "npm",
      "truenas",
    ]);
  });

  it("puts a service connected since at the end, and passes over one no longer there", () => {
    expect(ids(orderIntegrations(added, ["gone", "plex", "npm", "truenas", "adguard"]))).toEqual([
      "plex",
      "npm",
      "truenas",
      "adguard",
      "sonarr",
    ]);
  });

  it("stores every card's place after a move, from the order on show", () => {
    const shown = orderIntegrations(added, []);
    // Plex, last of the media services, to the front.
    expect(moveIntegration(shown, 4, 0)).toEqual(["plex", "adguard", "npm", "truenas", "sonarr"]);
    // One place later.
    expect(moveIntegration(shown, 0, 1)).toEqual(["npm", "adguard", "truenas", "sonarr", "plex"]);
  });

  it("leaves the order as shown for a move that goes nowhere", () => {
    const shown = orderIntegrations(added, []);
    expect(moveIntegration(shown, 2, 2)).toEqual(ids(shown));
    expect(moveIntegration(shown, 0, -1)).toEqual(ids(shown));
    expect(moveIntegration(shown, 4, 5)).toEqual(ids(shown));
  });
});
