import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { newInstance, type InstanceOf } from "@/lib/schema";
import type { ResolvedSets } from "@/lib/permissions";
import type { TileChoice } from "@/lib/services/ids";
import { applyInstancePatch } from "../instancePatch";
import SensorsSettings, { sensorWords } from "./SensorsSettings";

// Picking what a card of Home Assistant's sensors shows (#1233).
afterEach(() => vi.unstubAllGlobals());

type Sensors = InstanceOf<"sensors">;
const home: TileChoice = { id: "ha", type: "homeassistant", label: "Home Assistant" };
const entities = [
  { id: "binary_sensor.back_door", name: "Back door", says: "Open" },
  { id: "lock.front_door", name: "Front door", says: "Locked" },
  { id: "sensor.front_door_battery", name: "Front door battery", says: "14%" },
  { id: "sensor.hall", name: "Hall", says: "20.6 °C" },
];
const answers = (...replies: [number, object][]) => {
  const fetching = vi.fn<(url: string) => Promise<Response>>(async () => {
    const [status, body] = replies.length > 1 ? replies.shift()! : replies[0];
    return new Response(JSON.stringify(body), { status });
  });
  vi.stubGlobal("fetch", fetching);
  return fetching;
};
let stored: Sensors;
const store = (w: Sensors) => {
  stored = w;
};
function Editor({ from = {}, integrations = [home] }: { from?: Partial<Sensors>; integrations?: TileChoice[] }) {
  const [w, setW] = useState<Sensors>({ ...newInstance("sensors", "house"), ...from });
  useEffect(() => store(w), [w]);
  return <SensorsSettings w={w} label="House" onChange={(p) => setW((prev) => applyInstancePatch(prev, p))} groups={[]} tags={[]} integrations={integrations} />;
}
const choices = () => screen.getAllByRole("checkbox").map((c) => c.closest("label")!.textContent);

