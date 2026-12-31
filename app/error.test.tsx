import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ErrorPage from "./error";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (error: Error) => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const reset = vi.fn();
  render(<ErrorPage error={error} reset={reset} />);
  return reset;
};

describe("the error page", () => {
  it("tries again after an error of the page's own", async () => {
    const reset = show(new Error("no"));
    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledOnce();
  });

  // #1468: what the page asks for went with the version before.
  it("loads the page again where a part of it is gone, as trying again wouldn't bring it", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    const reset = show(Object.assign(new Error("Failed to load chunk"), { name: "ChunkLoadError" }));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Load it again" }));
    expect(reload).toHaveBeenCalledOnce();
    expect(reset).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
