"use client";

import { useRef } from "react";
import { MAX_WEBHOOK_BUTTONS, SECRET_PLACEHOLDER, WEBHOOK_BUTTON_METHODS, type WebhookButton } from "@/lib/schema";
import { EmptyState } from "@/components/kit/states";
import { ChipGroup } from "@/components/ChipGroup";
import { Button, Card, TextArea, TextField, ToggleRow, fieldLabelClasses, subCardClasses } from "../ui";
import { isEnvReference, shownSecret, typedSecret } from "../integrations/integrationDraft";
import type { SettingsDraft } from "../settings/useSettingsDraft";

// Outbound buttons (#546): a request the admin defines and runs from the
// command palette ("run goodnight"). Each has a name, a method, an address
// (a credential: a stored one shows as "Stored", and typing replaces it) and
// a body. They save with the settings.
export default function ButtonsCard({ d }: { d: SettingsDraft }) {
  const { webhooks, updateWebhooks } = d;
  const buttons = webhooks.buttons;
  // Which buttons the server held an address for when the page opened:
  // emptying the field then keeps that one.
  const stored = useRef(new Set(buttons.filter((b) => b.url === SECRET_PLACEHOLDER).map((b) => b.id)));
  const set = (id: string, patch: Partial<WebhookButton>) =>
    updateWebhooks({ buttons: buttons.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const add = () => {
    const id = `button-${Date.now().toString(36)}`;
    updateWebhooks({ buttons: [...buttons, { id, name: "", method: "POST", url: "", body: "", confirm: false }] });
  };
  return (
    <Card
      title="Outbound buttons"
      intro={
        <>
          A request you run from the search, to start a Home Assistant scene or a script on another box: type &ldquo;run&rdquo; and its
          name. Like the integrations&apos; actions, buttons are an admin&apos;s, and need two-factor authentication on your own account, or a sign-in with a passkey.
        </>
      }
    >
      {buttons.length === 0 && <EmptyState inset title="No buttons yet" />}
      {buttons.map((b, i) => {
        const kept = b.url === SECRET_PLACEHOLDER;
        return (
          <fieldset key={b.id} className={`${subCardClasses} flex flex-col gap-4 p-4`}>
            <legend className="sr-only">{b.name.trim() || `Button ${i + 1}`}</legend>
            <TextField
              label="Name"
              maxLength={60}
              placeholder="Goodnight"
              autoComplete="off"
              value={b.name}
              onChange={(e) => set(b.id, { name: e.target.value })}
            />
            <div className="flex flex-col gap-1.5">
              <span className={fieldLabelClasses}>Method</span>
              <ChipGroup
                label={`Method of ${b.name.trim() || `button ${i + 1}`}`}
                size="xs"
                fit
                options={WEBHOOK_BUTTON_METHODS.map((m) => ({ value: m, label: m }))}
                value={b.method}
                onChange={(method) => set(b.id, { method })}
              />
            </div>
            <TextField
              label="Address"
              // It usually carries the receiver's secret, so it's kept like a
              // key: hidden, and left out of a backup without secrets.
              type={isEnvReference(b.url) ? "text" : "password"}
              autoComplete="new-password"
              placeholder={kept ? "Stored. Type to replace it" : "https://homeassistant.lan/api/webhook/…"}
              hint="Kept like an API key: hidden here, and left out of a backup without secrets."
              value={shownSecret(b.url)}
              onChange={(e) => set(b.id, { url: typedSecret(e.target.value, stored.current.has(b.id)) })}
            />
            {b.method !== "GET" && (
              <TextArea
                label="Body"
                mono
                rows={3}
                maxLength={4000}
                placeholder='{"scene": "goodnight"}'
                hint="Sent as JSON when it is JSON, as text otherwise. Empty sends none."
                value={b.body}
                onChange={(e) => set(b.id, { body: e.target.value })}
              />
            )}
            <ToggleRow
              label="Ask first"
              hint="For one that can't be undone, a reboot or a shutdown: it waits to be pressed again, and for you to confirm it's you if you haven't lately."
              checked={b.confirm}
              onChange={(confirm) => set(b.id, { confirm })}
            />
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => updateWebhooks({ buttons: buttons.filter((x) => x.id !== b.id) })}
              >
                Remove {b.name.trim() || "this button"}
              </Button>
            </div>
          </fieldset>
        );
      })}
      {buttons.length < MAX_WEBHOOK_BUTTONS && (
        <div>
          <Button type="button" variant="ghost" size="sm" onClick={add}>
            Add a button
          </Button>
        </div>
      )}
    </Card>
  );
}
