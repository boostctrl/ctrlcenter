import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { StatusDot, StatusProvider } from "./StatusProvider";

afterEach(() => vi.unstubAllGlobals());

// #917: a home tile's dot says the state in the status page's words, where
// it said "Online" and "Offline".
describe("an app tile's status dot", () => {
  it("says what the status page says, with the check's detail beside it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          checkedAt: Date.now(),
          results: [
            { id: "plex", up: true, status: 401, ms: 20 },
            { id: "nas", up: false, status: null, ms: 5000, reason: "Timed out after 5s" },
            { id: "wiki", up: false, status: null, ms: 3, reason: "Connection refused" },
            { id: "db", up: true, status: 200, ms: 9, warning: "Certificate expires in 5 days" },
          ],
        })
      )
    );
    render(
      <StatusProvider>
        {["plex", "nas", "wiki", "db"].map((id) => (
          <StatusDot key={id} id={id} />
        ))}
      </StatusProvider>
    );
    const plex = await screen.findByRole("img", { name: "Working, behind a sign-in" });
    expect(plex.getAttribute("title")).toBe("Working, behind a sign-in · HTTP 401 · 20ms");
    expect(screen.getByRole("img", { name: "Not responding" }).getAttribute("title")).toBe("Not responding · Timed out after 5s");
    expect(screen.getByRole("img", { name: "Unreachable" }).getAttribute("title")).toBe("Unreachable · Connection refused");
    expect(screen.getByRole("img", { name: "Working, Certificate expires in 5 days" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Online|Offline/ })).toBeNull();
  });
});

// #1071 put a keyword or JSON check's miss in the dot's tooltip, over the
// code, for everyone: what the household sees there is #1075's question.
describe("a down dot's tooltip", () => {
  const stub = () =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          checkedAt: Date.now(),
          results: [
            { id: "wiki", up: false, status: 200, ms: 30, reason: "Keyword not found" },
            { id: "nas", up: false, status: null, ms: 3, reason: "Connection refused" },
          ],
        })
      )
    );
  const dots = (isAdmin?: boolean) =>
    render(
      <StatusProvider isAdmin={isAdmin}>
        <StatusDot id="wiki" />
        <StatusDot id="nas" />
      </StatusProvider>
    );

  it("gives an admin the reason over the code", async () => {
    stub();
    dots(true);
    expect((await screen.findByRole("img", { name: "Not working" })).getAttribute("title")).toBe("Not working · Keyword not found");
    expect(screen.getByRole("img", { name: "Unreachable" }).getAttribute("title")).toBe("Unreachable · Connection refused");
  });

  it("gives anyone else what it gave before: the code, or the reason without one", async () => {
    stub();
    dots();
    expect((await screen.findByRole("img", { name: "Not working" })).getAttribute("title")).toBe("Not working · HTTP 200");
    expect(screen.getByRole("img", { name: "Unreachable" }).getAttribute("title")).toBe("Unreachable · Connection refused");
  });
});
