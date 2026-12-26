import { expect, it, vi } from "vitest";

// vitest.setup.dom.ts: a frame left waiting under a test's fake timers used
// to keep every later one in its file from coming.
const frame = () => new Promise((r) => requestAnimationFrame(() => r("came")));

it("frames still come after a test that faked its timers with one waiting", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  requestAnimationFrame(() => {});
  vi.useRealTimers();
  expect(await frame()).toBe("came");
  vi.useFakeTimers();
  requestAnimationFrame(() => {});
  vi.useRealTimers();
  expect(await frame()).toBe("came");
});

it("calls off a frame", async () => {
  const called = vi.fn();
  cancelAnimationFrame(requestAnimationFrame(called));
  await frame();
  expect(called).not.toHaveBeenCalled();
});
