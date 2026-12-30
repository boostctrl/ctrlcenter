import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hint, ListPanel, ListRow, MoveButtons, NumberField, NumberRow, RemoveButton, SelectField, TextArea, TextField } from "./ui";

function Harness({ clampOnInput = false }: { clampOnInput?: boolean }) {
  const [value, setValue] = useState(10);
  return (
    <NumberField
      label="Entries"
      value={value}
      onChange={setValue}
      min={1}
      max={50}
      clampOnInput={clampOnInput}
    />
  );
}

describe("a number out of range", () => {
  // 90 minutes was marked, then was 60 without a word.
  it("says what it became as it's left, until the next change", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const field = screen.getByRole<HTMLInputElement>("spinbutton");
    await user.clear(field);
    await user.type(field, "90");
    expect(screen.getByRole("alert")).toBeTruthy();
    await user.tab();
    expect(field.value).toBe("50");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Set to 50, the most it takes.");
    await user.clear(field);
    await user.type(field, "7");
    await user.tab();
    expect(screen.queryByRole("status")).toBeNull();
  });

  // #1475: emptied, it was the one before again without a word.
  it("says what it still is when it's left empty", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const field = screen.getByRole<HTMLInputElement>("spinbutton");
    await user.clear(field);
    await user.tab();
    expect(field.value).toBe("10");
    expect(screen.getByRole("status").textContent).toBe("Still 10, as it needs a number.");
    await user.tab({ shift: true });
    await user.tab();
    expect(screen.getByRole("status")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "7");
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("NumberField At most announcement", () => {
  it("keeps a live region mounted on a clamping field and re-announces", async () => {
    render(<Harness clampOnInput />);
    const input = screen.getByLabelText("Entries");
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");

    fireEvent.change(input, { target: { value: "99" } });
    await waitFor(() => expect(status.textContent).toBe("At most 50."));
    expect(screen.getByRole("status")).toBe(status);

    fireEvent.blur(input);
    expect(status.textContent).toBe("At most 50.");

    fireEvent.change(input, { target: { value: "509" } });
    expect(status.textContent).toBe("");
    await waitFor(() => expect(status.textContent).toBe("At most 50."));
  });

  it("renders no live region on a non-clamping field", () => {
    render(<Harness />);
    const input = screen.getByLabelText("Entries");
    expect(screen.queryByRole("status")).toBeNull();

    fireEvent.change(input, { target: { value: "99" } });
    expect(screen.queryByRole("status")).toBeNull();
    expect((input as HTMLInputElement).value).toBe("99");
    expect(screen.getByRole("alert").textContent).toBe("Enter a whole number from 1 to 50.");
  });

  it("stops saying At most once the value changes by other means", async () => {
    function Resettable() {
      const [value, setValue] = useState(10);
      return (
        <>
          <NumberField label="Entries" value={value} onChange={setValue} min={1} max={50} clampOnInput />
          <button type="button" onClick={() => setValue(5)}>
            Reset
          </button>
        </>
      );
    }
    render(<Resettable />);
    const input = screen.getByLabelText("Entries");
    fireEvent.change(input, { target: { value: "99" } });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("At most 50."));
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByRole("status").textContent).toBe("");
  });
});

