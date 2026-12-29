import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig } from "./testing/routes";

// Which address an admin's status pages name (#1406's try-out: the one the
// app opens at, though its check never asked it).
let checkAddresses: typeof import("./check-address").checkAddresses;
beforeAll(async () => {
  const file = await useScratchConfig();
  await fs.writeFile(file, YAML.dump({ apps: [{ id: "photos", name: "Photos", url: "https://photos.example.com", checkUrl: "http://192.168.1.20:2283" }] }), "utf8");
  ({ checkAddresses } = await import("./check-address"));
});

describe("the address an app's check asks", () => {
  // As a page reads it: its own address to check left out.
  const photos = { id: "photos", url: "https://photos.example.com" };
  it("is the admin's to see, and nobody else's", async () => {
    expect((await checkAddresses(true))(photos)).toBe("http://192.168.1.20:2283");
    expect((await checkAddresses(true))({ id: "other", url: "https://x.example.com" })).toBe("https://x.example.com");
    expect((await checkAddresses(false))(photos)).toBeNull();
  });
});
