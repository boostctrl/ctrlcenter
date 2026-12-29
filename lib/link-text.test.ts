import { describe, expect, it } from "vitest";
import { linkParts } from "./link-text";

const links = (text: string) => linkParts(text).flatMap((p) => p.href ?? []);

describe("the addresses in an event's notes (#1150)", () => {
  it("links each, and keeps the words around it", () => {
    expect(linkParts("Join: https://meet.example/a?b=1. Bring tea")).toEqual([
      { text: "Join: " },
      { text: "https://meet.example/a?b=1", href: "https://meet.example/a?b=1" },
      { text: ". Bring tea" },
    ]);
    expect(linkParts("Bring tea")).toEqual([{ text: "Bring tea" }]);
    expect(linkParts("")).toEqual([]);
  });
  it("leaves a sentence's brackets out, and an address's own in", () => {
    expect(links("the form (https://a.example/form).")).toEqual(["https://a.example/form"]);
    expect(links("https://a.example/Moon_(film)")).toEqual(["https://a.example/Moon_(film)"]);
    expect(links("<https://a.example/x>")).toEqual(["https://a.example/x"]);
  });
  it("ends at the quotes and dashes a word processor puts against it", () => {
    for (const text of ["“https://a.example/x”", "«https://a.example/x»", "‘https://a.example/x’", "https://a.example/x’s", "https://a.example/x—bring tea", "https://a.example/x。", "`https://a.example/x`", "https://a.example/x\u200b"]) {
      expect(links(text), text).toEqual(["https://a.example/x"]);
    }
  });
  it("links an address written without its https://, and an email address (#1244)", () => {
    expect(linkParts("See www.example.com/a, or write to anna.b+tea@mail.example.org.")).toEqual([
      { text: "See " },
      { text: "www.example.com/a", href: "https://www.example.com/a" },
      { text: ", or write to " },
      { text: "anna.b+tea@mail.example.org", href: "mailto:anna.b+tea@mail.example.org" },
      { text: "." },
    ]);
    expect(links("mailto:a@a.example")).toEqual(["mailto:a@a.example"]);
    // One address, not a second inside it.
    expect(links("https://www.example.com/@anna@social.example")).toEqual(["https://www.example.com/@anna@social.example"]);
    expect(links("www. nothing, @anna, 3 @ 4.50, a@b")).toEqual([]);
  });
  it("links nothing but the web and email, and no address that was cut", () => {
    expect(links("javascript:alert(1) ftp://a.example https://")).toEqual([]);
    expect(links("https://a.example/very-lo…")).toEqual([]);
  });
});
