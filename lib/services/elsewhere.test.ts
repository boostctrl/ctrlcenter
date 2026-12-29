import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answeredElsewhere, newAddressSaid, serviceTrouble } from "../service-errors";
import { integrationSchema } from "../schema";
import { SERVICE_IDS, SERVICES } from "./registry";
import { resolveIntegration } from "./resolve";

// #1159: a changed address isn't saved when something else answers at it,
// and most services say so only by a status or a page where data should be.
// Each is asked at three addresses that aren't its own, so a new one, or a new
// way of saying it, can't be taken for a service that's down or set up wrong:
// nor for the service itself, as nine took any JSON (#1489).
const PAGES: Record<string, http.RequestListener> = {
  "nothing at any path": (_req, res) => res.writeHead(404, { "content-type": "application/json" }).end('{"message":"Not found"}'),
  "a web page at every path": (_req, res) => res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>Photos</title>"),
  "JSON of its own at every path": (_req, res) => res.writeHead(200, { "content-type": "application/json" }).end('{"name":"Photos","power":3}'),
};

describe.each(Object.keys(PAGES))("An address with %s", (page) => {
  let server: http.Server;
  let url = "";
  beforeAll(async () => {
    server = http.createServer(PAGES[page]);
    await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it.each([...SERVICE_IDS])("isn't %s's", async (type) => {
    const username = type === "proxmox" ? "root@pam!ctrlcenter" : "admin";
    const cfg = resolveIntegration(integrationSchema.parse({ id: "x", type, url, username, password: "pw", apiKey: "key" }));
    const found = await SERVICES[type].probe(cfg);
    const error = found.error ?? "";
    // qBittorrent answers a wrong password with a page too.
    expect(answeredElsewhere(error) || serviceTrouble(error) === "refused", error || "taken for its own").toBe(true);
    // Pi-hole says whether a password was right: nothing that doesn't refused
    // one (#1490).
    if (type === "pihole" || type === "deluge") expect(serviceTrouble(error)).not.toBe("refused");
    // Its card doesn't take it for a service with nothing going on, either.
    await expect(SERVICES[type].snapshot(cfg as never)).rejects.toThrow();
  });
});

describe("An answer at a new address", () => {
  it("isn't another's while it may pass, or when nothing was asked", () => {
    for (const error of ["HTTP 503", "HTTP 429", "Sign-in failed: HTTP 502", "Couldn't connect", "Timed out", "No URL set", "Set the token's secret", "Invalid API key", "NPM is turning sign-ins away for a minute"]) {
      expect(answeredElsewhere(error), error).toBe(false);
    }
    // A certificate's trouble says what to do about it after the reason.
    expect(serviceTrouble("Certificate not trusted: Proxmox VE makes its own certificate, so turn on Allow self-signed certificate")).toBe("unreachable");
  });

  it("is said once, whoever's words it comes in", () => {
    expect(newAddressSaid("Sonarr", "HTTP 404")).toEqual({ lead: "doesn't answer as Sonarr does", why: expect.stringMatching(/^HTTP 404 — /) });
    expect(newAddressSaid("Unraid", "This address doesn't answer as Unraid's API: check it, and more")).toEqual({ lead: "doesn't answer as Unraid's API", why: "check it, and more" });
    expect(newAddressSaid("Sonarr", "The address doesn't answer as a Sonarr does")).toEqual({ lead: "doesn't answer as a Sonarr does", why: "" });
    expect(newAddressSaid("Pi-hole", "It asks for an app password: add one")).toEqual({ lead: "asks for an app password", why: "the one before didn't, so check that it's Pi-hole's" });
    expect(newAddressSaid("Sonarr", "Connection refused")).toEqual({ lead: "can't be reached", why: "Connection refused" });
    expect(newAddressSaid("Sonarr", "Timed out")).toEqual({ lead: "took too long to answer", why: "" });
  });
});
