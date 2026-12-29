import { describe, expect, it } from "vitest";
import { mapHaPrecisions, mapHaReadings } from "./homeassistant";
import { haSays, nameFromId, saidWords, unitGap, type HaReading } from "./homeassistant-words";

// What an entity picked for a card says (#1233). Its words for each kind are
// held to Home Assistant's own in ./homeassistant.checked.test.ts.
const read = (id: string, state: string, attributes: Record<string, unknown> = {}): HaReading => mapHaReadings([{ entity_id: id, state, attributes }]).get(id)!;
const NOW = Date.parse("2026-12-28T15:00:00Z");
const says = (id: string, state: string, attributes: Record<string, unknown> = {}, precision?: number, clock = {}) => {
  const { value, unit } = saidWords(haSays(id, read(id, state, attributes), precision), { now: NOW, timeZone: "America/Chicago", ...clock });
  return unit ? value + unitGap(unit) + unit : value;
};

describe("what an entity says", () => {
  it("is a figure to the decimals Home Assistant shows, or its own two at most", () => {
    const temperature = { unit_of_measurement: "°C", device_class: "temperature" };
    expect(says("sensor.t", "21.34567", temperature, 1)).toBe("21.3 °C");
    expect(says("sensor.t", "21.34567", temperature)).toBe("21.35 °C");
    expect(says("sensor.t", "21.0", temperature)).toBe("21.0 °C");
    expect(says("sensor.t", "21", temperature, 1)).toBe("21.0 °C");
    expect(says("sensor.t", "-0.04", temperature, 1)).toBe("0.0 °C");
    expect(says("sensor.t", "-3.5", temperature)).toBe("-3.5 °C");
    expect(says("sensor.h", "54", { unit_of_measurement: "%" })).toBe("54%");
    expect(says("sensor.wind", "270", { unit_of_measurement: "°" })).toBe("270°");
    expect(says("sensor.energy", "12345.6789", { unit_of_measurement: "kWh" }, 2)).toBe("12,345.68 kWh");
    expect(says("sensor.tiny", "1.2e-05", { state_class: "measurement" }, 3)).toBe("0.000");
    expect(says("input_number.level", "42.0")).toBe("42.0");
  });

  it("leaves digits that aren't a figure as they are", () => {
    expect(says("sensor.postcode", "00123")).toBe("00123");
    expect(says("sensor.version", "2026.12")).toBe("2026.12");
    expect(says("input_text.pin", "0042")).toBe("0042");
  });

  it("says plainly when there's nothing to say", () => {
    for (const [state, said] of [["unavailable", "Unavailable"], ["unknown", "Unknown"], ["", "Unknown"]]) {
      expect(haSays("lock.front", read("lock.front", state))).toEqual({ value: said, missing: true });
      expect(haSays("sensor.t", read("sensor.t", state, { unit_of_measurement: "°C" }), 1)).toEqual({ value: said, missing: true });
    }
    // A figure's place with words in it, as some integrations send.
    expect(says("sensor.t", "error", { unit_of_measurement: "°C" })).toBe("error °C");
  });

  it("is in words for the kinds that have them, and someone's own text as written", () => {
    expect(says("binary_sensor.door", "on", { device_class: "door" })).toBe("Open");
    expect(says("binary_sensor.plain", "on")).toBe("On");
    expect(says("binary_sensor.new_kind", "off", { device_class: "something_new" })).toBe("Off");
    expect(says("lock.front", "locked")).toBe("Locked");
    expect(says("person.sam", "not_home")).toBe("Away");
    expect(says("person.sam", "Grandma's")).toBe("Grandma's");
    expect(says("alarm_control_panel.home", "armed_away")).toBe("Armed away");
    expect(says("sensor.washer", "spin_dry", { device_class: "enum" })).toBe("Spin dry");
    expect(says("sensor.note", "spin_dry")).toBe("spin_dry");
    expect(says("input_select.mode", "movie_night")).toBe("movie_night");
  });

  it("tells a time by the reader's clock", () => {
    const at = { device_class: "timestamp" };
    expect(says("sensor.sunset", "2026-12-28T22:30:00+00:00", at)).toBe("4:30 PM");
    expect(says("sensor.sunset", "2026-12-28T22:30:00+00:00", at, undefined, { timeFormat: "24h" })).toBe("16:30");
    expect(says("sensor.bins", "2026-12-29T13:00:00+00:00", at)).toBe("Tomorrow, 7:00 AM");
    expect(says("sensor.backup", "2026-12-27T13:00:00+00:00", at)).toBe("Yesterday, 7:00 AM");
    expect(says("sensor.mot", "2027-03-04T12:00:00+00:00", at)).toBe("Mar 4, 2027, 6:00 AM");
    expect(says("input_datetime.alarm", "06:45:00")).toBe("6:45 AM");
    expect(says("input_datetime.trip", "2026-12-31 18:05:00")).toBe("Dec 31, 6:05 PM");
    expect(says("sensor.due", "2026-12-31", { device_class: "date" })).toBe("Dec 31");
  });

  // Home Assistant shows such a text as dots on its own page.
  it("never has a password's words, not even in what's read", () => {
    const secret = read("input_text.alarm_code", "4711", { mode: "password" });
    expect(JSON.stringify(secret)).not.toContain("4711");
    expect(haSays("input_text.alarm_code", secret)).toEqual({ value: "Hidden", missing: true });
    expect(read("text.note", "hello", { mode: "text" }).state).toBe("hello");
  });

  it("goes by a name made of the id where it has none", () => {
    expect(nameFromId("sensor.living_room_temperature")).toBe("Living room temperature");
  });

  it("takes only decimals that are some", () => {
    const entities = [{ ei: "sensor.a", dp: 1 }, { ei: "sensor.b" }, { ei: "sensor.c", dp: -1 }, { ei: "sensor.d", dp: 99 }, { ei: "sensor.e", dp: "2" }, null];
    expect(mapHaPrecisions({ entities })).toEqual({ "sensor.a": 1 });
    expect(mapHaPrecisions(null)).toEqual({});
  });
});