// #916, #928, #940: a field with a limit says so once it's reached. The
// note is a status in the page from the start, outside the label, so the
// field's name stays its own and the note describes it.
describe("TextField with a limit", () => {
  it("names the field by its label alone, described by its note", () => {
    const { rerender } = render(<TextField label="Name" maxLength={5} value="abc" onChange={() => {}} />);
    const field = screen.getByRole("textbox", { name: "Name" });
    const note = document.getElementById(field.getAttribute("aria-describedby")!)!;
    expect(note.getAttribute("role")).toBe("status");
    expect(note.textContent).toBe("");
    rerender(<TextField label="Name" maxLength={5} value="abcde" onChange={() => {}} />);
    expect(screen.getByRole("textbox", { name: "Name" })).toBe(field);
    expect(note.textContent).toBe("It takes up to 5 characters.");
  });

  it("keeps a description it was given", () => {
    render(<TextField label="Name" maxLength={5} aria-describedby="elsewhere" value="" onChange={() => {}} />);
    expect(screen.getByRole("textbox", { name: "Name" }).getAttribute("aria-describedby")).toMatch(/^elsewhere \S+$/);
  });

  // #1173: a hint that says the limit, read as the field's description
  // rather than as part of its name.
  it("names the field by its label alone, described by its hint too", () => {
    render(<TextField label="Name" maxLength={5} hint="Up to 5 characters." value="" onChange={() => {}} />);
    const field = screen.getByRole("textbox", { name: "Name" });
    const described = field.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent);
    expect(described).toEqual(["Up to 5 characters.", ""]);
  });

  it("is a plain labelled field without one", () => {
    render(<TextField label="Name" value="" onChange={() => {}} />);
    expect(screen.getByRole("textbox", { name: "Name" }).hasAttribute("aria-describedby")).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

// #1144: a hint inside the label was read out as part of what the field is
// called: Connect's Service was named by its service's whole description,
// and Confirmations before down by a paragraph.
describe("A field's hint", () => {
  const hint = "What it's for, in a sentence or two.";
  const noop = () => {};
  it.each([
    ["TextField", "textbox", <TextField key="t" label="Field" hint={hint} value="" onChange={noop} />],
    ["TextArea", "textbox", <TextArea key="a" label="Field" hint={hint} value="" onChange={noop} />],
    [
      "SelectField",
      "combobox",
      <SelectField key="s" label="Field" hint={hint} value="a" onChange={noop}>
        <option value="a">A</option>
      </SelectField>,
    ],
    ["NumberField", "spinbutton", <NumberField key="n" label="Field" hint={hint} value={2} min={1} max={5} onChange={noop} />],
    ["NumberRow", "spinbutton", <NumberRow key="r" label="Field" hint={hint} value={2} min={1} max={5} onChange={noop} />],
  ])("describes a %s and isn't part of its name", (_name, role, field) => {
    render(field);
    const control = screen.getByRole(role, { name: "Field" });
    expect(document.getElementById(control.getAttribute("aria-describedby")!)!.textContent).toBe(hint);
  });

  it("can describe a field it stands apart from", () => {
    render(
      <>
        <TextField label="Field" aria-describedby="shared" value="" onChange={noop} />
        <Hint id="shared">{hint}</Hint>
      </>
    );
    const field = screen.getByRole("textbox", { name: "Field" });
    expect(document.getElementById(field.getAttribute("aria-describedby")!)!.textContent).toBe(hint);
  });
});

// #1313: on a phone the arrows are under the fields, and Tab met them first.
describe("a list's row", () => {
  let turn = () => {};
  const on = (phone: boolean) => {
    const seen = { phone };
    vi.stubGlobal("matchMedia", () => ({
      get matches() {
        return seen.phone;
      },
      addEventListener: (_: string, f: () => void) => (turn = () => ((seen.phone = !seen.phone), f())),
      removeEventListener: () => {},
    }));
  };
  afterEach(() => vi.unstubAllGlobals());
  const stops = (arrows: boolean) => {
    render(
      <ListRow
        move={arrows && <MoveButtons index={1} count={3} label="clock" onMove={() => {}} />}
        first={<input aria-label="Label" />}
        second={<input aria-label="Time zone" />}
        remove={<RemoveButton label="Remove clock" onClick={() => {}} />}
      />
    );
    return order();
  };
  const order = () => [...document.querySelectorAll("input, button")].map((el) => el.getAttribute("aria-label"));

  it("has its parts in the order they're seen, for the Tab key", () => {
    on(false);
    expect(stops(true)).toEqual(["Move clock up", "Move clock down", "Label", "Time zone", "Remove clock"]);
    cleanup();
    on(true);
    expect(stops(true)).toEqual(["Label", "Time zone", "Move clock up", "Move clock down", "Remove clock"]);
    cleanup();
    // With no arrows, what removes it is beside the first field.
    expect(stops(false)).toEqual(["Label", "Remove clock", "Time zone"]);
  });

  it("leaves the keyboard in its field when the phone is turned", () => {
    on(true);
    stops(true);
    const field = screen.getByRole("textbox", { name: "Time zone" });
    field.focus();
    act(() => turn());
    expect(order()[0]).toBe("Move clock up");
    expect(document.activeElement).toBe(field);
  });

  it("leaves it on an arrow, or what removes the entry, drawn again as the phone is turned", () => {
    on(true);
    stops(true);
    for (let turns = 0; turns < 2; turns++) {
      screen.getByRole("button", { name: "Move clock down" }).focus();
      act(() => turn());
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move clock down" }));
    }
    cleanup();
    stops(false);
    screen.getByRole("button", { name: "Remove clock" }).focus();
    act(() => turn());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove clock" }));
    // Not taken back once it has left the row.
    (document.activeElement as HTMLElement).blur();
    act(() => turn());
    expect(document.activeElement).toBe(document.body);
  });
});

// What was pressed goes with its row, or off at an end of the list, and took
// the keyboard's place on the page along (#1233's try-out).
describe("a list from the keyboard", () => {
  function List({ from }: { from: string[] }) {
    const [rows, setRows] = useState(from);
    const move = (a: number, b: number) => setRows((prev) => prev.map((x, i) => (i === a ? prev[b] : i === b ? prev[a] : x)));
    return (
      <>
        {rows.length > 0 && (
          <ListPanel>
            {rows.map((r, i) => (
              <ListRow
                key={r}
                move={rows.length > 1 && <MoveButtons index={i} count={rows.length} label={r} onMove={move} />}
                first={<input aria-label={r} />}
                remove={<RemoveButton label={`Remove ${r}`} onClick={() => setRows((prev) => prev.filter((x) => x !== r))} />}
              />
            ))}
          </ListPanel>
        )}
        <button type="button">Add</button>
      </>
    );
  }
  const at = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;
  const press = async (name: string) => {
    screen.getByRole("button", { name }).focus();
    await userEvent.setup().keyboard("{Enter}");
  };

  it("goes to the next row's Remove, then the one before, then what's after the list", async () => {
    render(<List from={["a", "b", "c"]} />);
    await press("Remove b");
    expect(at()).toBe("Remove c");
    await press("Remove c");
    expect(at()).toBe("Remove a");
    await press("Remove a");
    expect(at()).toBe("Add");
  });

  it("stays with a row that's moved, on the other arrow at an end of the list", async () => {
    render(<List from={["a", "b", "c"]} />);
    await press("Move c up");
    expect(at()).toBe("Move c up");
    await press("Move c up");
    expect(at()).toBe("Move c down");
    await press("Move a down");
    expect(at()).toBe("Move a up");
  });
});
