import type { Metadata } from "next";
import { getSiteConfig } from "@/lib/config";
import { requireAdminViewer } from "@/lib/api-auth";
import { mayRunActions } from "@/lib/accounts";
import { adminTitle, INTEGRATIONS_PATH } from "@/lib/admin-nav";
import { getMonitorSnapshot } from "@/lib/monitor";
import IntegrationsPage from "@/components/admin/pages/IntegrationsPage";
import { SERVICE_IDS, type ServiceId } from "@/lib/services/ids";
import type { FoundConnection } from "@/components/admin/integrations/IntegrationsManager";

export const metadata: Metadata = { title: adminTitle("integrations") };

// The configured integrations, live (#190, #191, #207), each card opening
// how it is connected (#586). Admin-only twice over, as every admin page is: the proxy's
// session gate covers /admin, and the page re-checks the session itself so a
// proxy bypass can't serve it. Its data plane (/api/monitor) is gated the
// same two ways: integration snapshots never reach an anonymous request, even
// by direct URL.
// ?edit=<id> names the integration whose editor is open (#586), read here as
// on the Apps page, and ?section= the part of it open (#800). ?connect=<type>&url=…&name=… starts a new one from a
// service found on a server (#543).
// ?add= opens a new one's editor (#735), as Jump to a setting's Add results
// do, with the service it names chosen (?add=jellyfin, #1505).
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireAdminViewer(INTEGRATIONS_PATH);
  const site = await getSiteConfig();
  const snapshot = await getMonitorSnapshot(site.integrations, mayRunActions(viewer.account, viewer.session), { ports: true });
  const { edit, section, add, connect, url, name } = await searchParams;
  return (
    <IntegrationsPage
      snapshot={snapshot}
      edit={typeof edit === "string" ? edit : undefined}
      section={typeof section === "string" ? section : undefined}
      add={typeof add === "string" ? add : undefined}
      connect={foundConnection(connect, url, name)}
    />
  );
}

type Param = string | string[] | undefined;
const one = (v: Param) => (typeof v === "string" ? v.trim() : "");

// The service found, when the address names a type and an http(s) address.
function foundConnection(type: Param, url: Param, name: Param): FoundConnection | undefined {
  const t = one(type);
  const u = one(url);
  if (!(SERVICE_IDS as readonly string[]).includes(t) || !/^https?:\/\//i.test(u) || !URL.canParse(u)) return undefined;
  return { type: t as ServiceId, url: u.slice(0, 500), name: one(name).slice(0, 60) };
}
