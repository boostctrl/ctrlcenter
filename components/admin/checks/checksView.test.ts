import { describe, it, expect } from "vitest";
import { appItemSchema, type AppItem } from "@/lib/schema";
import { checkHref, intervalOf, methodLabel, upRule } from "./checksView";

// Every app's check as the Checks page words it (#589).
const app = (over: Partial<AppItem> & Record<string, unknown> = {}): AppItem => appItemSchema.parse({ id: "nas", name: "NAS", url: "https://nas.lan:8443/ui", ...over });

describe("upRule", () => {
  it("says what an HTTP check accepts", () => {
    expect(upRule(app())).toBe("Any response");
    expect(upRule(app({ expectStatus: "200-399" }))).toBe("A 2xx or 3xx response");
    // #569: the sign-in choice, however the list was typed.
    expect(upRule(app({ expectStatus: "200-399, 401, 403" }))).toBe("A 2xx or 3xx response, or a sign-in page");
    expect(upRule(app({ expectStatus: "403,401,200-399" }))).toBe("A 2xx or 3xx response, or a sign-in page");
    expect(upRule(app({ expectStatus: "200, 401" }))).toBe("Response 200, 401");
  });

  // #779: a certificate set to be watched shows it was.
  it("says an https check's certificate is watched", () => {
    expect(upRule(app({ expectStatus: "200-399", certWarnDays: 14 }))).toBe("A 2xx or 3xx response; certificate watched, 14 days' warning");
    expect(upRule(app({ url: "http://nas.lan", certWarnDays: 14 }))).toBe("Any response");
  });

  it("names what each other method looks for", () => {
    expect(upRule(app({ checkType: "keyword", keyword: " Welcome " }))).toBe("The page contains “Welcome”");
    expect(upRule(app({ checkType: "json", jsonQuery: '$.status == "ok"' }))).toBe('$.status == "ok" holds');
    expect(upRule(app({ checkType: "tcp", port: 22 }))).toBe("Port 22 accepts a connection");
    // Without a port of its own, the one the check itself falls back to.
    expect(upRule(app({ checkType: "tcp" }))).toBe("Port 8443 accepts a connection");
    expect(upRule(app({ checkType: "tcp", url: "https://nas.lan" }))).toBe("Port 443 accepts a connection");
    expect(upRule(app({ checkType: "tcp", url: "http://nas.lan" }))).toBe("Port 80 accepts a connection");
    // #780: the server at the address answers, or resolves the name asked for.
    expect(upRule(app({ checkType: "dns" }))).toBe("nas.lan answers DNS");
    expect(upRule(app({ checkType: "dns", dnsName: "home.lan" }))).toBe("nas.lan resolves home.lan");
    expect(upRule(app({ checkType: "dns", dnsName: "home.lan", port: 5353 }))).toBe("nas.lan:5353 resolves home.lan");
    expect(upRule(app({ checkType: "dns", port: 53 }))).toBe("nas.lan answers DNS");
    expect(upRule(app({ checkType: "icmp" }))).toBe("nas.lan answers a ping");
    expect(upRule(app({ checkType: "push" }))).toBe("Its heartbeat keeps arriving");
    expect(upRule(app({ checkType: "tls" }))).toBe("Its certificate is valid, with 14 days' warning");
    expect(upRule(app({ checkType: "tls", certWarnDays: 30 }))).toBe("Its certificate is valid, with 30 days' warning");
  });

  it("says when a check is missing what it looks for", () => {
    expect(upRule(app({ checkType: "keyword" }))).toBe("No keyword set yet");
    expect(upRule(app({ checkType: "json" }))).toBe("No query set yet");
  });
});

describe("the rest of a row", () => {
  it("names the method as the app's editor does", () => {
    expect(methodLabel(app())).toBe("HTTP");
    expect(methodLabel(app({ checkType: "push" }))).toBe("Push (heartbeat)");
  });

  it("uses the app's own interval, else the site's", () => {
    expect(intervalOf(app(), 5)).toEqual({ minutes: 5, own: false });
    expect(intervalOf(app({ interval: 1 }), 5)).toEqual({ minutes: 1, own: true });
  });

  it("leads to the app's editor, on Monitoring", () => {
    expect(checkHref("nas")).toBe("/admin/apps?edit=nas&section=monitoring");
    expect(checkHref("a b")).toBe("/admin/apps?edit=a%20b&section=monitoring");
  });
});
