import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema } from "@/lib/schema";
import { resolveThemePacks } from "@/lib/theme";

// The pasted apps' icons (#685), as the slug each is given: the real one
// decodes its image after mount, which jsdom can't.
vi.mock("@/components/Icon", () => ({
  default: ({ icon }: { icon: string }) => (icon ? <i data-icon={icon} /> : null),
}));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
}));

const { default: SetupWizard } = await import("./SetupWizard");

const settings = configSchema.parse({}).settings;

describe("SetupWizard", () => {
  afterEach(() => vi.unstubAllGlobals());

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
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />);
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

  // #685: pasted apps started with letters for icons, an address that was
  // only an IP was named by it, and a line that wasn't an address went
  // unmentioned.
  it("names pasted apps by their well-known ports, starts them with the set's icons, and says what it skipped", async () => {
    const user = userEvent.setup();
    const posted: Record<string, unknown>[] = [];
    const asked: string[][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith("/api/apps/icons?")) {
          const names = new URLSearchParams(url.split("?")[1]).getAll("name");
          asked.push(names);
          const set: Record<string, string> = { Jellyfin: "jellyfin", Nextcloud: "nextcloud", Plex: "plex" };
          return Response.json({ icons: Object.fromEntries(names.filter((n) => set[n]).map((n) => [n, set[n]])) });
        }
        if (url === "/api/apps" && init?.method === "POST") {
          const app = JSON.parse(String(init.body)) as Record<string, unknown>;
          posted.push(app);
          return Response.json({ id: String(posted.length), ...app });
        }
        return Response.json({});
      })
    );
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />);
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    await user.type(
      screen.getByLabelText(/^Paste your apps' addresses/),
      "http://192.168.1.20:8096\nhttps://nextcloud.home.lan\nplex.local:32400\nnot a url\nhttps://wiki.home.lan"
    );
    const preview = await screen.findByRole("list", { name: "Apps to add" });
    // Each with its icon once the set has answered; Wiki keeps its letter.
    await waitFor(() => expect(preview.querySelectorAll("i").length).toBe(3));
    expect([...preview.querySelectorAll("li")].map((li) => [li.textContent, li.querySelector("i")?.dataset.icon])).toEqual([
      ["Jellyfin", "jellyfin"],
      ["Nextcloud", "nextcloud"],
      ["Plex", "plex"],
      ["Wiki", undefined],
    ]);
    expect(screen.getByText(/^4 apps/)).toBeTruthy();
    expect(screen.getByText("Skipped what isn't a web address: “not a url”.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("Step 3 of 5");
    expect(posted.map(({ name, url, icon }) => ({ name, url, icon }))).toEqual([
      { name: "Jellyfin", url: "http://192.168.1.20:8096", icon: "jellyfin" },
      { name: "Nextcloud", url: "https://nextcloud.home.lan", icon: "nextcloud" },
      { name: "Plex", url: "http://plex.local:32400", icon: "plex" },
      { name: "Wiki", url: "https://wiki.home.lan", icon: undefined },
    ]);
  });

  // #687: finishing went to the admin's Overview, not the dashboard just
  // built. Skipping the whole setup still opens the admin.
  it("finishes on the dashboard, with the note that points to the admin, and skips to the admin", async () => {
    const user = userEvent.setup();
    const saved: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/settings" && init?.method === "PUT") saved.push(JSON.parse(String(init.body)));
        return Response.json({});
      })
    );
    const { unmount } = render(<SetupWizard settings={{ ...settings, setupStep: 4 }} packs={[]} twoFactorEnabled={false} />);
    router.push.mockClear();
    await user.click(screen.getByRole("button", { name: "Skip and finish" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/?setup=done"));
    expect(saved).toContainEqual({ setupComplete: true });
    unmount();

    render(<SetupWizard settings={{ ...settings, setupStep: 1 }} packs={[]} twoFactorEnabled={false} />);
    router.push.mockClear();
    await user.click(screen.getByRole("button", { name: "Skip setup" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/admin"));
  });

  // #686: the theme step showed three colour swatches a theme, so the
  // design and scene that set one apart weren't seen until after setup.
  it("shows each theme's design and scene, and the chosen one as the dashboard will look", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const packs = resolveThemePacks(undefined);
    render(<SetupWizard settings={{ ...settings, setupStep: 4 }} packs={packs} twoFactorEnabled={false} />);
    const radios = screen.getAllByRole("radio");
    expect(radios.length).toBe(packs.length);
    // Each a dark and a light tile, in the theme's own design over its scene.
    for (const r of radios) expect(r.querySelectorAll(".glass-card").length).toBe(2);
    const [, second] = packs;
    await user.click(screen.getByRole("radio", { name: second.name }));
    const preview = screen.getByRole("figure", { name: `${second.name}, dark and light` });
    expect(preview.querySelectorAll("[data-testid=pack-preview]").length).toBe(2);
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
    const { unmount } = render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />);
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

    render(<SetupWizard settings={{ ...settings, setupStep: 2 }} packs={[]} twoFactorEnabled={false} />);
    expect(screen.getByText("Step 3 of 5")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Status and alerts");
  });

  it("stays on the step, with the reason, when the progress can't be saved", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Disk full" }, { status: 500 })));
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />);
    await user.click(screen.getByRole("button", { name: "Skip this step" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Disk full|Couldn't save your progress/);
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
  });

  // #684: picking Chicago left the time zone empty, and the save stored the
  // browser's own.
  it("fills an empty time zone with the picked city's, and saves it", async () => {
    const user = userEvent.setup();
    const saved: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith("https://geocoding-api.open-meteo.com/")) {
          return Response.json({
            results: [{ id: 1, name: "Chicago", admin1: "Illinois", country_code: "US", latitude: 41.85, longitude: -87.65, timezone: "America/Chicago" }],
          });
        }
        if (url === "/api/settings" && init?.method === "PUT") {
          const body = JSON.parse(String(init.body)) as { timezone?: string };
          if ("timezone" in body) saved.push(body.timezone);
        }
        return Response.json({});
      })
    );
    render(<SetupWizard settings={settings} packs={[]} twoFactorEnabled={false} />);
    await user.type(screen.getByRole("combobox", { name: "Where you are" }), "chicago");
    await user.click(await screen.findByRole("option", { name: "Chicago, Illinois, US" }));
    expect((screen.getByLabelText(/^Time zone/) as HTMLInputElement).value).toBe("America/Chicago");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText("Step 2 of 5");
    expect(saved).toEqual(["America/Chicago"]);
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
    render(<SetupWizard settings={resumed} packs={[]} twoFactorEnabled={false} />);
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
    render(<SetupWizard settings={{ ...settings, setupStep: 3 }} packs={[]} twoFactorEnabled={false} />);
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
