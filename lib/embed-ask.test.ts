import { afterEach, describe, expect, it, vi } from "vitest";
import { askEmbed } from "./embed-ask";

// What the server learns of a page before a card frames it (#1439).
const BY = "http://dash.lan";
const answers = (by: Record<string, () => Response>) => {
  const asked = vi.fn(async (url: string | URL | Request) => {
    const answer = by[String(url)];
    if (!answer) throw new TypeError("fetch failed");
    return answer();
  });
  vi.stubGlobal("fetch", asked);
  return asked;
};
const fine = { silent: false, refuses: null, sentTo: null, blank: null };
const page = (headers: Record<string, string> = {}, status = 200) => () => new Response("<p>hi</p>", { status, headers });
const to = (location: string) => () => new Response(null, { status: 302, headers: { location } });
afterEach(() => vi.unstubAllGlobals());

describe("askEmbed", () => {
  it("says whether the page refuses, by whichever headers it ends up with", async () => {
    answers({
      "http://shown.lan/": page(),
      "http://refuses.lan/": page({ "x-frame-options": "DENY" }),
      "http://signs-in.lan/": to("/login"),
      "http://signs-in.lan/login": page({ "content-security-policy": "frame-ancestors 'self'" }, 401),
      "http://never.lan/": () => new Response(null, { status: 302, headers: { location: "/login", "x-frame-options": "DENY" } }),
      "http://never.lan/login": page({ "x-frame-options": "DENY" }),
    });
    expect(await askEmbed("http://shown.lan/", BY)).toEqual(fine);
    expect(await askEmbed("http://refuses.lan/", BY)).toEqual({ ...fine, refuses: "always" });
    // Someone signed in there is never sent to the page that refuses.
    expect(await askEmbed("http://signs-in.lan/", BY)).toEqual({ ...fine, refuses: "signedOut" });
    expect(await askEmbed("http://never.lan/", BY)).toEqual({ ...fine, refuses: "always" });
  });

  // The review's: any redirect at all was taken for one to a sign-in.
  it("takes a refusal for the page's own, where the way to it isn't to a sign-in", async () => {
    answers({
      "http://nas.lan/": to("https://nas.lan/"),
      "https://nas.lan/": page({ "x-frame-options": "DENY" }),
      "http://pi.lan/": to("/admin/"),
      "http://pi.lan/admin/": page({ "x-frame-options": "SAMEORIGIN" }),
      "http://media.lan/": to("https://media.lan/"),
      "https://media.lan/": to("/auth/login"),
      "https://media.lan/auth/login": page({ "x-frame-options": "DENY" }),
      "http://says-so.lan/": () => new Response(null, { status: 302, headers: { location: "/login", "content-security-policy": "frame-ancestors 'none'" } }),
      "http://says-so.lan/login": page({ "content-security-policy": "frame-ancestors 'none'" }),
    });
    const refuses = async (host: string) => (await askEmbed(`http://${host}.lan/`, BY)).refuses;
    expect(await Promise.all(["nas", "pi", "media", "says-so"].map(refuses))).toEqual(["always", "always", "signedOut", "always"]);
  });

  it("says when there's nothing in it for a frame to show", async () => {
    answers({
      "http://calendar.lan/": page({ "content-type": "text/calendar; charset=utf-8" }),
      "http://report.lan/": page({ "content-type": "text/html", "content-disposition": 'attachment; filename="r.html"' }),
      "http://json.lan/": page({ "content-type": "application/vnd.api+json" }),
      "http://camera.lan/": page({ "content-type": "multipart/x-mixed-replace; boundary=frame" }),
      "http://typeless.lan/": () => new Response(null, { status: 200 }),
      "http://broken.lan/": page({ "content-length": "0" }, 500),
      "http://broken-page.lan/": page({ "content-length": "512" }, 502),
      "http://asks.lan/": page({ "content-length": "0" }, 401),
    });
    const blank = async (host: string) => (await askEmbed(`http://${host}.lan/`, BY)).blank;
    expect(await Promise.all(["calendar", "report", "json", "camera", "typeless", "broken", "broken-page", "asks"].map(blank))).toEqual([{ file: true }, { file: true }, null, null, null, { error: 500 }, null, null]);
  });

  it("goes by who's asking, and asks the page once for all of them", async () => {
    const asked = answers({ "http://names.lan/": page({ "content-security-policy": "frame-ancestors http://dash.lan" }) });
    expect((await askEmbed("http://names.lan/", BY)).refuses).toBeNull();
    expect((await askEmbed("http://names.lan/", "http://192.168.1.5:3000")).refuses).toBe("always");
    expect((await askEmbed("http://names.lan/", "")).refuses).toBeNull();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("never opens another address it's sent to, and names it", async () => {
    const asked = answers({ "http://moves.lan/": to("https://auth.lan/?next=x"), "https://auth.lan/?next=x": page() });
    expect(await askEmbed("http://moves.lan/", BY)).toEqual({ ...fine, sentTo: "https://auth.lan" });
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("leaves one that doesn't answer to the browser, without asking at every look", async () => {
    const asked = answers({});
    expect(await askEmbed("http://gone.lan/", BY)).toEqual({ ...fine, silent: true });
    expect(await askEmbed("http://gone.lan/", BY)).toEqual({ ...fine, silent: true });
    expect(asked).toHaveBeenCalledTimes(1);
  });

  // The review's: both were called pages that don't answer.
  it("knows a page is there that goes round and round, or has a certificate only a browser trusts", async () => {
    const answered = answers({ "http://round.lan/": to("/") });
    expect(await askEmbed("http://round.lan/", BY)).toEqual(fine);
    answered.mockImplementation(async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("self-signed certificate"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" }) });
    });
    expect(await askEmbed("https://own-certificate.lan/", BY)).toEqual(fine);
  });
});
