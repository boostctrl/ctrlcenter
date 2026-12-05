"use client";

import Link from "next/link";
import { CopyUrlField, useOrigin } from "./CopyUrlField";
import { Card, Hint, ToggleRow } from "./ui";
import type { SettingsDraft } from "./settings/useSettingsDraft";

// The read-only MCP endpoint (#547), on the API tokens page: its switch,
// off until turned on, its address, and how an assistant connects with a
// token. What a token's account can see is what the assistant reads.
export default function McpCard({ d }: { d: SettingsDraft }) {
  const origin = useOrigin();
  const base = (d.settings.siteUrl.trim() || origin).replace(/\/+$/, "");
  const url = `${base}/api/mcp`;
  const on = d.settings.mcp.enabled;
  return (
    <Card
      title="MCP endpoint"
      intro="Lets an assistant such as Claude read CtrlCenter: what's up or down and since when, past outages with their notes, the maintenance windows, and, with an admin's token, the integrations and the events their webhooks posted. It reads only; nothing it does changes anything."
    >
      <ToggleRow
        label="Answer MCP requests"
        hint="Off, the endpoint isn't there. On, it answers a personal API token only, and sees what that token's account sees."
        checked={on}
        onChange={(enabled) => d.setSettings((s) => ({ ...s, mcp: { ...s.mcp, enabled } }))}
      />
      {on && (
        <>
          <CopyUrlField label="Its address" ariaLabel="The MCP endpoint's address" url={url} />
          <Hint>
            Make a token under{" "}
            <Link href="/account?section=tokens" className="underline underline-offset-2 hover:text-ink-80">
              You
            </Link>{" "}
            (read access is all it needs), then add the server to your assistant over HTTP, with the token in an{" "}
            <code className="font-mono text-[0.92em]">Authorization: Bearer</code> header, in place of cct_… below.
          </Hint>
          <CopyUrlField
            label="For Claude Code"
            ariaLabel="The Claude Code command that adds it"
            url={`claude mcp add --transport http ctrlcenter ${url} --header "Authorization: Bearer cct_…"`}
          />
        </>
      )}
    </Card>
  );
}
