import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it, expect } from "vitest";
import {
  cpuTemperature,
  networkPace,
  parseLoadavg,
  parseNetDev,
  parseUptime,
  statsShown,
  parseCpuMax,
  parseCpuUsageUsec,
  parseBytesOrMax,
  parseInactiveFile,
  parseProcStatCpu,
  parseMeminfo,
  diskLabel,
} from "./system-stats";

describe("parseCpuMax", () => {
  it("derives the core budget from quota/period", () => {
    expect(parseCpuMax("100000 100000\n")).toBe(1);
    expect(parseCpuMax("200000 100000")).toBe(2);
    expect(parseCpuMax("50000 100000")).toBe(0.5);
  });

  it("returns null for an unlimited quota or garbage", () => {
    expect(parseCpuMax("max 100000")).toBeNull();
    expect(parseCpuMax("")).toBeNull();
    expect(parseCpuMax("banana split")).toBeNull();
    expect(parseCpuMax("0 100000")).toBeNull();
  });
});

describe("parseCpuUsageUsec", () => {
  it("reads the usage_usec line out of cpu.stat", () => {
    const stat =
      "usage_usec 5342871\nuser_usec 3211001\nsystem_usec 2131870\nnr_periods 0\n";
    expect(parseCpuUsageUsec(stat)).toBe(5342871);
  });

  it("returns null when the line is missing", () => {
    expect(parseCpuUsageUsec("user_usec 10\n")).toBeNull();
    expect(parseCpuUsageUsec("")).toBeNull();
  });
});

describe("parseBytesOrMax", () => {
  it("parses a byte count and maps 'max' (no limit) to null", () => {
    expect(parseBytesOrMax("536870912\n")).toBe(536870912);
    expect(parseBytesOrMax("0")).toBe(0);
    expect(parseBytesOrMax("max\n")).toBeNull();
    expect(parseBytesOrMax("lots")).toBeNull();
  });
});

describe("parseInactiveFile", () => {
  it("reads the inactive_file line out of memory.stat", () => {
    const stat = "anon 1052672\nfile 4096\ninactive_file 2048\nactive_file 2048\n";
    expect(parseInactiveFile(stat)).toBe(2048);
  });

  it("returns null when absent", () => {
    expect(parseInactiveFile("anon 1052672\n")).toBeNull();
  });
});

describe("parseProcStatCpu", () => {
  // user nice system idle iowait irq softirq steal
  const stat =
    "cpu  1000 50 500 8000 200 10 40 0 0 0\ncpu0 500 25 250 4000 100 5 20 0 0 0\n";

  it("sums the aggregate line into idle (idle+iowait) and total jiffies", () => {
    const parsed = parseProcStatCpu(stat);
    expect(parsed).toEqual({ idleTicks: 8200, totalTicks: 9800 });
  });

  it("returns null for a file without the aggregate line", () => {
    expect(parseProcStatCpu("intr 12345\n")).toBeNull();
    expect(parseProcStatCpu("")).toBeNull();
  });
});

describe("parseMeminfo", () => {
  it("converts MemTotal / MemAvailable from kB to bytes", () => {
    const text =
      "MemTotal:       16303680 kB\nMemFree:         1024000 kB\nMemAvailable:    8151840 kB\n";
    expect(parseMeminfo(text)).toEqual({
      totalBytes: 16303680 * 1024,
      availableBytes: 8151840 * 1024,
    });
  });

  it("returns null when either line is missing", () => {
    expect(parseMeminfo("MemTotal: 100 kB\n")).toBeNull();
    expect(parseMeminfo("")).toBeNull();
  });
});

describe("diskLabel (#184)", () => {
  it("uses the admin's label when one is set", () => {
    expect(diskLabel("Media", "/mnt/nas/media")).toBe("Media");
    expect(diskLabel("  Backups  ", "/srv/backups")).toBe("Backups");
  });

  it("never falls through to the raw mount path when the label is blank", () => {
    // The card is anonymous-facing: a blank label shows the path's last segment,
    // not the internal filesystem layout it sits in.
    expect(diskLabel("", "/mnt/nas/media")).toBe("media");
    expect(diskLabel("   ", "/srv/backups/")).toBe("backups");
    expect(diskLabel("", "media")).toBe("media");
  });

  it("uses a generic label when the path has no last segment", () => {
    expect(diskLabel("", "/")).toBe("Disk");
    expect(diskLabel("", "")).toBe("Disk");
  });
});

// The rows an admin can switch on (#1234).
describe("the uptime and the load average", () => {
  it("reads both, and nothing out of what isn't them", () => {
    expect(parseUptime("1948949.48 36031445.13\n")).toBe(1948949.48);
    expect(parseLoadavg("7.16 6.94 6.14 9/2237 3780864\n")).toEqual({ one: 7.16, five: 6.94, fifteen: 6.14 });
    for (const text of ["", "\n", "soon"]) expect([parseUptime(text), parseLoadavg(text)]).toEqual([null, null]);
    expect(parseLoadavg("0.10 0.20")).toBeNull();
  });
});

