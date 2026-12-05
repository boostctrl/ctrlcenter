import { describe, it, expect, beforeAll, vi } from "vitest";
import type { ReactElement } from "react";
import { adminSession, useScratchConfig } from "@/lib/testing/routes";

// The setup's page (#304) hands the settings to the wizard in the browser.
// Since #681 a setup that was started stays until it's finished, across
// reloads and sign-ins, and its alerts step stores a webhook's address,
// which holds the receiver's secret. The page gets the placeholders every
// other admin page gets (#382), never the stored credentials (#712).
const jar = { session: "" };
vi.mock("next/headers", () => ({
  cookies: async () => {
    const { SESSION_COOKIE_NAME } = await import("@/lib/auth");
    return { get: (name: string) => (name === SESSION_COOKIE_NAME && jar.session ? { value: jar.session } : undefined) };
  },
  headers: async () => new Headers(),
}));

beforeAll(async () => {
  await useScratchConfig();
  jar.session = await adminSession();
});

// The props of the first element down the tree that has `prop`.
function propsWith(node: ReactElement, prop: string): Record<string, unknown> {
  const props = node.props as Record<string, unknown>;
  if (prop in props) return props;
  return propsWith(props.children as ReactElement, prop);
}

describe("the setup page (#712)", () => {
  it("gives the wizard placeholders for the credentials an unfinished setup has stored", async () => {
    const { updateSettings } = await import("@/lib/config");
    const { alertChannelSchema, SECRET_PLACEHOLDER } = await import("@/lib/schema");
    const hook = "https://discord.com/api/webhooks/123/secret-token";
    await updateSettings({
      setupStep: 3,
      statusChecks: true,
      alerts: { enabled: true, channels: [alertChannelSchema.parse({ id: "setup-webhook", type: "webhook", format: "discord", url: hook })] },
    });
    const { default: SetupPage } = await import("./page");
    const { settings } = propsWith(await SetupPage(), "settings") as { settings: { alerts: { channels: { url: string }[] } } };
    expect(settings.alerts.channels[0].url).toBe(SECRET_PLACEHOLDER);
    expect(JSON.stringify(settings)).not.toContain("secret-token");
  });
});
