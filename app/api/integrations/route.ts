import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { mayRunActions } from "@/lib/accounts";
import { itemMutationErrorResponse } from "@/lib/api-errors";
import { InvalidItemError, changeIntegrations, integrationTakenIn, integrationsForAdmin, restoreIntegrations } from "@/lib/config";
import { integrationsPatchSchema, integrationsUpdateSchema, type Integration } from "@/lib/schema";
import { applyListPatch } from "@/lib/list-patch";
import { requireRecentAuth } from "@/lib/reauth";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { notifySecurityEvent } from "@/lib/security-alerts";
import { namesVariable } from "@/lib/integration-open";
import { integrationLabels, keepNumberedNames } from "@/lib/services/ids";

const TARGET_FIELDS = ["url", "username", "password", "apiKey", "allowInsecureTls"] as const;
// The other addresses, which ask only when they name an environment variable.
const NAMED_FIELDS = ["openUrl", "portsHost"] as const;

function changesTarget(next: Integration[], stored: Integration[]): boolean {
  return next.some((i) => {
    const was = stored.find((o) => o.id === i.id);
    if (NAMED_FIELDS.some((k) => namesVariable(i[k]) && i[k] !== was?.[k])) return true;
    if (!was) return TARGET_FIELDS.some((k) => i[k] !== "" && i[k] !== false) || i.allowActions;
    return TARGET_FIELDS.some((k) => i[k] !== was[k]) || (i.allowActions && !was.allowActions);
  });
}

// Whether a password or key was typed: the admin's page would hide it. That
// asks whatever it is, the stored one too, so an answer never says whether
// they're the same.
const typesKey = (sent: Integration[]) =>
  integrationsForAdmin(sent).some((shown, n) => shown.password !== sent[n].password || shown.apiKey !== sent[n].apiKey);

// Thrown from under the lock, so nothing is written.
class ConfirmFirst extends Error {}

// Admin-only: the integrations (#300). Settings → Integrations sends what it
// changed since its last save (#396: upsert / remove / order, applied to the
// stored list); a plain array replaces the list whole. Answers with nothing
// but ok: the credentials never travel back.
// With `was` (#1529), what an upsert was changed from: only the fields it
// changed go in, one changed elsewhere since too is a 409 with that and the
// integration as the admin's page has it, and one disconnected since a 404.
// `now` in the answer then has all of `upsert` as they're stored, the same way.
export async function PUT(request: NextRequest) {
  const viewer = await viewerOf(request);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const patch = body && typeof body === "object" && !Array.isArray(body) ? integrationsPatchSchema.safeParse(body) : null;
  if (patch && !patch.success) {
    return NextResponse.json({ error: patch.error.issues[0]?.message ?? "Invalid integrations" }, { status: 400 });
  }
  const recent = await requireRecentAuth(request, "Changing what an integration signs in to, or what it may do,");
  const sent = patch ? patch.data.upsert : integrationsUpdateSchema.safeParse(body).data;
  if (!recent.ok && typesKey(sent ?? [])) return recent.response;
  const mayTurnOn = mayRunActions(viewer.account, viewer.session);
  const compared = (id: string) => patch?.data.was?.find((w) => w.id === id);

  // Read, compared and written under one lock, so of two saves at once the
  // second has the first's.
  const change = (stored: Integration[]): Integration[] => {
    const upsert = patch?.data.upsert?.map((i) => {
      const was = compared(i.id);
      return was ? integrationTakenIn(i, was, stored) : i;
    });
    const parsed = integrationsUpdateSchema.safeParse(patch ? applyListPatch(stored, { ...patch.data, upsert }) : body);
    if (!parsed.success) throw new InvalidItemError(parsed.error.issues[0]?.message ?? "Invalid integrations");
    // A placeholder the form sent back stands for the stored credential
    // (#382). One named for its type that a rename would renumber keeps the
    // name it had (#916), set here from what's stored, so the admin's page
    // sends only the one renamed.
    const incoming = keepNumberedNames(stored, restoreIntegrations(parsed.data, stored));
    // Step-up (#366) when the save changes what a credential reaches or turns
    // actions on: a new integration with credentials, an edited URL, username,
    // password or key, the opt-in flipping on, or another
    // of its addresses that names an environment variable.
    // Renames, reorders, removals and the enable toggle pass on the session
    // alone, so the autosave only asks when it matters.
    if (!recent.ok && changesTarget(incoming, stored)) throw new ConfirmFirst();
    // Write actions need the acting admin's own second factor (#367, #1089).
    // An admin without one can turn an integration's actions off but not on,
    // and their save keeps what others turned on, while it still points at
    // what it pointed at: the founding admin's switch, read here before,
    // turned everyone's off on any save.
    const keepsOn = (i: Integration) => {
      const was = stored.find((o) => o.id === i.id);
      return was?.allowActions === true && was.type === i.type && TARGET_FIELDS.every((k) => i[k] === was[k]);
    };
    return mayTurnOn ? incoming : incoming.map((i) => (i.allowActions && !keepsOn(i) ? { ...i, allowActions: false } : i));
  };
  let saved: Awaited<ReturnType<typeof changeIntegrations>>;
  try {
    saved = await changeIntegrations(change);
  } catch (e) {
    if (e instanceof ConfirmFirst && !recent.ok) return recent.response;
    return itemMutationErrorResponse(e);
  }
  const { stored, integrations } = saved;
  // The audit log (#368): credential or address edits, and actions turned
  // on (which also goes out through the channels), credited to the admin
  // who made them (#457).
  const meta = eventMeta(request, viewer.account.id);
  const labels = integrationLabels(integrations);
  const turnedOn = integrations
    .filter((i) => i.allowActions && !stored.find((o) => o.id === i.id)?.allowActions)
    .map((i) => labels[i.id]);
  // Which ones (#768): "changed" alone left a leak to guess at. Actions
  // turned on in the same save are an entry of their own.
  const changed = integrations.filter((i) => changesTarget([{ ...i, allowActions: false }], stored)).map((i) => labels[i.id]);
  if (changed.length > 0) await recordSecurityEvent("integration.changed", meta, changed.join(", "));
  if (turnedOn.length > 0) notifySecurityEvent(await recordSecurityEvent("actions.enabled", meta, turnedOn.join(", ")));
  if (!patch?.data.was) return NextResponse.json({ ok: true });
  const now = integrations.filter((i) => patch.data.upsert?.some((u) => u.id === i.id));
  return NextResponse.json({ ok: true, now: integrationsForAdmin(now) });
}
