// An integration's fields as its editor has them, for one that was changed here
// and elsewhere (#1529), by lib/item-merge.ts's names: what each is called, and
// its value in words. Of a key or password, only whose it is: neither page has
// the other's.
import { INTEGRATION_FIELDS } from "@/lib/item-merge";
import { SECRET_PLACEHOLDER, type Integration } from "@/lib/schema";
import { SERVICE_META, alertAfterMinutes, alertOverCount, credentialWord, guardedBy, integrationLabels } from "@/lib/services/ids";
import type { FormField, Shared } from "../editor/elsewhere";
import { integrationPayload, isEnvReference, type IntegrationDraft } from "./integrationDraft";

const onOff = (on: boolean) => (on ? "On" : "Off");
const text = (v: string | undefined, none = "Empty") => v?.trim() || none;
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function signIn(d: IntegrationDraft, was: IntegrationDraft): string {
  const meta = SERVICE_META[d.type];
  const field = meta.credentials === "userPass" ? "password" : "apiKey";
  const word = credentialWord(d.type);
  const value = d[field];
  const secret =
    value === ""
      ? `no ${word}`
      : isEnvReference(value)
        ? value.trim()
        : value !== SECRET_PLACEHOLDER
          ? `the ${word} typed here`
          : d.marks?.[field] !== was.marks?.[field]
            ? `a new ${word}, saved there`
            : `the saved ${word}`;
  return meta.credentials === "userPass" || meta.keyUserHint ? `${text(d.username, "No user")} · ${secret}` : upperFirst(secret);
}

function alerts(d: IntegrationDraft): string {
  const on = (SERVICE_META[d.type].alertConditions ?? []).filter((c) => d.alertOn?.includes(c.id));
  const words = on.map((c) => [c.label, c.after && `after ${alertAfterMinutes(d, c.id)} min`, c.over && `over ${alertOverCount(d, c.id)}`].filter(Boolean).join(", "));
  return words.join(" · ") || "None on";
}

const integrationForm = (list: readonly Integration[]): Record<string, FormField<IntegrationDraft>> => ({
  type: { label: "Service", holds: ["type"], says: (d) => SERVICE_META[d.type].label },
  name: { label: "Name", holds: ["name"], says: (d) => text(d.name, SERVICE_META[d.type].label) },
  enabled: { label: "Turned on", holds: ["enabled"], says: (d) => onOff(d.enabled) },
  address: {
    label: (d) => SERVICE_META[d.type].urlLabel,
    holds: ["url", "allowInsecureTls"],
    says: (d) => `${text(d.url)}${d.allowInsecureTls ? " · self-signed certificate allowed" : ""}`,
  },
  openUrl: { label: "Address to open", holds: ["openUrl"], says: (d) => text(d.openUrl) },
  signIn: { label: "Sign-in", holds: ["username", "password", "apiKey", "marks"], says: signIn },
  allowActions: { label: "Actions from the dashboard", holds: ["allowActions"], says: (d) => onOff(d.allowActions) },
  alerts: { label: "Alerts", holds: ["alertOn", "alertAfter", "alertOver"], says: alerts },
  guards: {
    label: (d) => `${SERVICE_META[SERVICE_META[d.type].guards ?? d.type].label} behind it`,
    holds: ["guards"],
    says: (d) => integrationLabels(list)[guardedBy(d, list)?.id ?? ""] ?? "None",
  },
  offlineAllowed: { label: "Devices allowed offline", holds: ["offlineAllowed"], says: (d) => String(d.offlineAllowed ?? 0) },
  portsHost: { label: "Address of its published ports", holds: ["portsHost"], says: (d) => text(d.portsHost) },
  // The Inbound webhooks page's, and never asked about here.
  webhook: { label: "Inbound webhook", holds: ["webhook"], says: (d) => onOff(d.webhook?.enabled ?? false) },
});

// What a payload leaves out is sent as nothing, so emptying it is a change.
const LEFT_OUT = Object.fromEntries(INTEGRATION_FIELDS.flatMap((f) => f.keys.map((k) => [k, undefined])));

export const integrationShared = (list: readonly Integration[]): Shared<IntegrationDraft, IntegrationDraft> => ({
  fields: INTEGRATION_FIELDS,
  form: integrationForm(list),
  draftOf: (i) => i,
  sent: (d) => ({ ...LEFT_OUT, ...integrationPayload(d) }),
});
