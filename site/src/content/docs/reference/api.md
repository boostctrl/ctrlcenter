---
title: API
description: Read CtrlCenter from a script, Home Assistant or an AI assistant, with an API token.
---

## Make a token

An admin makes one under **My account → API tokens**. It's shown once, so copy it then. Send it with each request:

```bash
curl -H "Authorization: Bearer cct_…" https://home.example.com/api/status
```

A token sees what its account sees, and can't change settings. One made as **Read and act** can also run [the actions](/guide/integrations/#actions-from-the-page) you've allowed, and read Portainer's and your Docker hosts' container lists and logs, but only while its account has two-factor authentication on. Signing in with a passkey doesn't count for a token: it gets `403`.

A new token lasts 90 days unless you choose otherwise when you make it. For something that runs unattended, like the Home Assistant sensor below, choose **Never** or note when to make a new one: an expired token gets `401`.

## What you can read

| Address | What it gives you |
| --- | --- |
| `/api/status` | Each app's status now |
| `/api/status/history` | Each app's uptime |
| `/api/status/history/<app id>` | One app's uptime, response times and outages |
| `/api/apps`, `/api/bookmarks` | Every app and bookmark, private ones included (an admin's token only) |
| `/api/monitor` | Every integration's numbers (an admin's token only, like the two below) |
| `/api/monitor/<integration id>` | One integration's page |
| `/api/monitor/<integration id>/history` | Its readings over the last hour, or the last day with `?range=day` |

A token made as **Read and act** has these too, for an integration with [its actions](/guide/integrations/#actions-from-the-page) allowed:

| Address | What it gives you |
| --- | --- |
| `/api/monitor/portainer/containers?integration=<id>&endpoint=<number>` | The containers in one of Portainer's environments |
| `/api/monitor/portainer/logs?integration=<id>&endpoint=<number>&container=<container id>` | A container's latest log lines |
| `/api/monitor/<integration id>/logs?container=<container id>` | The same, for a Docker host, whose page has its containers |

`/api/status` answers like this:

```json
{
  "checkedAt": 1796688000000,
  "nextCheckAt": 1796688300000,
  "results": [
    { "id": "85b49535-e829-4356-8685-fef57bbeab56", "up": true, "status": 200, "ms": 41, "checkedAt": 1796688000000 },
    { "id": "0079e6d2-da5d-406f-a206-08b422d5e7f6", "up": false, "status": null, "ms": 5002, "reason": "Timed out after 5s", "checkedAt": 1796688060000, "downSince": 1796684400000 }
  ]
}
```

`checkedAt` is when the oldest of these results came in, and `nextCheckAt` when the first of the apps is checked again, both in milliseconds. A result's own `checkedAt` is when that app was checked; a push check has none. `id` matches the one in `/api/apps`. An app that's down has `downSince`, when its outage began, in milliseconds, once the background check has seen it go down. `planned` lists the apps in a maintenance window that nothing checks, when there are any.

That's an admin's token. Anyone else's gets the answer in words, with no code or reason: `"status": null` and an `answer`, such as `Working`, `Not responding` or `Unreachable`.

## In Home Assistant

This makes a sensor that counts the apps that are down, leaving out any under maintenance:

```yaml title="configuration.yaml"
rest:
  - resource: https://home.example.com/api/status
    headers:
      Authorization: !secret ctrlcenter_token
    scan_interval: 60
    sensor:
      - name: Apps down
        value_template: "{{ value_json.results | selectattr('up', 'false') | rejectattr('maintenance', 'true') | rejectattr('pending', 'true') | list | count }}"
```

In `secrets.yaml`, include the word `Bearer`:

```yaml title="secrets.yaml"
ctrlcenter_token: "Bearer cct_…"
```

## From an AI assistant

CtrlCenter speaks the Model Context Protocol (MCP), so an assistant can answer "what's down, and since when?". It can only read.

1. Turn on the **MCP endpoint** in **Admin → API tokens**.
2. Make a token.
3. Add it to your assistant. For Claude Code:

   ```bash
   claude mcp add --transport http ctrlcenter https://home.example.com/api/mcp \
     --header "Authorization: Bearer cct_…"
   ```

| Tool | What it tells the assistant |
| --- | --- |
| `app_status` | Each app's status, uptime, and when it went down |
| `incidents` | Recent outages, with your notes, and announcements |
| `integrations` | Each service's main numbers (an admin's token only) |
| `webhook_events` | Recent events from Sonarr, Radarr and Seerr (an admin's token only) |

## Without a token

These are open to anyone who can reach CtrlCenter:

| Address | What it's for |
| --- | --- |
| `/api/health` | Is CtrlCenter running? |
| `/api/status/badge/<app id>.svg` | A status badge, for an app everyone can see |
| `/status/feed.xml` | A feed of outages and announcements |

[More on badges and the feed](/guide/badges/).
