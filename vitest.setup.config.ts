// Setup for both test projects (vitest.config.mts): every test file starts
// with CONFIG_PATH pointing into a scratch directory of its own, removed when
// the file is done. Whatever a test writes beside the config (alert-state.json,
// sessions.json, the status history, ...) then never lands in the checkout's
// config/ folder, beside the developer's own config: the alert deliveries'
// log (#567) did, from tests that send an alert and set no path. A test that
// needs a config of its own still sets CONFIG_PATH, as most do; lib/config
// reads it when it loads, which is after this.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrlcenter-scratch-"));
process.env.CONFIG_PATH = path.join(dir, "config.yaml");

afterAll(() => {
  // A save still on its way to the disk puts a file back as the folder goes
  // (ENOTEMPTY, which failed a passing file on CI): tried again, it's done.
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
