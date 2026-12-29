import { describe, it, expect } from "vitest";
import { appItemSchema, type AppItem } from "@/lib/schema";
import { checkHref, everyText, intervalOf, methodLabel, upRule } from "./checksView";
import { intervalWords } from "@/lib/status";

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
    expect(upRule(app({ checkType: "tls", url: "https://nas.lan/ui" }))).toBe("Its certificate is valid, with 14 days' warning");
    expect(upRule(app({ checkType: "tls", url: "https://nas.lan/ui", certWarnDays: 30 }))).toBe("Its certificate is valid, with 30 days' warning");
    // A port other than 443 is named, so two on one host read apart (#902):
    // the address's, or its own.
    expect(upRule(app({ checkType: "tls" }))).toBe("Its certificate on port 8443 is valid, with 14 days' warning");
    expect(upRule(app({ checkType: "tls", port: 5001 }))).toBe("Its certificate on port 5001 is valid, with 14 days' warning");
  });

  it("goes by the check's own address, when it has one (#1406)", () => {
    const own = { url: "https://photos.example.com", checkUrl: "http://192.168.1.20:2283" };
    expect(upRule(app({ ...own, checkType: "icmp" }))).toBe("192.168.1.20 answers a ping");
    expect(upRule(app({ ...own, checkType: "tcp" }))).toBe("Port 2283 accepts a connection, on 192.168.1.20");
    expect(upRule(app({ ...own, certWarnDays: 14 }))).toBe("Any response, asked at 192.168.1.20:2283");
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

  // #873: "Every day", not "Every 1440 min", and what a push check's means.
  it("says an interval in its largest whole unit", () => {
    expect(intervalWords(1)).toBe("1 min");
    expect(intervalWords(90)).toBe("90 min");
    expect(intervalWords(60)).toBe("hour");
    expect(intervalWords(120)).toBe("2 hours");
    expect(intervalWords(1440)).toBe("day");
    expect(intervalWords(2880)).toBe("2 days");
    expect(intervalWords(10080)).toBe("week");
    expect(everyText(app(), 5)).toBe("Every 5 min");
    expect(everyText(app({ checkType: "push" }), 1440)).toBe("Pinged every day");
    expect(everyText(app({ checkType: "push" }), 10080)).toBe("Pinged every week");
  });

  it("leads to the app's editor, on Monitoring", () => {
    expect(checkHref("nas")).toBe("/admin/apps?edit=nas&section=monitoring");
    expect(checkHref("a b")).toBe("/admin/apps?edit=a%20b&section=monitoring");
  });
});
