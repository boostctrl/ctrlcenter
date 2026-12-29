import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import StatusBack from "./StatusBack";
import { useRangeQuery, useStatusRange } from "./useStatusRange";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
beforeEach(() => window.history.replaceState(null, "", "/status"));
afterEach(cleanup);

const Page = () => {
  const [range, setRange] = useStatusRange("d90");
  return (
    <>
      <p>
        Over {range}, carried as {useRangeQuery() || "nothing"}
      </p>
      <button onClick={() => setRange("d7")}>7d</button>
      <button onClick={() => setRange("d90")}>90d</button>
      <StatusBack />
    </>
  );
};
const address = () => window.location.pathname + window.location.search;

// #1256: 7 days picked on the Status page were 90 again after a reload, on
// an app opened from it, and on the way back.
it("keeps the range picked in the address, and the site's own out of it", () => {
  const { rerender, unmount } = render(<Page />);
  screen.getByText("Over d90, carried as nothing");
  fireEvent.click(screen.getByRole("button", { name: "7d" }));
  rerender(<Page />);
  screen.getByText("Over d7, carried as ?range=d7");
  expect(address()).toBe("/status?range=d7");
  expect(screen.getByRole("link", { name: "Status" }).getAttribute("href")).toBe("/status?range=d7");
  // A reload, or Back.
  unmount();
  render(<Page />);
  screen.getByText("Over d7, carried as ?range=d7");
  fireEvent.click(screen.getByRole("button", { name: "90d" }));
  expect(address()).toBe("/status");
});

it("follows an address changed under it, and leaves the rest of one alone", () => {
  window.history.replaceState(null, "", "/status?range=7d&from=wall");
  const { rerender } = render(<Page />);
  screen.getByText("Over d7, carried as ?range=d7");
  fireEvent.click(screen.getByRole("button", { name: "90d" }));
  expect(address()).toBe("/status?from=wall");
  fireEvent.click(screen.getByRole("button", { name: "7d" }));
  window.history.replaceState(null, "", "/status?range=nonsense");
  rerender(<Page />);
  screen.getByText("Over d90, carried as nothing");
});
