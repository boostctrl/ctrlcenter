import { describe, it, expect } from "vitest";
import { menuPlacement } from "./menuPlacement";

// A phone's screen, between the admin's bar and the bottom bar.
const view = { top: 50, bottom: 780, left: 0, right: 390 };
const button = (top: number) => ({ top, bottom: top + 44 });
const menu = (height: number, left = 200, right = 376) => ({ top: 0, bottom: height, left, right });

describe("where a row's menu goes (#846)", () => {
  it("is under its button when there's room", () => {
    expect(menuPlacement(button(300), menu(230), view)).toEqual({ up: false, shift: 0, maxHeight: null });
  });

  it("goes over its button when it would end under the bottom bar", () => {
    expect(menuPlacement(button(700), menu(230), view)).toEqual({ up: true, shift: 0, maxHeight: null });
  });

  it("takes the side with more room, and scrolls, when neither holds it", () => {
    expect(menuPlacement(button(300), menu(600), view)).toEqual({ up: false, shift: 0, maxHeight: 780 - 8 - 348 });
    expect(menuPlacement(button(500), menu(600), view)).toEqual({ up: true, shift: 0, maxHeight: 496 - 58 });
  });

  it("moves in from a side it would run off", () => {
    expect(menuPlacement(button(300), menu(230, -140, 148), view).shift).toBe(148);
    expect(menuPlacement(button(300), menu(230, 260, 436), view).shift).toBe(-54);
  });

  it("keeps the start of its lines when it's as wide as the screen", () => {
    expect(menuPlacement(button(300), menu(230, 20, 420), view).shift).toBe(-12);
  });
});
