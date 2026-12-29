// Setup for the jsdom test project (vitest.config.mts). Testing Library only
// auto-unmounts between tests when vitest globals are on; they aren't here.
import { afterAll, afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

// jsdom has no scrolling: its scrollBy does nothing but report "Not
// implemented" to the console, ninety-odd times a run, outside Vitest's
// `silent`. Doing nothing quietly is the same to every test; one that cares
// spies on it (SetupWizard.test.tsx).
window.scrollBy = () => {};
// Nor has it this one at all, which any card made another size calls.
Element.prototype.scrollIntoView ??= () => {};

// Frames on the real clock, whatever a test does to setTimeout. jsdom times
// its own with the global one: a frame waiting when a test put the real
// timers back never came, nor did any after it in that file, and the next
// test to wait for one ran out of time. A test that fakes
// requestAnimationFrame itself still has its own.
const later = globalThis.setTimeout;
const never = globalThis.clearTimeout;
const frames = new Map<number, ReturnType<typeof setTimeout>>();
let lastFrame = 0;
const request = (callback: FrameRequestCallback) => {
  const id = ++lastFrame;
  frames.set(
    id,
    later(() => {
      frames.delete(id);
      callback(performance.now());
    }, 1000 / 60)
  );
  return id;
};
const cancel = (id: number) => {
  never(frames.get(id));
  frames.delete(id);
};
for (const to of [globalThis, window]) Object.assign(to, { requestAnimationFrame: request, cancelAnimationFrame: cancel });
// None comes once the file is done and its page is gone, as with jsdom's own.
afterAll(() => {
  for (const id of [...frames.keys()]) cancel(id);
});
