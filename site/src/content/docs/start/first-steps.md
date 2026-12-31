---
title: First steps
description: The guided setup, then the handful of things worth doing in your first half hour with CtrlCenter.
---

## The guided setup

The first time you sign in, CtrlCenter walks you through five steps. You can skip any of them; everything's in the admin later.

1. **Location and time.** For the weather, the clock and the greeting.
2. **Your first apps.** Type or paste their addresses, one a line, with a name before or after one if you like (`AdGuard Home http://192.168.1.2`), or import them from [another dashboard](/start/moving-in/). They're seen by everyone who signs in; who sees each one is changed under **Apps**.
3. **Status and alerts.** Whether CtrlCenter checks your apps, and where it tells you one is down.
4. **Protect the portal.** Two-factor sign-in, for the admin.
5. **A theme.** You can change it whenever you like.

If you leave partway, the home page offers **Continue setup**.

## Then, in order

The admin is under **Admin portal**, in the menu at the top right (at the bottom, on a phone).

### 1. Set your own password

The password in `.env` is only a starting point. Set a new one under **My account → Sign-in**. From then on the one in `.env` no longer works.

### 2. Decide who sees your apps

**New apps are only for people who sign in.** If you open the dashboard signed out and it looks empty, this is why.

To show an app to everyone in the house without signing in, open it in **Admin → Apps**, go to **Visibility**, and choose **Everyone**. To change many at once, press **Select**, tick them, and use **Who sees them**.

### 3. Connect your services

In **Admin → Integrations**, press **Connect a service** and type its name, or what it does ("dns", "backup"). [Every service has a page here](/integrations/) that says where to find its key.

If you run TrueNAS, Portainer, Docker or Nginx Proxy Manager, connect it first. **Admin → Apps** then lists what it finds running, ready to add.

### 4. Get told when something breaks

1. In **Admin → Monitors**, turn on **Status checks**, if the setup didn't.
2. In **Admin → Alerts**, turn on **Alerts**, press **New channel**, and fill it in.
3. Open the channel and press **Send test**.

[Alerts on your phone](/start/phone-alerts/) goes through ntfy and Telegram step by step.

### 5. Arrange the dashboard

Open the home page, choose **Customize** from the menu, then **For everyone** at its start: **Just for me** changes only what you see. Drag cards to move them, and drag their edges to resize them, or select one for its toolbar, with a quarter, a third or half the width in one press. [More about boards](/guide/boards/).

### 6. Give the household its pages

The weather and the calendar are in the menu from the start, and Reading joins them once a board has a feed card. On **Admin → General**, set the **Weather** card's place, and turn on the **Media page** card to show what's new on Plex and Jellyfin and what's coming from Sonarr and Radarr. [More about the pages](/guide/pages/).

### 7. Invite your household

People don't need an account to open the dashboard, only to see what's shared with them. To add someone, open **Admin → Accounts & groups**, press **New account**, fill it in, press **Add account**, and send them the link. To check what they get, open their account and press **View as**; for someone who isn't signed in, press **View as a visitor** beside the board in **Admin → Boards & widgets**, or in the layout editor's **Board** menu. [More about accounts](/guide/accounts/).

## Find things quickly

- Press <kbd>Ctrl K</kbd> (or <kbd>⌘ K</kbd>) anywhere to search your apps, pages and settings.
- Every admin page has a **Help** link to the part of the guide about it.
