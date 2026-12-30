import { describe, it, expect } from "vitest";
import { pngSize } from "./png";

// A real one, a point each way, as a browser writes it.
const DOT = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
const sized = (width: number, height: number) => {
  const bytes = DOT.slice();
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
};

describe("a PNG's size, read from the file (#1370)", () => {
  it("is what its header says", () => {
    expect(pngSize(DOT)).toEqual({ width: 1, height: 1 });
    expect(pngSize(sized(2160, 512))).toEqual({ width: 2160, height: 512 });
  });

  it("is read from the middle of a larger buffer too", () => {
    const within = new Uint8Array(DOT.length + 7);
    within.set(DOT, 7);
    expect(pngSize(within.subarray(7))).toEqual({ width: 1, height: 1 });
  });

  it("isn't had from one too large to draw, one of no size, or one cut short", () => {
    expect(pngSize(sized(60_000, 60_000))).toBeNull();
    expect(pngSize(sized(0, 10))).toBeNull();
    expect(pngSize(DOT.subarray(0, DOT.length - 1))).toBeNull();
    expect(pngSize(DOT.subarray(0, 20))).toBeNull();
  });

  it("isn't had from anything else", () => {
    expect(pngSize(new Uint8Array())).toBeNull();
    expect(pngSize(new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg">${" ".repeat(60)}</svg>`))).toBeNull();
  });
});
