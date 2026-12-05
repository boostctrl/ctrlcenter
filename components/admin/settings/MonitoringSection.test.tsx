import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { alertChannelSchema, alertsSchema, settingsSchema, type Settings } from "@/lib/schema";
import MonitoringSection from "./MonitoringSection";
import type { SettingsDraft } from "./useSettingsDraft";

// Members' notifications on the Alerts page (#635): the switch, and the
// email channel their email goes through.
const email = (id: string, name: string, host = "smtp.example.com", from = "home@example.com") =>
  alertChannelSchema.parse({ id, type: "email", name, smtp: { host, from, to: "admin@example.com" } });

function mount(alerts: Partial<Settings["alerts"]>) {
  const updateAlerts = vi.fn();
  const settings = settingsSchema.parse({});
  const full = { ...alertsSchema.parse({}), ...alerts };
  const d = { settings: { ...settings, alerts: full }, setSettings: vi.fn(), alerts: full, updateAlerts } as unknown as SettingsDraft;
  render(<MonitoringSection d={d} only="alerts" />);
  return updateAlerts;
}

describe("Members' notifications by email (#635)", () => {
  it("has no email choice while members' notifications are off", () => {
    mount({ channels: [email("mail", "Mail")] });
    expect(screen.queryByLabelText(/Their email goes through/)).toBeNull();
  });

  it("offers each email channel, and none by default", async () => {
    const user = userEvent.setup();
    const updateAlerts = mount({
      members: { enabled: true, emailChannel: "" },
      channels: [email("mail", "Mail"), alertChannelSchema.parse({ id: "hook", type: "webhook", name: "Hook" })],
    });
    const select = screen.getByLabelText(/Their email goes through/) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["No email", "Mail"]);
    expect(select.value).toBe("");
    await user.selectOptions(select, "mail");
    expect(updateAlerts).toHaveBeenLastCalledWith({ members: { enabled: true, emailChannel: "mail" } });
  });

  it("says when the picked channel can't send yet, or is gone", () => {
    mount({ members: { enabled: true, emailChannel: "mail" }, channels: [email("mail", "Mail", "")] });
    expect(screen.getByText(/needs its server and From/)).toBeTruthy();
  });

  it("keeps a removed channel's choice visible, to change it", () => {
    mount({ members: { enabled: true, emailChannel: "old" }, channels: [] });
    const select = screen.getByLabelText(/Their email goes through/) as HTMLSelectElement;
    expect(select.value).toBe("old");
    expect(screen.getByText(/That channel is gone/)).toBeTruthy();
  });
});