describe("a sensors card's editor", () => {
  it("finds an entity by its name or its id, and puts it on the card", async () => {
    const user = userEvent.setup();
    const fetching = answers([200, { entities }]);
    render(<Editor />);
    expect(await screen.findAllByRole("checkbox")).toHaveLength(4);
    expect(fetching.mock.calls).toEqual([["/api/integrations/entities?integration=ha"]]);
    await user.type(screen.getByRole("searchbox", { name: "Search its entities" }), "door front");
    expect(choices()).toEqual(["Front doorlock.front_doorLocked", "Front door batterysensor.front_door_battery14%"]);
    await user.click(screen.getAllByRole("checkbox")[0]);
    // The only one connected is the one it reads.
    expect(stored).toMatchObject({ integration: "ha", entities: [{ id: "lock.front_door", name: "" }], visibility: "admin" });
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "sensor.hall");
    await user.click(screen.getByRole("checkbox"));
    expect(stored.entities.map((x) => x.id)).toEqual(["lock.front_door", "sensor.hall"]);
    await user.click(screen.getByRole("checkbox"));
    expect(stored.entities.map((x) => x.id)).toEqual(["lock.front_door"]);
    await user.type(screen.getByRole("searchbox"), " nothing");
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContain("Nothing matches “sensor.hall nothing”.");
    expect(fetching).toHaveBeenCalledTimes(1);
  });

  it("names them, orders them and takes them off", async () => {
    const user = userEvent.setup();
    answers([200, { entities }]);
    render(<Editor from={{ integration: "ha", entities: [{ id: "lock.front_door", name: "" }, { id: "sensor.hall", name: "" }, { id: "light.gone", name: "" }] }} />);
    const name = await screen.findByRole("textbox", { name: "Name for Hall" });
    expect(name.getAttribute("placeholder")).toBe("Hall");
    await user.type(name, "Downstairs");
    await user.click(screen.getByRole("button", { name: "Move Downstairs up" }));
    expect(stored.entities).toEqual([{ id: "sensor.hall", name: "Downstairs" }, { id: "lock.front_door", name: "" }, { id: "light.gone", name: "" }]);
    expect(screen.getByText("light.gone · not in Home Assistant")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove Gone" }));
    expect(stored.entities.map((x) => x.id)).toEqual(["sensor.hall", "lock.front_door"]);
  });

  // Each one ticked pushed the next from under the pointer (#1233's try-out).
  it("has what's ticked under the list they're ticked in", async () => {
    answers([200, { entities }]);
    render(<Editor from={{ integration: "ha", entities: [{ id: "sensor.hall", name: "" }] }} />);
    const box = (await screen.findAllByRole("checkbox"))[0];
    expect(box.compareDocumentPosition(screen.getByText("On the card")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // One a hand edit put there that the list doesn't offer.
  it("doesn't call a button or a password gone", async () => {
    answers([200, { entities, others: ["button.doorbell"] }]);
    render(<Editor from={{ integration: "ha", entities: [{ id: "button.doorbell", name: "" }, { id: "light.gone", name: "" }] }} />);
    await screen.findByText("light.gone · not in Home Assistant");
    expect(screen.getByText("button.doorbell")).toBeTruthy();
  });

  it("stops at twelve", async () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ id: `sensor.n${i}`, name: `Sensor ${i}`, says: "1" }));
    answers([200, { entities: many, others: ["button.a", "input_text.pin"] }]);
    const { rerender } = render(<Editor from={{ integration: "ha", entities: many.slice(0, 12).map(({ id }) => ({ id, name: "" })) }} />);
    const boxes = (await screen.findAllByRole("checkbox")) as HTMLInputElement[];
    expect(boxes.map((b) => b.disabled)).toEqual([...Array(12).fill(false), true]);
    // Over the list, where the boxes are (#1491), and what isn't in it under it.
    expect(screen.getByRole("group", { name: "12 are picked, the most a card can have. Take one off to pick another." })).toBeTruthy();
    expect(screen.getByText(/^2 more aren’t listed: a password, or a button/)).toBeTruthy();
    rerender(<div />);
  });

  it("asks which, with more than one, and says one it read is gone", async () => {
    const user = userEvent.setup();
    const fetching = answers([200, { entities }]);
    const two = [home, { ...home, id: "ha-2", label: "Holiday home" }];
    const { unmount } = render(<Editor integrations={two} />);
    expect(fetching).not.toHaveBeenCalled();
    expect(screen.getByText("Choose the Home Assistant to pick from.")).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Home Assistant"), "ha-2");
    await screen.findAllByRole("checkbox");
    expect(fetching.mock.calls[0][0]).toContain("integration=ha-2");
    unmount();
    render(<Editor from={{ integration: "old", entities: [{ id: "sensor.hall", name: "" }] }} />);
    const which = screen.getByLabelText("Home Assistant");
    expect(within(which).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose one…", "Home Assistant", "old (gone)"]);
    // What was picked stays, for the one connected in its place.
    await user.selectOptions(which, "ha");
    expect(stored).toMatchObject({ integration: "ha", entities: [{ id: "sensor.hall" }] });
  });

  it("says why they can't be read, and asks again; and where to connect one", async () => {
    const user = userEvent.setup();
    answers([502, { error: "Can’t read Home Assistant: Connection refused" }], [200, { entities }]);
    const { unmount } = render(<Editor />);
    expect((await screen.findByRole("alert")).textContent).toContain("Can’t read Home Assistant: Connection refused.");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findAllByRole("checkbox")).toHaveLength(4);
    unmount();
    render(<Editor integrations={[]} from={{ integration: "ha" }} />);
    // With none to choose, there's no choosing.
    expect(screen.queryByLabelText("Home Assistant")).toBeNull();
    expect(screen.getByRole("link", { name: "Integrations" }).getAttribute("href")).toBe("/admin/integrations");
  });

  it("says plainly who sees every state on it", () => {
    const sets = (everyone: ResolvedSets["everyone"], members: ResolvedSets["members"], groups: ResolvedSets["groups"] = {}): ResolvedSets => ({ everyone, members, groups });
    const usual = sets(["counts"], ["counts", "health"]);
    expect(sensorWords("members", usual)).toBe("Anyone signed in who can open a board with it sees every state on it, as it is: whether a door is locked, too, or who’s home.");
    expect(sensorWords("public", usual)).toBe("Anyone who reaches your site sees every state on it, as it is: whether a door is locked, too, or who’s home. They don’t need to sign in.");
    expect(sensorWords("admin", usual)).toBe("Only admins, signed in, get this card.");
    expect(sensorWords("public", sets([], ["counts"]))).toContain("A visitor doesn’t get it");
    expect(sensorWords("members", sets([], [], { ops: ["counts"] }))).toContain("groups with Counts and states");
    expect(sensorWords("public", sets([], []))).toContain("for now: nobody else has Counts and states");
  });
});
