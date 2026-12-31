import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance, type InstanceOf } from "@/lib/schema";
import { applyInstancePatch } from "../instancePatch";
import ApiSettings from "./ApiSettings";

type Api = InstanceOf<"api">;

// The editor over live state, as Boards & widgets and the in-place panel
// run it; `stored()` is the instance every patch so far adds up to.
function setup(patch: Partial<Api> = {}) {
  const initial: Api = { ...newInstance("api", "api-1"), ...patch };
  const patches: Partial<Api>[] = [];
  function Harness() {
    const [w, setW] = useState(initial);
    return (
      <ApiSettings
        w={w}
        label="API 1"
        onChange={(p) => {
          patches.push(typeof p === "function" ? p(w) : p);
          setW((prev) => applyInstancePatch(prev, p));
        }}
        groups={[]}
        tags={[]}
        integrations={[]}
      />
    );
  }
  render(<Harness />);
  return {
    user: userEvent.setup(),
    patches,
    stored: () => patches.reduce<Api>((w, p) => ({ ...w, ...p }), initial),
  };
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

// Number fields used to re-read and clamp the value on every keystroke, so a
// half-typed number was rewritten under the cursor (#397).
describe("API widget number fields keep what is typed (#397)", () => {
  it("keeps a decimal threshold: 0.8 stays 0.8, not 8", async () => {
    const { user, stored } = setup();
    await user.type(field("Warn at"), "0.8");
    expect(stored().thresholds.warn).toBe(0.8);
  });

  it("keeps a negative threshold: -5 stays -5", async () => {
    const { user, stored } = setup();
    await user.type(field("Critical at"), "-5");
    expect(stored().thresholds.critical).toBe(-5);
  });

  it("keeps a gauge's decimal Full at: 2.5 stays 2.5, not 25", async () => {
    const { user, stored } = setup({ display: "gauge" });
    const full = field("Full at");
    await user.clear(full);
    await user.type(full, "2.5");
    expect(stored().max).toBe(2.5);
  });

  it("clearing a threshold stores none", async () => {
    const { user, stored } = setup({ thresholds: { warn: 80, critical: null, direction: "above" } });
    await user.clear(field("Warn at"));
    expect(stored().thresholds.warn).toBeNull();
  });

  it("takes 30 as the refresh interval, saying what the range is while 3 is under it", async () => {
    const { user, stored, patches } = setup();
    const refresh = field("Refresh every (seconds)");
    await user.clear(refresh);
    await user.type(refresh, "3");
    // Not clamped to 15 under the cursor: the range is spelled out instead,
    // and the message is tied to the input.
    const error = screen.getByRole("alert");
    expect(error.textContent).toBe("Enter a whole number from 15 to 3600.");
    expect(refresh.getAttribute("aria-invalid")).toBe("true");
    expect(refresh.getAttribute("aria-describedby")).toBe(error.id);
    await user.type(refresh, "0");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(refresh.getAttribute("aria-invalid")).toBeNull();
    expect(stored().refresh).toBe(30);
    expect(patches.map((p) => p.refresh)).not.toContain(150);
    await user.tab();
    expect(refresh.value).toBe("30");
  });

  it("moves an out-of-range refresh to the nearest limit on Enter", async () => {
    const { user, stored } = setup();
    const refresh = field("Refresh every (seconds)");
    await user.clear(refresh);
    await user.type(refresh, "5{Enter}");
    expect(stored().refresh).toBe(15);
    expect(refresh.value).toBe("15");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("puts the stored value back when a required field is left blank", async () => {
    const { user, stored } = setup();
    const refresh = field("Refresh every (seconds)");
    await user.clear(refresh);
    await user.tab();
    expect(stored().refresh).toBe(60);
    expect(refresh.value).toBe("60");
  });
});

// The widget's own alert switch (#539), off by default.
describe("API widget alerts (#539)", () => {
  it("switches alerts on for a stat, saying what it sends", async () => {
    const { user, stored } = setup({ thresholds: { warn: 80, critical: 90, direction: "above" } });
    const toggle = screen.getByRole("switch", { name: "Send alerts" }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByText(/past critical a down alert/)).toBeTruthy();
    await user.click(toggle);
    expect(stored().alerts).toBe(true);
  });

  it("asks for a threshold first", () => {
    setup();
    expect(screen.getByText("Set a warn or critical threshold to alert on.")).toBeTruthy();
  });

  it("has no switch for rows", () => {
    setup({ display: "kv" });
    expect(screen.queryByRole("switch", { name: "Send alerts" })).toBeNull();
  });
});

// #1173: an integration tile's Who sees it said what each choice shows;
// the API card's said nothing.
describe("API widget Who sees it", () => {
  it("says what each choice shows", async () => {
    const { user } = setup();
    expect(screen.getByText("Only admins, signed in, see this card.")).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Who sees it"), "public");
    expect(screen.getByText(/never the URL, the headers or the rest of the response/)).toBeTruthy();
  });
});

// #1416: a value is typed for what it is, and reads as that.
describe("API widget formats", () => {
  it("puts a format in the unit's place, and says how a threshold reads", async () => {
    const { user, stored } = setup({ fields: [{ label: "Kept", path: "$.size", unit: "GB" }], thresholds: { warn: 1099511627776, critical: null, direction: "above" } });
    expect(field("Field 1 reads as").value).toBe("");
    await user.selectOptions(field("Field 1 reads as"), "bytes");
    expect(stored().fields[0]).toEqual({ label: "Kept", path: "$.size", unit: "GB", format: "bytes" });
    expect(screen.queryByLabelText("Field 1 unit")).toBeNull();
    expect(screen.getByText("Reads as 1.0 TiB")).toBeTruthy();
    expect(screen.getByText(/A size is read from bytes\./)).toBeTruthy();
    await user.selectOptions(field("Field 1 reads as"), "");
    expect(stored().fields[0].format).toBeUndefined();
    expect(field("Field 1 unit").value).toBe("GB");
  });

  // Nothing said that 0.62 isn't 62%, nor that a size's threshold is in bytes.
  it("says what each format is read from, and what a threshold is typed in", async () => {
    const { user } = setup({ display: "gauge" });
    expect(field("Warn at")).toBeTruthy();
    for (const [format, unit] of [["bytes", "bytes"], ["rate", "bytes a second"], ["percent", "%"], ["duration", "seconds"]]) {
      await user.selectOptions(field("Field 1 reads as"), format);
      for (const name of ["Full at", "Warn at", "Critical at"]) expect(field(`${name} (${unit})`)).toBeTruthy();
    }
    await user.selectOptions(field("Field 1 reads as"), "percent");
    expect(screen.getByText(/A percentage is read from 0 to 100, so 0\.62 is under 1%\./)).toBeTruthy();
  });

  it("has no thresholds or alerts for a moment", async () => {
    const { user } = setup();
    await user.selectOptions(field("Field 1 reads as"), "since");
    expect(screen.queryByLabelText(/^Warn at/)).toBeNull();
    expect(screen.queryByRole("switch", { name: "Send alerts" })).toBeNull();
  });

  it("takes one for a list's values", async () => {
    const { user, stored } = setup({ display: "list" });
    await user.selectOptions(field("The value reads as"), "duration");
    expect(stored().list.format).toBe("duration");
  });

  it("says in its Test how many more a list has", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, raw: "[]", view: { display: "list", rows: [{ label: "Monday's", value: "" }], more: 20 } })));
    try {
      const { user } = setup({ display: "list", url: "http://nas.lan/api" });
      await user.click(screen.getByRole("button", { name: "Test" }));
      expect(await screen.findByText("And 20 more.")).toBeTruthy();
      expect(screen.getByText("The widget shows 1 row").getAttribute("role")).toBe("status");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says when what it shows is from before a change", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, raw: "{}", view: { display: "stat", label: "Kept", value: "1288490188800", unit: "", tone: "ok" } })));
    try {
      const { user } = setup({ url: "http://nas.lan/api", fields: [{ label: "Kept", path: "$.size", unit: "" }] });
      await user.click(screen.getByRole("button", { name: "Test" }));
      expect(await screen.findByText("1288490188800")).toBeTruthy();
      expect(screen.getByText("The widget shows Kept 1288490188800").getAttribute("role")).toBe("status");
      expect(screen.queryByText(/Changed since/)).toBeNull();
      await user.selectOptions(field("Field 1 reads as"), "bytes");
      expect(screen.getByText("Changed since. Test again to see it.")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Test" }));
      await waitFor(() => expect(screen.queryByText(/Changed since/)).toBeNull());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// #1518: a list came as its JSON, and nothing said it could be counted.
describe("API widget paths that reach a list", () => {
  const answering = async (lists: unknown[], run: () => Promise<void>, over = {}) => {
    const fetching = vi.fn(async () => Response.json({ ok: true, raw: "{}", view: { display: "kv", rows: [] }, lists, ...over }));
    vi.stubGlobal("fetch", fetching);
    try {
      await run();
    } finally {
      vi.unstubAllGlobals();
    }
    return fetching;
  };
  const path = (p: string) => ({ label: "", path: p, unit: "" });
  const pressTest = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "Test" }));

  it("says so, and counts it at a press, asking the service nothing", async () => {
    const fetching = await answering([{ of: 0, path: "$.due_products", count: 3 }], async () => {
      const { user, stored } = setup({ url: "http://nas.lan/api", fields: [path("$.due_products")] });
      await pressTest(user);
      const add = await screen.findByRole("button", { name: "Add .length" });
      expect(screen.getByRole("group", { name: "Response" }).tabIndex).toBe(0);
      expect(document.getElementById(add.getAttribute("aria-describedby")!)!.textContent).toBe("$.due_products is a list, with 3 in it now. To show how many it has, end the path with .length.");
      await user.click(add);
      expect(stored().fields).toEqual([path("$.due_products.length")]);
      expect(screen.queryByRole("button", { name: "Add .length" })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Test" }));
      expect(screen.getByText(/Changed since/)).toBeTruthy();
    });
    expect(fetching).toHaveBeenCalledTimes(1);
  });

  it("counts one row's and leaves the others, beside an error too", async () => {
    await answering(
      [{ of: 0, path: "$.a", count: 1 }, { of: 2, path: "$.c", count: 0 }],
      async () => {
        const { user, stored } = setup({ url: "http://nas.lan/api", display: "kv", fields: [path("$.a"), path("$.b"), path("$.c")] });
        await pressTest(user);
        await user.click((await screen.findAllByRole("button", { name: "Add .length" }))[1]);
        expect(stored().fields.map((f) => f.path)).toEqual(["$.a", "$.b", "$.c.length"]);
        expect(screen.getAllByRole("button", { name: "Add .length" })).toHaveLength(1);
      },
      { ok: false, view: undefined, error: "Field 2: no" }
    );
  });

  it("counts the whole response on a card with no path yet", async () => {
    await answering([{ of: 0, path: "$", count: 12 }], async () => {
      const { user, stored } = setup({ url: "http://nas.lan/api" });
      await pressTest(user);
      expect(await screen.findByText(/The whole response is a list, with 12 in it now\./)).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Add .length" }));
      expect(stored().fields).toEqual([path("$.length")]);
    });
  });

  it("counts an item's on a list, until its path is another or the card shows something else", async () => {
    await answering([{ of: "value", path: "$.tags", count: null }], async () => {
      const { user, stored } = setup({ url: "http://nas.lan/api", display: "list", list: { path: "$.items", label: "$.name", value: "$.tags" } });
      await pressTest(user);
      await user.click(await screen.findByRole("button", { name: "Add .length" }));
      expect(stored().list).toEqual({ path: "$.items", label: "$.name", value: "$.tags.length" });
      await pressTest(user);
      await user.clear(field("Each item's value (optional)"));
      await user.type(field("Each item's value (optional)"), "$.tags");
      expect(await screen.findByText(/\$\.tags/, { selector: "code" })).toBeTruthy();
      await user.selectOptions(field("Show it as"), "stat");
      expect(screen.queryByRole("button", { name: "Add .length" })).toBeNull();
    });
  });

  it("has an example of counting one and of taking an item from it", () => {
    setup();
    expect(screen.getByText("$.pools.length")).toBeTruthy();
    expect(screen.getByText("$.pools[0].used")).toBeTruthy();
  });
});
