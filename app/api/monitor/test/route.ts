import { NextRequest, NextResponse } from "next/server";
import { SECRET_PLACEHOLDER } from "@/lib/schema";
import { z } from "zod";
import { isAdminRequest } from "@/lib/api-auth";
import { requireRecentAuth } from "@/lib/reauth";
import { SERVICE_IDS, SERVICES } from "@/lib/services/registry";
import { getSiteConfig } from "@/lib/config";
import { resolveIntegration, variablesOf } from "@/lib/services/resolve";
import { unreadSaid, unsetSaid } from "@/lib/services/unset";
import { isSavedUrl, withoutEnvSecrets } from "@/lib/secrets";

// Admin-only "Test connection" for the Integrations settings: probes the
// values currently in the form — before saving — and reports what answered
// ("qBittorrent v5.0.1"), mirroring /api/calendar/test. Proxy-gated by the
// /api/monitor prefix; the explicit session check matches the sibling route.
// Dispatches through the service registry (#212): the body carries the
// superset of credential fields and each service's probe reads its own.
const bodySchema = z.object({
  service: z.enum(SERVICE_IDS),
  // The integration being edited (#300), when it's been saved: the saved
  // values stand in for env references and legacy env names only for its own
  // saved URL.
  integration: z.string().max(64).default(""),
  url: z.string().default(""),
  username: z.string().default(""),
  password: z.string().default(""),
  apiKey: z.string().default(""),
  allowInsecureTls: z.boolean().default(false),
});

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { service, integration, ...fields } = parsed.data;
  if (!fields.url.trim()) {
    return NextResponse.json({ ok: false, error: "No URL set" });
  }
  // Env-held credentials — `${ENV}` references, and the legacy
  // CTRLCENTER_*_KEY/PASS for a migrated integration — only go to the saved
  // URL of the integration being edited; a probe of a newly typed URL runs
  // with them expanded to nothing.
  const saved = (await getSiteConfig()).integrations.find(
    (i) => i.id === integration && i.type === service
  );
  const atSaved = saved !== undefined && isSavedUrl(fields.url, saved.url);
  // Where a saved secret goes, as a save judges it (TARGET_FIELDS in
  // app/api/integrations/route.ts): its address, the username it's sent
  // as, and whether the certificate is checked.
  const sameTarget =
    atSaved && fields.username === (saved.username ?? "") && fields.allowInsecureTls === (saved.allowInsecureTls ?? false);
  // A placeholder in the form stands for the stored credential (#382), and
  // at the saved address an environment's does too. Sent to another
  // target, it's a stored secret re-pointed, as a save changing it is
  // (#366): that asks for a recent confirmation first, or a session alone
  // could have it sent where it chose, or over a certificate it won't
  // check. A key typed in the form, or the saved target, needs none.
  const storedSent = saved !== undefined && (fields.password === SECRET_PLACEHOLDER || fields.apiKey === SECRET_PLACEHOLDER);
  if (saved !== undefined && !sameTarget && (storedSent || atSaved)) {
    const recent = await requireRecentAuth(request, "Sending a saved key or password to another address");
    if (!recent.ok) return recent.response;
  }
  const creds = {
    password: fields.password === SECRET_PLACEHOLDER ? (saved?.password ?? "") : fields.password,
    apiKey: fields.apiKey === SECRET_PLACEHOLDER ? (saved?.apiKey ?? "") : fields.apiKey,
  };
  const asked = { ...fields, ...creds, id: integration, type: service };
  const run = async () => {
    const cfg = resolveIntegration(asked);
    return { result: await SERVICES[service].probe(cfg), unset: cfg.unset };
  };
  const { result, unset } = atSaved ? await run() : await withoutEnvSecrets(run);
  if (result.ok || result.error === undefined) return NextResponse.json(result);
  return NextResponse.json({ ...result, error: atSaved ? unsetSaid(unset, result.error) : unreadSaid(variablesOf(asked), result.error) });
}
