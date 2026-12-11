import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import StatusDetail from "./StatusDetail";

vi.mock("./PrefsProvider", () => ({
  useLocalePrefs: () => ({ timezone: "UTC", zoneTag: "" }),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
vi.mock("./usePolling", () => ({ usePolling: () => vi.fn() }));
afterEach(() => vi.restoreAllMocks());

describe("status detail check configuration (#898)", () => {
  it.each([
    ["dns", 5353, "127.0.0.1:5353"],
    ["tcp", 9000, "127.0.0.1:9000"],
  ] as const)("shows the configured %s port in the target, tooltip and Port row", (type, port, target) => {
    render(<StatusDetail app={{ id: "resolver", name: "Resolver", icon: "", subtitle: "", url: "http://127.0.0.1:81" }} check={{ type, port, expectStatus: "" }} defaultRange="d1" isAdmin />);
    expect(screen.getByText(target).getAttribute("title")).toBe(target);
    expect(screen.getByText("Port").nextElementSibling?.textContent).toBe(String(port));
  });
});

describe("status detail for the household (#803)", () => {
  it("leaves the check's configuration to an admin", () => {
    render(<StatusDetail app={{ id: "nas", name: "NAS", icon: "", subtitle: "", url: "http://nas.lan" }} check={{ type: "http", port: null, expectStatus: "200-399" }} defaultRange="d1" isAdmin={false} />);
    expect(screen.queryByText("Check configuration")).toBeNull();
    expect(screen.queryByText("200-399")).toBeNull();
  });
});
