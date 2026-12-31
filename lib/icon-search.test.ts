import { describe, it, expect } from "vitest";
import { alsoKnown } from "../scripts/icon-facts.mjs";
import { findsName, iconMatches } from "./icon-search";
import also from "./material-icons/also.json";
import names from "./material-icons/names.json";

const material = names.flatMap((line) => line.split(" "));
const search = (query: string) => iconMatches(material, "mdi-", query, also);

// #1418's try-out: "light bulb" and "3d printer" found nothing, where
// "lightbulb" and "printer 3d" did.
describe("a search of the icons", () => {
  it("takes its words in any order, together or apart", () => {
    for (const q of ["light bulb", "lightbulb", "Light Bulb", "light-bulb"]) expect(search(q)[0], q).toBe("lightbulb");
    for (const q of ["3d printer", "printer 3d", "3dprinter", "3D-Printer"]) expect(search(q)[0], q).toBe("printer-3d");
    expect(search("3d printer")).toContain("printer-3d-nozzle-alert-outline");
    expect(search("wireless router")[0]).toBe("router-wireless");
    // Each has to be there.
    expect(search("3d washer")).toEqual([]);
    expect(iconMatches(["node-red", "nodejs"], "", "node.js")).toEqual(["nodejs"]);
  });

  it("puts the likeliest first, and the plainest of those alike", () => {
    const set = ["blueprinter", "home-printer", "printer", "printer-3d-nozzle", "printer-alert", "printers-of-all"];
    expect(iconMatches(set, "", "printer")).toEqual(["printer", "printer-alert", "printer-3d-nozzle", "printers-of-all", "home-printer", "blueprinter"]);
    expect(iconMatches(["home", "home-assistant", "my-home-assistant-x"], "", "Home Assistant")).toEqual(["home-assistant", "my-home-assistant-x"]);
  });

  // "washer" found only dishwashers.
  it("finds one by what else it goes by, before those that only hold the letters", () => {
    const washers = search("washer");
    expect(washers[0]).toBe("washing-machine");
    expect(washers.indexOf("washing-machine-off")).toBeLessThan(washers.indexOf("dishwasher"));
    expect(washers).toContain("dishwasher");
    expect(search("washer off")[0]).toBe("washing-machine-off");
    expect(search("security camera")[0]).toBe("cctv");
    expect(search("refrigerator")[0]).toBe("fridge");
  });

  it("is for one set alone when it starts with that one's letters, a dash after them or a colon", () => {
    for (const q of ["mdi-printer", "mdi:printer", "mdi printer", "MDI:Printer"]) {
      expect(search(q)[0], q).toBe("printer");
      expect(iconMatches(["printer", "plex"], "", q), q).toEqual([]);
    }
    expect(iconMatches(["plex"], "sh-", "sh:plex")).toEqual(["plex"]);
    expect(iconMatches(["printer", "router"], "mdi-", "mdi-")).toEqual(["printer", "router"]);
    expect(iconMatches(["printer"], "mdi-", " , ")).toEqual([]);
  });

  it("finds an image of your own the same way", () => {
    expect(["living room", "room-living", "livingroom.png", "0f1e", "lamp"].map((q) => findsName("living-room-0f1e2d3c.png", q))).toEqual([true, true, true, true, false]);
    expect(findsName("a.png", ",")).toBe(false);
  });
});

describe("what else an icon goes by", () => {
  it("is its aliases' words, without its own or those of the icon it's made from", () => {
    expect(
      alsoKnown([
        { name: "washing-machine-off", aliases: ["washer-off", "laundry-room-off"] },
        { name: "washing-machine", aliases: ["washer", "laundry-room"] },
        { name: "wash", aliases: [] },
        { name: "printer", aliases: ["print"] },
      ])
    ).toEqual({ "washing-machine": "laundry room washer" });
  });

  it("is kept for icons the picker has", () => {
    const has = new Set(material);
    expect(Object.keys(also).filter((name) => !has.has(name))).toEqual([]);
  });
});
