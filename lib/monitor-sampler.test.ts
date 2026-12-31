import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { historyOf, loadHistory, recordSnapshot, resetHistory } from "./monitor-history";
import { getMonitorSnapshot } from "./monitor";
import { checkIntegrationAlerts } from "./integration-alerts";
import { POWER_AT_MS, SAMPLE_AT_MS, sample, samplePower, startMonitorSampler, untilNextSample } from "./monitor-sampler";
import { LITE_HEALTH_CONDITION } from "./services/ids";

// The service answers `took` ms after it's asked, unless it's down, and the
// server's clock runs `late` ms on from each tick, as a busy server's does.
const service = vi.hoisted(() => ({ took: 0, late: 0, down: (): boolean => false, served: [] as unknown[] }));
vi.mock("./monitor", () => ({
  getMonitorSnapshot: vi.fn(async () => {
    vi.setSystemTime(Date.now() + service.late);
    if (!service.down()) recordSnapshot("nas", "docker", { totals: { running: 3, stopped: 0, unhealthy: 0 } }, Date.now() + service.took);
    return service.served;
  }),
}));
const config = vi.hoisted(() => ({ settings: { alerts: { enabled: false, channels: [] as unknown[] } }, integrations: [{ id: "nas" }] as { id: string }[] }));
vi.mock("./config", () => ({ readConfigInternal: async () => config }));
vi.mock("./integration-alerts", () => ({ checkIntegrationAlerts: vi.fn(async () => {}) }));

const MINUTE = 60_000;
const NOON = Date.parse("2026-12-24T12:00:00Z");

beforeEach(() => {
  resetHistory();
  Object.assign(service, { took: 0, late: 0, down: () => false, served: [] });
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

// #1138: a chart skipped a minute now and then, though nothing was wrong.
describe("the Monitor's sampler", () => {
  it("has a reading for every minute on a server whose ticks run late, and a gap only while the service is down", async () => {
    // Started just short of a minute's edge.
    vi.setSystemTime(NOON - 2 * MINUTE - 200);
    Object.assign(service, { took: 40, late: 25 });
    const from = NOON + 20 * MINUTE;
    service.down = () => Date.now() >= from && Date.now() < from + 3 * MINUTE;
    // The saved history is read from the disk, in real time: on a busy machine
    // the first minutes here had gone by before it was.
    await loadHistory();
    startMonitorSampler();
    while (Date.now() < NOON + 59 * MINUTE + 59_000) await vi.advanceTimersByTimeAsync(1_000);
    const { at, series } = historyOf("nas", "hour", NOON + 59 * MINUTE);
    const missing = at.filter((_, i) => series.running[i] === null).map((t) => (t - NOON) / MINUTE);
    expect(missing).toEqual([20, 21, 22]);
  });

  it("samples at the same point of each minute, whenever the last one was", () => {
    const at = (s: number) => untilNextSample(NOON + s * 1_000) + s * 1_000;
    expect(at(10)).toBe(SAMPLE_AT_MS);
    expect(at(45)).toBe(MINUTE + SAMPLE_AT_MS);
    // Rung a moment early, and four seconds late.
    expect(at(44.998)).toBe(MINUTE + SAMPLE_AT_MS);
    expect(at(49)).toBe(MINUTE + SAMPLE_AT_MS);
  });

  // One read every five minutes, as a speed test is, had four minutes of each
  // five missing (#844).
  it("records what's served each minute, not only what's read afresh, and nothing while a read fails", async () => {
    const entry = { id: "nas", type: "speedtest", data: { fields: [{ label: "Ping", value: "9 ms", number: 9 }] }, error: null as string | null };
    Object.assign(service, { served: [entry], down: () => true });
    for (const m of [0, 1, 2, 3]) {
      vi.setSystemTime(NOON + m * MINUTE + SAMPLE_AT_MS);
      entry.error = m === 2 ? "HTTP 500" : null;
      await sample();
    }
    expect(historyOf("nas", "hour", NOON + 3 * MINUTE).series.ping.slice(-4)).toEqual([9, 9, null, 9]);
  });

  // #1503: a cut of half a minute came and went between two samples.
  it("reads a UPS every twenty seconds while its alert is on, and nothing else", async () => {
    const at = (s: number) => untilNextSample(NOON + s * 1_000, POWER_AT_MS) + s * 1_000;
    expect([at(0), at(5), at(24.999), at(30)]).toEqual([5_000, 25_000, MINUTE + 5_000, MINUTE + 5_000]);
    const ups = { id: "ups", type: "peanut", enabled: true, url: "http://ups.test", alertOn: [LITE_HEALTH_CONDITION] };
    const others = [{ id: "nas", type: "docker", enabled: true, url: "http://nas.test", alertOn: ["container"] }, { ...ups, id: "quiet", alertOn: [] }, { ...ups, id: "pihole", type: "pihole" }];
    const read = async (enabled: boolean) => {
      vi.mocked(getMonitorSnapshot).mockClear();
      vi.mocked(checkIntegrationAlerts).mockClear();
      config.settings.alerts.enabled = enabled;
      await samplePower();
      expect(vi.mocked(checkIntegrationAlerts)).toHaveBeenCalledTimes(vi.mocked(getMonitorSnapshot).mock.calls.length);
      return vi.mocked(getMonitorSnapshot).mock.calls.map(([which]) => which.map((i) => i.id));
    };
    const was = config.integrations;
    config.integrations = [...others, ups];
    config.settings.alerts.channels = [{ id: "c", type: "webhook", enabled: true, url: "https://hooks.test/a" }];
    expect(await read(true)).toEqual([["ups"]]);
    expect(await read(false)).toEqual([]);
    config.integrations = others;
    expect(await read(true)).toEqual([]);
    config.integrations = was;
    config.settings.alerts.enabled = false;
  });
});
