import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import MediaLibraries from "./MediaLibraries";
import type { LeftOutLibrary } from "@/lib/schema/media";

// Which of a server's libraries feed the Media page (#1151).
afterEach(() => vi.unstubAllGlobals());

const stored = vi.fn<(l: LeftOutLibrary[]) => void>();
function Choice({ from = [] }: { from?: LeftOutLibrary[] }) {
  const [leftOut, setLeftOut] = useState(from);
  return (
    <MediaLibraries
      integration="plex"
      name="Plex"
      never="music and photos"
      leftOut={leftOut}
      onChange={(l) => {
        stored(l);
        setLeftOut(l);
      }}
    />
  );
}
const answers = (...replies: [number, object][]) => {
  const fetching = vi.fn(async () => {
    const [status, body] = replies.length > 1 ? replies.shift()! : replies[0];
    return new Response(JSON.stringify(body), { status });
  });
  vi.stubGlobal("fetch", fetching);
  return fetching;
};
const libraries = [
  { id: "1", name: "Movies" },
  { id: "5", name: "Home videos" },
];

describe("MediaLibraries", () => {
  it("asks the server once it's opened, and leaves out what's unticked, by its id", async () => {
    const user = userEvent.setup();
    const fetching = answers([200, { libraries }]);
    render(<Choice />);
    expect(screen.getByText("Every library of films and shows.")).toBeTruthy();
    expect(fetching).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Choose libraries on Plex" }));
    await user.click(await screen.findByRole("checkbox", { name: "Home videos" }));
    expect(stored).toHaveBeenLastCalledWith([{ integration: "plex", library: "5", name: "Home videos" }]);
    expect(screen.getByText("Leaves out Home videos.")).toBeTruthy();
    // With none left, it says so (#1151's try-out).
    await user.click(screen.getByRole("checkbox", { name: "Movies" }));
    expect(screen.getByText("None of its libraries, so nothing from it shows.")).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "Movies" }));
    await user.click(screen.getByRole("checkbox", { name: "Home videos" }));
    expect(stored).toHaveBeenLastCalledWith([]);
    expect(fetching).toHaveBeenCalledTimes(1);
  });

  it("goes by a renamed one's new name, and lets go of one that's gone", async () => {
    const user = userEvent.setup();
    answers([200, { libraries }]);
    render(<Choice from={[{ integration: "plex", library: "5", name: "Camcorder" }, { integration: "plex", library: "9", name: "Old films" }]} />);
    expect(screen.getByText("Leaves out Camcorder and Old films.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Choose libraries on Plex" }));
    await user.click(await screen.findByRole("checkbox", { name: "Old films (no longer there)" }));
    expect(screen.getByText("Leaves out Home videos.")).toBeTruthy();
  });

  it("says why they couldn't be read, and asks again", async () => {
    const user = userEvent.setup();
    answers([502, { error: "Can't reach it" }], [200, { libraries }]);
    render(<Choice />);
    await user.click(screen.getByRole("button", { name: "Choose libraries on Plex" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach it.");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("checkbox", { name: "Movies" })).toBeTruthy();
  });
});
