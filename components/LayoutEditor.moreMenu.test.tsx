// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MoreMenu } from "./LayoutEditor";

afterEach(cleanup);

it("puts the keyboard back on More when Escape closes it from inside", async () => {
  const { container } = render(
    <MoreMenu>
      <button type="button">Duplicate</button>
    </MoreMenu>
  );
  const details = container.querySelector("details")!;
  await act(async () => {
    details.open = true;
    fireEvent(details, new Event("toggle"));
  });
  screen.getByText("Duplicate").focus();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(details.open).toBe(false);
  expect(document.activeElement).toBe(screen.getByText("More"));
});
