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
    });
    expect(await askEmbed("http://shown.lan/", BY)).toEqual({ refuses: false, sentTo: null });
    expect(await askEmbed("http://refuses.lan/", BY)).toEqual({ refuses: true, sentTo: null });
    expect(await askEmbed("http://signs-in.lan/", BY)).toEqual({ refuses: true, sentTo: null });
  });

  it("goes by who's asking, and asks the page once for all of them", async () => {
    const asked = answers({ "http://names.lan/": page({ "content-security-policy": "frame-ancestors http://dash.lan" }) });
    expect((await askEmbed("http://names.lan/", BY)).refuses).toBe(false);
    expect((await askEmbed("http://names.lan/", "http://192.168.1.5:3000")).refuses).toBe(true);
    expect((await askEmbed("http://names.lan/", "")).refuses).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("never opens another address it's sent to, and names it", async () => {
    const asked = answers({ "http://moves.lan/": to("https://auth.lan/?next=x"), "https://auth.lan/?next=x": page() });
    expect(await askEmbed("http://moves.lan/", BY)).toEqual({ refuses: false, sentTo: "https://auth.lan" });
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("leaves one that doesn't answer, or goes round and round, to the browser, without asking at every look", async () => {
    const asked = answers({ "http://round.lan/": to("/") });
    expect(await askEmbed("http://gone.lan/", BY)).toEqual({ refuses: false, sentTo: null });
    expect(await askEmbed("http://gone.lan/", BY)).toEqual({ refuses: false, sentTo: null });
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await askEmbed("http://round.lan/", BY)).toEqual({ refuses: false, sentTo: null });
  });
});
