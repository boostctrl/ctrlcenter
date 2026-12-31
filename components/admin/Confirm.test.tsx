import { describe, it, expect } from "vitest";
import { render, screen, act, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmProvider, useConfirm } from "./Confirm";

// Renders a button that opens the dialog and records how it settled.
function Harness({ danger, onResult }: { danger: boolean; onResult: (ok: boolean) => void }) {
  const confirm = useConfirm();
  return (
    <button
      type="button"
      onClick={async () =>
        onResult(
          await confirm({
            title: "Delete “Plex”?",
            message: "It's removed everywhere.",
            confirmLabel: "Delete",
            danger,
          })
        )
      }
    >
      open
    </button>
  );
}

async function open(danger: boolean) {
  const results: boolean[] = [];
  const user = userEvent.setup();
  render(
    <ConfirmProvider>
      <Harness danger={danger} onResult={(ok) => results.push(ok)} />
    </ConfirmProvider>
  );
  await user.click(screen.getByRole("button", { name: "open" }));
  const dialog = await screen.findByRole("alertdialog");
  // Focus is seeded a task after opening (#146); let it land.
  await act(() => new Promise((r) => setTimeout(r, 10)));
  return { user, dialog, results };
}

describe("Confirm dialog (#269)", () => {
  it("is labelled and described by its title and message", async () => {
    const { dialog } = await open(true);
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const label = document.getElementById(dialog.getAttribute("aria-labelledby")!);
    const desc = document.getElementById(dialog.getAttribute("aria-describedby")!);
    expect(label?.textContent).toBe("Delete “Plex”?");
    expect(desc?.textContent).toBe("It's removed everywhere.");
  });

  it("starts a destructive dialog on Cancel, so Enter backs out", async () => {
    const { user, results } = await open(true);
    expect(document.activeElement?.textContent).toBe("Cancel");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(results).toEqual([false]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("starts a non-destructive dialog on its action, and Enter accepts", async () => {
    const { user, results } = await open(false);
    expect(document.activeElement?.textContent).toBe("Delete");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(results).toEqual([true]));
  });

  // #1021: Enter on Cancel confirmed, the whole document's Enter accepting.
  it("cancels on Enter when Cancel has focus, in a non-destructive dialog too", async () => {
    const { user, results } = await open(false);
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(document.activeElement?.textContent).toBe("Cancel");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(results).toEqual([false]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("Escape cancels", async () => {
    const { user, results } = await open(true);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(results).toEqual([false]));
  });

  // #1480: a link's question had "Apply and save" ready for any Enter.
  it("starts one nobody asked for on Cancel, with its picture out of what's read out", async () => {
    const results: boolean[] = [];
    const Link = () => {
      const confirm = useConfirm();
      return <button onClick={async () => results.push(await confirm({ title: "Apply it?", message: "It replaces yours.", unasked: true, picture: <p>Aa</p> }))}>open</button>;
    };
    const user = userEvent.setup();
    render(
      <ConfirmProvider>
        <Link />
      </ConfirmProvider>
    );
    await user.click(screen.getByRole("button", { name: "open" }));
    const dialog = await screen.findByRole("alertdialog");
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Cancel"));
    expect(within(dialog).getByText("Aa").closest("[aria-hidden]")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Confirm" }).className).not.toMatch(/danger/);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(results).toEqual([false]));
  });

  // The review of #1094: whoever asked the first one waited for good.
  it("takes a question asked over another as a no to the first", async () => {
    const answers: string[] = [];
    const Asker = () => {
      const confirm = useConfirm();
      return ["Delete it?", "Add it?"].map((title) => (
        <button key={title} type="button" onClick={async () => answers.push(`${title} ${await confirm({ title })}`)}>
          {title}
        </button>
      ));
    };
    render(
      <ConfirmProvider>
        <Asker />
      </ConfirmProvider>
    );
    const [first, second] = screen.getAllByRole("button");
    act(() => first.click());
    act(() => second.click());
    await waitFor(() => expect(answers).toEqual(["Delete it? false"]));
    await userEvent.setup().click(within(screen.getByRole("alertdialog", { name: "Add it?" })).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(answers).toEqual(["Delete it? false", "Add it? true"]));
  });
});
