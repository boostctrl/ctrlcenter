// The Node side of the startup hook (see instrumentation.ts): start the
// background uptime poller so /status history accrues independent of page
// views, the Monitor's sampler so its charts do too (#530), the API
// widgets' threshold check (#539) and the look for services on the admin's
// servers (#663), make the config files private, send the
// webhook digests the last process left pending, and log the security
// checklist's red rows. Before any of it, note which version runs here (#1458).
import { startStatusPoller } from "./lib/status-poller";
import { startMonitorSampler } from "./lib/monitor-sampler";
import { startWidgetAlerts } from "./lib/widget-alerts";
import { startDiscoveryReader } from "./lib/discovery-server";
import { CONFIG_FILE } from "./lib/config/store";
import { tightenPrivateFiles } from "./lib/config/files";
import { noteVersion } from "./lib/config/last-version";
import { readConfigInternal } from "./lib/config";
import { collectSecurityFacts, securityChecklist } from "./lib/security-checklist";
import { restoreWebhookDigests } from "./lib/webhook-digest";
import { relayDigest, relayHeld } from "./lib/webhook-relay";
import { log, errorReason } from "./lib/log";

export async function registerNode() {
  // First, as it keeps a copy of the config from before this version, and
  // whatever reads the config may rewrite it in this version's shape.
  await noteVersion();
  startStatusPoller();
  startMonitorSampler();
  startWidgetAlerts();
  startDiscoveryReader();
  await tightenConfigFiles();
  await restorePendingDigests();
  await logSecurityWarnings();
}

// The webhook digests still pending when the process last stopped (#351):
// read back from their spool and re-armed, so a restart in the middle of a
// burst still sends it.
async function restorePendingDigests() {
  try {
    await restoreWebhookDigests({ send: relayDigest, sendHeld: relayHeld });
  } catch (e) {
    log.warn(`can't restore pending webhook digests: ${errorReason(e)}`);
  }
}

// Files beside the config made before #386 could be world-readable through
// the bind mount, and some are never rewritten (#408): tighten them once.
async function tightenConfigFiles() {
  try {
    await tightenPrivateFiles(CONFIG_FILE);
  } catch {
    // Best effort; the files are still usable as they were.
  }
}

// The security checklist's red rows (#367), in the server log where someone
// setting the container up will look: a fresh install without ADMIN_PASSWORD
// can't be signed into (#275), two-factor authentication is off, the session
// secret fell back to the password, actions are on without the second
// factor. The rows that need a sign-in to judge (HTTPS, proxy hops) wait for
// Settings → Security.
async function logSecurityWarnings() {
  try {
    const config = await readConfigInternal();
    const rows = securityChecklist(await collectSecurityFacts(config, { sessions: false }));
    for (const row of rows) {
      if (row.level === "bad") log.warn(`${row.title}: ${row.detail}`);
    }
  } catch {
    // An unreadable config surfaces on the first request; don't fail boot here.
  }
}
