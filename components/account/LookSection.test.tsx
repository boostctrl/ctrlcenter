import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PrefsProvider, useLookPrefs, type DefaultTheme } from "@/components/PrefsProvider";
import { ConfirmProvider } from "@/components/admin/Confirm";
import { DENSITY_IDS, DESIGN_IDS, SCENE_IDS, THEME_PACKS, type ThemePack, type VisitorTheming } from "@/lib/theme";
import { FONT_IDS } from "@/lib/fonts";
import { themePaint, type PaintDefaults, type PaintIds } from "@/lib/theme-paint";
import { ACCOUNT_PREF_KEYS } from "@/lib/account-prefs-keys";
import { TEXT_SIZE_KEY } from "@/lib/prefs";
import LookSection from "./LookSection";
import { lookParts } from "./AccountPage";
import { useLookLine } from "./useLookLine";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {} }),
}));

// My account's Text size (#824): the reader's own, as Motion is. It's
// used whatever the theme says, in both modes, is no part of a look, and
// is offered under every policy.
const SITE: DefaultTheme = { mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a5f3fc", accentTo: "#4ade80" };
const SMALL: ThemePack = { ...THEME_PACKS[1], name: "Small print", typography: { textSize: "small" }, typographyLight: { textSize: "small" } };
const IDS: PaintIds = { design: DESIGN_IDS, scene: SCENE_IDS, font: FONT_IDS, density: DENSITY_IDS };

function Probe() {
  const look = useLookPrefs();
  const line = useLookLine([...THEME_PACKS, SMALL]);
  return (
    <>
      <output data-testid="line">{line}</output>
      <output data-testid="type">{JSON.stringify([look.typographyFor("dark"), look.typographyFor("light")])}</output>
      <button onClick={() => look.applyPack(SMALL, "dark")}>wear small</button>
      <button onClick={() => look.saveNamedTheme("Mine")}>save as mine</button>
      <button onClick={() => look.resetTheme()}>reset theme</button>
      <button onClick={() => look.reset()}>reset look</button>
    </>
  );
}
const mount = (policy: VisitorTheming = "all", site: Partial<DefaultTheme> = {}, more: ThemePack[] = []) =>
  render(
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={{ ...SITE, ...site }} visitorTheming={policy} packs={[...THEME_PACKS, SMALL, ...more]}>
      <ConfirmProvider>
        <LookSection packs={[...THEME_PACKS, SMALL, ...more]} policy={policy} />
        <Probe />
      </ConfirmProvider>
    </PrefsProvider>
  );
const stored = () => window.localStorage.getItem(TEXT_SIZE_KEY);
const typography = () => JSON.parse(window.localStorage.getItem("ctrlcenter:typography") ?? "null");
// The row, which is a group named for its setting, as its choices are.
const size = () => screen.getAllByRole("group", { name: "Text size" })[0];
const choose = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(within(size()).getByRole("button", { name }));
const pressed = () => within(size()).getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "true")?.textContent;
const painted = () => document.documentElement.style.getPropertyValue("--text-size");
// What the no-flash script paints from the same storage, on the next load.
const script = (site: Partial<DefaultTheme>, policy: string) =>
  themePaint.computePaint(themePaint.readStored(window.localStorage, { ...SITE, ...site, policy } as PaintDefaults, IDS, true)).vars["--text-size"];

let dark = true;
beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute("style");
  document.documentElement.className = "";
  dark = true;
  window.matchMedia = () => ({ matches: dark, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});

describe("My account's Text size (#824)", () => {
  it("is the reader's own: kept beside Motion, painted, and no part of a look", async () => {
    const user = userEvent.setup();
    mount();
    expect(within(size()).getAllByRole("button").map((b) => b.textContent)).toEqual(["As themed", "Small", "Standard", "Large"]);
    expect(pressed()).toBe("As themed");
    const line = screen.getByTestId("line").textContent;
    await choose(user, "Large");
    expect(stored()).toBe("large");
    expect(painted()).toBe("1.15");
    expect(pressed()).toBe("Large");
    // No type settings chosen, in either mode, and the look named as before.
    expect(typography()).toBeNull();
    expect(screen.getByTestId("type").textContent).toBe("[null,null]");
    expect(screen.getByTestId("line").textContent).toBe(line);
    expect(script({}, "all")).toBe("1.15");
    await choose(user, "As themed");
    expect(stored()).toBeNull();
    expect(painted()).toBe("");
  });

  it("is used in place of the site's, in both modes, its Standard too", async () => {
    const user = userEvent.setup();
    const site = { typography: { textSize: "large" }, typographyLight: { textSize: "small" } } as const;
    mount("all", site);
    expect(pressed()).toBe("As themed");
    expect(painted()).toBe("1.15");
    await choose(user, "Standard");
    expect(stored()).toBe("standard");
    expect(painted()).toBe("");
    expect(script(site, "all")).toBeNull();
    await choose(user, "Small");
    expect(painted()).toBe("0.9");
    // Light mode's, which the site sets small: the reader's Large holds.
    await choose(user, "Large");
    await user.click(within(screen.getAllByRole("group", { name: "Mode" })[0]).getByRole("button", { name: "Light" }));
    expect(painted()).toBe("1.15");
    await choose(user, "As themed");
    expect(painted()).toBe("0.9");
  });

  it("is used in place of a theme's that's put on, and leaves the theme its own", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Large");
    act(() => screen.getByText("wear small").click());
    expect(painted()).toBe("1.15");
    // The theme is worn as it is: its text size is its own, and it's named.
    expect(typography().dark).toEqual({ textSize: "small" });
    expect(screen.getByTestId("line").textContent).toBe("Small print");
    await choose(user, "As themed");
    expect(painted()).toBe("0.9");
    expect(screen.getByTestId("line").textContent).toBe("Small print");
  });

  it("stays through Reset theme, and goes with the whole look's reset", async () => {
    const user = userEvent.setup();
    mount();
    await choose(user, "Small");
    act(() => screen.getByText("reset theme").click());
    expect([stored(), painted()]).toEqual(["small", "0.9"]);
    act(() => screen.getByText("reset look").click());
    expect([stored(), painted(), pressed()]).toEqual([null, "", "As themed"]);
  });

  it("is offered whatever the site lets visitors change, and read by the page's script there", async () => {
    const user = userEvent.setup();
    for (const policy of ["packs", "none"] as const) {
      window.localStorage.clear();
      const { unmount } = mount(policy, { typography: { textSize: "small" } });
      expect(painted()).toBe("0.9");
      await choose(user, "Large");
      expect([stored(), painted()]).toEqual(["large", "1.15"]);
      expect(script({ typography: { textSize: "small" } }, policy)).toBe("1.15");
      unmount();
    }
    // A value this build doesn't know is no choice.
    window.localStorage.setItem(TEXT_SIZE_KEY, "huge");
    mount("none", { typography: { textSize: "small" } });
    expect([pressed(), painted()]).toEqual(["As themed", "0.9"]);
    expect(script({ typography: { textSize: "small" } }, "none")).toBe("0.9");
  });

  it("goes with the account, as Motion does", () => {
    expect(ACCOUNT_PREF_KEYS).toContain(TEXT_SIZE_KEY);
  });
});

