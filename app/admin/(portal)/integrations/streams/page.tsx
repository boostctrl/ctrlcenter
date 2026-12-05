import type { Metadata } from "next";
import { getSiteConfig } from "@/lib/config";
import { requireAdminPage } from "@/lib/api-auth";
import { STREAMS_PATH } from "@/lib/admin-nav";
import { getMonitorSnapshot } from "@/lib/monitor";
import { combinedStreams } from "@/lib/streams";
import StreamsPage from "@/components/monitor/StreamsPage";

export const metadata: Metadata = { title: "Streams — Integrations" };

// Everything playing now across Plex, Tautulli and Jellyfin (#721), the page
// the Integrations deck's Streams tile opens. Gated as the Integrations page
// is, and fed from the same snapshot (/api/monitor), which it then polls.
export default async function Page() {
  await requireAdminPage(STREAMS_PATH);
  const site = await getSiteConfig();
  const snapshot = await getMonitorSnapshot(site.integrations, site.twoFactorEnabled);
  return <StreamsPage initial={combinedStreams(snapshot)} />;
}