describe("parseNetDev", () => {
  const line = (name: string, got: number, sent: number) => `${name.padStart(6)}: ${got} 10 0 0 0 0 0 0 ${sent} 12 0 0 0 0 0 0`;
  const file = (...lines: string[]) => ["Inter-|   Receive                |  Transmit", " face |bytes    packets errs|bytes    packets errs", ...lines, ""].join("\n");

  it("adds up the machine's own interfaces, and not what they carried for others", () => {
    const text = file(line("lo", 9e9, 9e9), line("eth0", 1000, 200), line("wlp0s20f3", 500, 50), line("docker0", 700, 70), line("br-01a4", 7, 7), line("veth1b2", 700, 70), line("eth0.10", 90, 9), line("wg0", 80, 8), line("tailscale0", 80, 8));
    expect(parseNetDev(text)).toEqual({ inBytes: 1500, outBytes: 250, host: true });
  });

  it("knows a container's own network from the machine's", () => {
    expect(parseNetDev(file(line("lo", 1, 1), line("eth0", 1000, 200)))).toEqual({ inBytes: 1000, outBytes: 200, host: false });
    expect(parseNetDev(file(line("lo", 1, 1)))).toBeNull();
    expect(parseNetDev("")).toBeNull();
  });

  it("gives a pace out of two readings, and none when a counter went back", () => {
    const at = (inBytes: number, outBytes: number, when: number) => ({ inBytes, outBytes, host: true, at: when });
    expect(networkPace(at(1000, 100, 0), at(5000, 1100, 2000))).toEqual({ inPerSecond: 2000, outPerSecond: 500, host: true });
    expect(networkPace(at(1000, 100, 0), at(10, 200, 2000))).toBeNull();
    expect(networkPace(at(1000, 100, 0), at(1000, 100, 0))).toBeNull();
    // Some cards count only every second or two: the same twice, a moment
    // apart, isn't nothing. Once there's been time, it is.
    expect(networkPace(at(1000, 100, 0), at(1000, 100, 200))).toEqual({ measuring: true, host: true });
    expect(networkPace(at(1000, 100, 0), at(1000, 100, 30_000))).toEqual({ inPerSecond: 0, outPerSecond: 0, host: true });
    expect(networkPace(at(1000, 100, 0), at(1100, 100, 200))).toEqual({ inPerSecond: 500, outPerSecond: 0, host: true });
  });
});

describe("the CPU's temperature", () => {
  const dirs: string[] = [];
  afterEach(() => Promise.all(dirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true }))));
  // A /sys with these files in it.
  const sys = async (files: Record<string, string>) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sys-"));
    dirs.push(dir);
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(dir, "class", name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, `${text}\n`);
    }
    return dir;
  };
  const zone = (n: number, type: string, temp: string) => ({ [`thermal/thermal_zone${n}/type`]: type, [`thermal/thermal_zone${n}/temp`]: temp });
  const sensor = (n: number, name: string, more: Record<string, string>) => ({ [`hwmon/hwmon${n}/name`]: name, ...Object.fromEntries(Object.entries(more).map(([k, v]) => [`hwmon/hwmon${n}/${k}`, v])) });

  it("is the processor's, out of all the zones there are", async () => {
    expect(await cpuTemperature(await sys({ ...zone(0, "INT3400 Thermal", "20000"), ...zone(1, "iwlwifi_1", "41000"), ...zone(2, "x86_pkg_temp", "65000") }))).toEqual({ celsius: 65 });
    expect(await cpuTemperature(await sys(zone(0, "cpu-thermal", "48312")))).toEqual({ celsius: 48.312 });
    expect(await cpuTemperature(await sys({ ...zone(0, "soc-thermal", "39000"), ...zone(1, "cpu0-thermal", "41000") }))).toEqual({ celsius: 41 });
  });

  it("is AMD's own sensor's, the die's where it has that too", async () => {
    expect(await cpuTemperature(await sys({ ...zone(0, "acpitz", "16800"), ...sensor(0, "nvme", { temp1_input: "26850" }), ...sensor(1, "k10temp", { temp1_input: "52125" }) }))).toEqual({ celsius: 52.125 });
    expect(await cpuTemperature(await sys(sensor(0, "k10temp", { temp1_input: "72000", temp2_input: "52000", temp2_label: "Tdie" })))).toEqual({ celsius: 52 });
  });

  it("is left out where nothing says it, rather than another part's", async () => {
    expect(await cpuTemperature(await sys({}))).toBeUndefined();
    expect(await cpuTemperature(await sys({ ...zone(0, "acpitz", "27800"), ...sensor(0, "nvme", { temp1_input: "26850" }) }))).toBeUndefined();
    // Off, or not a reading.
    for (const temp of ["0", "-274000", "", "255000"]) expect(await cpuTemperature(await sys(zone(0, "x86_pkg_temp", temp)))).toBeUndefined();
  });
});

describe("what a card has of it all", () => {
  const all = {
    source: "container" as const,
    cpu: { percent: 5, cores: 4 },
    memory: { usedBytes: 1, totalBytes: 2 },
    disks: [{ label: "Data", usedBytes: 1, totalBytes: 2 }],
    load: { one: 1, five: 2, fifteen: 3, host: true },
    temperature: { celsius: 50 },
    network: { inPerSecond: 1, outPerSecond: 2, host: false },
    uptime: { seconds: 60, host: true },
  };
  it("is its own rows alone", () => {
    expect(statsShown(all, ["cpu", "memory", "disks"])).toEqual({ source: "container", cpu: all.cpu, memory: all.memory, disks: all.disks });
    expect(statsShown(all, ["uptime"])).toEqual({ source: "container", cpu: null, memory: null, disks: [], uptime: all.uptime });
    expect(statsShown(all, ["cpu", "load", "temperature", "memory", "disks", "network", "uptime"])).toEqual(all);
    expect(statsShown(null, ["cpu"])).toBeNull();
  });
});
