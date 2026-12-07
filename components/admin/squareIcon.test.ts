import { describe, expect, it } from "vitest";
import { squareLayout } from "./squareIcon";

// #838: a non-square icon is centred on a square, its longest side.
describe("squareLayout", () => {
  it("centres a wide image on a square its width", () => {
    expect(squareLayout(400, 100)).toEqual({ side: 400, x: 0, y: 150, w: 400, h: 100 });
  });
  it("centres a tall one, and caps the side at 1024", () => {
    expect(squareLayout(500, 2000)).toEqual({ side: 1024, x: 384, y: 0, w: 256, h: 1024 });
  });
  it("leaves a square one, or one with no size, alone", () => {
    expect(squareLayout(64, 64)).toBeNull();
    expect(squareLayout(0, 10)).toBeNull();
  });
});