// A theme's own density (#1297) was worn with nothing on the page to say
// where it came from (the try-out).
describe("My account's Density beside a theme that sets one (#1297)", () => {
  const row = () => screen.getAllByRole("group", { name: "Density" })[0];
  const theme = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

  it("names the theme it's from, until you choose your own", async () => {
    const user = userEvent.setup();
    mount();
    expect(screen.queryByText(/sets it in/)).toBeNull();
    await user.click(theme("Ledger"));
    expect(screen.getByText(/Ledger sets it in dark mode; choose one here to have your own in both modes/)).toBeTruthy();
    await user.click(within(screen.getByRole("group", { name: /^Theme for/ })).getByRole("button", { name: /light/i }));
    await user.click(theme("Ledger"));
    expect(screen.getByText(/Ledger sets it; choose one here/)).toBeTruthy();
    await user.click(within(row()).getByRole("button", { name: "Spacious" }));
    expect(screen.queryByText(/sets it/)).toBeNull();
    await user.click(theme("Mariana"));
    expect(screen.queryByText(/sets it/)).toBeNull();
  });

  // The review of #1197: Snug was said to set it, with Mariana marked.
  it("isn't said to be from another theme with the same look", async () => {
    const user = userEvent.setup();
    const snug: ThemePack = { ...THEME_PACKS.find((p) => p.name === "Mariana")!, key: "custom-snug", name: "Snug", density: "comfortable" };
    mount("all", {}, [snug]);
    await user.click(theme("Mariana"));
    expect(screen.queryByText(/sets it/)).toBeNull();
    await user.click(theme("Snug"));
    expect(screen.getByText(/Snug sets it/)).toBeTruthy();
  });

  // Saved at another density, both had the check and the line named Ledger.
  it("names a theme of your own, and leaves the one it was made from unchecked", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(theme("Ledger"));
    await user.click(within(row()).getByRole("button", { name: "Spacious" }));
    expect(theme("Ledger").getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "save as mine" }));
    expect(theme("Ledger").getAttribute("aria-pressed")).toBe("false");
    expect(theme("Mine").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/Mine sets it/)).toBeTruthy();
  });
});

// #1390: a theme started from nothing, where the reader may change it all.
describe("My account's New theme (#1390)", () => {
  it("is offered where the reader may change everything, and has no density of its own", async () => {
    const user = userEvent.setup();
    for (const policy of ["packs", "none"] as const) {
      const { unmount } = mount(policy);
      expect(screen.queryByRole("button", { name: "New theme" })).toBeNull();
      unmount();
    }
    mount();
    // Ledger has one; the blank theme goes on with the site's.
    await user.click(screen.getByRole("button", { name: /^Ledger/ }));
    screen.getByText(/Ledger sets it in dark mode/);
    await user.click(screen.getByRole("button", { name: "New theme" }));
    screen.getByRole("region", { name: "Editing My theme" });
    expect(screen.queryByText(/sets it/)).toBeNull();
    const density = screen.getAllByRole("group", { name: "Density" })[0];
    expect(within(density).getByRole("button", { name: "Comfortable" }).getAttribute("aria-pressed")).toBe("true");
  });
});

// The page's opening line (the try-out): it named the density under
// policies that take it away, and not the text size.
describe("the Look page's opening line", () => {
  it("names what the site lets this reader set", () => {
    expect(lookParts("all")).toBe("Mode, theme, motion, text size and density");
    expect(lookParts("packs")).toBe("Mode, theme, motion and text size");
    expect(lookParts("none")).toBe("Motion and text size");
  });
});
