// PeaNUT: what Network UPS Tools (NUT) says of each UPS, through its web page's
// API, with that page's sign-in unless it's turned off. Of several, the
// emptiest battery, the heaviest load and the one that would run out first, in
// a cut of those on battery. A UPS's status is several words ("OB DISCHRG LB"):
// on battery, low, a battery to replace. One it can't read stays in the list
// with a status that says so, and none of the figures. With NUT itself out,
// PeaNUT answers its list with an empty HTTP 500, or not for 8 to 20 seconds
// where NUT's machine is gone (6.5.0, tried on December 31), and says its own
// version all the while.
import { defineLite, type LiteDefinitionInput } from "./schema";

type Rule = NonNullable<LiteDefinitionInput["health"]>[number];
type Field = LiteDefinitionInput["fields"][number];

const NAMES = ["{peanut.device_id}", "{device.model}"];
const ON_BATTERY = '["ups.status"] has "OB"';
const LOW = '["ups.status"] has "LB"';
// What a figure reads, but for a UPS that's switched off, whose battery and time
// are at 0, or that doesn't answer.
const FIGURE = {
  from: "devices",
  unless: [
    { where: '["ups.status"] has "OFF"', says: "Switched off" },
    { where: '["ups.status"] == "Device Unreachable"', says: "It doesn't answer" },
  ],
  among: { where: ON_BATTERY, is: "on battery" },
} satisfies Partial<Field>;
// What a rule reads and names each by, and where each says how its battery is.
const UPS = { from: "devices", path: "$[*]", reduce: "count", names: NAMES } satisfies Partial<Rule>;
const BATTERY = { full: "battery.charge", left: "battery.runtime" };

export const peanut = defineLite({
  id: "peanut",
  label: "PeaNUT",
  tagline: "Battery backup (UPS)",
  icon: "peanut",
  group: "Storage & Containers",
  intro: "How full your UPS's battery is, how much it carries and how long it would last, with an alert when the power goes. Of several, the emptiest, the most loaded and the shortest. It reads through PeaNUT, a page for Network UPS Tools.",
  placeholder: "http://192.168.1.10:8080",
  credentials: "userPass",
  signInHint: "What you sign in to PeaNUT with. Leave both blank if it asks for none.",
  images: ["brandawg93/peanut", "peanut"],
  webPorts: [8080],
  liveMs: 15_000,
  auth: { type: "basic" },
  requests: {
    // `meta` adds each one's name in NUT.
    devices: { path: "/api/v1/devices?meta=true", out: "PeaNUT answers, but can't reach your UPS server: check that Network UPS Tools is running, and the address PeaNUT has for it" },
    info: { path: "/api/v1/info", optional: true },
  },
  probe: { from: "devices", expect: '$[0]["ups.status"]', emptyList: true, version: "$.version", versionFrom: "info" },
  fields: [
    {
      ...FIGURE,
      label: "Battery",
      path: '$[*]["battery.charge"]',
      reduce: "min",
      format: "percent",
      decimals: 0,
      missing: "Your UPS doesn't say how full",
      whose: { names: NAMES, most: "Emptiest" },
      // One that's full may go on saying that it charges.
      state: [{ where: ['["ups.status"] has "CHRG"', '["battery.charge"] < 100'], says: "Charging" }],
      low: 20,
    },
    { ...FIGURE, label: "Load", path: '$[*]["ups.load"]', reduce: "max", format: "percent", decimals: 0, missing: "Your UPS doesn't say its load", whose: { names: NAMES, most: "Most loaded" } },
    { ...FIGURE, label: "Battery time", path: '$[*]["battery.runtime"]', reduce: "min", format: "duration", missing: "Your UPS doesn't say how long", whose: { names: NAMES, most: "Shortest" } },
  ],
  alertAfter: 2,
  // One switch for them all (#1527): with a battery that needs replacing, the
  // next cut can take CtrlCenter down before word of it leaves, so whoever asks
  // to hear of a cut hears of that too.
  health: [
    {
      ...UPS,
      where: ON_BATTERY,
      test: "> 0",
      says: "{n} {UPS is|UPSes are} on battery",
      well: "No UPS is on battery",
      any: "a UPS is on battery",
      pressing: true,
      outage: true,
      each: {
        as: "On battery power",
        short: "On battery",
        one: "{name} is on battery",
        ...BATTERY,
        // Never that the power is out: a UPS that tests itself reads the same.
        wall: { all: "On battery power", some: "{n} of {all} UPSes {is|are} on battery power", worse: { where: LOW, says: "nearly empty" }, full: "Battery", left: "Battery time" },
      },
    },
    {
      ...UPS,
      where: LOW,
      test: "> 0",
      says: "{n} UPS {battery is|batteries are} nearly empty",
      well: "No UPS battery is nearly empty",
      any: "a UPS's battery is nearly empty",
      pressing: true,
      outage: true,
      each: {
        as: "Battery nearly empty",
        short: "Nearly empty",
        one: "{name} is nearly empty",
        ...BATTERY,
        // Once the power's back, and so not how long it has.
        wall: { all: "UPS {battery|batteries} nearly empty", some: "{n} of {all} UPS batteries {is|are} nearly empty", but: ON_BATTERY },
      },
    },
    {
      ...UPS,
      where: '["ups.status"] == "Device Unreachable"',
      test: "> 0",
      says: "{n} {UPS doesn't|UPSes don't} answer",
      well: "Every UPS answers",
      any: "a UPS doesn't answer",
    },
    { ...UPS, where: '["ups.status"] has "OFF"', test: "> 0", says: "{n} {UPS is|UPSes are} switched off", well: "No UPS is switched off", any: "a UPS is switched off", warn: true },
    { ...UPS, where: '["ups.status"] has "RB"', test: "> 0", says: "{n} {UPS needs|UPSes need} a new battery", well: "No UPS needs a new battery", any: "a UPS needs a new battery", warn: true },
    { ...UPS, where: '["ups.status"] has "OVER"', test: "> 0", says: "{n} {UPS is|UPSes are} overloaded", well: "No UPS is overloaded", any: "a UPS is overloaded" },
    { from: "devices.out", path: "$", test: "> 0", says: "PeaNUT can't reach your UPS server", well: "PeaNUT reaches your UPS server", any: "PeaNUT can't reach your UPS server" },
  ],
});
