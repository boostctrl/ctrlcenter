import Link from "next/link";
import IconTile from "@/components/IconTile";
import { buttonClasses } from "@/lib/buttons";
import { INTEGRATIONS_PATH } from "@/lib/admin-nav";
import { SERVICE_META, type ServiceId } from "@/lib/services/ids";

// An integration's page while it's turned off or has no address (#1138:
// its address answered "Page not found", as if it were gone). Says so,
// under the page's own header, and leads to where it's turned on.
export default function IntegrationOff({
  id,
  label,
  service,
  off,
}: {
  id: string;
  label: string;
  service: ServiceId;
  // Turned off, rather than waiting for an address.
  off: boolean;
}) {
  const settingsHref = `${INTEGRATIONS_PATH}?edit=${encodeURIComponent(id)}`;
  return (
    <>
      <IntegrationHead label={label} service={service} />
      <div role="status" className="glass-card flex flex-col items-start gap-3 p-6">
        <p className="text-sm text-ink-80">
          {off
            ? `${label} is turned off, so CtrlCenter doesn't read it and it has no page for now. Turn it on in its settings to see it here again.`
            : `${label} has no address yet, so CtrlCenter can't read it. Give it one in its settings to see it here.`}
        </p>
        <Link href={settingsHref} className={buttonClasses("primary", "sm")}>
          Open its settings
        </Link>
      </div>
    </>
  );
}

// An integration's page while its service is still answering (#1138: a
// slow one's page showed nothing for 3 to 6 seconds after Open): its
// header at once, and that it's being read.
export function IntegrationPending({ label, service }: { label: string; service: ServiceId }) {
  return (
    <>
      <IntegrationHead label={label} service={service} />
      <div aria-busy="true" className="glass-card p-6">
        <p className="text-sm text-ink-60">Asking {label} for its details…</p>
      </div>
    </>
  );
}

// The page's header, as MonitorDetail's: the way back, the service's icon
// and its name.
function IntegrationHead({ label, service }: { label: string; service: ServiceId }) {
  const meta = SERVICE_META[service];
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Breadcrumb" className="on-page text-sm text-ink-50">
        <Link href={INTEGRATIONS_PATH} className="transition-colors hover:text-ink-80">
          Integrations
        </Link>
        <span aria-hidden className="mx-2 text-ink-30">/</span>
        <span aria-current="page" className="text-ink-70">
          {label}
        </span>
      </nav>
      <div className="flex min-w-0 items-center gap-4">
        <span className="relative flex shrink-0">
          <span aria-hidden className="glass-card icon-plate absolute! inset-0 [--surface-lift:0px]" />
          <IconTile icon={meta.icon} name={meta.label} className="icon-tile-plated [--glyph:30px] [--tile:calc(var(--spacing)*14)]" />
        </span>
        <div className="on-page min-w-0">
          <h1 className="flow-root text-3xl font-bold tracking-tight">
            <span className="halo-room block truncate">{label}</span>
          </h1>
          <p className="text-sm text-ink-50">{label === meta.label ? meta.tagline : `${meta.label} · ${meta.tagline}`}</p>
        </div>
      </div>
    </div>
  );
}
