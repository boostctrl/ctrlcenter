import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NumberField, TextField } from "./ui";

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
    const { container } = render(<TextField label="Name" value="" onChange={() => {}} />);
    expect(container.firstElementChild!.tagName).toBe("LABEL");
    expect(screen.getByRole("textbox", { name: "Name" }).hasAttribute("aria-describedby")).toBe(false);
  });
});
