import { describe, it, expect } from "vitest";
import { openAddress } from "./integration-open";
import { integrationSchema, type Integration } from "./schema";

// Where an integration opens in a browser (#1409). The matching by address
// and by name is tested beside the lighter ones, in monitor-detail.test.ts.
const of = (over: object): Integration => integrationSchema.parse({ id: "photos", type: "sonarr", url: "http://sonarr:8989", ...over });
const APPS = [{ name: "Sonarr", url: "https://sonarr.example.com" }];
const opens = (i: Integration, apps = APPS, read?: (v: string) => string) => openAddress(i, [i], apps, read);

describe("openAddress", () => {
  it("is the address given, else the matching app's, else its own", () => {
    expect(opens(of({ openUrl: "https://tv.example.com/" }))).toBe("https://tv.example.com");
    expect(opens(of({}))).toBe("https://sonarr.example.com");
    expect(opens(of({}), [])).toBe("http://sonarr:8989");
  });

  it("takes the app named for its kind for the one left unnamed, beside others that have a name", () => {
    const first = of({});
    const fourK = of({ id: "four-k", name: "Sonarr 4K", url: "http://sonarr4k:8989" });
    expect(openAddress(first, [first, fourK], APPS)).toBe("https://sonarr.example.com");
    expect(openAddress(fourK, [first, fourK], APPS)).toBe("http://sonarr4k:8989");
    // Two unnamed: it can't be told whose it is.
    const second = { ...fourK, name: "" };
    expect(openAddress(first, [first, second], APPS)).toBe("http://sonarr:8989");
  });

  it("takes an app checked at the integration's address for the same service (#1406)", () => {
    expect(opens(of({}), [{ name: "TV shows", url: "https://tv.example.com", checkUrl: "http://sonarr:8989/ping" } as (typeof APPS)[number]])).toBe("https://tv.example.com");
  });

  it("reads one that's in the environment, and passes over one that isn't an address", () => {
    const i = of({ openUrl: "${TV_URL}" });
    expect(opens(i, APPS, (v) => v.replace("${TV_URL}", "https://tv.example.com"))).toBe("https://tv.example.com");
    expect(opens(i)).toBe("https://sonarr.example.com");
    expect(opens(of({ openUrl: "javascript:alert(1)" }))).toBe("https://sonarr.example.com");
  });

  it("leaves out a user and password", () => {
    expect(opens(of({ url: "http://admin:hunter2@sonarr:8989/tv/" }), [])).toBe("http://sonarr:8989/tv/");
  });

  it("is nowhere for one with no page of its own, unless it's given one", () => {
    expect(opens(of({ type: "gluetun" }), [])).toBeNull();
    expect(opens(of({ type: "gluetun", openUrl: "https://vpn.example.com" }), [])).toBe("https://vpn.example.com");
  });
});
