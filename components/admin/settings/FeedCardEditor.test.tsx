import { useState } from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance, type InstanceOf } from "@/lib/schema";
import { applyInstancePatch, type InstancePatch } from "./instancePatch";
import { FeedCardEditor } from "./FeedCardEditor";

type Feed = InstanceOf<"feed">;

function setup() {
  function Harness() {
    const [feed, setFeed] = useState<Feed>(newInstance("feed", "feed-1"));
    const onChange = (patch: InstancePatch<Feed>) =>
      setFeed((current) => applyInstancePatch(current, patch));
    return <FeedCardEditor feed={feed} label="Feed 1" health={null} onChange={onChange} />;
  }

  render(<Harness />);
  return userEvent.setup();
}

describe("feed entry count", () => {
  it("stops at 15 while the admin types (#921)", async () => {
    const user = setup();
    const count = screen.getByLabelText("Entries to show") as HTMLInputElement;

    await user.clear(count);
    await user.type(count, "20");

    expect(count.value).toBe("15");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("At most 15.");
    await user.tab();
    expect(count.value).toBe("15");
  });

  it("lets a number under 1 wait for the next digit, so 10 can become 8", async () => {
    const user = setup();
    const count = screen.getByLabelText("Entries to show") as HTMLInputElement;

    await user.clear(count);
    await user.type(count, "0");

    expect(count.value).toBe("0");
    expect(screen.getByRole("alert").textContent).toBe("Enter a whole number from 1 to 15.");
    await user.type(count, "8");
    await user.tab();
    expect(count.value).toBe("8");
  });
});
