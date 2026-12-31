import type { ReactNode } from "react";
import { PrefsProvider } from "@/components/PrefsProvider";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema } from "@/lib/schema";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

const { default: SetupWizard } = await import("./SetupWizard");
const { default: SetupSkipped } = await import("./SetupSkipped");

const settings = configSchema.parse({}).settings;

// The page's own: a preview asks it for the site's fonts.
const Page = ({ children }: { children: ReactNode }) => (
  <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={{ mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a78bfa", accentTo: "#22d3ee" }}>
    {children}
  </PrefsProvider>
);

describe("SetupWizard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  // #464: a retry after one add failed added the earlier apps again.
  it("retries the Apps step without adding the earlier apps twice", async () => {
    const user = userEvent.setup();
    const posted: string[] = [];
    let failThird = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/apps" && init?.method === "POST") {
          const app = JSON.parse(String(init.body)) as { url: string };
          posted.push(app.url);
          if (app.url === "https://c.example.com" && failThird) {
            failThird = false;
            return new Response("{}", { status: 500 });
          }
          return Response.json({ id: String(posted.length), ...app });
        }
        return Response.json({});
      })
    );
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    await user.type(
      screen.getByLabelText(/^Paste your apps' addresses/),
      "https://a.example.com\nhttps://b.example.com\nhttps://c.example.com"
    );
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't add/);
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("Step 3 of 5");
    expect(posted).toEqual([
      "https://a.example.com",
      "https://b.example.com",
      "https://c.example.com",
      "https://c.example.com",
    ]);
  });

  // #685: pasted apps are named by a well-known port, get their icons, and
  // the lines that aren't addresses are named.
  it("names pasted apps by port, gives them icons, and says what it skipped", async () => {
    const user = userEvent.setup();
    const posted: { name: string; url: string; icon?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/setup/icons") {
          const { names } = JSON.parse(String(init?.body)) as { names: string[] };
          return Response.json({ icons: names.map((n) => (n === "Jellyfin" ? "jellyfin" : n === "Nextcloud" ? "nextcloud" : "")) });
        }
        if (url === "/api/apps" && init?.method === "POST") {
          const app = JSON.parse(String(init.body)) as { name: string; url: string; icon?: string };
          posted.push({ name: app.name, url: app.url, ...(app.icon ? { icon: app.icon } : {}) });
          return Response.json({ id: String(posted.length), ...app });
        }
        return Response.json({});
      })
    );
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    await user.type(screen.getByLabelText(/^Paste your apps' addresses/), "http://192.168.1.20:8096\nhttps://nextcloud.home.lan\nnot a url\n10.0.0.9:8080");
    expect(screen.getByText(/^3 apps:/).textContent).toBe("3 apps: Jellyfin, Nextcloud, 10.0.0.9");
    expect(screen.getByText(/Skipped, not an address/).textContent).toBe("Skipped, not an address: not a url");
    expect(screen.queryByText(/listed more than once/i)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("Step 3 of 5");
    expect(posted).toEqual([
      { name: "Jellyfin", url: "http://192.168.1.20:8096", icon: "jellyfin" },
      { name: "Nextcloud", url: "https://nextcloud.home.lan", icon: "nextcloud" },
      { name: "10.0.0.9", url: "http://10.0.0.9:8080" },
    ]);
  });

  // #871: a name after the address, and a line given twice, are read and said.
  it("names an app from after its address, and says what was listed twice", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(<SetupWizard settings={{ ...settings, setupStep: 1 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.type(screen.getByLabelText(/^Paste your apps' addresses/), "http://10.0.0.7 NAS\nhttp://10.0.0.9\nhttp://10.0.0.9");
    expect(screen.getByText(/^2 apps:/).textContent).toBe("2 apps: NAS, 10.0.0.9");
    expect(screen.queryByText(/Skipped/)).toBeNull();
    expect(screen.getByText(/more than once/).textContent).toBe("Listed more than once, added once: http://10.0.0.9");
  });

  // #686: a theme is chosen on what it looks like, not its colours alone.
  it("previews the chosen theme, dark and light", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const { resolveThemeGallery } = await import("@/lib/theme");
    const packs = resolveThemeGallery([]).map((r) => r.pack);
    render(<SetupWizard settings={{ ...settings, setupStep: 4, theme: { ...settings.theme, preset: "Gone" } }} packs={packs} twoFactorEnabled={false} />, { wrapper: Page });
    expect(screen.queryAllByTestId("pack-preview")).toHaveLength(0);
    expect(screen.getByText(/Pick one to see it/)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: packs[1].name }));
    expect(screen.getAllByTestId("pack-preview")).toHaveLength(2);
    expect(screen.getByLabelText("Preview of the dark theme")).toBeTruthy();
    expect(screen.getByLabelText("Preview of the light theme")).toBeTruthy();
  });

  // #792: on a phone the preview was two screens above a tile near the end.
  it("places the preview after the picked tile's row, and holds the tile still", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const { resolveThemeGallery } = await import("@/lib/theme");
    const packs = resolveThemeGallery([]).map((r) => r.pack);
    render(<SetupWizard settings={{ ...settings, setupStep: 4 }} packs={packs} twoFactorEnabled={false} />, { wrapper: Page });
    const preview = () => document.querySelector("[data-setup-preview]")!;
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const tiles = screen.getAllByRole("radio");
    // Default, first: after the first row of two.
    expect(before(tiles[1], preview())).toBe(true);
    expect(before(preview(), tiles[2])).toBe(true);
    // First on a wider screen, by its order alone.
    expect(preview().className).toContain("sm:order-first");
    expect(tiles.every((t) => !/(^|\s)(sm:)?order-/.test(t.className))).toBe(true);
    // The tile pressed was 600px down; with the preview gone from above it,
    // it would be 80px down: the page follows it back.
    const tile = tiles[5];
    // Read once as it's pressed, then where the new layout puts it.
    const tops = [600];
    vi.spyOn(tile, "getBoundingClientRect").mockImplementation(() => {
      const top = tops.shift() ?? 80;
      return { top, bottom: top + 100 } as DOMRect;
    });
    const scrolled: unknown[] = [];
    vi.spyOn(window, "scrollBy").mockImplementation(((x: unknown, y?: number) => {
      scrolled.push(y ?? x);
    }) as typeof window.scrollBy);
    await user.click(tile);
    expect(before(tiles[4], preview())).toBe(true);
    expect(before(tiles[5], preview())).toBe(true);
    expect(before(preview(), tiles[6])).toBe(true);
    // The same tiles, not drawn again.
    expect(screen.getAllByRole("radio")).toEqual(tiles);
    expect(scrolled[0]).toBe(-520);
  });

  // #1371: each was as the page had loaded, and the addresses were gone.
  it("keeps what was saved in a step for Back, and adds no app twice", async () => {
    const user = userEvent.setup();
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method) calls.push({ url, body: JSON.parse(String(init.body)) });
        return Response.json(url === "/api/setup/icons" ? { icons: [] } : {});
      })
    );
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    const save = async (next: string) => {
      await user.click(screen.getByRole("button", { name: "Save and continue" }));
      await screen.findByText(next);
    };
    const back = () => user.click(screen.getByRole("button", { name: "Back" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Units" }), "imperial");
    await save("Step 2 of 5");
    await user.type(screen.getByRole("textbox", { name: /^Paste your apps' addresses/ }), "http://10.0.0.7 NAS");
    await save("Step 3 of 5");
    await user.click(screen.getByRole("switch", { name: /^Status checks/ }));
    await user.type(screen.getByRole("textbox", { name: /^Webhook URL/ }), "https://hook.example/a");
    await save("Step 4 of 5");
    await back();
    const hook = screen.getByRole<HTMLInputElement>("textbox", { name: /^Webhook URL/ });
    expect(hook.value).toBe("https://hook.example/a");
    await back();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Paste your apps' addresses/ }).value).toBe("http://10.0.0.7 NAS");
    screen.getByText("1 app is added already. Saving again adds only what's new.");
    await back();
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Units" }).value).toBe("imperial");
    // The one form shown is the one the button saves.
    expect(document.querySelectorAll("#setup-step")).toHaveLength(1);
    await save("Step 2 of 5");
    await save("Step 3 of 5");
    expect(calls.filter((c) => c.url === "/api/apps")).toHaveLength(1);
    // Emptied, the webhook saved before goes.
    await user.clear(hook);
    await save("Step 4 of 5");
    const alerts = calls.map((c) => c.body.alerts as { channels: unknown[] } | undefined).filter((a) => a !== undefined);
    expect(alerts.map((a) => a.channels.length)).toEqual([1, 0]);
  });

  // #1308: Back, and on again, put Default there in its place.
  it("keeps the theme picked while another step is looked at", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const { resolveThemeGallery } = await import("@/lib/theme");
    const packs = resolveThemeGallery([]).map((r) => r.pack);
    render(<SetupWizard settings={{ ...settings, setupStep: 4 }} packs={packs} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("radio", { name: "Outrun" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    await screen.findByText("Step 5 of 5");
    expect(screen.getByRole("radio", { name: "Outrun" }).getAttribute("aria-checked")).toBe("true");
  });

  // #1371: picking a theme keeps the site's own heading font and type
  // settings, as from a config.yaml, and the preview left them out.
  it("previews a theme in the site's own heading font and type settings where it has none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const { resolveThemeGallery } = await import("@/lib/theme");
    const packs = resolveThemeGallery([]).map((r) => r.pack);
    render(
      <PrefsProvider
        defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }}
        weatherEnabled={false}
        defaultTheme={{ mode: "dark", design: "glass", scene: "aurora", font: "jakarta", headingFont: "lora", typography: { textSize: "large" }, accentFrom: "#a78bfa", accentTo: "#22d3ee" }}
      >
        <SetupWizard settings={{ ...settings, setupStep: 4 }} packs={packs} twoFactorEnabled={false} />
      </PrefsProvider>
    );
    const { style } = screen.getAllByTestId("pack-preview")[0];
    expect(style.getPropertyValue("--font-heading")).toBe("var(--font-lora)");
    expect(style.getPropertyValue("--text-size")).toBe("1.15");
    // For the eye alone: its sample words came in the middle of the themes.
    expect(document.querySelector("[data-setup-preview]")?.getAttribute("aria-hidden")).toBe("true");
  });

  // A last tile alone in its row has the preview after it.
  it("places the preview after a last tile alone in its row", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const { resolveThemeGallery } = await import("@/lib/theme");
    const packs = resolveThemeGallery([]).map((r) => r.pack).slice(0, 5);
    render(<SetupWizard settings={{ ...settings, setupStep: 4 }} packs={packs} twoFactorEnabled={false} />, { wrapper: Page });
    const radios = screen.getAllByRole("radio");
    await user.click(radios[4]);
    const group = screen.getByRole("radiogroup", { name: "Theme" });
    expect(group.lastElementChild?.hasAttribute("data-setup-preview")).toBe(true);
    expect(group.lastElementChild?.previousElementSibling).toBe(radios[4]);
  });

  // #964: a fresh install names no theme, though it wears Default; finishing
  // without a change still changes nothing.
  it("starts with Default chosen on a fresh install, and saves no theme unchanged", async () => {
    const user = userEvent.setup();
    const saved: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/settings" && init?.method === "PUT") saved.push(JSON.parse(String(init.body)));
        return Response.json({});
      })
    );
    const { resolveThemeGallery } = await import("@/lib/theme");
    const packs = resolveThemeGallery([]).map((r) => r.pack);
    expect(settings.theme.preset).toBeUndefined();
    render(<SetupWizard settings={{ ...settings, setupStep: 4 }} packs={packs} twoFactorEnabled={false} />, { wrapper: Page });
    expect(screen.getByRole("radio", { name: "Default" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByTestId("pack-preview")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Save and finish" }));
    await vi.waitFor(() => expect(saved.some((b) => b.setupComplete === true)).toBe(true));
    expect(saved.some((b) => "theme" in b)).toBe(false);
  });

  // #795: the theme grid is a radio group, which promises the arrow keys,
  // but had none: each theme was a Tab stop and the arrows did nothing.
  it("chooses a theme with the arrow keys, from one Tab stop", async () => {
    const user = userEvent.setup();
    const { resolveThemeGallery } = await import("@/lib/theme");
    const packs = resolveThemeGallery([]).map((r) => r.pack);
    render(<SetupWizard settings={{ ...settings, setupStep: 4 }} packs={packs} twoFactorEnabled={false} />, { wrapper: Page });
    const radios = screen.getAllByRole("radio");
    const at = radios.findIndex((r) => r.getAttribute("aria-checked") === "true");
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([radios[at]]);
    radios[at].focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(radios[at + 1]);
    expect(radios[at + 1].getAttribute("aria-checked")).toBe("true");
    expect(radios[at].getAttribute("aria-checked")).toBe("false");
    await user.keyboard("{ArrowLeft}");
    expect(radios[at].getAttribute("aria-checked")).toBe("true");
    // Round from the first to the last.
    await user.keyboard("{Home}{ArrowUp}");
    expect(document.activeElement).toBe(radios[radios.length - 1]);
    expect(radios[radios.length - 1].getAttribute("aria-checked")).toBe("true");
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([radios[radios.length - 1]]);
  });

  // #725: what's previewed is what's stored, the light accent too.
  it("stores the picked theme's light accent", async () => {
    const user = userEvent.setup();
    const saved: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/settings" && init?.method === "PUT") saved.push(JSON.parse(String(init.body)));
        return Response.json({});
      })
    );
    const { resolveThemeGallery } = await import("@/lib/theme");
    const packs = resolveThemeGallery([]).map((r) => r.pack);
    const observatory = packs.find((p) => p.name === "Observatory")!;
    render(<SetupWizard settings={{ ...settings, setupStep: 4 }} packs={packs} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("radio", { name: "Observatory" }));
    await user.click(screen.getByRole("button", { name: "Save and finish" }));
    const theme = saved.find((b) => b.theme)?.theme as Record<string, unknown>;
    expect(theme).toMatchObject({ accentFrom: observatory.dark.accentFrom, accentFromLight: observatory.light.accentFrom, accentToLight: observatory.light.accentTo });
  });

  // #1289: a first run can come after a config.yaml with fonts of its own.
  // A picked theme's go over them, and they're kept for when it's changed.
  it("wears the picked theme's fonts over the site's own, and keeps those beside them", async () => {
    const user = userEvent.setup();
    const saved: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/settings" && init?.method === "PUT") saved.push(JSON.parse(String(init.body)));
        return Response.json({});
      })
    );
    const { resolveThemeGallery } = await import("@/lib/theme");
    const packs = resolveThemeGallery([]).map((r) => r.pack);
    const [plain, typed] = [
      { ...packs[1], name: "Plain", key: "t-plain", font: undefined, headingFont: undefined, typography: undefined },
      { ...packs[2], name: "Typed", key: "t-typed", font: "lora" as const, typography: { textSize: "large" as const } },
    ];
    const own = { ...settings, setupStep: 4, theme: { ...settings.theme, font: "inter" as const, headingFont: "oswald" as const } };
    const { unmount } = render(<SetupWizard settings={own} packs={[...packs, plain, typed]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("radio", { name: "Typed" }));
    await user.click(screen.getByRole("button", { name: "Save and finish" }));
    expect(saved.find((b) => b.theme)?.theme).toMatchObject({ font: "lora", headingFont: "oswald", typography: { textSize: "large" }, ownType: { font: "inter", headingFont: "oswald" } });
    // One without fonts is worn in the site's own, with nothing to keep.
    unmount();
    saved.length = 0;
    render(<SetupWizard settings={own} packs={[...packs, plain, typed]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("radio", { name: "Plain" }));
    await user.click(screen.getByRole("button", { name: "Save and finish" }));
    const theme = saved.find((b) => b.theme)?.theme as Record<string, unknown>;
    expect(theme).toMatchObject({ font: "inter", headingFont: "oswald" });
    expect("ownType" in theme).toBe(false);
  });

  // #681: leaving partway lost the steps after the apps.
  it("records each step it moves on to, and resumes at the furthest", async () => {
    const user = userEvent.setup();
    const progress: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/settings" && init?.method === "PUT") {
          const body = JSON.parse(String(init.body)) as { setupStep?: number };
          if ("setupStep" in body) progress.push(body.setupStep);
        }
        return Response.json({});
      })
    );
    const { unmount } = render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    await screen.findByText("Step 2 of 5");
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    await screen.findByText("Step 3 of 5");
    // Back and on again records nothing new.
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    await screen.findByText("Step 3 of 5");
    expect(progress).toEqual([1, 2]);
    unmount();

    render(<SetupWizard settings={{ ...settings, setupStep: 2 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    expect(screen.getByText("Step 3 of 5")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Status and alerts");
  });

  // Left after its apps step and opened again, the setup said nothing of the
  // apps it had added, and added each a second time.
  it("says which apps an earlier visit added, and adds none of them again", async () => {
    const user = userEvent.setup();
    const posted: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/apps" && init?.method === "POST") posted.push((JSON.parse(String(init.body)) as { url: string }).url);
        return Response.json(url === "/api/setup/icons" ? { icons: [] } : {});
      })
    );
    const apps = [
      { name: "Jellyfin", address: "jellyfin.lan:8096" },
      { name: "File Storage", address: "files.example.com:443" },
    ];
    render(<SetupWizard settings={{ ...settings, setupStep: 1 }} packs={[]} twoFactorEnabled={false} apps={apps} />, { wrapper: Page });
    screen.getByText("2 apps are added already. Saving again adds only what's new.");
    await user.type(screen.getByRole("textbox", { name: /^Paste your apps' addresses/ }), "Films http://JELLYFIN.lan:8096/\nhttp://10.0.0.7 NAS");
    expect(screen.getByText(/^1 app:/).textContent).toBe("1 app: NAS");
    screen.getByText("Here already, so not added again: Jellyfin. Change a name later, under Apps.");
    await user.click(screen.getByRole("switch", { name: /^Also add a few examples/ }));
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("Step 3 of 5");
    expect(posted[0]).toBe("http://10.0.0.7");
    expect(posted).toHaveLength(6);
    expect(posted).not.toContain("https://files.example.com");
  });

  // Two-factor on from an earlier visit, its codes may have gone unsaved.
  it("says how to get recovery codes again when two-factor was on already", () => {
    render(<SetupWizard settings={{ ...settings, setupStep: 3 }} packs={[]} twoFactorEnabled />, { wrapper: Page });
    screen.getByText(/didn't save its recovery codes, disable it and enable it again/);
  });

  it("offers Discord, Slack and ntfy before a plain webhook", async () => {
    render(<SetupWizard settings={{ ...settings, setupStep: 2, statusChecks: true }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    const to = screen.getByRole<HTMLSelectElement>("combobox", { name: "Send alerts to" });
    expect([...to.options].map((o) => o.text)).toEqual(["Discord", "Slack", "ntfy", "A JSON webhook"]);
    expect(to.value).toBe("discord");
  });

  // #963: the step is "Status and alerts", but its one switch said nothing
  // of the alert fields it shows once on.
  it("says turning checks on offers where alerts go", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(<SetupWizard settings={{ ...settings, setupStep: 2, statusChecks: false }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    const toggle = screen.getByRole("switch", { name: "Status checks" });
    expect(screen.getByText(/choose where alerts go/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Webhook URL/)).toBeNull();
    await user.click(toggle);
    expect(screen.getByLabelText(/^Webhook URL/)).toBeTruthy();
  });

  // #871, #910: a skipped step was listed as "(done)".
  it("lists a skipped step as skipped, and a saved one as done", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    await screen.findByText("Step 2 of 5");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("Step 3 of 5");
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Location and time (skipped)", "Your first apps (done)", "Status and alerts", "Protect the portal", "A theme"]);
    // Saved once, it stays saved, though skipped after Back.
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    await screen.findByText("Step 3 of 5");
    expect(screen.getAllByRole("listitem")[1].textContent).toBe("Your first apps (done)");
  });

  // #1400: after a reload, a finished step no longer read "(done)".
  it("still says how each step was left after a reload, and forgets once setup is over", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const first = render(<SetupWizard settings={{ ...settings, setupStep: 1 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("Step 3 of 5");
    first.unmount();
    render(<SetupWizard settings={{ ...settings, setupStep: 2 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    expect(screen.getAllByRole("listitem")[1].textContent).toBe("Your first apps (done)");
    await user.click(screen.getByRole("button", { name: "Skip setup" }));
    expect(window.sessionStorage.length).toBe(0);
  });

  // A step passed on an earlier visit isn't known to be either.
  it("says neither of a step passed before the setup was resumed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(<SetupWizard settings={{ ...settings, setupStep: 2 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Location and time",
      "Your first apps",
      "Status and alerts",
      "Protect the portal",
      "A theme",
    ]);
  });

  // #910: arriving by Continue setup, focus was on nothing in particular.
  it("puts focus on the step's heading when it opens", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(<SetupWizard settings={{ ...settings, setupStep: 2 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Status and alerts" }));
  });

  // #687: the end of setup is the dashboard it made; skipping it all is the
  // Overview.
  it("ends on the dashboard, and Skip setup on the Overview", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const { unmount } = render(<SetupWizard settings={{ ...settings, setupStep: 4 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    push.mockClear();
    await user.click(screen.getByRole("button", { name: "Skip and finish" }));
    expect(push).toHaveBeenLastCalledWith("/?setup=done");
    unmount();
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("button", { name: "Skip setup" }));
    expect(push).toHaveBeenLastCalledWith("/admin");
  });

  // #1400: skipped by mistake, only config.yaml brought it back.
  it("offers the way back from the Overview, at the step it was left", async () => {
    const user = userEvent.setup();
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.body) sent.push(JSON.parse(String(init.body)));
        return Response.json({});
      })
    );
    const none = render(<SetupSkipped />, { wrapper: Page });
    expect(screen.queryByRole("region", { name: "Setup skipped" })).toBeNull();
    none.unmount();
    const setup = render(<SetupWizard settings={{ ...settings, setupStep: 3 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("button", { name: "Skip setup" }));
    setup.unmount();
    const note = render(<SetupSkipped />, { wrapper: Page });
    await user.click(screen.getByRole("button", { name: "Go back to setup" }));
    expect(sent.at(-1)).toEqual({ setupComplete: false, setupStep: 3 });
    expect(push).toHaveBeenLastCalledWith("/admin/setup");
    note.unmount();
    render(<SetupSkipped />, { wrapper: Page });
    expect(screen.queryByRole("region", { name: "Setup skipped" })).toBeNull();
  });

  // #740: someone moving from another dashboard finds the importer from the
  // apps step; the admin's pages would send an unfinished setup back here.
  it("finishes setup and opens the importer from the apps step", async () => {
    const user = userEvent.setup();
    const sent: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
        return Response.json({});
      })
    );
    render(<SetupWizard settings={{ ...settings, setupStep: 1 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    push.mockClear();
    await user.click(screen.getByRole("button", { name: "Finish setup and open the importer" }));
    expect(sent.some((r) => (r.body as { setupComplete?: boolean } | null)?.setupComplete === true)).toBe(true);
    expect(push).toHaveBeenLastCalledWith("/admin/backup#settings-card-bring-in-from-another-dashboard");
  });

  it("stays on the step, with the reason, when the progress can't be saved", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Disk full" }, { status: 500 })));
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Disk full|Couldn't save your progress/);
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
  });

  // #684: picking Chicago left the time zone empty, and the save stored the
  // browser's own.
  it("fills an empty time zone with the picked city's, and saves it", async () => {
    const user = userEvent.setup();
    const saved: unknown[] = [];
    const places: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith("https://geocoding-api.open-meteo.com/")) {
          return Response.json({
            results: [{ id: 1, name: "Chicago", admin1: "Illinois", country_code: "US", latitude: 41.85, longitude: -87.65, timezone: "America/Chicago" }],
          });
        }
        if (url === "/api/settings" && init?.method === "PUT") {
          const body = JSON.parse(String(init.body)) as { timezone?: string; weather?: { place?: string } };
          if ("timezone" in body) saved.push(body.timezone);
          if (body.weather) places.push(body.weather.place);
        }
        return Response.json({});
      })
    );
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await user.type(screen.getByRole("combobox", { name: "Where you are" }), "chicago");
    await user.click(await screen.findByRole("option", { name: "Chicago, Illinois, US" }));
    expect((screen.getByLabelText(/^Time zone/) as HTMLInputElement).value).toBe("America/Chicago");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("Step 2 of 5");
    expect(saved).toEqual(["America/Chicago"]);
    // The city's name goes with its coordinates (#741).
    expect(places).toEqual(["Chicago, Illinois, US"]);
  });

  // #713: a setup resumed after its alerts step (#681), and that step saved
  // again, kept the webhook it added before beside the new one, both with
  // its id.
  it("replaces the webhook its alerts step added before, keeping the other channels", async () => {
    const user = userEvent.setup();
    const { alertChannelSchema, SECRET_PLACEHOLDER } = await import("@/lib/schema");
    const saved: { id: string; url: string }[][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/settings" && init?.method === "PUT") {
          const body = JSON.parse(String(init.body)) as { alerts?: { channels: { id: string; url: string }[] } };
          if (body.alerts) saved.push(body.alerts.channels.map(({ id, url }) => ({ id, url })));
        }
        return Response.json({});
      })
    );
    const resumed = {
      ...settings,
      setupStep: 2,
      statusChecks: true,
      alerts: {
        ...settings.alerts,
        channels: [
          alertChannelSchema.parse({ id: "phone", type: "gotify", url: SECRET_PLACEHOLDER, token: SECRET_PLACEHOLDER }),
          alertChannelSchema.parse({ id: "setup-webhook", type: "webhook", url: SECRET_PLACEHOLDER }),
        ],
      },
    };
    render(<SetupWizard settings={resumed} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await screen.findByText("Step 3 of 5");
    await user.type(screen.getByLabelText(/^Webhook URL/), "https://hooks.example/new");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("Step 4 of 5");
    expect(saved).toEqual([
      [
        { id: "phone", url: SECRET_PLACEHOLDER },
        { id: "setup-webhook", url: "https://hooks.example/new" },
      ],
    ]);
  });

  // #699: the two-factor dialog is portaled, but React passed its submit up
  // to the step's own form, which moved on and unmounted the dialog before
  // the recovery codes showed.
  it("shows the recovery codes after Activate, and stays on the step until they're saved", async () => {
    const user = userEvent.setup();
    const progress: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/2fa/setup") return Response.json({ secret: "JBSWY3DPEHPK3PXP", qr: "data:image/png;base64,AA==" });
        if (url === "/api/2fa/activate") return Response.json({ recoveryCodes: ["aaaa-bbbb", "cccc-dddd"] });
        if (url === "/api/settings" && init?.method === "PUT") {
          const body = JSON.parse(String(init.body)) as { setupStep?: number };
          if ("setupStep" in body) progress.push(body.setupStep);
        }
        return Response.json({});
      })
    );
    render(<SetupWizard settings={{ ...settings, setupStep: 3 }} packs={[]} twoFactorEnabled={false} />, { wrapper: Page });
    await screen.findByText("Step 4 of 5");
    await user.click(screen.getByRole("button", { name: "Enable" }));
    await user.type(await screen.findByLabelText(/6-digit code/), "123456");
    await user.click(screen.getByRole("button", { name: "Activate" }));
    expect(await screen.findByText("Save your recovery codes")).toBeTruthy();
    expect(screen.getByText("aaaa-bbbb")).toBeTruthy();
    expect(screen.getByText("Step 4 of 5")).toBeTruthy();
    expect(progress).toEqual([]);
    await user.click(screen.getByRole("button", { name: "I've saved my recovery codes" }));
    expect(screen.queryByText("Save your recovery codes")).toBeNull();
    expect(screen.getByText("Step 4 of 5")).toBeTruthy();
  });
});
