---
title: Alerts on your phone
description: Get a notification on your phone when an app goes down, with ntfy or Telegram.
---

CtrlCenter can message your phone when an app goes down and when it's back. Both ways here are free:

- **[ntfy](#ntfy)** is quickest. There's no account to make.
- **[Telegram](#telegram)** is best if you already use it.

CtrlCenter only notices an app going down while it's checking. In **Admin → Monitors**, make sure **Status checks** is on.

## ntfy

1. Install the **ntfy** app ([Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy), [iPhone](https://apps.apple.com/app/ntfy/id1625396347)).
2. In it, subscribe to a topic. Make up a long name nobody would guess, such as `homelab-7rk2mqx9`.

   :::caution
   Anyone who knows a topic's name can read what's sent to it.
   :::

3. In CtrlCenter, open **Admin → Alerts**, turn on **Alerts**, and press **Add channel**.
4. Fill it in, and press **Add channel**:
   - **Service:** Webhook
   - **Format:** ntfy
   - **Webhook URL:** `https://ntfy.sh/` and your topic
5. Open the channel and press **Send test**. It should reach your phone in a few seconds.

### Your own ntfy server

Use its address in place of `https://ntfy.sh/`. If it needs an access token, run this with yours:

```bash
printf 'Bearer tk_yourtoken' | base64 -w0 | tr -d '='
```

Then add `?auth=` and what it prints to the end of the **Webhook URL**.

## Telegram

1. In Telegram, message [@BotFather](https://t.me/BotFather), send `/newbot`, and answer its questions. It gives you a **bot token**.
2. Open your new bot's chat and send it any message. It can't message you until you do.
3. In a browser, open `https://api.telegram.org/bot<token>/getUpdates`, with your token in place of `<token>`. The number after `"chat":{"id":` is your **chat ID**.
4. In CtrlCenter, open **Admin → Alerts**, turn on **Alerts**, and press **Add channel**.
5. Choose **Telegram** as the **Service**, fill in the **Bot token** and **Chat ID**, and press **Add channel**.
6. Open the channel and press **Send test**.

For a group, add the bot to it and send a message there before step 3. A group's chat ID starts with `-`.

## Choose what it sends

Open the channel again:

- **What it hears** picks the events, and which apps they're about.
- **Quiet hours** holds some of them back overnight.

By default an alert waits for two failed checks in a row, so a short blip doesn't wake you. [More about alerts](/guide/alerts/), including email, Discord, Pushover and Gotify.
