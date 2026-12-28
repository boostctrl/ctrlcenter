import { describe, it, expect } from "vitest";
import { MAX_ICON_BYTES, uploadSizeProblem } from "./upload-limits";

// #913: a 6 MB photo was told "Image must be 1 byte to 512 KB.", which
// didn't say how big it was.
describe("an upload's size", () => {
  it("says how big an image is against what's allowed", () => {
    expect(uploadSizeProblem(6.1e6, MAX_ICON_BYTES, "an icon")).toBe(
      "That image is 6.1 MB; an icon can be at most 512 KB. Use a smaller one."
    );
    expect(uploadSizeProblem(0, MAX_ICON_BYTES, "an icon")).toBe("That image is empty.");
    expect(uploadSizeProblem(MAX_ICON_BYTES, MAX_ICON_BYTES, "an icon")).toBeNull();
  });
});
