# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each release groups changes under **Added**, **Changed**, **Deprecated**,
**Removed**, **Fixed**, and **Security** (only the relevant sections appear).
The notes published with each GitHub release mirror that version's section
here.

## [Unreleased]

### Added

- **A lighter integration's card draws its last day** (#1441), once its first figure has moved and while nothing is wrong: Pi-hole's blocked share, a node exporter's CPU or SABnzbd's speed. The deck's *DNS queries* shows its last hour too.
- **Choose who sees each card** (#1235): *Who sees it*, in every widget's settings, keeps a card to members or to admins, and nobody else is told it's there. An older version [shows it to everyone](https://boostctrl.github.io/ctrlcenter/start/upgrading/#going-back).
- **A to-do list for the household** (#1438): add *To-do list* to a board for the shopping or the chores. Anyone signed in who sees the card adds to it and ticks things off, two at once too; a visitor reads it, and a kiosk shows what's left.
- **System stats can show more** (#1234): the load average, the CPU's temperature, the network in and out, and the uptime, each switched on under *Shows* in the card's settings.
- **Icons for a printer, a router or a lamp** (#1418): a search in the icon picker also finds Material Design Icons and selfh.st/icons, some 9,000 more. Homepage's and Dashy's `mdi-` and `sh-` icons come in with an import.
- **Every lighter integration has a page of its own** (#1442), as Sonarr and Unraid do: all its figures, each thing it checks in words, everything a problem is about, and the day's charts. Its card, tiles and alerts lead there, and *Open* on it leads to the service.
- **Alerts from AdGuard Home, Nginx Proxy Manager, Plex, Jellyfin and Seerr, and about the internet from UniFi** (#1443): protection left off, a certificate about to expire, an update waiting, a scheduled task that fails, requests piling up. Each is off until you turn it on.
- **See what permissions do before you save them** (#1404): with changes on *Permissions* you haven't saved, *View as a visitor*, or as a member, shows the site as they'd make it. Only you see it, and *Done* brings you back to them.
- **A story has a page of its own in Reading** (#1430): its text and its pictures, easy to read, when its feed carries them, and else the way to the original. *Next*, or J, goes on through the list you came from, whichever feeds are in it (#1501).
- **Gotify** (#1166), as a lighter integration: how long ago the last message came, and how many applications and clients it has. It reads when a message came, never what it says.
- **Sizes, dates and durations on an API card** (#1416): say what a value is, and it reads as a size, a speed, a percentage, a duration, a date, or how long ago it was. The cards you have stay as they are.
- **Ask search engines not to list your site** (#1421), in Admin → General, under *Site*. It's on for a new install, and an existing one stays as it is. The Security checklist says which it is once someone signs in from outside your network.
- **An editor can help with `config.yaml`** (#1422): with one line at the top of the file, VS Code and others suggest its keys, say what each does (#1525), and mark what CtrlCenter wouldn't read. The [reference](https://boostctrl.github.io/ctrlcenter/reference/config/#help-from-your-editor) has the line.
- **A mix-up in `config.yaml` is named** (#1525): *Admin → Overview* and the log say when two apps, bookmarks or cards have the same id, or a board names a card that isn't there, and where in the file.
- **Press a story to read it here** (#1431): on a feed card or in Reading it opens on its own page when its text can be read here, and on its site when it can't. *Open stories*, in Preferences, opens them all on their sites.
- **What's Up Docker** (#1415), as a lighter integration: how many containers it watches, which have an update waiting, and any it couldn't check. An alert can tell you of each new update; it's off until you turn it on.
- **Paperless-ngx** (#1419), as a lighter integration: how many documents it holds, how many wait in the inbox, how long ago the last one was added, and which imports failed, with an alert for those that's off until you turn it on.
- **Copy a theme as a link** (#1371): *Copy as link*, in the editor of a theme of yours, makes a link that shows it to whoever opens it on this site, and asks whether to put it on.
- **A story opens where you left off** (#1433), on the device you read it on, and a whole one says about how long it takes to read. A screen reader starts at its title, names a picture by its caption, and reads a table's cells with their headers.
- **FreshRSS** (#1419), as a lighter integration: how many articles are unread, how many feeds it follows and how long ago the last article came in. It signs in with the API password from your FreshRSS profile.
- **Navidrome** (#1419), as a lighter integration: how many people are listening and to what, by title, the songs in its library and how long ago it last looked for new ones. Any of its users can sign in, admin or not.
- **PeaNUT** (#1419), as a lighter integration, for the UPS your home lab is on: how full its battery is, its load and how long it would last. An alert can tell you when the power goes; it's off until you turn it on.
- **A board's sections in Admin** (#1313): a widget's *Placement*, in Boards & widgets, puts it in a section, new or not. The section's title is over its rows, to type over, with a menu to move it, have it start closed or take it apart.
- **A NAS's last day** (#1444): Unraid's page charts its CPU, its memory and each disk's temperature, and TrueNAS's its load, its memory and its disks'. With many disks, the five hottest are drawn. On Unraid, and TrueNAS before 25.10, a sleeping disk isn't woken for it.
- **What each container takes** (#1445): its CPU and memory, on Docker's page, and on Portainer's once actions are allowed there. *Sort by* lists the most of either first. The list doesn't wait for them, and stands without them where a socket proxy refuses them.
- **Choose where a Seerr request goes** (#985): once actions are allowed, each one waiting says which Radarr or Sonarr it goes to, and *Change* picks another, or another quality profile, before it's approved. *Approve* is still one press, and the request then says where it went.
- **What each stream takes** (#802): on *Streams*, and on Plex's, Tautulli's, Jellyfin's and Emby's own pages, a stream's quality, what it's converted to, whether in hardware or in software, and its bandwidth, as far as its server says. *Streams* adds the bandwidth up, and says how much leaves your home.
- **Whether qBittorrent gets the VPN's forwarded port** (#802): when it listens on another one, others can't connect to it and downloads can be slower. Gluetun's card turns amber for an admin, and its page and qBittorrent's say what to set.
- **Going back a version won't lose newer settings from here on** (#1459): a save keeps whatever this version doesn't know in `config.yaml`, where it is. *Admin → Overview* names each one, and says what a misspelled one was probably meant to be.
- **Go back to an earlier version of your setup** (#1413): *Admin → Backup* keeps the last ten, from before a change, an import or an upgrade, and says what going back would change. Accounts, passwords and permissions stay; who sees each board, app and card goes back too.
- **A container that keeps restarting is pointed out** (#1528), as one failing its health check is: in red on Docker's page and in an open Portainer environment, on their cards and in Admin's Overview. The containers alert covers it. One restarted once isn't called that.
- **A new version keeps your setup as the last one left it** (#1458), the first time it starts, under *Earlier versions*. If a newer version ran before the one you're on, *Admin → Overview* and the log say so, with [how to go back](https://boostctrl.github.io/ctrlcenter/start/upgrading/#going-back).
- **See a story's picture larger** (#1523): press one in a story and it's as large as the screen allows, with its caption. Turn the phone for a wide comic strip. *Close*, Esc or the phone's Back is back at the same place.
- **A video among the stories is marked** (#1501), in Reading and on a feed card, where its feed says it's one.
- ***Test feed* says where a feed's stories open** (#1501): here, in Reading, when the feed carries their text, or on their own site when it sends summaries.
- **New recovery codes for two-factor** (#915): *My account → Sign-in* says how many are left, and makes ten new ones in their place once you've confirmed it's you. Security channels are told.
- **The Status page says what's wrong inside an app that answers** (#1535), such as "1 download stuck", as its card on a board does and for the same people. It had the app as working, with no more than that.
- **What's down says what it's for** (#1535). The Status page and the wall screen say *Old NAS (Backups) is down*, with the app's subtitle, where one app is down and there's room.
- **Turn the wall screen's pages yourself** (#1534). Swipe across the ambient view, or tap its dots: a list or the favorites turn to more of themselves, anywhere else to the next panels, and it's held for two minutes. The shopping list could be over a minute away.
- **Find a group by its name in the admin search.** One of apps opens *Apps* showing that group, one of bookmarks opens *Bookmarks* at it, and one of accounts opens *Accounts & groups* (#1536).
- **An Uptime Kuma import says when an alert goes out here.** It waits for as many failures in a row as *Confirmations before down* says (#1536).
- **Another page on a board** (#1439): *Embedded page* shows a graph, a map or a page of your wiki in a frame, as tall as you set it. Admins set it up and tick what the page may do, and a page that won't be framed says so.

### Changed

- **API tokens read what the API page lists, and no more** (#1436). An app's push address stays on the site's own pages, and restoring a backup answers with what it left out. An integration whose id is `portainer` can be read too.
- **Members can have what's coming up on Sonarr and Radarr as a list** (#1487), on a card an admin has opened to them: those who may see the same episodes and films on the calendar. A visitor gets the card's figures. An episode has its name there too.
- **Every page starts in the same place** (#1426): Status, Weather, the calendar, Reading, Media, My account, Notifications and the Help share their margins and the size of their title, on a phone and on a wide screen.
- **Some 800 more icons to pick from** (#1370): those the icon set has only as a PNG, such as Ghost, Code Server, Organizr and Wireshark. An app named after one gets it, in setup, an import and discovery too.
- **Sonarr's and Radarr's cards say when downloads are stuck** (#1475), and so do the Overview and *Needs a look*. An app's card can show how many, with the queue, what's missing and the free space (#1486).
- **An app's figures are easier to set up and read** (#1486): the editor shows what each says now and lets you order them. A card says why its dot is amber, so does a favorite, on a phone too, and a folded group counts those that need a look.
- **What's empty says what to do next** (#1427), in one card with its button, on every page and in the admin's lists. What's still loading keeps its room, so less of a page jumps as it comes in.
- **More of what's wrong is said where you look** (#1482): a crashed VM turns Unraid's card red and can alert you. Uptime Kuma names what's down, an alert about several says which is new, and Proxmox VE's card says no backup ran in a day, with that alert on.
- **Admin → Apps stays still as it opens** (#1427): what was found on your servers is one line that says what's there, and *Show* lists it. It pushed your own apps down a second or two later. Admin → Security (#1527) and the Integrations list stay put too.
- **The Streams page lists what Emby plays** (#1482), by title, and says when two integrations read one server. The lines over the Integrations page say they're the last hour's.
- **The calendar says what it isn't showing** (#1476): a day tells you what a switched-off calendar has on it, and its forecast is for your own place. A wide month card lists what's next beside the month, and says which color is which.
- **A wall screen's week says the chance of rain** (#1476), and a tablet shows a Portainer or TrueNAS container's name in full.
- **An app's status page is shorter on a phone** (#1477), its uptime a line for each range. The tabs in Boards & widgets say which boards are empty and which only admins see.
- **A wide Media card with one or two titles** (#1478) gives them its width, in place of a poster at one end.
- **qBittorrent's page opens on its torrents** (#1475), before the charts, when one has failed or stalled, and keeps the order you pick.
- **An import says more about checks** (#1474): which app a monitor is already here as, and which of the apps it left alone have another check and which have none. The *Application URL* of an inbound webhook is now *Address to open*, as an integration's is.
- **Connecting a service by its container's name asks where *Open* should lead** (#1474), as your browser may not reach that name. *Address to open* also says when two of your apps share the service's name, so *Open* leads to neither.
- **Monitors lists what's down first** (#1479), and a name shared by two cards says which is which on *My board* and *Boards & widgets*: *Weather, now* and *Weather, 7 days*. On a wall screen, Tab reaches the way out before the cards.
- **A tall sun, moon and holidays card lists up to six holidays** (#1261) on a large screen. Its times name their clock where that can't be the place's own, its settings say when no place is chosen, and a kiosk says how much of the moon is lit.
- **A board template shows its cards before you make the board** (#1294), says whose calendar it takes, and asks who sees Media's tiles. On *Boards & widgets*, the widgets on no board have a list of their own, and *Remove all* clears it.
- **A pinned app you hide keeps its pin** (#1481): it leaves your favorites while it's hidden, and *Show*, or *Back to the site's layout*, puts it back among them. A card's settings in the layout editor end with *Close*, beside the editor's own *Done*.
- **The theme builder says more** (#1371): that the site's look changes by day and night, and which scene a theme came with, as Admin's theme editor does now too.
- **Moving in from Homepage** (#1419) also brings its Gotify, What's Up Docker, Paperless-ngx, FreshRSS, Navidrome and PeaNUT widgets, and says what's left to add where Homepage signed in another way.
- **A long board takes fewer steps to arrange** (#1313): a card's *More* sends it straight to the top or the end, and copies several at once. On an upright tablet, what phones leave out is beside the phone, in a drag's reach.
- **More problems say what they're about** (#1442): Prowlarr's failing indexers, SABnzbd's warnings, Syncthing's errors, the disks Glances finds nearly full and why Speedtest Tracker's last test failed, on their cards and in their alerts. Only an admin is told which.
- **An integration's name in the search leads to its page** (#1442), with its settings next in the list. *Sonarr API key* still opens those at the key.
- **An app that's down says so in words** (#1486): *Down*, or *Maintenance*, on its card, in place of what the app is. During its maintenance, one that still answers or isn't monitored (#1527) says that too, to anyone signed in. A phone's favorites have the same words, and their dots.
- **The icon picker finds an icon by its words in any order** (#1418), together or apart: "light bulb" as well as "lightbulb". It shows each icon's whole name, and the likeliest first.
- **A new app has the icon of its name** (#1370): add one by hand, call it Plex, and it's Plex's, unless you pick another or a letter. A bookmark's is the same. One you already have keeps its letter, and its editor offers the icon.
- **Every stream is listed** (#802), up to 50 a server, on *Streams* and on the media servers' own pages, behind *Show all*. They stopped at the first six, or ten of Emby's. Emby's say why one is converted too.
- **Removing a widget in *Boards & widgets* can be undone** (#1527), and so can *Remove all*: *Undo* in the message puts each back on its boards, with its settings and who sees it.
- **An API card can count a list** (#1518), such as how many products are due: when a path reaches one, *Test* says so, and *Add .length* shows the number in place of the list's JSON. The examples under a value have it, and how to take one item.
- **Find a service to connect by typing** (#1505) its name, or what it does, such as "dns" or "backup". For one that isn't listed, it offers a card that reads its API, or a form to ask for it. The search takes a service's name too.
- **The Help leaves an admin's passages out of *Your account*** (#1535) for everyone else: API tokens, an assistant over MCP, and what an admin confirms with a password. A member's page is about their own sign-in.
- **Undo after *Forget the wall screen*** (#1534): one tap by mistake, beside the way back, and only the address that set it up brought the wall screen back.
- **Confirm it's you asks for one thing, and says what for** (#915, #960): with two-factor on, a code from your authenticator, not the password and then a code. Turning two-factor off takes one code, where the second was refused. Ten wrong codes in a day sign you out.
- **Security channels are told of a new passkey, and of an export with secrets** (#960): either is a way back in for whoever did it.
- **An admin's status line says when an integration needs fixing** (#916), or hasn't answered for five minutes, on a board and on the Status page, where it said *All systems operational*. Nobody else is told.
- **The wall screen says how to leave** (#1534) once it's been touched a few times to no end, or a corner's been let go too soon: hold any corner for three seconds.
- **Search finds where you sign in** (#1535), for a member: *password*, *two-factor*, *recovery codes*, *passkeys* or *sessions*. The file of recovery codes says whose they are, in its name too.
- **An alert channel says what *Security* tells of**, under *What it hears*: sign-ins from a new address, wrong passwords, changes to how somebody signs in, exports with secrets and actions turned on (#960).
- **What's red says *Needs an admin*** to anyone who isn't one (#1535), on a board, the wall screen and the Status page, where it said *Needs fixing*. The app may work for them all the same.
- **Integrations' *Problems* lists the red ones first** (#1539), the ones the status line counts, and says how many are only worth a look.
- **A wall tablet keeps *Back to the wall screen* in sight** down a page (#1534), such as the day a calendar entry opened, where it went off the top.
- **An app that's down leads to its status page from its tile** (#1535): press *Down* there for since when, and its past outages. The rest of the tile still opens the app.
- **An import says what it brings back before you confirm** (#1413): the accounts, what changes in who sees what, and the services whose actions it turns on. Each import is in *Recent activity* on the Security page.
- **TrueNAS's tile says how much is free to whoever sees it** (#1484), as Unraid's does. Set to *Everyone*, it gave a visitor only the number of pools.
- **The Help in shorter passages** (#1545): weather, status, calendar, Media and Reading have a section each, as do the site's themes and fonts, each in the Help's search and in *On this page*, which a phone has too. Long paragraphs are lists.

### Fixed

- **A service that's off no longer fills the server's log** (#1497): it's said when it stops answering, once an hour while that lasts, and when it's back. One that answers with an error, which went unsaid, is said too, as are feeds, calendars, the weather and alert channels.
- **Tautulli's and Gotify's icons show again** (#1370), and those of 15 others whose drawing a browser couldn't use, in place of a letter.
- **Reading, and a feed card with pictures**, no longer keep an empty column where none of a feed's pictures load (#1257).
- **A theme with a picture shows it** (#1480): on its tile, in Admin and in everyone's Look, and in its preview in Admin, around the sample card. A new theme says the number it gets where its name is taken, and, signed out, your settings say a change is kept.
- **A pin or a change of units your account hasn't had yet shows from the start of the next page** (#1362), not a second late. And a first pin made on your phone no longer moves a board while you're using it on another screen.
- **Moving visitors to *Themes only* keeps the theme they have on** (#1371), where it's one of the site's. A look of their own waits: they're asked before it goes, and a theme picked for dark no longer takes light's. A settings card stays still under the pointer.
- **In the board editor**, *Hide on phones* is whole at large text, on its row, under the card's name. The next card's name no longer covers the keys listed under a picked one. After a finger's drag they no longer show, and arrow keys move that card (#1313).
- **A chart of the last 24 hours ends at the figure above it** (#1442), on an integration's page, not at an average of the last quarter of an hour.
- **A change to a board is on an ambient wall screen within a minute** (#1235), a card you've just kept to members among them. It took up to ten.
- **qBittorrent's page counts every torrent in its rings** (#1475), where past 200 they added up only those it lists. One that failed is always among those.
- **The deck's *DNS queries* says when a server isn't answering** (#1441), and counts those that do, as *Downloads* does.
- **An integration's name is whole at the top of its page** (#1442), where a phone cut *Nginx Proxy Manager* short.
- **An integration disconnected in one tab**, then saved from another that still had it, comes back with an empty key. It kept the dots shown in place of its key as if they were one.
- **A chart's scale** says 1 TiB, not 1000 GiB, and leaves out a middle it would round, such as 0.3% for 0.25% (#1442).
- **Leaving a wall screen that has nothing for visitors** (#1235) leads to the home page, not to "Page not found".
- **A very short card keeps to its own height** (#1500). With a link beside its title, it ran over the card under it on a phone.
- **An ambient wall screen's line about the moon** no longer ends in a dot with nothing after it (#1261).
- **Three warnings are amber, as the rest are** (#1521): a change that hasn't reached your account, in *My account*, and an Applications card whose filter finds no app. They were as gray as the words beside them.
- **An app or a bookmark that no card shows says so** (#1521), and what to do about it: as you add it, by its *Group* in the editor, and on its row. One added with no group could be on no board, without a word.
- **A long text on an API card stays in its card** (#1416) at every width, whole up to 300 letters, where it was cut at 80. It ran out under the next card, and a phone's page slid sideways. An ambient wall screen cut it to five words.
- **An API card keeps to the height you give it** (#1416), the rest a scroll away. A short one ran over the cards above and below it, and a tall one left a gap.
- **Boards & widgets keeps the keyboard's place** (#1313) as a widget is shown, hidden or removed, and a reload stays on the board you had open. A message with *Undo* stays while the pointer or the keyboard is on it. A long name is whole on a phone.
- **A list on an API card says how many more it has** (#1416) than the ten it shows. An ambient wall screen counts them all, where a longer list read 10, and past four figures says how many more there are.
- **An alert about several problems says each one once** (#1419). On ntfy, Gotify, Pushover and Apprise, one with a long title had them in a line of text and again in the list under it.
- **TrueNAS's chart of its apps no longer drops to none** when TrueNAS doesn't list them for a moment (#1444).
- **TrueNAS 25.10's page shows its disks' temperatures at a plain http address too** (#1444), where it had none.
- **An image run as another user** (`user:` in Compose) no longer logs an error about its cache as the weather is first read (#1524).
- **An open Portainer environment's containers keep up with the page** (#1445): one stopped elsewhere stayed "Up 2 hours", with its *Stop*, until the environment was opened again.
- **Removing a group says what's shared with it and with others too**. With only that, it said nothing was shared.
- **A finger reads the charts on an integration's page** (#1444): tap one, or drag along it, for the figures at that moment. Only a mouse and the arrow keys could.
- **A chart of the last 24 hours says that each point is an average** (#1444), and gives the day's true peak, and when it was, where the line hides it. A CPU at 100% for two minutes was a peak of 31%.
- **While a service doesn't answer, its charts no longer give their last figures as the ones now** (#1444), beside a page that says it couldn't refresh.
- **One press decides one Seerr request** (#985), on its page and in the search: the next took the place of one just approved, so a second press approved that too. On the page each stays put, and says what came of it, or who decided it in Seerr first.
- **Seerr's page says how many more requests wait** (#985) than the 20 it lists. On a phone, *Approve* and *Decline* are under a request's title, which had room for a few letters a line beside them (#1531).
- **An action that isn't answered in time says it may have been done** (#985), where a page said it hadn't been.
- **Streams counts only the servers it can read** (#802): one that stopped answering went on with its last streams, as if they were playing now. The page names it, why, and when it was last read, and has the *Live* mark its neighbours have.
- **Gluetun's page says when it couldn't read the forwarded port** (#802), and which route its key needs, where it said that none was forwarded. It names each port when there are several.
- **A stream's whole title shows on a phone** (#1531), an episode's name included, which came last and was cut off. Tautulli's *Plays per day* no longer draws every other day over the dates.
- **An admin with no two-factor authentication is told a service's actions wait for that** (#985), where its page said to turn on what was on.
- **Replacing the key that encrypts stored passwords** no longer loses the password of an integration CtrlCenter couldn't read, as after a slip in the file (#1459).
- **A key held in a variable that isn't set** (#1506) no longer reads as a missing or refused key: *Test connection*, the service's card and its page name the variable. A service found on your server can be connected with its key in one, too.
- **A board you're editing while CtrlCenter updates stays open** (#1468): a card's settings, opened for the first time then, took the whole page to an error that *Try again* didn't clear.
- **Closing a dialog keeps your place with the keyboard**: after *Confirm it's you*, a password's or a calendar entry's, the focus went to the top of the page.
- **By keyboard on a phone, the row you're on stays in sight** (#1527), where a message at the foot of the page could cover it, or in Admin the bar at the top.
- **Saving an app, a bookmark or an integration no longer undoes what somebody else changed in it** (#1529) since you opened it. Where you both changed the same field, the editor shows both and you choose, and one that was deleted meanwhile can be added again.
- **Undo puts a deleted app or bookmark back as it was stored** (#1529), with what somebody else had changed in it. It brought back the copy your page had.
- **Closing an app's editor closes it** where a link had opened another's first: the first one opened again, every time.
- **An icon that shows is no longer said to be missing**: an app's *Icon* could say none by that name was found, beside the icon, where it has a dark or a light version.
- **The keyboard can scroll what a service answered** under *Test* in an API card's settings: only a mouse or a finger could.
- **An API card's settings stay on a phone's screen after *Test***: a long line in what the service answered pushed the form off its side.
- **An API card with no address yet says so**, not that its URL must start with http, and what *Test* came to is read out to a screen reader.
- **The setup, opened again after its apps step**, says how many apps are there, and an address that's there isn't added a second time. A name in brackets after an address loses them, and alerts offer Discord, Slack and ntfy before a plain webhook.
- **A sign-in that's refused says *Wrong username or password***, aloud to a screen reader too, with the password selected for the next try, as a wrong two-factor code is. A member's welcome no longer comes back at each sign-in once they've left it on a phone.
- **A new announcement that ends before it starts isn't added**, with a word on its times. A maintenance window like it was, and held no alerts. *Post an incident*, under an outage, starts with the app's name and when it went down.
- **A backup with secrets in it says so** in its file's name, and importing one says which kind it is: with its passwords and keys, or without. The two looked the same.
- **The Security checklist names the calendars signed-out visitors can read**, and says HTTPS comes before a public port too. A failed test alert says what *HTTP 401* or *404* means. An account's *What they see* says where that's changed.
- **An uptime strip's first day starts at its first check**: a bar from before it could be red, or green. An import says when a DNS check stays apart from the app at its address, and *Move*, with no group written, reads *Take out of groups*.
- **A phone's weather page says the chance of rain for each day of the week**, as a wider screen's and the calendar do. The calendar's folded list there says what it counts: *Showing all 6 calendars*.
- **Closing an editor after *Skip to content* goes back to the row it was opened from**: the keyboard went to the top of the page.
- **Searching for one of your own settings lands on it**: *location* or *text size* left the keyboard on the search. From My account itself, a search for another section did nothing.
- **More by keyboard**: the arrows move through the site's menu, where they scrolled it away. Enter picks the first city found. In the layout editor, wider and then narrower are two steps to Undo.
- **Two-factor can be set up on a phone**: *Activate* was off the foot of an iPhone's screen, with no way to scroll to it. Any dialog taller than the screen scrolls now.
- **A torrent stays where it is while you act on it**, on qBittorrent's page: paused, it went down the list from under your finger, and the next press was another's.
- **"Streams", "downloads" and "requests" find their pages** in the search, for an admin: they offered a search of the web.
- **Tautulli's history says which season and episode** was watched, as its streams do, and Gluetun's page says when no leak is seen, and that it watches qBittorrent alone.
- **Searching for "wifi", "internet" or "down" finds Status**, and any announcement there that has the word. Help's search goes by what a question is about: "something is down" found nothing on Status.
- Status no longer puts "Other" over its list when no app is in a group.
- The welcome's *Continue* stays in sight on a phone, whose themes ran three screens on before it.
- The wall screen lights up for a minute when it's touched at night: it stayed dim under the finger of whoever came to read it.
- The security notification for actions turned on starts with the service's name, which a phone's lock screen left out, and says who did it.
- **What an import's preview noted is said again once it's in**: what works differently here, and what to do by hand, went with the preview. A monitor that was paused isn't counted among the checks.
- **A passkey signs you back in when your session ends under what you're editing**: *Your session ended* asked for the password alone, which an account without one doesn't have.
- A theme put on in *My account* while the page follows the device's mode says on its tile that it's on in light or dark mode only, with a button for the other: it was gone in the evening.
- The app editor and *Who sees them* say that a service's card stays on a board when its app is hidden: "hidden everywhere" had left that out.
- The Calendar page left open on a tablet stays as it is while CtrlCenter restarts, as boards do: it went to the browser's own error page.
- **A change made while the server restarts is saved once it's back.** Admin's pages, a board's editor and a card's settings said "Couldn't save", and the change waited for the next one, or for *Save now*.
- **"Saved" stays in sight on a phone.** In the editor of an app, a bookmark or anything else in Admin it was at the foot of the form, far below the field you had changed. It's at the foot of the screen now, with *Close*.
- **Tab works in a question asked over another**, as *Confirm it's you* is over *Change password*. It went back to the first field at each press, so the buttons couldn't be reached from the keyboard.
- **Too many attempts says how long to wait**, wherever a password or a code is asked for, where *Try again later* said nothing of when. The welcome says when the password you were given is wrong.
- **Security channels hear that two-factor was turned on**, as the Security page says they do. Turned off by an admin for somebody else, it's their name that's given.
- **A session that ended is asked about on *My account* too**: changing your display name or your notifications said *Unauthorized*, with no way to sign in. The code comes after the password there, with the cursor in its field.
- **A paused monitor from Uptime Kuma** no longer comes in with a note on how often it's checked, beside the one that it isn't.
- **An editor no longer says *Saved* under a number it won't take.** Its foot says what's wrong, and closing it says what the field was set to (#1536).
- **An editor closes when you go back to its list**, by *Apps* in the sidebar, say. It stayed open with nothing in the address, and closing the next one opened it again.
- **The number of sessions beside *Sessions* on your account** goes down as you end them, and a phone's *Sign out* buttons keep to one line.
- ***Test feed*'s answer goes once you change the address** it was about, for a news feed and a calendar.
- **A day in a phone's agenda** no longer breaks between the month and its number, and the buttons on *Boards & widgets* stay together where they take two lines.
- **Importing a file that isn't a CtrlCenter backup** is refused before anything's asked. Any other JSON file was taken for an empty backup, and emptied the site.
- **A webhook button whose address names a variable that isn't set** says which, and isn't sent. It was sent without it, and said it was done.
- ***Found on your servers* says when you have an app of the same name** at another address, so *Add* doesn't make a second by mistake.
- **Testing a calendar or a feed says why it couldn't connect**, as an integration's test does: the name isn't found, its certificate isn't trusted, or nothing answers there. It said only that it couldn't.
- **An announcement for the coming week is always on the calendar's card** (#1535), when it's a list. It was there only among the next five things.
- **A story's picture is held to its own feed's address** on a card with several feeds, not to any of theirs.
- **A feed or a calendar that sends CtrlCenter on to another host** is followed onto your network only from an address on it: a private one, Tailscale's, or a name only a network has.
- **An address with a name and password in it** is said to be that, where an integration, a calendar, a feed, an app's check, an alert channel or a webhook button can't use it. It said only that nothing answered.
- **Importing a backup without secrets** fills a stored password in only where the file has the service at the address it's at now, and names those to enter again.
- **A new group's name isn't lost when you reload as you type it** (#1532), in an app's or a bookmark's editor.
- **Customize says what My board does** (#1439): you choose its cards and their order there. It said you could resize them.
- **A backup that can't be imported says what's wrong with it** (#1413): the app or card it's about, by name, and in plain words. One from a newer version says to upgrade.
- **TrueNAS's tile counts every pool** (#1484), and adds up what's free in all of them, where it stopped at eight. A full pool says 0 B free, where the free space was left out.
- **An API token that's expired or revoked gets a 401 from the status addresses too** (#1436), as the API page says, where a script went on with a visitor's answer.
- **An action its service didn't confirm in time is in Recent activity** (#1530), as *not confirmed*: a container slow to stop may be stopped all the same.
- **Signing back in to save a change says when it's somebody else's account** (#1020), through a sign-in provider too, and saves nothing as theirs.
- **A large or unusual file is read in a moment** when you import from another dashboard (#544).
- **A theme put on for the look you're not in says so** (#1546), on its tile and above the themes: *For dark mode. You're in light.* It was saved, and your pages stayed as they were.
- **An incident says since when on the Status page** (#976), where it has a start and no end, as one posted from an outage does.
- **Small things in Admin** (#1547): *invite someone* and *mute alerts* find their settings, an alert channel's failed test goes once its address is changed, and an Uptime Kuma import says what to do about a check whose address redirects.

### Security

- **An admin's browser no longer asks jsDelivr for the icon picker's list** (#1370): the server does, as it does for the icons, and a page may no longer connect there.
- **A member whose email code can't be sent is told to ask an admin**, and the reason is in the server's log.
- **A webhook button follows a redirect only on its own host**, as an integration does, and says so when it's sent to another.
- **`${CONFIG_KEY}` and `${CONFIG_KEY_PREVIOUS}` read as nothing** in an integration, an API card and a webhook button, as `${ADMIN_PASSWORD}` and `${SESSION_SECRET}` do.
- **An app or bookmark marked `private: yes` in `config.yaml` is private**, as is one with a value CtrlCenter can't read: a board already was. Only `false`, `no`, `off` or no `private` at all shows it to everyone.
- **Entering a password or key asks you to confirm it's you**, unless you have in the last ten minutes, in the forms of integrations, calendars, API widgets and webhook buttons.
- **"Confirm it's you" asks for your authenticator's code** (#915) where your sign-in provider doesn't say it asked for a second factor, as signing in does.
- **A sign-in answers the same, and as soon, whichever name is typed** (#423).
- **The config's key file is made its owner's alone at every start** (#408), as `config.yaml` is.
- **Security channels are told of an imported backup** (#960), and of going back to an earlier version.

## [3.10.0-rc.1] - 2026-12-30

This week is about who sees what, and seeing at a glance what needs you.
*Permissions* says what visitors, members and each group get to see. A new card
lists whatever is down or worth a look, an app's card can show its service's
figures, and Home Assistant's sensors go on a board. An app can be checked at an
address of its own, Proxmox VE can tell you when a day passes with no backup,
and Sonarr and Radarr when a download gets stuck.

Before going back to 3.9 from here, see
[Upgrading](https://boostctrl.github.io/ctrlcenter/start/upgrading/#going-back):
what you changed under Permissions, and the libraries you left off the Media
page, don't carry back.

### Added

- **Choose what people see, not only who gets it** (#1183): *Permissions*, in Admin → Accounts & groups, says whether visitors, members or a group see a service's counts, its health, what's playing, and the calendar, reading and Media pages. Nothing changes until you change it.
- **Weeks can start on Monday** (#1408), on the calendar page and a calendar's month: for the site, in Admin → General, and for yourself, in Preferences.
- **Check an app at an address of its own** (#1406): open it through your proxy, and check it where it runs. Set *Address to check* under an app's Monitoring; Homepage's, Dashy's and Uptime Kuma's come in with an import.
- **Apps can open in the same tab** (#1407), with bookmarks and searches of the web: for the site, in Admin → General, and for yourself, in Preferences.
- **Start on My board** (#1219): once you've made one, it's among the choices for *Start board*, under My account → Your dashboard, and the site's address opens it.
- **Hear when a day passes with no backup** (#1357): a Proxmox VE integration can alert you when none has run, as after a job was switched off. It's under *Alerts*, off until you turn it on.
- **Hear when a download gets stuck** (#1398): Sonarr and Radarr can alert you to one that failed or can't be imported, once it has stayed that way for 15 minutes, or as long as you say.
- **The Status page has 7 days** (#1256), beside 24 hours and 30, as an app's own page and a badge do. The days you pick there stay through a reload and on the app's pages it opens, and a status card's row opens one over the card's own.
- **A card of what needs a look** (#1230): one list of what's down, can't be reached or is worth a look, across your apps and integrations, the worst first. Only admins get it until you say otherwise.
- **Home Assistant's sensors on a board** (#1233): a card shows up to 12 entities you pick, such as a temperature, a door or a lock, as they are now. It only reads them, and only admins get it until you say otherwise.
- **Keep a library off the Media page** (#1151): *Choose libraries*, under each Plex and Jellyfin that feeds it in Admin → General, leaves out the ones you untick, such as home videos.
- **An app's card can show its service's figures** (#1231), such as what Sonarr imported this week, from its integration: pick up to four, and who sees them, under *Figures* in the app's editor. Its dot turns amber when the integration needs a look.
- **An integration's card can be a list** (#1232), under *Shows* in its editor: what's playing, for whoever may see that, and for admins what's coming up, Proxmox VE's nodes and guests, Unraid's disks, or the containers that are stopped or unhealthy.

### Changed

- **Monitors can add a check** (#1359): *Add a check* opens a new app on how it's checked, as a push check needs no tile or address.
- **The board editor says what a visitor won't see** (#1250): a card's tag counts the apps and bookmarks that aren't for them, or for members on a board of theirs. *View as a visitor* is in Boards & widgets too.
- **An admin's search finds a kind of card** (#1256): *status card*, or *uptime card*, leads to what the Help says of it. For anyone who signs in, *my board* leads to where they make one.
- **An integration's Open leads to your app for it** (#1409), and so do the links on its page, not to the address CtrlCenter reads, which may be a container's name. *Address to open*, in its settings, sends them anywhere else.
- **A lighter integration's alert waits out what passes by itself** (#1162), such as a check that failed once or a server restarting: two minutes, or as long as you set under *Alert after*. Its card is red at once, as before.
- **A lighter integration says which one is down** (#1160): the server, check, target or drive is named on its card, the deck and in its alert, for admins alone. Test connection names a node exporter's machine, and says when it can't see its disk.
- **Prowlarr's failing indexers are worth a look, not red** (#1081), and send an alert once they've lasted ten minutes. Lidarr's card says when downloads may be held up, and its week counts in the deck's *Library*.
- **Emby and Audiobookshelf tiles say what's playing** (#1177) to those who get that on Plex, Jellyfin and Tautulli: the titles, never who's watching or listening. An admin's card says it too.
- **An Unraid read over plain http is flagged** (#1357) on the Security checklist and the Overview, as a TrueNAS is: its API key crosses your network readable.
- **The deck's *Downloads* shows its last hour** (#1357) for every download client, as its other totals do. It did with qBittorrent alone.
- **What an alert channel missed goes out as one message** (#1364) once it works again, or as few as hold it all, a line each with when it happened. A single alert still goes as itself, and a Generic JSON webhook still gets each alone.
- **What needs a look comes first** (#1398): an errored or stalled torrent on qBittorrent's page, where a phone now shows the list above the charts, and a stuck download on Sonarr's and Radarr's.
- **Choosing a role or group shows what it would give someone, and waits for a Save** (#1195): choosing Admin to see what they'd see used to make them one at once.
- **Empty boards are easier to spot** (#1343): an admin's menu marks them, and those only admins see. A wall screen says so in the middle, an ambient one under the date, and a new My board says what goes on it.
- **A card with a set height says there's more in it** (#1256): its rows fade at an edge there's more past, which has a small arrow on it. A wall screen says how many more.
- **A calendar's card leads to the day** (#1248): press anything on it to open its day on the calendar page, or the episodes it says it leaves out (#1476). Each calendar has its colour from there, a month's dots too, and a taller week lists more to a day.
- **A weather card's days have their chance of rain** (#1252), as the calendar page's do now (#1476), and today's high and low are said once. Several cards for one place ask for its forecast together.
- **Sizes say what they're counted in** (#1134): GiB and TiB where the figure is counted in 1,024s, as it always was, and Unraid's array and disks in GB and TB as Unraid shows them. An 18 TB disk read 16 TB there.
- **Closing a new theme offers to save it** (#1393), and so does pressing another; saved, its editor stays where it is. A wallpaper's address with no picture says so. In Admin, anything new can be added from the question about leaving it, and a new theme needs a name.

### Fixed

- **An open board stays on screen while CtrlCenter can't be reached** (#1488), as when it restarts for an update or the Wi-Fi drops. It left for the browser's own error page, and a wall tablet stayed there.
- **My account says once, on a phone, that a change is saved** (#1393), and on a computer its sections stay in sight beside a long one.
- **A changed check is marked at once** (#1342), on the Status page, a status card and a badge, where the old one's figures stayed beside the new one's state until it was next checked. An app's Outages say which an earlier check found.
- **The keyboard keeps its place** when what you pressed goes away: the next app has it as one is unpinned, in Favorites and My account's list, and the next row of a settings list as one is removed or moved to an end of it.
- **A wall screen writes a share as the cards do** (#1233): "56%", where it had a gap before the sign.
- **A stream being transcoded is no longer something wrong**: Plex, Jellyfin and Tautulli turned red, and led *Attention needed*, whenever every stream playing was.
- **A card written by hand with too much in it, or an address that isn't one, no longer keeps other cards from being saved** in the admin.
- **A Gluetun tile names the client it guards as the Integrations page does**: "qBittorrent 2", where a board without the first said "qBittorrent".
- **Sonarr's and Radarr's cards count all that's coming up**, not the first six, and leave out the films you have. One whose history or calendar can't be read says so (#1081), where it was "0 this week".
- **A push check's status page says when its last ping came** (#1359, #1479), how long ago that was, and when the next is due, to admins, as Monitors does.
- **A wall screen dims by the clock it shows** (#1152), not the tablet's own when another time zone was chosen on it, and the keyboard's way off it no longer covers the clock.
- **A wall screen opened while you're signed in shows the site's 12- or 24-hour clock and units** (#1260), as the tablet will, not your own, and anyone's search finds Preferences by *clock* or *24-hour*.
- **A wall tablet left on Help or its settings goes back to its board** (#1256) after ten minutes, as it does from the calendar and the Status page.
- **A wrong address isn't taken for a quiet service** (#1489): Plex, Jellyfin, Seerr, Sonarr, Radarr, Portainer, TrueNAS, AdGuard Home and Gluetun had a card of zeros, most with a green dot, when something else answered there.
- **A film out today stays among what's coming up in Radarr until your day ends** (#1485). West of London it left in the evening, at 7 PM in New York.
- **Sonarr's and Radarr's pages show a large library**, of about a thousand titles or more, where they said the service didn't report it.
- **Their queue is told right** (#1398): not "empty" when it couldn't be read, a season that's one download is one row, one matched to no series or film is listed, and what's stuck has no "1m left".
- **An integration's Alerts say again when its inbound webhook passes on the same news** (#1398).
- **A message with a long name in it stays on a phone's screen** (#1096), rather than running off its edge.
- **A long app name is read whole on the Status page** (#1343), on a tablet and a phone, and View as has its boards and pages on rows of about the same width.
- **A card of apps or bookmarks with a set height** (#1256): folded on a phone, it takes only its heading's room, its tiles' shadows aren't cut to a gray box, and Tab brings a whole tile into sight.
- **The Status page answers when you ask it** (#1395, #1222): Refresh says whether anything is newer and when the next check is, and a phone's list says since when an app's uptime counts.
- **An import puts Uptime Kuma's checks on the apps you already have** (#1396). With Homepage's file read first, most were left behind, and the note after adding didn't say so.
- **A maintenance window with no apps chosen says it holds no alerts** (#1397), and an outage still going on has *Post an incident* on its app's status page.
- **An `http://` wallpaper address is refused as it's typed** (#1292). It was taken, and nothing appeared: browsers are told to load pictures over `https://` or from the site itself only.
- **A film out in cinemas and digitally on one day is on the Calendar page once** (#1387), as it is on a board's calendar.
- **On a kiosk dimmed for the night, red words read clearly** (#1316), such as *Down for 5m* on a status card.
- **A row dragged in Boards & widgets shows its line where it will land** (#1321), and none where it would go back.
- **Two people arranging boards at once don't undo each other** (#1374): the site's scale and gaps changed in both places ask which to keep, as a card does, and Boards & widgets shows what was changed elsewhere as it saves.
- **The icon picker counts CtrlCenter's own icon** (#1401). Found alone, it had "Showing 0 of 0" under it.
- **An admin other than the first can sign back in where their session ended** (#1403): the first admin's password was the one checked. And a mistyped two-factor code says so, not that your session ended.
- **Losing access is said, not left to be found** (#1403): a start board with nothing left on it for its member gives way to the site's first, an admin made a member while editing is told so, and the security log names the change.
- **Two Embys, or two Jellyfins, connected to one server count its streams once** (#1357), as Plex and a Tautulli watching it do.
- **An alert says so when something else goes down** (#1162): a server behind Traefik, or a check, that failed as the one you'd heard of came back went unsaid.
- **An alert's wait stops while the service can't be read** (#1162): a download stalled just before an outage, and again just after it, was alerted on as if it had stalled throughout.
- **A node exporter in a container no longer reads as a full disk** (#1160): one that can't see the host's root disk showed it 100% full, in red, and sent an alert.
- **Signed out, your own clock, weeks, units and tab choice are there from the start** (#1473), where each page opened with the site's and then changed.
- **An integration's alert comes up to two minutes sooner** (#1162): with no page open, each check went by the reading before, and a wait of two minutes ran to three.
- **An Emby stream that has stopped isn't counted as transcoding** or paused, nor one of Emby's or Jellyfin's that doesn't say how it plays as direct (#1482, #1495), on its card, the deck and the Streams page.
- **The status feed's links open from anywhere** (#1399, #1386): they used the server's own address, which a feed reader elsewhere can't reach. Its times are in your site's time zone. The Status page now shows the address to add to your reader.
- **Escape ends Customize** (#1215), as Done does, and Tab skips what's in a card you've hidden, stopping only at its Show.
- **Setup can be gone back to** (#1400): the Overview offers it after *Skip setup*. A finished step still says so after a reload, an app called CtrlCenter gets its icon, and a wrong two-factor code is selected for the next to replace.
- **Small things in the admin** (#1400): a new name's icon is offered, a check failing on a sign-in page leads to the setting that counts it as up, an import says what it brought, and the Overview opens the integration it names.
- **An app that's down is easier to spot** (#1400): on a phone its group keeps *1 down* once opened, and pointing anywhere on its tile says why. On a wall screen, an event's name is cut last.
- **Sonarr, Radarr, Tautulli and qBittorrent say what's so** (#1398): *Coming up* lists the whole two weeks, "today" is your day, Tautulli's bandwidth is in Mbps, and qBittorrent's active torrents are those moving data.
- **A service's own Test comes through quiet hours** (#1398), and Seerr's Alerts tab leads to the webhook that sends new requests.
- **Typing in an editor just opened no longer renames it** (#1386): the cursor was put in the name.
- **Deleting an uploaded font counts an account it can't read** (#1386) as using it, rather than leave it out.
- **The calendar keeps your place and stays current** (#1244, #1386): Back returns to the day you left, an open page takes in what changed, a board's card lists a show's episodes as one, and an event's own link is in its notes.
- **A backup says which images it left out** (#1386), as does restoring one: empty or too large to put back, they were only named in the server's log.
- **With large text, the bar's buttons stay off the search box** (#1386) on an upright tablet.
- **Searching the admin for “quiet hours” opens them** (#1386), on the channel they belong to, not the top of Alerts.
- **A light page no longer opens with a flash of black** (#1386) on a slow device or connection.
- **An assistant reading `app_status` gets an app's address where its account's pages show one.**
- **Customize's *Just for me* says what a board lets you do** (#1392), and what's waiting to reach your account. *Done* stays in reach as you scroll, *Back to the site's layout, on every board* has an *Undo*, and what you hide isn't faded in *For everyone*.
- **The board editor's bar stays on one line, clear of a card's controls** (#1259, #1250), whatever it has to say. What Undo, Redo or Revert did is said on the screen, and a card made wider or taller stays above the bar.
- **The Media page shows what's new sooner, and reads better** (#1151, #1478): Plex and Jellyfin are asked every two minutes, not five, an upright tablet has rows to swipe, a finger gets a long title whole, *This week on TV* is seven days, and a missing poster is tried again.
- **The Media page's cards keep their words** (#1246) on a card that's short or narrow, tell an admin which service couldn't be read, and say how old it is when it's from before (#1478). A row's keyboard outline no longer fades at the edge.
- **The sign-in page has no *Back to dashboard* where a visitor has none** (#1250).
- **The board editor asks before you lose a change that couldn't be saved** (#1392, #1386), a card's settings included, whichever way you leave, and has *Try again* beside where it says so.
- **Removing a card you've just added names the board it comes off** (#1230), where it said it wasn't on any.
- **The search finds Customize and the layout editor** (#1392), on any page, by “customize”, “layout” or “edit this dashboard”.
- **The board editor fits an upright tablet, and starts an empty board** (#1392, #1386): its bar shows every button there, and *Add widget* is where the cards go. A card has one name on both sides of Customize, and stays as wide as its kind needs to be read.
- **A calendar's settings say why a switch shows nothing** (#1248), as with no country for the holidays, and what a nameless month is headed (#1476). A kiosk names the calendar it can't read, and what's slow to answer appears within seconds.
- **Seerr's Available counts the requests it has finished** (#1355), which a current Seerr counts apart: it could say 1 of 41. The bar shows the declined and failed ones too, so its parts come to the total.
- **More can be read on a tablet** (#1355): a news card's headlines and an integration's lines take two lines on a touch screen, AdGuard Home's chart says what it's of, and turning the tablet keeps the card you were reading in view.
- **A new default time zone is saved once you've typed all of it**: the site's clocks went to UTC in between.
- **A name on My account has no pale box behind it** (#1425), nor has an integration's title: their glow fades out as other pages' does.
- **The Status page's group names line up with its cards** (#1457).
- **An app isn't checked at an address you're still typing** (#1474): what you type about its check is saved once you leave the field.
- **Monitors no longer counts an app still waiting for its first check** (#1479) among those checked, and an app's editor gives its uptime as the Status page does: "99.9%", not "99.94%".
- **An empty board's words stand nearer its name** (#1477): the cards that aren't there left a gap of their own.
- **A card's height slider starts from the height it stands at** (#1477) while that's automatic. A screen reader could be told 320, whatever the card.
- **A wall tablet comes back from a link pressed as its board opens** (#1477). Until the page had loaded, it stayed where the link went.
- **A small wall tablet's week shows each day's low whole** (#1479): at 800 by 480 it ran into the next day's, and the last was cut.
- **The calendar's month has the forecast on the next month's first days** (#1476), which December's grid showed without any.
- **A forecast says when it's from while a newer one can't be loaded** (#1476), on the Weather page and a weather card: hours old, it stood there as if it were new.
- **A calendar is the same colour for everyone who sees it** (#1243), on the calendar page and the boards. With more than eight calendars on the site, some can still differ.
- **A very short card shows more of its first row** (#1476, #1478), an event or a film's words, with less of its height left to padding.
- **Pi-hole at a wrong address no longer says its password was refused** (#1490), when something else answered there.
- **A cleared warning doesn't read as if it still stood** (#1482, #1475): it says "1 endpoint was failing", and a phone's lock screen, which may cut its title short, says what cleared.
- **A number emptied in the admin says it's still the one before** (#1475), as one out of range says what it was set to.
- **A lighter integration's card says what's missing** (#1482), as "No recipes yet" on an empty Mealie. A Gatus with no endpoints isn't taken for something else.
- **The Security checklist's line about a TrueNAS on plain http opens its settings** (#1482), not the whole list of integrations.
- **Gluetun's page says when the qBittorrent behind it can't be read**, where it said none was set to run behind it.
- **During an outage, Unraid's page shows the newest figures there are** (#1484), not older ones than its card, and so do AdGuard Home's, Home Assistant's and Gluetun's.
- **A change that couldn't be saved says so once in the admin** (#1371), and what to do about it: it read "Couldn't save: Failed to save boards".
- **The layout editor keeps a change you reload right after** (#1481), brings a card just added into sight beside its settings, and *Undo* takes that card away, where it left a spare in every board's tray (#1490, #1491, #1313). Opened from another page, it has the keyboard at its start.
- **Boards & widgets says when a card is for admins only, or has nothing to show yet** (#1491). And a card waiting in the editor's tray no longer sends you there for settings that are beside it.
- **A group of apps you've hidden says so in Customize** (#1481), as a hidden card does: folded on a phone, it looked like any other.
- **Turning a phone no longer loses the keyboard's place in Admin's lists** (#1313), when it's on a row's arrow or on what removes it.
- **Offline, My account says it's your name that waits** (#1480), where it repeated the line under it about another change.
- **The theme builder says where a plain background is set** (#1480) when you type a color as a wallpaper's address. Its notes and values, 10 pixels tall on a phone, can be read there (#1371), and Blur, Dim and Fit go when no picture loads.
- **Colors that tell you something show in a high-contrast mode of your system** (#1371, #1496): the dots of apps that are up, uptime bars, meters, chart keys, calendars, and a theme's palettes and accent were blank there. So does which button is chosen, and the page you're on.
- **The setup remembers each step when you go Back** (#1371): what you saved was shown as before, and the addresses you had pasted were gone.
- **A header card with a set height keeps its whole shadow** (#1371) on a board with narrow gaps, where it was cut straight across.
- **Square designs square the menu and the search's list too** (#1371), on a computer and a phone.
- **A card that grows no longer covers the one under it for a moment** (#1490), as a board loads or a card's figures change.
- **A card's settings in the layout editor show a group's whole name** (#1481), where "Infrastructure" was cut short on a computer.
- **A weather card opens the forecast wherever you press it** (#1476): on a light theme, the pictures of the sky did nothing.
- **Pages no longer mix languages in a browser that isn't set to English**: weekdays on the Weather page, and figures on some integrations' pages, were written its way, and those pages were drawn twice.
- **Addresses your DNS server never answers for no longer hold up the others**: with two of them, healthy apps could read as down, and cards and icons waited, for 5 seconds or more at a time.
- **The keyboard's place shows in a high-contrast mode of your system**: fields, menus, switches and many rows had nothing to say which one it was on. The Help's search, and the theme builder's, light up as other fields do.

### Security

- **`/api/status` no longer gives an app's HTTP code or why its check failed to anyone but an admin** (#1183): members and visitors get plain words, such as "Not responding", as the pages already showed them. A member's notification says the same.
- **The cookie of a browser that keeps its own settings no longer gives away whose account it's for** (#1394): another service at the same address could work it out. Signing out takes the cookie away.
- **A feed or a calendar on the internet can't redirect the server into your network**: a redirect to another host reaches only public addresses, as a feed's pictures do, and a calendar's sign-in isn't sent along. One on your own network redirects as before.
- **A Docker integration's ports address can ask you to confirm it's you**, as its own address does.
- **A backup without secrets leaves feed addresses out**, as it does a calendar's, since one can carry a token. Restored here, a feed card keeps the ones it has; a card that's gone comes back without, and the restore says which.
- **Security notifications are harder to silence unnoticed**: a change to where or when they're sent, a restored backup's included, is logged and told to the channels as they were before it.

## [3.9.0] - 2026-12-27

This week is about how CtrlCenter looks and how its boards are made. Themes
have 36 fonts and room for your own, 15 more palettes, eight more card designs,
and styles for icons and for up and down, with three quiet looks for an office.
The board editor starts a board from a template, groups cards into sections,
duplicates and selects several at once, and arranges a phone's view on its own.
Weather, status, calendar and feed cards show more, the Reading and calendar
pages are redone, and times can read 21:00.

Customize on a board is one now, with a switch saying whom a change is for,
and a new theme can start from a blank one.

### Added

- **A site theme can take a palette** (#937): *Palette*, in a theme's Look in Admin → Themes, sets its dark and light colors at once, to change from there. The accent there can be one color or two, as in the theme builder (#1347).
- **With the Media page on, its rows go on any board as cards** (#1202): Added lately, This week's episodes and Films coming. A wide card is a row of posters, a narrow one a list. Only those who may open the page see them, a kiosk while that's everyone.
- **View a board as a visitor** (#1206): the layout editor's Board menu opens it as someone who isn't signed in gets it, read-only. Your favorites there are now marked as your own: others have theirs, or no row at all, and what's below moves.
- **A card for the sun, the moon and the next holidays** (#1229): sunrise, sunset and the day's length, the moon's phase, and the next three public holidays of the country chosen on General. It needs no calendar, which suits a wall tablet.
- **Text size, heading style and a font for numbers** (#824): a theme can set its text small or large, its headings' weight, spacing and case, and the clock and stats in their own font. A text size of your own, in My account, holds whatever the theme.
- **Times can read 21:00 rather than 9:00 PM** (#1225): choose a 24-hour clock for the site on General, and anyone can choose their own in Preferences. Every page, a kiosk and what's sent follow it. The clock cards can leave the seconds out. Nothing changes until you do.
- **Fifteen more color palettes** (#835): quiet ones for an office, such as Steel and Navy, earthy ones such as Olive and Rust, and two in high contrast, Ink and Beacon. The builder's Colors tab sorts all 36 by kind. Small text is stronger in any pure black-and-white look.
- **Four still backgrounds** in the theme builder's Scene tab: Vellum, a sheet of paper lit from one corner; Wash, a soft wash of the accent; Graph paper; and Noise, a fine grain. Nothing in them moves, and each is quiet enough to read over (#836).
- **Three looks for an office** (#826): Ledger, Letterhead and Envelope join the themes, in setup, in Look and on the admin's Themes page. Each is light first with a dark side: quiet colors, solid cards, easy-to-read type, a compact page and a still paper background.
- **A theme can set its density** (#1297): compact, comfortable or spacious, under Fine-tune in the admin's theme editor. Choose a theme that doesn't set one, and your own density is back.
- **Start a board from a template** (#827): Media, Lab, Family or Office, with cards made and laid out from your own integrations, apps and bookmarks, ready to change in the layout editor. Your other boards stay as they are.
- **Duplicate a card, and select several at once** (#830): in the layout editor, More has Duplicate, which puts a copy with the same settings right after a card. Shift-click others, or Select more on a touch screen, to move, resize or hide them together, undone in one go.
- **Phones can have their own arrangement of a board** (#828): while editing a dashboard, press Phone to see it as a phone shows it, and move or hide cards there. Most upright tablets follow it too. Wide screens stay as they were.
- **Group a board's cards into sections** (#829): while editing a dashboard, select cards and choose New section, under More. A section has a title, and its cards move, hide and fold away together. It can start closed, and each device remembers what was opened on it.
- **Give one card its own look** (#831, #1324): its fill, border, accent and heading size, under Look in its settings, which show it as you choose. A clock can float on the backdrop with no card around it, still easy to read. What you leave alone follows the theme.
- **A theme can restyle your icons** (#832): in their own colors, in one color or in the theme's accent, with a circle, a rounded square or nothing behind them, small or large. It covers apps, bookmarks, search and the Status page.
- **Choose how it shows that an app is up or down** (#833): the dot as now, or the card's border, a ring, a pill with the word, a bar or a glow, in Site look. The Status page has its own choice. The theme builder has color-blind safe status colors.
- **Eight more card designs** (#834): Poster, Press, Frame, Corners, Bevel, Stack, Leaf and Metal. The theme builder's Design tab sorts all 26 into glass, solid, lines, raised and materials.
- **Upload a font of your own** (#825): a .woff2 file, on Site look, by a name you give it. It joins the built-in fonts for the text, the headings and the numbers, in the theme builder and the admin's themes. Backups carry it.
- **Start a theme from a blank one** (#1390): *New theme*, under Theme on My account → Look, opens the editor on a gray palette (Mono), Soft cards and no scene. Admin → Themes' New theme starts from it too.

### Changed

- **A calendar card shows more of what's coming** (#1224): public holidays, announcements and maintenance, and countdowns, episodes and films if you choose, on a kiosk's week too. One with no address yet appears while it has some of these. A wide card is the next seven days.
- **The calendar page fits the screen it's on** (#1150): a phone no longer lists today twice and its week starts from today, a tablet on its side shows seven days across, the arrow keys go on into the next month, and links in notes can be pressed.
- **The Reading page is worth opening** (#1147): across the screen, it says what's new since you last looked, leads with the day's stories, then the rest by day, with times. Each feed has a chip; feed cards link to it, and can stay off it or keep their pictures off.
- **A status card can list your apps** (#1227): what's down first, each with its uptime over a day, a week or a month, its last response and, where there's room, its history. The card can keep to a group, a tag or the apps you pick.
- **Feed cards know what you've read** (#1228): a story opened on this device, from a card or the Reading page, is set back on both. A card can also show a small picture beside each story, where it's at least half the board on a large screen.
- **A weather card can show what's ahead** (#1226): the next 6 or 12 hours, or 3, 5 or 7 days, under the weather now, and both where it's wide. It also has today's high and low, and what it feels like. The header card is as it was.
- **The board editor sizes a card in one press** (#1211): a quarter, a third, a half, two thirds or the full width, from the card's toolbar. Heights stop level with the card beside it, so a greeting can match the header card.
- **A theme picks from 36 fonts, each shown in its own face** (#823): 24 more, sorted as sans, serif, rounded, mono and display, with a search. Pick one for the text and one for the headings, in the theme builder or the admin's Site look and Themes.
- **A theme picked in the welcome is for light and dark alike** (#980): it went on only one of them, so switching later brought the other look back.
- **A push check needs no URL** (#775): leave it empty for a job with no page to open, such as a nightly backup. You say how often it runs, the job can say it failed, and an Uptime Kuma backup's push monitors come in too, each with a new address.
- **A push check says when it was last pinged and when the next is due** (#1192), on Monitors and in the app's editor. Only admins see it.
- **Four card designs look more like their names** (#834): Paper is a finely lined sheet, Clay is chunkier, Emboss stands out on a dark page, and Minimal is only a hairline in light mode too. A theme that uses one changes with it.
- **Addresses and error codes are shown only to those who can use them**: on the Status page's list, only admins see the address checked (#1190), and a tile's status dot gives a signed-out visitor plain words, such as "Not working" (#1191).
- **An app's history marks where its check changed** (#1196): change what a check asks, such as its address or its kind, and the app's charts draw a line there. The uptime and average count from it, so an old mistake no longer drags them down. The old results are kept.
- **A board with nothing on it yet is only the admins' to see** (#1193): it joins everyone else's menu, and opens for them, once it has a card on show.
- **A theme's tile has a few letters in its fonts** (#1268), at its own text size, in Admin → Themes, the theme builder and the welcome. Themes that differed only by a font looked the same.
- **Admin → Themes says which themes are worn by day and by night** (#1347), and which is on now. *Duplicate* in a theme's editor opens the copy (#1268), where it stayed on the original.
- **Three themes wear the new card designs and icons** (#1381): Halftone's cards are printed posters, Bloom's are cut like petals, Observatory's have an eyepiece's marks. A site's default, and a look you chose, stay until you ask for the new one, and can go back. Boards and schedules change.
- **A theme's scene in Admin → Themes is picked from pictures** (#1287), by kind, each saying what it is and whether it stays still, as in the theme builder. It was a list of names.
- **Your themes keep their whole names** (#1094), up to 120 characters where it was 40, and show them in full, so two that begin alike can be told apart. *Add to site themes* says what the site's copy will be called before it's added.
- **A tablet held upright shows a board in two columns** (#1173), where every card was as wide as the screen and much of it empty. Cards wider than half the board still have the whole row, as does one on its own between them.
- **The security checklist shows what signed-out visitors see** (#1101): apps, bookmarks, boards and the Media page, on lines that lead to them. The filter on Apps and Bookmarks finds who sees one, too: type *everyone*, *members* or *admins*.
- **One Customize on a board, saying whom a change is for** (#1389): an admin's has two sides, Just for me and For everyone (or For members, or For admins, as the board is shared), which is the board editor Edit this dashboard opened.

### Fixed

- **Words read over any background** (#1273, #1305, #1318, #1323, #1351, #1367): small gray text, headings, chips and colored words such as "Saved" and "Up" keep a contrast of 4.5:1 over glowing scenes and busy wallpapers. In your system's high contrast, a chosen option stands out.
- **Easier to tap on a phone or a tablet** (#979, #1241, #1257, #1297, #1300, #1309, #1340, #1355): fields, buttons, chips and card links fit a finger, a compact page keeps them so, an iPhone no longer zooms in on a field, and a tap near an app's edge opens it.
- **More fits on a phone** (#1101, #1102, #1110, #1221, #1295, #1332, #1335): long app and board names stay on the screen, a folded group says when an app in it is down, tiles have room for their status and icon, and letter icons keep their shape.
- **Settings stay in step between your devices** (#1102, #1108, #1110): a page left open shows another device's change within a minute, without loading again, pins from two devices are all kept, and a change not saved yet, or not kept, is marked on your avatar and named in My account.
- **Type sits right** (#823, #1266, #1267, #1302, #1308, #1319): Central European letters come from the font chosen, a wide font or a 320px phone cuts less, labels and headings line up in the heading font, and the header card's clock stays inside it.
- **The board editor keeps your changes** (#1204, #1262, #1314): *Done* tries a failed save again and asks before leaving without it, two editors on one board no longer undo each other, an undone spacing change stays undone, and typing very fast keeps every letter.
- **The board editor fits a phone and a tablet** (#1207, #1208, #1211, #1250, #1254, #1259, #1312, #1313, #1320, #1324): the card you pick stays in sight, its controls are whole and fit a finger, a tall card drags smoothly, *Fill row* takes all the room, and *Done* stays on screen.
- **The board editor says more** (#1182, #1205, #1209, #1210, #1213, #1218, #1295): Undo and Redo say what they did, its bar is one key away, and it says where a new card waits, which board a widget is on, and where Customize moves cards. An empty Favorites is listed.
- **A site can have 100 widgets, up from 64** (#1174, #1186): Add widget says the limit is for all its boards together, the board tabs take the arrow keys, and switching a tile between boards quickly no longer leaves nameless widgets.
- **Boards keep their order and stay current** (#1187, #1203, #1311): cards nearly level line up in the order you gave them, a long board no longer jumps as it opens, and one left open draws its weather, calendar, feeds and figures again every minute or so.
- **Boards say rightly when they're empty** (#1294, #1330): one with cards on it no longer says "Nothing here yet", one whose apps are all for members says so, and deleting a board puts its name in quotes.
- **A tap on a wall screen's clock, weather or down line no longer strands the tablet**: the page it opens offers Back to the wall screen, and goes back by itself after ten minutes untouched, as its boards do (#1199).
- **Cards say what they are** (#1145, #1202, #1220, #1228, #1241): named as they're headed. A Sonarr or Radarr with a wrong address says so, *Hide heading* works on calendar and feed cards, a broken feed says so, and a right click leaves a story unread.
- **Cards look right** (#1241, #1250, #1355, #1371, #1381): a long word stays in its note, a phone tap leaves no hover color, the header card's shadow and focus ring are whole, and square designs square their posters. Add widget says when the feed or API cards are all used.
- **The calendar reads right** (#1224, #1225, #1246, #1248, #1301, #1322, #1374): it fits a phone and a small tablet, a board's month marks today, events ending at midnight or after several days say so, Films and "On disc" match the Media page, and admins see why a card is hidden.
- **The calendar lists a show's episodes on the same day together** (#1200), with the count and episode range at the first airing. Thanks, @Mahdere2.
- **The weather says what's so** (#1226, #1252): the site's weather no longer stands under your own place's name, a slow answer still counts, Today is today past midnight, a long place name leaves the clock on screen, and a partly cloudy night has a cloud.
- **An integration that fails says what to look at** (#1136, #1138, #1159, #1335): an error comes with what it means, a slow one isn't called unreachable, the trouble sits beside the figures, failing drives and crashed VMs come first, and charts no longer give an old figure as now.
- **A mistyped username or address no longer takes an integration down** (#1099, #1159): it's tried when you save, and one the service turns down isn't saved, while the one before stays in use. Tdarr's Test connection notices a missing or wrong key (#1368).
- **Integrations' pages and tiles are easier to follow** (#1136, #1138, #1169, #1173, #1187, #1355): long container lists show 20 first, integrations are read when due, Open on a second Pi-hole goes to it, an import says what it skipped, tiles say what they count, and disconnecting removes a tile.
- **Icons show on any card** (#1304, #1328): Portainer's and some 260 others are drawn from the right one of their two files, and a dark icon such as Radarr's has a thin edge on a dark card.
- **Alerts aren't lost** (#766, #875, #1360, #1366, #1373): the last 20 a channel missed go out once it works again, a long stop no longer loses a recovery or repeats a down, and a push check keeps its job's last call through a restart.
- **Checks and outages say it plainly** (#1098, #1144, #1159, #1258, #1260, #1343): check settings say when you'd hear, a channel's failure names its server, an outage gives its HTTP error and its day once, an uptime over 24 hours counts 24, and Monitors marks apps on the site's interval.
- **The Status page says more** (#833, #1101, #1227, #1332, #1343): when it has no apps to show and when they were checked, why an app is amber on a phone, and 100.0% only for one that never missed. Admin draws status alike, and an app not yet checked isn't red.
- **Changes to a theme are kept** (#1270, #1346, #1347, #1353, #1371): *Undo the changes* and *Save* outlast a reload, a saved theme stays as saved, *Save* no longer writes over your other look or another tab's, and two tabs on Admin → Themes no longer undo each other.
- **The theme builder says what's going on** (#1197, #1270, #1287, #1308, #1353, #1371): the theme you're wearing keeps its tick, a code, link or file says what's missing and opens Look, a failed font download is named, and a search finds your themes. Escape closes it.
- **Themes' pictures look like what you'll get** (#834, #1299, #1308, #1330, #1335, #1371): small pictures match the page, a dark one stays dark on a light page, scenes take a new theme's colors at once, Fine-tune says when a slider does nothing, and the setup keeps the theme you picked.
- **Admin → Themes behaves** (#1268, #1302, #1347, #1353, #1371): two site themes can't share a name, a failed add or copy leaves nothing behind, a reset stays with its own theme, deleting the day or night theme says what follows, and its menus, tiles and editors fit a phone.
- **The site's look stays as you set it** (#823, #937, #1265, #1289, #1297, #1299, #1302): Site look asks before a theme replaces the site's own look, light mode keeps its fonts, colors and wallpaper, and a default theme's fonts leave with it, while the site's density stays.
- **Site look shows a change at once** (#937, #1269, #1285, #1308): an edit to the site's theme or bar reaches your pages without a reload, Admin shows what's stored after one, trying a palette keeps your theme and *Save*, and *Edit* is always there.
- **Admin keeps your place** (#1313, #1336, #1347, #1349, #1350, #1374): what you've just added stays, Back shows the page with its editor as you left it, a quick jump lands on its setting, Tab follows a row on a phone, and a failed save says so in sight.
- **Admin reads better** (#1144, #1268): a field is named for what it is, a note such as "Gotify cam added" no longer covers what you're at, the menu fades where it goes on, and on a phone Tab doesn't stop under the bottom bar.
- **Search finds what you asked for** (#875, #1146, #1302, #1364): a page by its name comes first, a setting opens at the setting, a service opens without the cursor in its name, and everyone's search finds fonts, text size and density.
- **Backups restore** (#1338, #1344, #1373): over 10 MB, with over 300 icons, or with a broken image, which is left out. The Backup page says when a proxy or a full disk refuses one, and a member's email waiting at a stop is still sent.
- **config.yaml keeps its comments after an integration is removed by hand** (#1148), and a card's title over 60 characters, or a holidays country it doesn't know, is named on Overview and in the log (#1261).
- **A design, scene or font misspelled in `config.yaml` is said** (#1286): the site still shows the default in its place, and Overview and the log now name what is wrong and the names that work, in your default theme and the gallery's. Saving keeps them in the file. Thanks, @kekubhai.
- **Two-factor's screens look right** (#1101): recovery codes are in the page's own font, and a button tapped on a phone no longer keeps a colored ring.
- **Changing your password asks for the current one once** (#1194), with no "Confirm it's you" straight after. With a second factor on, it can still ask for that.
- **Escape closes only "Confirm it's you"** and leaves your password form open with its fields intact (#865). Thanks, @kekubhai.
- **An icon, a font, a badge or a poster opened at its own address keeps its own, stricter security policy** (#1339), which the pages' was sent in place of. An uploaded SVG's script didn't run before either.
- **The board editor's bar and menus**: on a phone the tab bar's words no longer show through the bar, *Add widget* stays inside the window (#1217), and Escape in a card's *More* puts the keyboard back on it.
- **Radarr's page gives each film its own day**: west of London every release was a day early, and one out today was missing.
- **A switch reached with the keyboard** has the same clear ring as every other control in light mode.

### Security

- **Next.js and Nodemailer have their latest security fixes** (#1378), among them ones for requests that could slow or stop a server you host yourself, and for email addresses that two programs could read differently.
- **An app's check stays with admins**: a board's page carried how each app is checked, the address of one on no board, and the names of others an app or bookmark was shared with. Nobody but an admin is sent them now.
- **Security notifications can't be sent elsewhere on a session alone**: changing where or how a channel that carries them sends, or having its quiet hours hold them, asks you to confirm it's you. A channel given a new address or credentials is announced at once where it sent before.
- **A signed-in member's status feed is never kept by a shared cache**, as an admin's wasn't: it can list apps shared with them.
- **A card with nothing on it for someone doesn't name its group**: its title and group were in the page of people who can't see any of its apps or bookmarks.
- **Wrong passwords count for the account wherever they're typed**: changing the password and confirming it's you count them as signing in does, and say so on your Security channels when an account's run out.

## [3.8.0] - 2026-12-20

### Added

- **The calendar page is worth opening, with a calendar or without.** It
  opens on today: the date set large, what's on, the weather, sunrise and
  sunset, and the moon. Under it, beside the events of the calendars on
  your boards, it now shows on their dates your announcements and
  maintenance windows, your countdowns, the next seven days' forecast and
  the moon's quarters, all from what CtrlCenter already has. Choose a
  country on Admin → General and it shows that country's public holidays
  too (Australia, Canada, Ireland, New Zealand, South Africa, the United
  Kingdom or the United States), worked out on your server like the sun
  and the moon, with no request to anyone. Where the Media page is on,
  Sonarr's episodes and Radarr's releases are on the calendar for the
  same people, each as its title and its time, with an episode's number
  and name or how a film comes out. Look at it by month, week or
  agenda, with a Today button; a phone opens on the agenda. Each calendar
  and each kind of date has a colour and a chip to show or hide it, and
  your view and what you hid are remembered on that device. Press an
  event for its details: its time in your own time zone, its place, its
  notes and its calendar. An admin with no calendar yet can add one right
  on the page by pasting its iCal address, and a calendar can be given a
  name of its own for the page. Calendar is now always in the menu. (#839)
- **A Media page for the household**, at `/media`: what was added lately
  on Plex and Jellyfin, with its poster, title and year and where to
  watch it; this week's episodes from Sonarr; and the films coming from
  Radarr, with how and when each comes out. On a phone each row scrolls
  sideways, as a streaming app's do. It's off until you turn it on, on
  Admin → General, where you choose who sees it (members, or everyone,
  visitors too) and which integrations feed it; turning it on also puts
  the chosen Sonarrs' episodes and Radarrs' releases on the Calendar page
  for the same people. It only reads: there's nothing to press, and it
  shows no file paths and no server's name or address. Its posters come
  through CtrlCenter, so nobody's browser reaches your media servers.
  (#840)
- **Nine more services, each as a card with its numbers, and alerts for
  the problems it reports**: SABnzbd and NZBGet (the download speed, the
  free space, what's left and the queue, and whether downloads are
  paused), Bazarr (the episodes and films still missing subtitles, its
  health warnings and the providers it's resting), Komga (its books,
  series and libraries), Tdarr (what it has transcoded and checked, and
  the space it has saved), Syncthing (its connected devices and folders),
  Netdata (its critical alerts and warnings), Technitium DNS (the queries
  it answered and blocked, and its clients; it reports no problems) and
  Changedetection.io (the pages it watches, the changes not looked at
  yet, and the watches that fail). What's often chosen or passes by
  itself, such as downloads paused, a provider resting or a watch
  failing, is amber, worth a look, rather than red. Technitium's queries
  count in the Integrations page's DNS total, and SABnzbd's and NZBGet's
  speeds in its Downloads. Connect them on Admin → Integrations, or bring
  them across from Homepage. Each was checked against the service itself,
  and its page in the documentation says which version. (#1131)
- **And more again, the same way**: Nextcloud (how many people used it
  today, its files, shares and free space, and a disk with under 1 GB
  free), Emby (what's playing and how much of it is transcoding, and its
  films and shows), Prometheus (how many of its targets are up, the series
  it holds, a target that's down, and its firing alerts), Grafana (its
  dashboards and data sources, and the alerts it's firing), Healthchecks
  (a project's checks that are up, late or down, and the ones paused),
  Gatus (its endpoints that are up, and the ones failing), Kavita (the
  series, volumes and files in its libraries, and the space they take),
  autobrr (the releases it sent on this week, its filters and IRC
  networks, an IRC network that's down, and pushes that errored) and
  Mealie (a household's recipes, the categories and tags they're sorted
  by, and its users). A firing alert labelled critical is red, and any
  other amber, as is a late check, but not one that fires by design, as a
  Watchdog does. Emby's streams count in the Integrations page's Streams,
  whose page says how many it plays, as Emby's card reads how many and not
  what. Mealie is the first of a new group, Household, for what a home
  runs for its own life, which comes after Downloads wherever the groups
  are listed.
  Nextcloud signs in as an admin with an app password, Grafana with a
  Viewer service account's token, Kavita, 0.9 or later, with an admin's
  Auth Key, autobrr, 1.84 or later, with a read-only API key, and Mealie,
  2 or later, with an API token anyone in the household can make. Connect
  them on Admin → Integrations, or bring them across from Homepage. Each
  was checked against the service itself, and its page in the
  documentation says which version. CtrlCenter now keeps up to 64
  integrations, from 50, so one of each still leaves room for a second of
  some, and one import may bring in as many. An older version given more
  keeps the first 50. (#1116)
- **Traefik, Caddy and Prometheus's node exporter, read from their
  metrics**: CtrlCenter now reads a service's Prometheus `/metrics` page,
  the way many proxies and exporters report themselves. Traefik's card
  shows its requests a second, the share that failed on its side, its
  open connections and the servers behind it that are down; Caddy's, its
  requests a second, the share that failed, its memory and the upstreams
  that are down; and the node exporter's, a Linux host's CPU, memory,
  load and how full its root disk is. A server or upstream down, a Caddy
  config that failed to load and a root disk over 95% full are problems
  it can alert you about. Each one's page in the documentation says how
  to turn its metrics on. Homepage's Traefik and Caddy widgets come
  across, at the same address. Each was checked against the service
  itself (Traefik 2.11 and 3, Caddy 2.11, node exporter 1.13). (#818)
- **Unraid as a full integration**: connect Unraid 7.2 or later (7.0 and
  7.1 with the Unraid Connect plugin) with an API key. Its card shows how
  full the array is, and its page the array's state and space, each disk's
  status, temperature and errors, the parity check's progress and what it
  found, the Docker containers, the VMs, and the alerts and warnings Unraid
  raised that are still unread. The card turns red, and says why, when the
  array isn't started, a disk is disabled, the wrong one or reports errors,
  the parity check finds errors, or an alert is unread, and each of those
  can send you an alert. A pulled disk isn't in Unraid's API's lists: it
  reaches you as Unraid's own alert ("Disk N in error state"), sent when
  the notification alert is on. The Integrations page's Storage and
  Containers totals count its free space and its containers. Once actions
  are allowed, start, stop and restart its containers from its page or the
  search. It's built from Unraid's documentation and published API schema,
  and hasn't yet been tried against a running Unraid. (#1133)
- **Proxmox VE as a full integration**: connect Proxmox VE 8 or later with
  an API token given the PVEAuditor role, which reads everything and
  changes nothing. Its card shows how many guests are running, and its page
  the cluster's quorum, each node's CPU, memory, uptime and version, each
  storage's space (a shared one once), the backup tasks of the last day,
  the other tasks that failed lately, and every VM and LXC container. The
  card turns red, and says why, when the cluster loses quorum, a node is
  offline, a guest is in the HA manager's error state, a storage is over
  90% full, or a backup task failed in the last day, and each of those can
  send you an alert. A guest you've stopped isn't a
  problem. CtrlCenter only reads it: it starts and stops nothing. Bring
  it across from Homepage's Proxmox widget or Homer's Proxmox card, token
  and all. It's built from Proxmox VE's documentation and published API
  schema, and hasn't yet been tried against a running Proxmox VE. (#651)
- **Home Assistant as a full integration**: connect it with a long-lived
  access token, which a user that isn't an administrator can make. Its
  card counts the entities and says what needs a look, and its page shows
  Home Assistant's repairs, the notifications it shows (the ones your
  automations raise among them), the integrations that didn't set up, the
  entities by domain and those unavailable or unknown, the automations,
  updates waiting and low batteries. The card turns red, and says why,
  for a repair at error or critical, an integration that failed to set up
  or recovery mode; a repair at warning, a notification or an integration
  that keeps retrying is worth a look. Alerts can tell you of a repair, a
  notification, an integration that can't set up, or an entity that stays
  unavailable, those already there when you turn one on included. It only
  reads: nothing in the home is turned on or off from CtrlCenter. Visitors
  see counts alone. Bring it across from Homepage or Homer. It was checked
  against Home Assistant 2026.12 itself, and is again each week. (#651)
- **Connect a service links to how to connect it.** Once a service is
  picked, the Connection section links "How to connect Sonarr" to that
  service's page in the documentation, in a new tab, which says where to
  find its address and its key or sign-in. (#860) Thanks, @Beehtrix.
- **A reading page for the feeds**: Reading, in the menu's Pages (the
  site bar's, and the bottom bar's) once a board has an RSS feed card, puts
  every feed's stories together, newest first, each with its summary and
  picture when the feed has them. Chips pick which feeds to show, and the
  stories you've opened are dimmed, remembered on that device (or mark
  them read, one at a time or all at once, with Undo). It follows the boards: a
  visitor sees only the feeds on boards open to them, and a member those
  on boards shared with them. The pictures come through CtrlCenter, which
  fetches them from the public internet or the feed's own address, never
  elsewhere in your network, so a visitor's browser never contacts the
  places a feed names. (#841)
- **A way back to the wall screen.** Once someone has left a tablet's wall
  screen by holding a corner, every board on that tablet says which is its
  wall screen ("This tablet's wall screen is Kitchen") and offers **Back
  to the wall screen**. With nobody signed in on the tablet, it goes back
  by itself after ten minutes untouched. **Forget the wall screen** stops
  it. A kiosk opened while someone is signed in, to try it out, isn't
  remembered. The line on how to pin favorites has moved there too, from
  the foot of the wall screen, where the family read it every day and
  couldn't act on it. (#819)
- **`/api/status` says since when an app is down**: an app that's down
  has `downSince`, when its outage began, in milliseconds, once the
  background check has seen it go down. (#819)
- **An integration tile for the household**: a board's integration tile
  has a third choice under Who sees it, **Members**, for anyone signed in;
  a signed-out visitor or a kiosk doesn't get it. Who sees it now says
  who gets a tile, and each sees it at their own level, whatever it's set
  to, so one set to Everyone gives a member what one set to Members does.
  A visitor sees counts and states, as before. Anyone signed in sees a
  few safe details besides:
  a Plex, Jellyfin or Tautulli tile tells them what's playing, how many
  streams there are and whether they're transcoding, but not who's
  watching, the server's name or an error; a Sonarr or Radarr tile how
  many health problems it has; and it turns amber when something wants a
  look, counting what without naming it ("2 errored torrents"). An admin
  sees every tile in full, as on the Integrations page, a tile for
  everyone too.
  Only an admin's leads anywhere. **Only me**, which every admin sees, is
  now called **Admins only**, on an API card too. (#1165, #1178)

### Changed

- **A tile set to Everyone shows those signed in more**: each now sees a
  board's integration tile at their own level, so a tile already set to
  Everyone shows anyone signed in what Plex, Jellyfin or Tautulli is
  playing (never who's watching), how many problems Sonarr or Radarr has,
  and amber when something wants a look, and shows an admin the tile the
  Integrations page has, which leads to all of it. A visitor sees what
  they did. To see a board as a member does, use View as; as a visitor
  does, Open as a kiosk. (#1178)
- **Something down is the first thing the ambient wall screen says.** On a
  board shown on a wall as Ambient, with one app of seventeen down, the
  status ring was nearly all green and its words plain and small. Now the
  ring counts what's down, in red, in its middle, and names it in red
  under it, larger and whole: a list too long for its two lines is its
  first name and how many more ("Grafana and 3 more are down"), or how
  many ("3 apps are down"), and one name too long for them is cut short
  on its own line, with "is down" under it. With everything down it says
  so. Where one app is down, or several went down together, it says
  since when:
  "Old NAS is down", then "since 6:17 AM", or the day for an outage that
  began on an earlier one. While it waits for the first answer it says
  so, where it can't check the apps it says that, and what it shows from
  an answer more than a couple of minutes old says when it was last
  checked. At night its red is lifted as the paler text is, so it still
  reads. An app with a warning, amber on the ring, is
  named ("Grafana needs a look") rather than "All systems operational",
  and a screen reader hears how many of how many ("1 of 17 apps down").
  (#819)
- **The Status page's summary and a board's status line say since when**
  something is down, where only the app's own page said it: "Old NAS is
  down · since 6:17 AM, for 2h 3m", the day or the date for an outage
  that began before today. With several down, they name the one down
  longest ("Old NAS the longest, since …"), say it of them all where
  they went down together, or "the first since …" where several went
  first, together. They say what's down as the wall screen does,
  in the same words: an app with a warning by an amber dot ("Grafana
  needs a look", where they said "All systems operational"), everything
  down as "Everything is down", and the same app first in a list. (#819)
- **Deluge's errored torrents are amber**, worth a look, as qBittorrent's
  are, rather than red. (#1131)
- **A blocked port says what it means, and what to change where you can**: the
  reason "Port not allowed for HTTP" is now "Port not allowed for web
  requests". An alert channel whose address uses such a port also says
  "change the port in the address" in its delivery detail, and an app's
  editor, the Help and the troubleshooting page say to use a TCP check for
  it. (#974) Thanks, @Beehtrix.
- **Retries and Confirmations say what they count.** The app's Retries are
  quick tries inside one check; the site's Confirmations count whole checks, so
  they multiply: Retries 2 with Confirmations 2 is three tries in each of two
  checks, six failed tries before the alert fires. Both hints now say that.
  (#966) Thanks, @Beehtrix.

### Removed

- **The Readarr integration**, as Readarr's project has ended upstream. A
  Readarr entry already in `config.yaml` is skipped as the file loads, so
  nothing else changes: its card goes, and the next save in the admin
  leaves the entry out, keeping the file as it was in `config.yaml.bak`.
  (#1129)

### Fixed

- **Account removal confirms the name people recognise**: the toast now uses
  the account's display name when present, matching the confirmation dialog.
  (#1095) Thanks, @vashisht-k.
- Changing who sees the Media page from an admin tab opened before an
  integration was removed sent back its old list of feeds, so a new
  integration given the removed one's name went on the page without being
  ticked. A change to the page's settings now sends only what changed
  (#1148).
- Duplicating a site theme with a long name, or adding one whose name
  was taken, cut the name mid-word to make room for its number ("…big
  windo 2"). It's cut between words now.
- A sign-in whose address CtrlCenter can't tell, as when it runs outside
  the Docker image with `TRUSTED_PROXY_HOPS=0`, read "Signed in (new
  address)" in Recent activity and sent a Security channel a warning of a
  sign-in from a new address it couldn't name. It's no longer called new.
  Instead, the Security checklist says when sign-ins come with no address,
  so no such warning can go out, and how to fix that; one with no address
  among others that had one stays there for 30 days (#1069).
- **A `config.yaml` CtrlCenter can't read shows a page that says so**:
  every address answered a bare "Internal Server Error". A page now says
  CtrlCenter couldn't load because `config.yaml` couldn't be read, and
  that the log says where; the admin's pages don't open until it's fixed,
  and the admin's API answers 503 (#264).
- A theme brought in by a code or a file with an empty name got a card
  with no name at all. It's called "Untitled theme" now, to rename.
- Admin → API tokens, the MCP card and your own account's Sign-in in
  Accounts & groups sent you to "You" for your tokens and sign-in. That
  page has been called My account since 3.5.0, and they say so now.
- The Security checklist's TrueNAS row still said TrueNAS revokes a key
  the moment it reaches it over plain http. Only a sign-in to its
  WebSocket API does that, and CtrlCenter reads the REST API there, as
  the integration's settings already said. The row says so now (#1091).
- An old copy of the config with no note of what it was kept before
  said "an import or an upgrade", though 3.7.0 also kept one, rarely,
  before a save. It now says any of the three (#1094).
- **An integration opened from the admin's search starts on a field**:
  its settings opened with the keyboard on the Turned on switch, where a
  stray Space turned it off. They now open on its first field to type
  in, as an app's do. (#875)
- **Escape closes an admin editor from the button that opened it**: with
  the keyboard still on Configure or Connect a service, Escape closed
  nothing; only Escape from inside the panel did. It now closes it from
  anywhere on the page, leaving a field, a menu or a dialog their own
  Escape. (#1159)
- **A turned-off integration's page says it's off**: its address answered
  "Page not found", as if it had been removed, from a bookmark or an
  alert's link alike. It now shows its name and says it's turned off (or
  has no address yet), with a button to its settings. (#1138)
- **Disconnecting an integration takes it out of the cards' order**: its
  id stayed under `integrationOrder` in config.yaml, and a service later
  connected with the same id took its old place on Admin → Integrations
  rather than joining at the end. It's now dropped when the integration
  goes, and from a config that still has one when it's read. (#1138)
- **An integration's tile says who sees it, beside each board's switch**:
  Admin → Integrations' Page and tile (Tile, for a lighter one) offered
  "Show on the Kitchen board" without saying the tile was for members,
  so switched on for a wall screen, which is signed out, it showed
  nothing there and nothing said why. Each switch now says who sees the
  tile (on a private board, those it's shared with), and on a board
  whose wall screen is ambient, that it won't show there unless its Who
  sees it is Everyone. (#1181)
- **A board's integration tiles stay current while it's open**: speeds,
  counts and what's playing stayed as they were when the page was opened,
  on a phone left open or a wall screen alike, until it was reloaded.
  They're now brought up to date every 30 seconds while the board is on
  screen, and at once when you come back to its tab. (#1171)
- **A slow integration no longer holds up its board**: a service that
  didn't answer kept a board with its tile from drawing at all for
  several seconds the first time it was opened. The board is now drawn
  at once, with that tile's name in its place saying it's loading until
  the service answers, as a slow calendar or feed does. (#1171)
- **A turned-off integration's tile is the admin's alone**: on a board,
  a member or a visitor got a dashed "Off · Turned off" tile they could do
  nothing with. It's now left off for them, and for an integration with
  no address yet, until it's on again. (#1169)
- **An admin's tile of a lighter integration opens it in a new tab**: a
  Deluge tile on a board took the admin away from the board to Deluge
  itself, where Open on the Integrations page opens a tab of its own. It
  now does the same. (#1169)
- **Integration tiles describe, rather than tell you what to do**: on a
  board, anyone seeing Home Assistant's tile read "1 repair to fix", and
  SABnzbd's "1 warning to read", on a tile that leads nowhere for them.
  They now read "1 repair needed" and "1 warning". (#1169)
- **Who sees it says which boards it changes on**: a tile's or an API
  card's Who sees it belongs to the widget, not the board, so setting an
  integration's tile to Members from the Kitchen board quietly took it
  from visitors on Everything too. Where the widget is on more than one
  board, its editor now names them: "It's on Kitchen and Everything: who
  sees it changes on both." (#1181)
- **A board's Who can see it runs the same way as a tile's**: a board
  offered Everyone, Members, Private, where a tile's Who sees it offers
  Admins only, Members, Everyone. A board's now lists Private first too,
  from the fewest people to the most. (#1173)
- **A slow integration's page shows at once**: Open on an integration
  that's slow to answer showed nothing for 3 to 6 seconds. Its page now
  opens with its name and icon straight away, saying it's asking the
  service, and fills in as it answers. (#1138)
- **Search tells two of the same service apart**: with two SABnzbds,
  the admin's search listed "SABnzbd · Integration" twice. It now names
  them as their cards do, "SABnzbd" and "SABnzbd 2". (#1136)
- **The Integrations page's totals don't count a service that stopped
  answering**: a SABnzbd that stopped answering kept adding its last
  speed to Downloads, an Emby that was down was left out of Streams
  without a word, and the ring said "49 of 49 services answering" beside
  "7 stale". Streams and Downloads now count only the services that
  answered, and say how many didn't ("· 1 not answering"), and the ring
  counts a stale service as not answering. (#1136)
- **A stale integration's card says why**: with a service that stopped
  answering, its card on the Integrations page said only "Stale" beside
  its last figures, never that it couldn't be reached. Its first line
  now says so ("Can't reach · last reading", or that its key was refused,
  or it isn't working), above the figures from before. (#1138)
- **An integration's suggested variable reads the same everywhere**: a
  node exporter's key field suggested `${NODE_EXPORTER_PASSWORD}` when
  connecting it, and `${NODEEXPORTER_PVE2_PASSWORD}` once it was named
  "pve2". A name that leaves out the service is now led by the
  service's name as it's written: `${NODE_EXPORTER_PVE2_PASSWORD}`.
  (#1159)
- **Search's "Press again to confirm" says on which server**: with two
  Unraids, stopping a container from search asked "Stop sonarr?", the
  server's name gone from its line. It now asks "Stop sonarr on Tower?".
  (#1138)
- **Search says when there are more actions than it lists**: it shows
  the first six, and said nothing of the rest, so a container past them
  (`immich_server`, searching "immich") couldn't be reached or known to
  be there. Like the other groups, it now says how many more there are,
  and to type more to narrow it down. (#1138)
- **Connect says when a new service answers, but not as it should**: one
  answering with an error (a 502 from a proxy, say) was added with just
  "… added", where one that timed out said it couldn't be reached yet.
  It now says "… added; it answers, but not as it should yet". (#1138)
- **Connect a service lists each group in order**: the services added
  since the list was made sat at the end of their group, after the rest
  (Healthchecks and Gatus after Caddy, autobrr last). Each group's full
  integrations, then its lighter ones, are now listed by name. (#1159)
- **A card says "1 stream"**, not "1 streams": a headline of one is named
  in the singular, on the media servers' cards and the lighter ones (Emby's
  streams, Immich's photos, Komga's books, Mealie's recipes, Grafana's
  dashboards, Prowlarr's indexers, Bazarr's episodes and Technitium's
  queries). (#1159)
- **Emby's card says "1 of 3 transcoding"**, as the Plex and Jellyfin cards
  beside it do, where it said "Transcoding 1", and leaves it out when
  nothing is playing. (#1159)
- **The Streams page says why a server's streams aren't counted**: it
  said "Couldn't read Den Emby just now" of a key the server refused, which
  won't come right by itself. It now says the server couldn't be reached
  just now, refused the sign-in, or didn't answer as it should. (#1159)
- **An integration on a host that doesn't exist says so**: where looking
  up a name takes longer to fail than an integration waits, as on some home
  networks, it said "Timed out", which pointed at the service. When nothing
  answered in time, the name is now asked for again, and it says "Name not
  found" or "DNS server didn't answer" when that was why. (#1159)
- **Removing a widget on no board doesn't say to switch off Shown**: it
  said "It isn't on any board right now", then to switch off Shown to take
  it off this board only. That's now said only of one on a board. (#1159)
- **Problems that clear together say "resolved" once**: a lighter
  integration's, Sonarr's, Radarr's or TrueNAS's alert read
  "resolved: Its last config reload failed; resolved: 1 upstream is down",
  each line under "Cleared" saying it again. It now reads "resolved: Its
  last config reload failed; 1 upstream is down", and what's still wrong
  is said once at the end. (#1159)
- **A second integration of a kind says what it's called**: a second
  Mealie's Name field was blank under "Mealie", though its card read
  "Mealie 2", and naming it "Mealie" saved with the card unchanged. The
  field now shows "Mealie 2" until it's named, and says when a name
  another integration has is why it's numbered. (#1159)
- **A tile's Integration picker is grouped**: it listed every integration
  in the order they were connected, and a renamed one ("Family recipes")
  didn't say what it was. It's now grouped as Connect a service is, and
  says "Family recipes (Mealie)". (#1159)
- **Library says how many it couldn't count**: with three Radarrs down,
  it counted the rest without a word. It now says "· 3 not answering", or
  "Not answering" when none has been read. (#1100)
- **A stale card says how old its figures are**: "Can't reach · last
  reading 12m ago", where STALE never said since when. (#1136)
- **A Sonarr or Radarr with an error isn't red to the number**: "13 this
  week" in red read as 13 errors. The week's count keeps its colour, and
  the red dot and "Needs fixing" say there's a problem. (#1169)
- **The deck's Seerr total is "Media requests"**: named "Requests", it
  read as the same thing as Traefik's and Caddy's requests a second on
  their cards. (#1159)
- **Test connection says what it found instead of metrics**: for Traefik,
  Caddy or the node exporter, "Is the URL a Traefik?" now goes on to say
  "It reports a Node exporter's metrics", "It reports metrics, but not a
  Traefik's", or "Nothing there reads as metrics". (#1159)
- **What's playing reads in full, and the same from Plex and Tautulli**:
  on a media server's tile for members, a long title was cut short before
  the tile was laid out, with room to spare, and on a phone its "…" sat
  alone on a line. A title is now cut only by the tile's width, and the
  whole of it shows on hover. A paused stream says "paused", after the
  ones playing, where it was listed as playing. And Tautulli words a
  stream as Plex does: "Severance · S02E10 · Cold Harbor" and "Dune: Part
  Two (2024)", not "Severance - Cold Harbor" and no year. (#1170)
- **A board whose cards are all for someone else says so**: a board open
  to everyone whose tiles are all set to Members or Admins only said
  "Nothing on Household yet." to a visitor, as if it were new and empty.
  It now says none of its cards are shown to visitors, with a Sign in
  when signing in would show some; a wall screen's says an admin can set
  a card's Who sees it to Everyone; and a member's says none are shown to
  them. Such a board is also left out of that person's board menu, unless
  it's the one their home page opens. (#1172)
- **A visitor's tile no longer says something's wrong beside a green
  dot**: a lighter integration's tile set to Everyone, Deluge's or
  Healthchecks', said "1 torrent has errored" or "1 check is late" to a
  visitor, where it isn't amber for them. What's worth a look is for
  those signed in, who see it amber, as the maintainer decided; a
  visitor's tile leaves it out. What turns a tile red still shows.
  (#1176)
- **A tile for everyone no longer says a service is offline when it
  answered**: a service that answered with an error read "offline ·
  Can't reach" on a board tile set to Everyone. It now reads
  "unavailable", true whatever went wrong, and still doesn't say what.
  (#1180)
- **A tile's ring isn't read out as an unlabelled image**: a screen
  reader came to the circle around an integration tile's number, on a
  board, the Monitor or Integrations, and had nothing to say of it. Its
  number and caption are still read. (#1168)
- **Confirm it's you no longer interrupts typing into an integration's
  editor**: a new address, username, key or password on a saved
  integration was saved on a pause, and the question about it took the
  keyboard before it was finished. Now each waits for Save now (or
  Ctrl/⌘+S) or Close, as the editor's footer says, and a key or password
  is tried against the service then, as does a change to Allow
  self-signed certificate or actions turned on, which ask the same.
  Closing the tab before then asks first, and Back closes the editor
  first, saving it there, even when it was opened from a link. Test
  connection asks on its own, as before. (#1164, #1167, #1179)
- **A lighter integration's tile says where it leads when edited on its
  board**: in a board's edit mode, its settings said a tile of Immich, say,
  opens the integration's page, which it hasn't; it opens the service
  itself, as Admin → Boards & widgets already said. (#916)
- **Plainer words on the lighter integrations**: a sign-in or key left
  blank says the service asks for one, where it said "Sign-in refused —
  check the username and password"; a card with two problems says both
  ("1 target is down; 1 critical alert is firing"), where the second read
  "(and 1 more)"; a version reads "1.93.0", without its tag's "v"; and a
  new one left part-way says it "hasn't been added yet", not that it "has
  changes that can't be saved", as any new app or bookmark does; and
  Connect says a refused token once, not "Mealie refused the token:
  Sign-in refused — check the API token". (#1116)
- **An app at port 9000 or 9090 keeps its address as its name**, where
  one at 9000 was named "Portainer": Mealie and MinIO use it too, and
  Cockpit 9090, which Prometheus also does. (#1116)
- **An integration past the limit says why it can't be added**:
  "CtrlCenter keeps 64 integrations, and has them: disconnect one to
  connect another", as Connect a service opens, where Connect said "Too
  big: expected array to have <=50 items" once the form was filled in.
  (#1136)
- **Open keeps the slash an app's address ends in**: a lighter
  integration's Open, led to the app for the same service, dropped it, so
  Traefik's dashboard at `/dashboard/` opened as a "404 page not found".
  (#1159)
- **A lighter integration's alert says when things get worse**: a
  Healthchecks whose late check went down sent only "🟢 resolved: 1 check
  is late", where two were now down. A count past what its alert said is
  sent again ("2 checks are down"), and a rule that clears beside another
  still tripped says so ("resolved: 1 check is late, though 2 checks are
  down"). (#1163)
- **A Homepage file with a placeholder left unquoted is read**, as
  Homepage reads it: `key: {{HOMEPAGE_VAR_MEALIE_KEY}}` was refused with
  "line 1 can't be read: object-based map does not support complex
  keys". (#1116)
- **An app brought in beside one at another port says which**: "Mealie
  here is at 127.0.0.1:9925", where the port was left out and both read
  "127.0.0.1". (#1116)
- **Make my board on My account hands the keyboard on**: the button goes
  once pressed, and the focus now moves to the widget to add, where it
  was left on nothing. With every favorite unpinned, the list says "No
  favorites pinned." rather than "Nothing pinned yet." (#1102)
- **A key typed into an integration's editor is tried once it's whole**:
  a pause of about two seconds tried half of it, and its refusal flashed
  up and was read out. Now it's tried when you press Save now or Close.
  And while an editor is open, the page's own Save now steps aside, so
  there's one, not a second that's greyed out. (#1099)
- **The Security checklist's Signed-out visitors row says only what
  applies.** It no longer says the status page lists the apps it checks
  when no app is for everyone, and its advice names only what is: a
  board's setting alone when only a board is open, not Select on Apps or
  Bookmarks. It's shorter on a phone too. (#1101)
- **The documentation search button has a consistent accessible name.**
  Its keyboard shortcut stays visible on desktop without becoming part
  of the button label. (#887) Thanks, @suirindo.
- **Larger tap targets on a phone**: Upcoming's View calendar, each of a
  feed's headlines and each bookmark are a finger's 44px, where they were
  16, 20 and 32. A larger screen is unchanged. (#819)
- **A board with no apps no longer offers to pin one.** On a phone,
  Favorites with nothing pinned asked to "Press Customize, then the star
  on an app" on a board with none; it's left off such a board now.
  Customize, chosen from the Menu or pressed low on a page, brings its
  banner into view, and a board other than the first shows its name where
  it has no greeting, so on a phone Kitchen doesn't look like Home. (#819)
- **On a phone, each app's tile says what it's for**, under its name and
  smaller ("Photos", "Movies and shows"), as on a larger screen: someone
  looking for the photos found Immich only by searching. (#819)
- **"Working, at its own sign-in page"**, where the household read
  "Working, behind a sign-in" as CtrlCenter asking them to sign in. One
  whose check counts a sign-in page as down says "Asks for its own
  sign-in". (#819)
- **A held wall screen says so.** A tap on a headline, a day or a card
  holds what's on show, and only the Hold button, in its corner, used to
  change. The screen now says "Held for two minutes · tap to let go" under
  the panels while it lasts. (#819)
- **The wall screen at night stays readable, and says why it's dim.**
  Dimmed from 22:00 to 07:00, its paler text (the weather's words, the
  date, the cities) went grey on grey. It's now lifted to read at night,
  and "Dimmed for the night" shows quietly at the top. (#819)
- **A screen reader reads a wall screen's world clock with its day
  apart**: on the ambient view, a clock on another day read "3:44 AMFri";
  it now reads "3:44 AM Fri". (#819)
- **Holding the wall screen's Hold button no longer leaves it.** The button
  stood in the corner that a three-second hold leaves the kiosk by, so
  holding it left the wall screen. It, and the favorites beside it, now
  keep clear of every corner. A screen reader hears one way out, "Leave
  the wall screen: hold for three seconds", where it heard four. (#819)
- **An app's status page shows the household what it is, not its
  address**: a member or visitor read "Backups · 127.0.0.1:9" under an
  app's name, which meant nothing to them. They now see its description
  alone, and only an admin sees the address beside it. (#982)
- **A lighter service's problem opens it in a new tab**, as its total and
  its card's Open do, and both say so to a screen reader (#1103).
- **A failed add keeps the keyboard on Connect**, instead of dropping it
  to the page (#1103).
- **A second unnamed service of a type is added as "Portainer 2"**, the
  name its card shows, not "Portainer" (#1103).
- **TrueNAS's warnings about plain http say what TrueNAS does**: it
  revokes a key that signs in to its WebSocket API over http, which
  CtrlCenter doesn't do there, as it reads the older REST API. The form's
  warning, the refused key's message and the documentation now say so,
  and that a proxy talking plain http to TrueNAS, or another tool, can
  cost the key (#1091).
- **The advice for a ping check that isn't allowed is now one that
  works**: adding `NET_RAW` to `cap_add` never helped, since CtrlCenter
  runs as an ordinary user. Docker lets the container ping by default; where
  a runtime doesn't, the reason "Ping isn't allowed here", the Help, the
  troubleshooting page and `docker-compose.yml` now say to set the
  `net.ipv4.ping_group_range` sysctl (#891).
- **A wrong two-factor code is announced**: "That code didn't match" is
  now read out by a screen reader, when turning two-factor on or off
  (#1101).
- **No empty gap under the recovery codes' Copy all and Download**: what
  they did is said beside them (#1101).
- **Integrations says when its cards are filtered**: after Problems or a
  total of several, a heading over the cards names what's shown, how many
  of how many, and has Show all. Problems is kept in the address, so a
  reload keeps it (#1100).
- **A total's caption wraps evenly**: Library's no longer leaves "week"
  alone on its second line (#1100).
- **A refused key no longer holds back the rest of an integration's
  changes**: a rename or a new address typed alongside it is saved, with
  the key from before still in use, while the editor says the new key was
  turned down (#1099).
- **A tile whose key was turned down reads "refused"**, and one whose
  service answered with an error or a page it couldn't read "not
  working", not "offline", for the admin: the service answered. Visitors
  still see only that it can't be reached (#1099, #1116).
- **Connect a service is headed by the name you type**, as its messages
  are, instead of "New Radarr" (#1099).
- **Site look's Light preview is labelled legibly**: its label was pale
  text on a faint chip over the light background, and is now white on a
  darker chip, as on the Dark one.
- **One bar over the admin on an upright iPad**: from 768px wide, the
  admin keeps its sidebar under the site bar, instead of a second bar with
  a menu button that took a tablet's height before any setting showed.
  Phones still have the menu (#1085).
- **A key or password Test connection was refused isn't sent again**:
  pressing Connect, or saving, after Test connection was turned down sent
  it once more, another failed sign-in, which qBittorrent counts toward
  shutting your address out, and the form said the refusal three times.
  It now remembers what Test connection heard, says it once, by the field,
  and calls a token a token where that's the field's name. Test
  connection's answer stays with the values it tested: typed over while it
  waits, it isn't shown under the new ones, and never beside a refusal of
  what's in the form. (#651)
- **Connect turns down a key that a lighter integration refuses**: Pi-hole,
  Lidarr, Prowlarr and the other lighter integrations were added with a
  wrong key or password without a word, and their card said "Not
  working". Connect now says the service refused it and offers **Add it
  anyway**, as it does for the full integrations, and the card says
  "Refused the sign-in". (#1131)
- **A lighter integration that answers as something else isn't
  "Connected"**: when its address answers but isn't the service (another
  app, a proxy's error), its card says "Is the URL a …?", as Test
  connection does, rather than "Connected" with empty or made-up numbers.
  (#1131)
- **Shortened counts read like the rest of a card**: a count under ten
  thousand is grouped ("8,561", not "8561"), and one in the hundreds of
  millions shows whole ("988M", not "987.…"). (#1131)
- **A card's big number shows whole at four digits**: 6,318 books read
  "63…" in the round badge beside a card's lines. A longer figure is now
  set a little smaller, so it fits. (#1131)
- **An icon whose light or dark version won't load shows its usual
  version** rather than a letter, and the icon picker's list and the icons'
  light and dark index are asked for once more when the icon set's server
  turns them down for a moment, as the icons themselves already were.
  (#1093)
- **The admin's small buttons are easier to tap on a phone**: "New board",
  "Board settings", the icon picker's "No icon" and "Upload image", the
  Integrations page's All and Problems chips and the rest are now at least
  44px tall on a phone, and as compact as before on a larger screen. (#1082)
- **Importing a backup keeps config.yaml as you wrote it**: the import
  wrote the whole file out again, every default spelled out and your
  comments gone, so restoring the config's own export grew it by half. It
  now changes only what the backup changes, as a save in the admin does.
  (#1085)
- **A calendar's cancelled events are left out**: a Calendar card showed
  an event its calendar had cancelled as if it were on, and a cancelled
  meeting of a series too. (#839)
- **A calendar that's down says so at once**: a Calendar card whose
  calendar didn't answer showed "Loading…" for up to twelve seconds on
  every visit before it said the calendar couldn't be read. Now a
  calendar that couldn't be read is asked again once a minute, and
  meanwhile its card, and a kiosk's ambient view, say so straight away.
  (#839)
- **An integration tile's caption can be read, units and all**: the word
  under a tile's ring or number was set in capitals 7 pixels high, which
  turned a speed's unit into "MB/S DOWN" beside a line saying "Up 257
  KB/s". It's now larger and keeps its own case. (#1173)
- **Seerr's coloured bar says what its colours are**: under the bar on
  its tile and on its page, a key now gives each colour's count and what
  it is (waiting, processing or available), which a screen reader reads
  out too. (#1173)
- **A long integration name isn't cut short by its tile's state**: on a
  phone, "· Worth a look" beside a long name squeezed it to "SEEDBOX
  DELUGE …" with no way to read the rest. The state's word now goes
  under the name when both don't fit, and a name still too long shows
  whole when you point at it. (#1173)
- **A red integration tile says so in words**: an amber tile says "Worth
  a look" beside its dot, but a red one had only the dot's colour. It
  now says "Needs fixing", as the integration's own page does. (#1173)
- **An integration tile's editor shows its service's icon**: on Admin →
  Boards & widgets, the tile's editor was headed by the letter "I" (for
  Integration) where its service's icon belongs. (#1173)
- **An editor's line under its name isn't cut mid-list on a phone**: in
  Boards & widgets and the other admin lists, the line under an open
  editor's name stopped where the screen ended ("Integration · for
  members · a third width ·"). On a phone it now takes a second line, and
  on a wider screen it ends in "…" where it's cut. (#1173)
- **An API card's Who sees it says what each choice shows**, as an
  integration tile's does: only admins, or everyone, visitors and wall
  screens too, who get the values it picks out and never its address,
  headers or the rest of the response. (#1173)
- **An integration's Name field says how long a name it takes**: it
  stopped at 60 characters, cutting a pasted name mid-word ("…4K
  Librar") before saying why. It now says the limit under the field from
  the start, and that its tiles show the name to everyone who gets them,
  and when a pasted name is cut at it, that anything past it was left
  off. (#1159, #1173)

### Security

- **A saved key is tested somewhere new only once you've confirmed it's
  you**, as saving it there already asked. Testing an integration's
  connection, or an API card's request, with the key, password or header
  left as saved (shown as dots) at another address, as another user,
  with its certificate unchecked, or in another request sent the saved
  secret on a signed-in session alone; it now asks **Confirm it's you**
  first. A key you type in yourself, or the test of what's saved as it
  is, doesn't ask. (#1158)

## [3.7.1] - 2026-12-15

### Fixed

- **A number field that stops at its maximum says so each time**: "At most 15." is read out again when another digit is typed past the limit, the note stays until the next keystroke instead of going on blur, and fields that don't clamp no longer carry the empty note. (#929) Thanks, @TariQMah.
- **The greeting hint in Preferences** now shows the greeting for the time it
  is in your chosen time zone, instead of always saying "Good evening". (#1037) Thanks, @haseemajaz.
- **A screen reader names Look's Mode buttons as they're shown**: on My
  account → Look it read them as "system", "light" and "dark"; it now says
  System, Light and Dark. (#1061) Thanks, @Phantom6Paradise7.
- **Monitors no longer points at an interval it does not show**: with status
  checks off, "An interval marked (site) follows the one above" had nothing
  above it. That sentence now shows only while checks are on, with the site's
  interval above it. (#967) Thanks, @Beehtrix.
- **Portainer's containers keep their names on a phone**: with actions on, a
  container row's buttons took nearly the whole row, cutting the name to a few
  letters and hiding "(unhealthy)" in the status line, and the environment's
  own row squeezed its name beside its tallies the same way. Names now keep a
  minimum width, the buttons and tallies wrap under them, and on a phone the
  container rows take less of an indent. (#751) Thanks, @Daronely.
- **Adding an account names the account in the toast**: "Added Riley"
  instead of the sign-in name "Added riley". (#978) Thanks, @Divyanshgupta2580.
- **An edit made while the last one was still saving isn't lost on
  leaving the page.** In any admin list, typing on while a save was on its
  way and then going straight to another page kept the newer edit; it's
  now saved once the first is through. (#1093)
- **A change made just before closing the page is still tried as it
  closes** when your favorites or dashboard are large, rather than refused
  by the browser outright. If it doesn't get there, it goes the next time
  CtrlCenter is opened, as before. (#1097)
- **Dialogs stay still under the pointer.** Confirm it's you, the
  two-factor and password dialogs, the icon picker, a monitor's dialog and
  the note about a preference too big to keep rose slightly when the
  pointer was over them, as cards on the page do. (#1104)
- **An editor's question about leaving takes the keyboard**: pressing
  **Close** or **Cancel** in an editor with a change that can't be saved,
  such as an app with no name, put **Keep editing** and **Discard changes**
  where the button was, and the focus fell to the page, so the next Tab
  started again from the top. It now goes to **Keep editing**, and back to
  **Close** or **Cancel** once you keep editing. (#794)
- **Allow actions from the dashboard says whose two-factor it waits for.**
  While it was greyed out, its hint told whoever read it to turn on
  two-factor under My account → Sign-in, but it waits for the founding
  account's, **admin**, so another admin turning on their own changed
  nothing. It now names that account. (#1089)
- **The search's results follow the arrow keys.** In the site bar's search,
  a long list of results kept still while the arrows moved past its bottom,
  so the result Enter would open was out of sight. The list now scrolls to
  it, and a screen reader knows the list is reached from the search field.
- **A screen reader reads the bottom bar's My account tab in one go**: with
  notifications waiting, it heard "My account , 3 new notifications", a
  stray pause before the comma. (#1043)
- **Favorites pinned on two devices are both kept**: an app pinned on one
  device while it was offline, or on a page closed before it went,
  disappeared from Favorites when another device had pinned a different
  one meanwhile, as your account's list was kept whole. Pins and unpins from
  both are now merged, and so are the apps and groups you hide; where both
  chose a start board, or changed My board, the one that reached your
  account first is kept, and My account says the one made here wasn't. An
  app you hide isn't shown among your favorites: one pinned on one device
  as another hid it showed in Favorites and under Hidden at once. It's
  among them again once you show it. (#1056)
- **A setting changed and set back on another device isn't overwritten by
  a change that waited**: a change that waited to reach your account, made
  offline or on a page closed before it went, was saved over one another
  device had saved meanwhile whenever that device had set the setting back
  to what it was, such as Motion from Reduced to As themed and back to
  Reduced, and the page said "Saved". Your account now keeps when each
  setting last changed, so the other device's change stays, as it reached
  your account first, and My account says which change made here wasn't
  kept. (#1055)
- **My account's Notifications says how it saves.** It showed the line
  meant for your look and preferences, "Saved to your account" and Save now,
  whatever its own changes did. It now says each change is saved as you
  make it, and still says so when one couldn't be.
- **No "a newer change was kept" when there wasn't one.** A change made just
  before leaving a page, such as picking a theme and pressing Home, got to
  the account, but the next page said a newer change from another device
  had been kept over it. It now says another device's change was kept only
  when one was.
- **A JSON check asks for its query**: one saved without a query could never
  pass, and read as down. The app's editor now asks for one, such as
  `$.status == "ok"`, before it's saved. (#1071)
- **The icon picker offers CtrlCenter's own logo**: searching for "ctrl" or
  "CtrlCenter" found nothing, so an app card for CtrlCenter itself kept a
  letter. Its logo is now among the choices. (#962)
- **The theme in use shows its Default badge beside its tick**: when the
  site's own theme was also yours, its **Default** badge ran under the tick in
  the tile's corner. (#864)
- **The sun's glow on the Weather page is round at either end of its arc**:
  near sunrise or sunset it was cut square at the edge of its drawing, a pale
  box beside the sun, most of all in light mode. (#863)
- **A long theme name is cut between words**: a saved or imported theme's
  name past 40 characters was cut mid-word and could leave a space before
  the ellipsis ("…wall tablet …"). It's now cut at a word's end where it can
  be, with the ellipsis right after it. (#1032)
- **A skipped welcome's last screen fits it**: after **Skip the rest**, the
  welcome ended on "Everything you chose here, and more, is on the My account
  page", though nothing had been chosen. It now says what you skipped is
  there, whenever you want it. (#1035)
- **A visitor's Favorites say so once**: signed out, My account's Favorites
  section had a group headed Favorites again right under its title. That
  group is now "Pinned apps". (#1066)
- **A new key the service turns down isn't saved over the one that worked**:
  an integration's settings saved a key as it was typed, so a typo in a new
  one took the integration down, with "Saved" beside the test's "Invalid API
  key" and no way back to the key before. A new key or password is now
  checked with the service first: one it refuses isn't saved, the editor
  says so where it was typed, and offers to put back the one before or save
  the new one anyway. (#975)
- **A service connected by hand is asked about its key first**: **Connect a
  service** added whatever key or password was typed, so a typo left a new
  card red until someone worked out why. Connect now checks it with the
  service first: one it refuses isn't added, the form says so under the
  field, and **Add it anyway** adds it all the same. A service that can't be
  reached yet is still added. (#1083)
- **An icon the icon set's server turns down is asked for again**: jsDelivr,
  which serves the dashboard-icons set, sometimes refuses a less-used icon
  for a moment, such as Synology DSM's, so an app given it could show its
  first letter instead. CtrlCenter now asks once more a second later before
  giving up. An icon it has fetched stays stored, whatever the server says
  later. (#1084)
- **The last rows of choices are one Tab stop too**: Apps' **Show one
  group**, Integrations' **All** and **Problems**, qBittorrent's torrent sort
  and a service page's **Hour** and **24 hours** were still a Tab stop for
  each option, with no arrow keys. Each is now one Tab stop, on the option
  shown, the arrow keys move between the options, and Enter or Space picks
  one, as with every other row of choices. A screen reader's "Left the layout
  editor." no longer stays at the end of the board after it's said. (#1087)
- **A short section of an item's settings leaves no empty stretch under
  it**: on a wider screen each section was held to a set height, so one with
  little in it, such as an integration's Alerts, sat over some 200px of
  nothing above the Save line. A section is now as tall as what it holds, or
  the list of sections beside it. (#916)
- **A screen reader meets a board's integration tiles one by one**: signed
  out, where a tile is no link, the tiles side by side were read as one run
  of text, with nothing to say where one ended. Each is now a group under
  its service's name. (#916)
- **An integration's card says whole why it can't be reached**: the reason
  was cut to a line ("Use a status page's address, …/st…"), with the rest
  only in a tooltip that a phone or the keyboard can't reach. It now wraps
  onto as many lines as it takes, on the Integrations page and on a board's
  tile. (#916)
- **A total on the Integrations deck opens what it adds up**: Library added
  up every Sonarr and Radarr but opened the first one's page, which said
  only its part ("This week 20" under a total of 51), and Downloads,
  DNS queries, Requests, Storage, Network and Containers did the same with
  two or more services. A total of several now shows just their cards, under
  its name beside All and Problems; a total of one still opens its page. One
  of a lighter service alone, such as DNS queries with only Pi-hole, opened
  the service itself in the same tab; it now opens it in a new one, as its
  card's **Open** does. (#797)
- **The Integrations deck says whose tiles need fixing**: beside
  "Attention needed" it said "3 problems" for the services whose tiles were
  red for trouble of their own, naming none of them. It now names them, the
  first few by name: "Prowlarr, Scrutiny and 2 more need fixing". (#1072)
- **Seerr's requests say what its Processing figure counts**: Seerr counts
  every approved request as processing until it's available, while the list
  under the figure called the ones not yet sent for download "Approved", so
  the two could disagree. Those rows now say Processing too, and a 4K
  request goes by its 4K copy, as Seerr counts it. (#1072)
- **Several old copies of the config share one row**: on the Security
  checklist each took a paragraph of its own, three of them a screen and a
  half on a phone, and each was its own item on the Overview. They're now
  one row, with a line and a **Delete** for each copy, and one item. (#960)
- **An old copy of the config's row says which copy it is, and how to go
  back to it**: on the Security checklist, `config.yaml.bak` was kept "from
  before an import or a format change", without saying which; the copies'
  names weren't links, as the other rows' are; and an import's question
  didn't say that its copy takes the place of the one the row is about. The
  row now says which it was, its name leads to how to go back to the copy,
  and the import says it replaces the copy kept before. (#960)
- **The Overview's Open checklist goes to the row it's about**: it opened
  Security at its top, and on a phone an old copy of the config's row was
  more than a screen further down. It now scrolls to that row and marks it.
  (#960)
- **Setup's theme step shows the preview by the theme you tapped on a
  phone**: the dark and light preview sat above all sixteen themes, two
  screens up from a tile near the end, so neither it nor the tile was in view
  after a tap. On a phone it now opens under the tapped theme's row, which
  stays where it was. (#792)
- **Setup's Status and alerts step says where the alerts are**: it showed
  one switch, off on a new install, and the fields for where alerts go came
  only once it was on, with nothing to say so. Its hint now says that turning
  checks on lets you choose where alerts go. (#963)
- **Searching the admin for an incident offers posting one**: "incident"
  found the notes on past outages, which open the status page, where
  nothing can be posted. **Post an incident** now opens a new announcement
  with Incident chosen, as **Maintenance windows** does for maintenance.
  (#968)
- **The admin's search says why a page came up, and when there are more**:
  "sonarr" listed Inbound webhooks without a word about what it had to do
  with Sonarr, and "api key" listed six of 28 integrations as if they were
  all. A page found by what it's for now says that under its name, and a
  list that stops short says how many more matched. (#875)
- **A keyword or JSON check says why it's down**: one whose word wasn't on
  the page, or whose query didn't match, read "Down · HTTP 200" on Admin →
  Monitors, the status page and the Overview, and its outage log and alert
  gave no reason. It now says **Keyword not found**, **The JSON query didn't
  match**, **The answer isn't JSON**, **The JSON query isn't valid** or
  **The page is too large to search**, ahead of the code it expected.
  (#1071)
- **The version on the Overview can be copied, or sent with a bug
  report**: at the foot of the page, which on a phone is a long way down,
  it could only be selected by hand. **Copy** beside it now copies it, or,
  where the browser keeps the clipboard from a page reached over plain
  http, selects it for Ctrl+C. **Report a bug** opens the bug report form
  with it filled in. (#915)
- **The Security checklist's Signed-out visitors row leads to what it
  counts, and says how to keep things for members**: its title was the
  checklist's only one that led nowhere, and its advice named only an app's
  or a bookmark's editor, and nothing for a board. Its title now opens the
  page of what it counts: Apps, or Bookmarks, or Boards & widgets when only
  boards are open to everyone. It says to use Select and **Who sees them**
  on Apps or Bookmarks, and a board's **Who can open it** under Board
  settings. (#915)
- **Turning on two-factor puts you on your recovery codes**: after
  **Activate**, the keyboard's place fell back to the page behind the
  dialog, and a screen reader wasn't told the codes had appeared. It now
  starts at "Save your recovery codes", which says how many there are.
  (#915)
- **An admin page opens whatever follows `#` in its address**: one ending in
  a stray `%`, such as `/admin/apps#50%`, showed an error in place of the
  admin. The part after `#` is now left alone when it isn't a setting's or a
  checklist row's.
- **The admin's messages no longer sit over what you're working on**: a
  message such as "Changed who sees 3 bookmarks" came up in the bottom right
  corner for a few seconds, over the rows it was about, and on a phone over
  the bottom bar's tabs. It now comes up above the bottom bar on a phone and
  at the top right, under the site bar, on a larger screen, and a message
  with nothing to press lets a click through to what's under it. The same on
  My account and in the setup. (#1074)
- **My account's badge says "Saving…" while your display name is on its
  way**: it said "Saved to your account" before the name had arrived. It
  already said "Saving…" for a preference. (#1074)
- **Boards & widgets' board tabs are a finger's size on a phone**: each
  board's name above the list was 32px tall, under the 44 a tap needs.
  (#1074)
- **Your icons' Delete can be found and reached**: in the icon picker, the ✕
  on an icon you uploaded showed on a larger screen only while pointed at,
  and on a phone it, and the picker's own Close, were far smaller than a
  finger. They're now always shown, and a full-size target on a phone.
  (#1074)
- **On a phone, Menu is marked on every page it leads to**: on Weather,
  Calendar, Help, your notifications and the admin portal, which live in
  Menu's sheet, the bottom bar marked no tab as where you are. (#1074)
- **A Homepage file of empty groups says there's nothing in it to bring
  in**: a `services.yaml` whose groups had nothing under them was read as
  Homepage widgets, each group listed as "The Media widget" that couldn't
  come in. (#1073)
- **An import past its limits says how to bring in the rest, as the file
  allows**: past what one import takes, the note said to read the rest "from
  a file of their own", which can't be done with an Uptime Kuma backup, and
  a browser's bookmarks said to export the others on their own, which no
  browser does. It now says to import the files one at a time when together
  they're too many, to copy the rest of a file into one of its own, or, for
  a Kuma backup, to add them by hand. Flame's says that only its first 1,000
  apps or 2,000 bookmarks are read, each time, so importing it again brings
  the same ones. (#1073)
- **Where a change stands is in sight where it's made**: on My account, the
  line saying whether your account has a change sat at the foot of Look,
  Preferences and Your dashboard, some 1,300px down Look on a desktop and
  out of sight in a phone's open section, and said the same under each: a
  Look change made offline had Preferences say "Not saved to your account
  yet" too. While a change is waiting, the line now stays in sight at the
  foot of the screen as you scroll, names the section it's waiting in, and
  the list marks that section. Elsewhere, a quiet mark on your avatar, in the site bar and the
  bottom bar, says a change hasn't reached your account yet, wherever it
  was made: pinning a favorite offline said nothing. (#1043)
- **Signed in, a page is drawn with your own units and favorites from the
  start**: right after signing in, or on a device whose account had changed
  since it last loaded, the home page first showed the site's units and
  "Nothing pinned yet", then jumped to yours a moment later, the favorites
  pushing the cards down. It's now drawn with your account's units, time
  zone, favorites and hidden cards from the first moment. The temperature
  the page arrives with, read in the site's units, is shown in yours until
  your own reading comes, where one frame read "54°C"; and the Weather page
  shows its first figures in the units they were read in. (#1030)
- **A look made from a theme kept in another browser keeps its name**: when a
  browser has more saved themes than an account keeps, they stay in that
  browser, and a look made from one of them reached your other devices as
  "Your own colors" and "your own look". It now carries the theme's name
  there, on My account and in the Look tab, and before another theme goes on
  over it the Look tab says it's saved in another browser. Once that look is
  changed by hand, it's your own colors again. (#1051)
- **A page left open picks up what you change on another device**: a page
  that stayed open, a wall tablet above all, went on showing what it loaded
  with, °F a minute after a phone set °C, under "Saved to your account". It
  now asks your account for its copy when you come back to it, and within
  five minutes while it's in sight, and loads again to show a change once it
  hasn't been used for a minute. A change of its own still on its way is
  kept, and it never loads over text being typed or an open dialog. (#1057)
- **The Help's Accounts and sign-in topic starts with what to do**: signing
  in, adding an account and signing in with a provider or through a reverse
  proxy were described in long paragraphs, there and in the documentation
  site's Guide. Each now opens with numbered steps, naming the controls as the
  app labels them, and the details follow. (#861)
- **The Help's Alerts topic starts with what to do**: adding a channel,
  choosing what it hears, quiet hours, members' notifications and the alerts
  of API widgets and integrations were described in long paragraphs, there
  and in the documentation site's Guide. Each now opens with numbered steps,
  naming the controls as the app labels them, and the details follow. (#861)
- **The Help's Integrations topic starts with what to do**: connecting a
  service, TrueNAS, a Docker host without Portainer, Gluetun, actions and a
  tile for visitors were described in long paragraphs, there and in the
  documentation site's Guide. Each now opens with numbered steps, naming the
  controls as the app labels them, and the details follow. (#861)
- **The Help's Boards and widgets topic starts with what to do**: adding
  a board, opening one as a kiosk and laying one out were described in long
  paragraphs, there and in the documentation site's Guide, where the steps
  were hard to pick out. Each now opens with numbered steps, naming the
  controls as the app labels them, and the details follow. (#861)
- **A search result opened in a new tab leaves the keyboard where it was**:
  coming back to CtrlCenter's tab, the focus was on nothing, and the next Tab
  started again from the top. It's now back in the search field, emptied, or
  on a phone on the Search tab. (#794)
- **Apps has a way past what was found on your servers**: Skip to content
  landed above **Found on your servers**, whose rows are two or three Tab
  stops each, so your own list and New app were still some 22 presses away.
  The card now starts with **Skip to your apps**, seen while it has the
  keyboard, which goes on to your list. (#794)
- **A page opened from the admin's list starts the keyboard at its heading**:
  the focus stayed on the link in the list, so the next Tab went on down the
  list, and Apps' New app was some 37 presses away. It now goes to the new
  page's heading, and Tab carries on into the page. (#794)
- **Opening and closing the layout editor or Customize keeps your place on
  the keyboard**: after Menu → Edit this dashboard, the editor's Done or
  Escape, Menu → Customize or Customize's Done, the focus fell to the page
  with no ring anywhere, and the next Tab started again from the top. The
  editor now opens on its first card and Customize on its banner, and
  closing either goes back to Menu. (#794)
- **The layout editor shows what its keys do, and says when Escape has left
  it**: a card with the keyboard showed a ring and nothing more. What Enter,
  the arrow keys, Shift and Escape do was said only to a screen reader, and
  Escape with no card selected left the editor without a word. A card now
  shows its keys while it has the keyboard, the unselected one saying that
  Escape leaves the editor, and a screen reader hears that it has. (#796)
- **Up and Down move a card in the layout editor up and down**: on a larger
  screen, where cards sit side by side, Down moved a selected card one place
  along, often sideways, and Shift+Down made it shorter. Up and Down now move
  it to where the card above or below it is, and Shift+Down makes it taller,
  as Shift+Right makes it wider. (#796)
- **The layout editor's toolbar is tabbed through in the order it's drawn**:
  on a larger screen Done is drawn at the end, but Tab reached it third,
  before the board menu, Add widget and the size steppers. Tab now goes
  through the toolbar as it's drawn, Done last. Revert and Reset move to
  before Undo to make that so, and on a phone the row with Undo and Done is
  now the one at the screen's bottom edge. (#796)
- **Setup's themes answer the arrow keys**: they're read out as radio
  buttons, which promises that the arrow keys choose among them, but each was
  a Tab stop of its own and the arrows did nothing. Tab now stops once, on the
  theme chosen, and the arrow keys choose the next or the one before. (#795)
- **The icon picker's results are one Tab stop**: each of up to 120 icons
  was a Tab stop of its own. Tab now stops once in the library's icons and
  once in yours; the arrow keys move between them, up and down by the rows on
  screen, and Enter picks one. (#795)
- **Theme, scene and palette tiles are one Tab stop a set**: each theme,
  scene, palette, design, font and wallpaper pattern was a Tab stop of its
  own, so getting past the 25 scenes took 25 presses, and the arrow keys
  scrolled the page. Tab now stops once in each set, on the one chosen; the
  arrow keys move between the tiles, up and down by the rows on screen, and
  Enter or Space picks one. (#795)
- **A segmented choice is one Tab stop, and the arrow keys move along it**:
  each option of a choice such as Mode, Density or "Counts as up when" was a
  Tab stop of its own, and the arrow keys did nothing or scrolled the page.
  Tab now stops once, on the option chosen, the arrow keys move between the
  options, and Enter or Space picks one. (#795)
- **Connect a service opens by its button, and gives the keyboard back**: its
  form opened below every card, some 2,500px down on a full page, and closing
  it left the page down there with focus on nothing. It now opens under the
  button, Enter in a field connects, choosing another service before typing
  anything closes without asking about changes, and on a phone Connect stays
  beside Cancel. Closing any new item's form unsaved (a new app, bookmark or
  channel too) puts the keyboard back on the button that opened it. (#881)
- **A group's name says when it's at its limit**: the Groups list's name
  box stopped taking letters at 60 without a word, as the other name fields
  now say. (#928)
- **A browser's bookmarks past what one import takes say how to bring the
  rest**: the file said only "One import brings in 1000 at most." It now says
  which came in and how to bring in the others, as the other files' notes do.
  (#934)
- **Setting your first password says which current one it means**: the
  dialog asked for the "Current password" without saying that, the first
  time, it's the ADMIN_PASSWORD you signed in with. It now says so under the
  field. (#909)
- **Setup reads a name that looks like an address as a name**: in the apps
  step, "http://10.0.0.7 my.nas" was taken as two addresses. A line with one
  written-out address and a bare word is now that address and its name; and
  a skipped line is no longer broken mid-word. (#871)
- **A change in one tab reaches the browser's other tabs**: each tab went on
  showing the settings, theme and favorites it opened with, under a save line
  saying all was saved. A tab out of sight now loads again as soon as another
  changes one, and the tab you're using does once you leave it. (#1045)
- **A board's cards don't jump when the page loads**: on a larger screen they
  were first drawn in the order they're listed, then moved into their places
  once the page's script had loaded, visibly so on a slow connection or while
  a slow calendar or feed was still coming in. They're now drawn in their
  places from the start. (#957)
- **Headings between the cards stay readable over a scene**: on a phone,
  Daybreak's striped sun ran through the Favorites heading, Customize and
  "Nothing pinned yet", and other scenes' lines through a section's title and
  its link, so they read as struck through. Text set on the page itself now
  has a soft halo of the page's colour. (#1028)
- **A save keeps more of what `config.yaml` couldn't read**: a theme with a
  mistake in it, and a group, board or integration row with a mistake that
  shares its id with a valid one, were removed from the file at the next save
  in the admin. They now stay as written, as an app with a mistake does, so
  fixing them in the file brings them back. (#890)
- **Every row `config.yaml` can't read is named**: a theme with a mistake in
  it, and a row of a list inside the settings or inside another entry (an
  alert channel, a status announcement, a search shortcut, a webhook button,
  a board's layout row, a card's item, an account's passkey) was left out
  without a word. Each is now named on the Overview's **Needs attention** and
  in the log, with what's wrong, as apps and boards already were. (#890)
- **A first start writes its new `config.yaml` whole**: when several pages or
  build workers read the config at the same moment on a new install, one
  could read the file half-written and stop on a setting cut short. Its
  defaults are now written aside and put in place whole. (#923)
- **Setting your own password says what it does, and shows at once**: on My
  account, Sign-in, the section still said you sign in with `ADMIN_PASSWORD`,
  and still offered **Set a password**, until the page was loaded again;
  nothing said that `ADMIN_PASSWORD` stops signing you in once you have your
  own; and the dialog titled "Set a password" had a "Change password"
  button, the name a screen reader gave it too. The section now updates in
  place, says the variable no longer signs you in, and the dialog is "Set a
  password" throughout. (#909)
- **The sign-in page says when you're signed in already**: opened while signed
  in, it showed the form alone, as if nobody were. It now says who you're
  signed in as, with **Go to your dashboard** and **Sign out**, and keeps the
  form below for signing in as someone else. (#1048)
- **Switching On this browser brings you back to the choice, wherever the
  page would open**: an account asked to set up a second factor or change
  its password first opened on Sign-in after the switch, where the choice
  isn't, so focus started at the top of the page. The page now opens on
  Preferences after a switch, with focus on the choice. (#1031)
- **A new account's greeting has a name to say**: signed in, the greeting uses
  your display name alone, and the welcome never asked for one, so a new
  account was greeted by no name until it found Profile. The welcome's last
  screen now offers a place for it, if the account has none, and it can be
  left empty. (#1062)
- **Your display name is kept when it can't be saved, and sent later**: on My
  account, Profile, a name saved offline said "Couldn't save — Failed to
  fetch", the browser's own words, beside a badge saying "Saved to your
  account", and it was never sent: back online nothing happened, and a
  reload brought the old name back. It now says you're offline and that the
  name is kept in this browser, the badge says so too, and the name is sent
  once it can be, even after a reload. Saved, it says "Saved to your account
  · follows you to every device", as the other sections do, where it said
  "Saved". (#1052)
- **The welcome counts its steps the same each time**: opened again after
  its password was chosen, "Step 2 of 3" became "Step 2 of 2", and where a
  passkey can be made the count went up a moment after the page opened. The
  password now comes before the counted steps, and the count shows once it
  is known. (#1062)
- **The Help covers the guided setup and your first password**: it said
  nothing of the setup a new install opens on, of **Continue setup** on the
  home page, or that the password in your `.env` file is only a starting
  point, which stops signing you in once you set your own. (#910)
- **Continue setup puts you on the step it opens**: focus was left on
  nothing in particular, so a screen reader started from the top of the
  page. It now starts at the step's heading. (#910)
- **The home page's setup line says whether setup has started**: before any
  step was saved it said "Setup isn't finished. It's waiting at step 1 of
  5"; it now says setup hasn't started, with **Start setup**. And with a
  setup reopened, "Your dashboard is ready" no longer shows above the line
  saying it isn't finished. (#910)
- **A setup step in `config.yaml` that isn't one no longer loses the setup**:
  with `setupStep` set to 9, -1 or a word, the home page's "Setup isn't
  finished" line went and the guided setup couldn't be opened, with only
  the server's log saying why. It's now read as the nearest step, or the
  first, and the setup carries on from there. (#910)
- **Setup reads a name written after an address, and says what it added
  once**: in the apps step, "http://10.0.0.7 NAS" was skipped as "not an
  address", and an address pasted twice was left out without a word, so
  twelve lines made "11 apps". The name can now come before or after the
  address, and a repeated one is listed as added once. (#871)
- **Setup's list of steps says which you skipped**: a screen reader heard a
  step you skipped read as "(done)". Each step you pass now says whether it
  was saved or skipped. (#871, #910)
- **Setup's theme step shows the theme you have**: on a new install no theme
  was marked as chosen, though Default is what the site wears. Default is now
  chosen and previewed from the start, and finishing without picking another
  still changes nothing. (#964)
- **The Integrations deck says whose its alerts are**: "2 TrueNAS alerts",
  where "2 alerts" beside the other problems didn't say. (#936)
- **Sonarr's and Radarr's shorter cards end with their lists.** On a
  desktop, "Coming up" and "Disk space" were stretched to the height of the
  card beside them, with a large empty space under their rows. (#918)
- **An integration's page says in its status when something's wrong.**
  Sonarr's page read "Live" with a green dot while its Health card warned
  that an indexer was unavailable, so nothing could be fetched. The status
  says **Worth a look** in amber, or **Needs fixing** in red, as the
  Integrations deck does, and the dot beside an integration's name in its
  settings is red when its card is. (#936)
- **Seerr's card leads with the requests waiting for you.** Its number
  was how many were processing, "2 processing", while three waited for
  approval, which are the ones to act on. When some are waiting it shows how
  many, with the first of them, and how many are processing under it; with
  none waiting it shows the processing as before. The same on a board's
  Seerr tile. (#868)
- **A chart's legend agrees with the cards above it.** Under **Over
  time** on Seerr's page, the legend gave the last reading recorded, a
  minute or two old, so after an approval it said "Waiting 3" beside a card
  saying 2. It gives the page's own figures now, there and on Docker's and
  Portainer's pages, whose counts change with an action. (#868)
- **Seerr's page says what a decline did.** Approving a request said so
  in a message that sat over the next card, and declining one said nothing;
  both are said in the list now, under its heading, and a screen reader
  hears them. After declining the last one with the keyboard, the focus
  goes to the list rather than the top of the page. The button reads
  **Decline**, as Seerr, the request's status and the Help say. (#868)
- **An integration's page says where to turn its actions on.** With
  them off, Docker's and Portainer's pages said to turn them on "in
  Settings", where they aren't, and qBittorrent's said nothing. Each now
  links to **Allow actions from the dashboard** in the integration's
  settings, under **Page and tile**, as Seerr's does. (#988)
- **An integration's action that doesn't happen says so in words.** When
  qBittorrent, Seerr, Portainer or Docker turned an action down, the page
  showed a bare "HTTP 404" under the list's heading. It now says what didn't
  happen and why, in the row it was for: "qBittorrent didn't recheck
  Aftersun: it answered 404". A screen reader hears it, and the keyboard's
  focus stays on the button you pressed rather than falling to the top of
  the page. (#869)
- **qBittorrent's page says why on a phone.** Its torrent count turned
  red with "2 downloading · 1 stalle…" cut short, hiding the errored
  torrent that made it so; it's amber now, as the Integrations deck and the
  Overview call it, and leads with "1 errored". A long torrent name wraps
  between its parts, not in the middle of one, an errored torrent's progress
  bar keeps its length with its buttons under it, and the buttons are a
  finger's height. A number's line under it on any integration's page runs
  to two lines on a phone rather than being cut short. (#870)
- **The Integrations deck's totals say their second line whole.** At a
  desktop's width, Library's "grabbed or imported this week" was cut short
  to "grabbed or imported this …"; it runs to a second line now, as it does
  on a phone. (#878, #936)
- **The Integrations page's Open and Configure line up across a row.**
  Beside a taller card, such as one with a chart, a card's buttons sat
  higher, over an empty strip. (#878)
- **An integration's card shows its whole caption.** The word under a
  ring was set inside it, where qBittorrent's read "DOWNLOADIN", clipped;
  it sits under the ring now. The words under a plain number, such as
  Speedtest Tracker's "Mbps download", ran past it to the edge of the card;
  they wrap now, with room between them, so "in the queue" no longer reads
  as one word. The same on a board's tiles. (#878, #870, #936)
- **A donut's legend keeps its words.** Beside a donut on an integration's
  page, a long name was cut short with room to spare: AdGuard Home's
  "Blocked …" and "Safe Browsi…", Sonarr's "Unaired …". It wraps to a
  second line now. (#877, #918)
- **Admin → Apps says each thing once, and whole.** An app that isn't
  checked showed a "Not monitored" badge beside "Not checked" in its status
  column; the badge now shows only where the column doesn't, on a narrow
  screen. An app in no group reads "No group", as the filter does, not
  "None". "Waiting for a check" wraps rather than being cut to "Waiting for
  a c…". In **Select**, the group field's "Group (empty for none)" fits,
  and after **Apply** under **Who sees them**, or any change that clears
  what's ticked, the focus stays on the bar, where it fell to the top of
  the page; **Cancel** gives it back to **Who sees them**. (#934)
- **What the importer says before and after fits what happens.** The note
  after **Add** stays when a large import's page takes a while to come
  back, where it was gone, and with integrations among what came in, it
  says how to put their numbers on the home page: an Integration card on
  a board. A file whose every item is here already says so, without the
  source's notes on how things would come in. The preview shows where an
  app, bookmark or integration goes with its path (`192.168.1.2/admin`),
  not its host alone. (#934)
- **The importer keeps your place.** After **Read**, the focus goes to the
  preview; after removing a chosen file, to the next file's remove button;
  after **Start over**, to **Choose files**; and when reading or adding
  fails, back to the button pressed. It fell to the top of the page each
  time, and a keyboard or screen reader user lost their place. (#934, #874)
- **A large import's preview fits on a page.** Each kind of item, and the
  list of what isn't brought in, shows its first 30 rows and a button for
  the rest, where 1,000 apps and 2,000 bookmarks, or 250 Uptime Kuma
  monitors, made a page tens of thousands of pixels tall with **Add** at
  its foot. A kind's box still picks all of them. What's past one import's
  limit says how to bring the rest in. (#934, #874)
- **The Status card's settings point to Monitors**, the page's name in the
  menu, where they said status checks are switched on "under Checks".
  (#874)
- **Admin → Monitors shows the whole of what makes a check up.** A long
  rule, such as one with "certificate watched" at its end, was cut off on a
  desktop and, on a phone, didn't show its end at all; now it wraps. (#874)
- **Importing an Uptime Kuma backup says what changes on the way in.** The
  preview says why accepted codes gain 300-399 on every kind of check, not
  only keyword and JSON ones; shows the codes a check starts with when
  Kuma named none, how long a check waits before giving up, and a JSON
  query's path; and says when an interval under a minute (or between
  minutes) is rounded, and when a timeout or retries are more than a check
  takes. A JSON query with no expected value checks that its field is
  there, where it came in as `== ""` and down. A DNS monitor for
  `example.com` no longer names it twice. That ping checks need NET_RAW is
  said once under the file, not on every ping row. Long names from any
  dashboard are cut at a word with "…", not mid-word. When a Kuma check
  takes the place of another file's (Homepage's ping, say), the preview
  says the other check is dropped. (#874)
- **Bringing in Homepage's Docker hosts picks only what can come in, and
  remembers what didn't.** No more integrations start picked than fit,
  where all of them were and each had to be unpicked by hand; a host
  Homepage reached with TLS starts unpicked, as its row says it won't work
  as it is; a host without a port is left behind with why, where it
  refused the whole file; and what's left behind, a socket host among it,
  links to Integrations to connect it by hand and is listed again after
  **Add**. Long host names no longer all read the same, cut at 60
  characters: they're cut in the middle and numbered if they'd still
  match. What each host needs is said once, not on every row, without
  saying Homepage used a socket proxy, and the offer to lay out the home
  page says which of the file's groups it leaves out, and why. Docker's
  icon is its blue whale, where it was a dark or white blob. (#914)
- **Folded groups sit close together on a phone.** Each folded group's
  heading on the home page stood about 85px below the last; now they read
  as a list. A long group name wraps beside its "12 apps", which no longer
  breaks over two lines. (#900)
- **A Homepage file with an empty group, a broken line or long names comes
  in.** A group with nothing under it refused the whole `services.yaml`;
  now it's skipped and the rest comes in. A file that breaks on one line
  was called "not JSON, YAML or a bookmark file"; now the preview says it's
  YAML or JSON and which line can't be read, and that a JSON file that ends
  too soon (an Uptime Kuma backup, say) may have been cut off. A group's
  name longer than a group's 60 characters is cut at a word, without a
  bracket left open, and the preview says so. Groups inside a group come in
  after it, in the file's order, where the inner one came first. (#900,
  #874, #914)
- **A service's status page gives each figure once**: the tiles for 1h, 24h,
  30d and 90d sat above a graph whose heading repeated the chosen range's
  uptime, and a response-time chart whose heading repeated its average and
  peak, so a phone showed the same numbers twice. The headings now name the
  range, and the tiles keep the figures. (#983)
- **An admin's search shows what each result is, and says it finds
  settings**: every admin result wore the admin's shield, Sonarr's integration
  too, and the field's name, which a screen reader says, left the settings
  out. An integration now shows its service's logo and an alert channel a
  bell, and an admin's field is "Search apps, bookmarks, boards and pages, and
  settings". (#875)
- **Security's Stored credentials leads to where an API key is changed**: it
  said a service's key is changed "on its integration" as plain text. Those
  words now go to Integrations. (#875)
- **Send test keeps your place and shows what it did**: pressing it dropped
  the keyboard's focus to the top of the page, and the channel's Recent
  deliveries kept reading "Trying again since…" until the page was reloaded,
  though the test had gone through. The focus stays on the button, the
  deliveries are read again as soon as the test is done, and the Help says a
  test that gets through sends what was waiting for the channel. The same
  buttons that test a calendar, a feed or an integration keep the focus too.
  (#875)
- **A channel's test alert says it's a test**: Send test arrived as "🔴
  CtrlCenter test alert is down" under "Service down", which read like a real
  outage to whoever else gets the channel's alerts. It now reads "🔔
  CtrlCenter test alert: nothing is down", marked "Test", and still arrives as
  an outage would. (#875)
- **A new check's 90-day timeline names only days it was checked**: the worst
  stretch a screen reader hears covered the three days of its bar, so a check
  added today was "worst Dec 6 – 8". It now starts on the day the check did,
  and ends today. (#875)
- **A failed ping says what to do next**: "No ping command here", "Ping isn't
  allowed here (NET_RAW)" and "No reply" came with no next step, and neither
  the Help nor the documentation named them. The app's Monitoring section now
  says what to do about each, with a link to the documentation, which lists
  them, as the Help does. (#875)
- **A changed check shows its own result, not the old one's**: switch an app
  from HTTP to DNS, or change the name a DNS check asks for, and its
  Monitoring section and the Apps list kept the old check's result ("Up ·
  HTTP 200 · 203 ms" under DNS) until the next check, up to its interval. The
  app now reads "Waiting for its first check" until the new check answers,
  which it does at once, and the background checks run it within a minute,
  so the status page's figures take it in from then. (#895)
- **A service's status page leads back to the list**: it had no way back
  but the site bar, which a phone and View as don't always show. A "Status"
  link above its name now returns to the list. (#917)
- **The status page is one Tab press a service**: from a tablet up each row
  was two stops, its name and its timeline, so 17 services took 34 presses to
  pass. The timeline is no longer a stop of its own on the list; a service's
  own page, which the row opens, still reads its timeline bar by bar with the
  arrow keys. (#917)
- **The status page's rows line up, and say their state where there's room**:
  on a wider screen, each row's uptime figure moved with the width of the
  latency beside it, so the percentages didn't line up; why an app was down
  broke mid-phrase in the narrow column of figures; and an admin read nothing
  for an app that was up, where a phone says "Up · HTTP 403". The state now
  sits under the app's address, the percentages line up, and an admin's rows
  say what each check got, as on a phone. (#917)
- **An app's dot on the home page says what the status page says**: pointed
  at or read aloud, it said "Online" or "Offline", where the status page says
  "Working", "Working, behind a sign-in", "Not responding", "Unreachable" or
  "Not working". It now uses those words. (#917)
- **The status line names what's down**: with two or more down, the status
  page, the home page's status row and the ambient view said "Multiple
  services down" without saying which. They now say "Plex and Grafana are
  down", or "Plex, Grafana and 2 more are down", and name what's under
  maintenance the same way. (#917)
- **An app waiting for its first check says so, in the same words
  everywhere**: a push app nothing had pinged yet read "Waiting for a check"
  in its editor, "Waiting for the first ping" on Admin → Monitors, "Checking"
  on a phone's status page and nothing at all on a wider one. Each now says
  "Waiting for its first check". (#873, #917)
- **A down push check says why**: on Admin → Monitors, the status page, the
  outage log and in its alert, it was only "Down" ("Quick job is down"). It now
  says "No ping yet" when its job hasn't called since CtrlCenter started, and
  "Ping overdue" when the last call is older than its interval and a minute.
  (#873)
- **Admin → Monitors says a long interval in days**: its Checked column read
  "Every 1440 min" and "Every 10080 min", and a push check's interval read as
  a schedule CtrlCenter checks on. It now says "Every hour", "Every day" or
  "Every week", and "Pinged every day" for a push check, whose job is what
  calls. (#873)
- **A push check's settings are about its job**: how to set its interval (how
  often the job runs, 1440 for once a day) shows while the app is being added,
  not only once it's saved; and under Advanced check settings it asks for the
  interval alone, saying what it means for a job, where it offered a Timeout
  and Retries a push check doesn't use and said "How often this app is
  checked". (#873)
- **Importing from Uptime Kuma says how often a push monitor expected its
  job**: a push monitor is added by hand, and the note said so without its
  interval, so you worked out that Kuma's 86400 seconds is 1440 minutes
  yourself. It now gives the minutes to set. (#873)
- **Admin → Monitors on a phone or a tablet keeps each check's rule whole and
  says why an app is down**: the line under an app's name was cut after a few
  words ("DNS · 127.0.0.1 resolves ho…"), so two checks of one server read the
  same; a down app said only "Down", where a computer's screen gives the
  reason; and "Waiting for the first ping" ran past the card's edge. The rule
  now wraps, and each row gives what its last check got, as it does on a wider
  screen. (#896, #873, #875)
- **Renaming an integration leaves the others' names alone**: with two
  unnamed Audiobookshelfs, renaming the first made "Audiobookshelf 2"
  become "Audiobookshelf", so a second rename meant for it changed the
  other. The second keeps "Audiobookshelf 2", stored as its name. (#916)
- **An integration that can't be reached says why**: **Test connection**,
  its card and its alert said only "Couldn't connect" where an app's check
  at the same address says "Connection refused", "Name not found" or "Port
  not allowed for HTTP"; they say the same now. The Integrations deck's
  "Can't reach it: Couldn't connect", which said it twice, is "Can't reach
  it". (#916)
- **Boards & widgets names each integration's tile for its service**: a
  dozen tiles read "Integration 4" to "Integration 12", which couldn't be
  told apart without opening each; they read "Sonarr", "Sonarr 4K" and so
  on. (#916)
- **A lighter integration's editor says what it has**: its tab read **Page
  and tile**, though it has no page, and its tile's editor in **Boards &
  widgets** said the tile opens the integration's page; the tab is **Tile**
  and the tile opens the service itself, as it says. Immich, Audiobookshelf
  and Transmission had no **Alerts** tab and nothing said why; it says
  there's nothing to alert on, and how to hear when one can't be reached.
  Speedtest Tracker's alert says its thresholds are set in Speedtest
  Tracker. **Connect a service** says how many of each are connected, where
  every one read "(another)"; a long `${…}` name in the editor's note wraps
  on a phone; and the security log names adding one too, as "Integration
  connected, or its address or credentials changed". (#916)
- **Found on your servers keeps its rows' buttons in line**: a row that
  offers to connect a service had **Connect …** between **Edit first** and
  **Ignore**, which pushed its **Add** and **Edit first** out of line with
  the rows around it. It comes first now. (#916)
- **A chosen chip is ticked**: an account's groups, a channel's events and
  an announcement's apps showed a chosen chip only a shade darker than the
  rest, hard to tell apart in light mode. It has a tick and a firmer edge
  now, and the chips are 44px tall on a phone. So are What they see's board
  links and **View as**, which were 24px and 30px; those links are
  underlined, as a new account's board names, which lead nowhere yet,
  aren't. (#958)
- **A board with nothing on it says so**: a new board, or one whose cards
  all have nothing to show, was a blank page with no title and no word,
  for its visitors and under View as alike. It says "Nothing on Garage
  yet.", and offers an admin **Edit this dashboard** to put cards on it.
  (#958)
- **View as's bar is hard to miss, and its search on a larger screen drops
  as theirs does**: the bar was the page's own lavender, in small type, and
  easy to forget; it's amber now, with a firm edge and their name at the
  page's size. Their search, opened from the bar or Ctrl K on a laptop,
  took the whole screen, where theirs drops under the header's field; it's
  a panel under the bar now, and a click on the page around it puts it
  away. (#958)
- **View as says the Help and a member's account page are theirs**: opened
  from a link under View as, either said "Sam can't open this page: for
  them, it isn't there", which isn't so. The Help says it's the same for
  every member and opens it as you; the account page says it's theirs
  alone, with the way to their account in **Accounts & groups**. (#958)
- **Back from an admin page with an item open goes straight to the page
  before**: after **Done** in View as, Back showed Accounts & groups with
  the account's panel shut before View as came back, as any list's open
  editor closed first on its way out. (#958)
- **What they see names everything hidden from an account, and who it's
  for**: in **Admin → Accounts & groups**, the boards they can't open were
  counted but not named; they're named now, as hidden apps and bookmarks
  are, and each says who it's for instead ("Not Vaultwarden, Paperless
  (admins only)"). A heading they get nothing under isn't listed among
  theirs with "none", but said apart ("No Tools heading for them: …"), and
  the section's line counts their bookmarks with their apps. The role's
  help and the list's note say an admin runs "the admin portal", not "this
  admin". (#958)
- **A phone's bottom bar offers Sign in where it read Settings**: signed
  out, the person tab was labelled Settings, and Sign in was found on a
  second try, under Menu. The tab is **Sign in** now, and a visitor's
  **Settings** are at the top of Menu's sheet. Signed in, the sheet ends
  with **Sign out** under your name, where it had no account entry at all.
  The sheet no longer names Home and Status again beside the tabs that do,
  and while it's open Menu alone is lit, not Home beside it. A shade along
  its foot says there's more below, where Help could sit at its edge with
  Customize hidden under it. (#940)
- **An inbound webhook's address reads whole on a phone**: its field showed
  only "http://…/api/hook", so the token couldn't be seen, nor one Sonarr's
  address told from another's. It wraps onto as many lines as it takes, as
  an app's push address, an invite link and a new API token do, and the
  hint beside **Reveal** and **Regenerate** no longer squeezes to seven
  lines. An **Application URL** left blank no longer shows the address it
  falls back to in the field, where it read as filled in; the hint names it.
  (#928)
- **A name that reaches its limit says so**: a board's name, an
  integration's and an inbound webhook button's stopped at 60 characters,
  and cut a pasted one short mid-word, without a word why. They say "It
  takes up to 60 characters." once it's reached. After **Add board** in
  **Admin → Boards & widgets**, the new board's tab has the keyboard's
  focus, which fell to the page with the form. (#916, #928, #940)
- **An animated GIF stays animated when it's uploaded as an icon**: one
  that wasn't square became a still picture of its first frame, without a
  word. In the icon picker, every tile under **Your icons** is square, where
  an SVG's or an ICO's came out shorter than the rest, and each is named as
  it was uploaded ("wide.png"), not by the name it's kept under, cut to
  "wide-a556505…". (#913)
- **The button that opens a new item's editor is told apart from the one
  that adds it**: on Apps, Bookmarks, Alerts, Announcements and Accounts &
  groups, a screen reader found two buttons called "Add app", "Add account"
  and so on. The first is now **New app**, **New account**, **New
  announcement** and the like, as **New theme** is on Themes. A count beside
  a name is read apart from it too: "Found on your servers 21", not
  "Found on your servers21", and a status page's "Uptime over 90d 99.9%
  since Dec 13". (#977)
- **A kiosk's favorites' dots stay on the screen**: with more favorites
  than a row holds, the dots that say which row is on stood 4px from the
  foot of a 1024×600 tablet, and the kiosk's slow drift against burn-in
  took them over its edge. They now stand nearer the row where the margin
  is short. (#947)
- **A slow feed that turns out to have nothing on a kiosk keeps its place
  until the pages turn**: while it was read its panel said "Reading the
  news…", and when it answered with no headlines, or couldn't be read, the
  panel went at once and the panels beside it moved. It now says so in its
  place and leaves when the pages next turn, as Coming up does. (#903)
- **A kiosk's corner ring is plain to see while a mouse holds it**: held
  with a mouse to leave the kiosk, it was a faint track over whatever the
  board has in that corner. It's now drawn as the keyboard's is, thick, on
  a disc of the page's colour. (#922)
- **What a kiosk can't read is said at the size of the words beside it**:
  on a 4:3 tablet "Can't read Town feed" stood at 20px under the clock,
  beside a 16px "Overcast". It's now as large as the world clocks, and the
  weather's and the status ring's words are never under 16px. (#947)
- **Long event names on a kiosk's week read whole words**: on a tablet on
  its side, a long name was hyphenated wherever a line ended ("Quarterly
  res-idents' asso-ciation"), though each word would have fitted on a line
  of its own, and was cut short after five lines over a column with room
  to spare. Names now break between words, a word is hyphenated only where
  it's wider than its column, and a name takes the lines its column has
  room for. "Appointment 25" also breaks the same way in every column: two
  of them were a pixel wider than the rest. (#947, #922)
- **A kiosk's panels start their columns level**: a feed with many
  headlines, set in three columns, had one of them start a few pixels lower
  than the others. Columns that would start a hair apart now start
  together. (#947)
- **A kiosk's favorites take turns again after the keyboard leaves them**:
  once a favorite had the keyboard's focus, its row stayed on show until the
  focus left, for good on a tablet left alone. The keyboard now holds them
  as the Hold button does, for two minutes from its last key. A row Tab
  brings on comes at once, where it faded in over the last one. (#903, #947)
- **A kiosk's week says which calendar it's still reading**: with two
  calendars on the board and one slow to answer, the week listed the first
  one's events with "Reading the calendar…" under them, as if it had none.
  It now says "Reading one of the calendars…". (#903)
- **A kiosk's ambient view asks for app status only when it can show it**:
  with a favorites row on the board and status checks on, the tablet asked
  the server for it every minute even when none of the apps it could pin was
  checked. (#903)
- **My account offers Save now only with a change to send**: under Look,
  Preferences and Your dashboard it was always on, and pressed with nothing
  waiting, or with more than an account keeps, it did nothing you could
  see. (#1049)
- **Choosing who sees something says when nobody is chosen**: "Admins and the
  people you choose" with nobody ticked kept it to admins without a word, so
  applying it to several apps hid them from everyone else. It now says
  "Nobody chosen yet, so only admins will see it." (#972)
- **A channel's Quiet hours say outages still come through**: the editor's
  summary read "11:00 PM–7:00 AM for warnings and inbound webhooks", as if the
  channel were quiet then, though a down alert still arrives. It now says so,
  as the channel's row does. (#973)
- **A check's detail says what it contacts, for every kind**: under Check
  configuration, a ping no longer shows a port it doesn't use, a JSON check
  shows the whole address it requests and the status it expects, a TLS check
  shows the port it connects to, a push check says it waits to be pinged
  rather than naming a host, and a DNS check says what name it looks up.
  (#902)
- **A new app keeps `config.yaml` tidy**: one added in the admin was written
  with `keyword: ""`, `jsonQuery: ""` and `pushToken: ""`, settings its check
  doesn't use. Anything new in a list is now written without its empty
  settings. (#897)
- **The Weather page leaves the sun off its arc at night**, where it sat at
  sunrise until morning; and a check's response times keep "ms" beside their
  number on a phone, where "max 159 ms" put the unit on a line of its own.
  (#959)
- **Dragging a card selects no text**: moving a card down Admin → Integrations,
  or a board in the editor, with a mouse highlighted the words of every card
  it passed, and left them highlighted after the drop. (#880)
- **Plex, Jellyfin and Tautulli cards say whose stream is transcoding**: they
  put the count beside the first stream's viewer ("Alex · 1 transcode"), so it
  read as Alex's when Alex was on direct play. They now say how that stream
  plays, and how many of all the streams are transcoding ("1 of 3
  transcoding"). (#986)
- **A board's first row sits evenly**: the greeting and the time and weather
  card started half a gap low and left only half a gap under them, and a
  Favorites card with nothing pinned took a gap of its own on a larger
  screen, starting its column lower than the others. Every row now has the
  same gap. (#852)
- **The Help says where a board's name shows**: in its greeting card, and
  nowhere on screen for a board laid out without one, where it said every
  board but the first shows its name where the greeting goes. (#1064)
- **A new install's home page, as the household first meets it**: a visitor
  is no longer offered "Add your first app or bookmark", which only an admin
  can do; a larger screen with nothing pinned leaves out the empty Favorites
  region a screen reader still found; and the theme previews in setup greet
  for the hour, as the home page does, where they said "Good evening" at any
  time. (#911)
- **The welcome doesn't follow you to every new browser**: left part-way, it
  came back each time you signed in somewhere new, until it was finished.
  Leaving it now sets it aside, as Skip does; a password set for you is still
  asked for first. (#1047)
- **Your dashboard's own save notes agree with the save line**: a Start board
  or My board change that couldn't reach your account said "Try again in a
  moment" in red, beside a line saying it would be sent, and stayed after it
  was. It now says it's kept and sent when it can be, and goes once it is.
  (#1058)
- **The header card's weather and clock reach its edges** on a wide card, such
  as a wall tablet's, where their band sat inset with space either side of
  the status line under it. (#1027)
- **My account's save line is quieter and truer**: it says nothing until it
  knows, where it said "Saved" for a moment before a waiting change went;
  trying a change again every half minute no longer has a screen reader say
  "Saving…" and "Not saved…" each time; and a proxy's own limit on a request
  isn't told as your account being full. (#1044, #1059, #1060)
- **Favorites are said to show where they do**: My account and the welcome
  said your favorites come first on every board, though a board laid out by
  hand shows them wherever its Favorites card is. They now say each board's
  Favorites card. (#1041)
- **Small words on My account**: the role under your name reads Admin or
  Member, as its chip does, where it said "admin · admin"; and the weather's
  place reads "The site's location", where "The site's" looked cut off; and
  the menu heads your column with your name as written, where the account
  named admin read "ADMIN", like a role. (#1054)
- **Bigger targets on a phone**: the choices in a row (°F or °C, light or
  dark, a status page's 1h to 90d), the status page's Refresh and My
  account's way back are a finger's 44px tall, where some were 24px; and a
  choice's keyboard focus ring shows whole, where it was clipped to a thin
  line. (#1042, #979, #1025)
- **A calendar that can't be read says so**: the Upcoming card said "No
  upcoming events" when its feed failed, the same as a quiet week. It says
  "This calendar couldn't be read just now." instead, without its address,
  and one that answered before keeps its last events. (#954)
- **The Help's search narrows as you type** on its front page, where it waited
  for Enter. (#1039)
- **A time zone typed but not picked isn't taken as chosen**: "Berlin" showed
  in My account's summary as your zone, though it isn't one. Now it says it
  isn't a time zone yet, suggests the one it may mean (Europe/Berlin), and
  keeps using the one you had. (#1038)
- **Alerts names an ntfy, Discord or Slack channel as one**: a webhook in
  one of those formats, such as one brought in from Uptime Kuma, was listed
  as a plain Webhook, as if its kind had been lost. (#965)
- **Sonarr's and Radarr's queue is called Queue**: its stat and section said
  Downloading, while counting what's queued and waiting to import too. (#987)
- **A new item's form says what it still needs once you press Add**, not
  from the first thing you type: a new announcement said "It needs a title
  or a message." while you were writing one, and a new account's first
  password said it needed 12 characters until it had them. After Add, it
  says what's missing as you fix it. (#969, #1063)
- **My account gives an app's name two lines on a phone**, where Home
  Assistant read "Home As…", and the hidden list gives its descriptions two
  lines too, as Favorites does; a long word, such as an address, breaks
  rather than clips. (#1065)
- **The welcome keeps its step and Skip on one line**: with a long name,
  "Step 2 of 3" and "Skip the rest" each wrapped onto two; the name gives
  way now. (#1034)
- **A long name in the greeting wraps on a phone**, where it ran off the
  right edge. (#1036)
- **A board says only what it hides itself**: one with no apps, such as a
  kitchen's, said "1 app hidden from your dashboard" for an app hidden
  elsewhere. (#1026)
- **A favorite's description gets two lines on a phone.** Plex read "Movies
  and s…" beside the three 44px buttons; it now wraps to a second line before it
  is cut. (#984) Thanks, @Beehtrix.
- **Mode button labels in My account → Look.** The **System**, **Light**, and **Dark** buttons now expose capitalized accessible names matching what is shown on screen (#1061).

### Security

- **Running from source needs Node.js 24.17 or later.** On Node 24.15 and
  24.16, a large or compressed message from a service's WebSocket (TrueNAS)
  was taken whole into memory before CtrlCenter's size limit could refuse
  it. 24.17 stops it as it arrives. `npm install` now warns on an older Node,
  or refuses it where `engine-strict` is set. The Docker image already runs a
  newer Node, so it isn't affected. (#1070)
- **Back after signing out no longer shows the page as it was.** A browser
  that keeps pages to go back to quickly could show the last signed-in page
  when the next person pressed Back: My account with the name, settings and
  sessions of whoever had just signed out. A page brought back that way after
  a sign-out now loads again at once, so it shows the browser as it is now.
  (#1109)
- **Each admin needs their own two-factor sign-in to run dashboard actions.**
  The integrations' actions (starting and stopping containers, approving
  requests, deleting torrents), Wake and the outbound buttons checked only
  the founding admin's two-factor. Once it was on, every other admin could
  run them without a second factor of their own. While it was off, nobody
  could, and turning it off, or saving the integrations, turned every
  **Allow actions** off. Now each admin runs them with two-factor sign-in on
  their own account, or after signing in with a passkey, and an API token
  made as **Read and act** runs them only while its account has two-factor
  sign-in on. **After upgrading**, an admin with neither sees the
  integrations read-only until they turn it on under **My account →
  Sign-in**; they can still turn an integration's actions off, but not on.
  The Security checklist names every admin a password alone signs in as.
  (#1089)
- **Turning on two-factor sign-in signs your account out everywhere else.**
  A session from before, perhaps one someone else had taken, kept going
  without the code, and now that dashboard actions follow your own
  two-factor, it could have run them. The page you turn it on from stays
  signed in, and says how many others were signed out. (#1112)

## [3.7.0] - 2026-12-13

Before going back to 3.6 from here, see
[Upgrading](https://boostctrl.github.io/ctrlcenter/start/upgrading/#going-back):
two-factor and the inbound webhooks, which have moved, need a step there.

### Added

- **See what a member sees.** An account in **Admin → Accounts &
  groups** has a **What they see** section: the boards it can open, and
  its apps and bookmarks under each heading they have on the boards, naming
  any hidden from it. It follows a change of role or groups as you make it,
  and shows before a new account is added. **View as**, there
  or in the account's menu, opens their board as they see it, read-only and
  for you alone, with a bar that stays at the top naming them and their
  other boards and pages.
  Their status, weather and calendar pages are there too, as they see them.
  On a phone, so is their bottom bar, with their search: Home, Menu, Search
  and Status, each staying in View as. On a larger screen, **Search** in the
  bar, or Ctrl K, opens their search.
  What's theirs alone, such as their account, their favorites and what they
  hid, stays out of it. (#786, #948, #953)
- **Bring in your setup from Flame.** Flame has no export, so the
  importer on **Admin → Backup** (and in setup's apps step) reads its
  database instead: choose `db.sqlite` from Flame's `data` folder, or a zip
  of the whole folder to bring the icons you uploaded to it too. Apps come
  in, in Flame's order, in a group of their own, with a card for it on the
  home page when it doesn't show them already, and each category becomes a group with its bookmarks.
  Everything comes in for members, as every import does, unless you tick
  **Show them to everyone**, which keeps what Flame showed to everyone
  public here too. An app with the name of one you have, at another
  address, now says so in any import's preview. (#756)
- **Thirteen more services on the Integrations page.** Pi-hole, Uptime
  Kuma, Speedtest Tracker, Glances, Beszel, Scrutiny, Immich,
  Audiobookshelf, Lidarr, Readarr, Prowlarr, Transmission and Deluge
  connect as lighter integrations: each gets a card with up to four of its
  numbers (Pi-hole's blocked share and queries, how many drives Scrutiny
  says are failing, the latest speed test, how many are listening on
  Audiobookshelf),
  the test-connection button, and its problems on the status ring, on the
  deck's list and the Overview, with an alert for them if you turn it on
  in its **Alerts** settings. They have no page of their own: **Open**
  takes you to the service in a new tab, at your app's address for it
  when you have one. The Apps page offers to connect them when it
  finds one running, and importing from Homepage brings their widgets
  across. Help → Integrations says how to ask for one that's missing.
  (#755)
- **The admin's Overview says which version is running**, at the foot of
  the page: "CtrlCenter 3.7.0", or for a nightly its build and the release
  it follows, "CtrlCenter nightly-20261208 (1a2b3c4), after 3.7.0". It's
  shown to admins only. The bug report form asks for it. (#815)
- **Recovery codes can be copied or saved.** Turning on two-factor now
  offers **Copy all** and **Download** beside the ten codes, so on a phone
  they no longer take a screenshot. It says when they're copied or saved,
  or that the browser wouldn't copy them, and the file names the site
  they're for. (#790)
- **The Security checklist says what signed-out visitors see**: how many
  apps and bookmarks, and which boards, with every widget on them, are for
  everyone, and whether someone has signed in from outside your network. It
  says so as information, never as a warning on the Overview: showing some
  things to visitors is your choice to make. (#785, #1008)
- **The home page says when setup isn't finished.** An admin who left the
  guided setup half-way sees "Setup isn't finished" at the top of the home
  page, with **Continue setup**, on a phone too. (#789)
- **A DNS check can name what to look up.** Give it a name such as
  `home.lan` under **Name to look up** in the app's Monitoring section (or
  `dnsName` in `config.yaml`), and it's up only while the DNS server at the
  app's address gives that name an address, IPv4 or IPv6. Left empty, it
  asks for `example.com` and is up whenever the server answers, as before.
  Importing from Uptime Kuma fills it from the monitor, so its DNS monitors
  are checked the same way. (#780)
- **Importing from Homepage can lay the home page out as Homepage had
  it.** When its `services.yaml` has more than one group, the preview
  offers **Lay out the home page as Homepage had it**: an Applications card
  for each group, in the file's order, where the card showing every group
  was, using a group's card if you have one already. The rest of the page
  stays as it is. Where that would leave an app off the page or show it
  twice (an app in no group, say), the page is left alone and the import
  says why. (#778)
- **Third-party notices.** The image now carries the licence of every
  package and font it ships, those inside Next included, each with its full
  text, and of Node.js and the Alpine Linux packages it's built on, with
  where each one's source is (#912), linked from Help → Upgrading. The image no longer includes the sharp image library and the
  native libraries it brought: an uploaded icon that isn't square is now
  squared in your browser before it's sent, as before. (#838)
- **Importing from Homepage brings its Docker hosts.** Each host in
  `docker.yaml` with a host and port becomes a Docker integration; one
  reached through a socket on Homepage's machine is listed as left behind,
  with why. An integration you already have under the same name starts
  unpicked rather than coming in again as "Plex 2", and a `docker.yaml`
  with only comments in it is called empty, not unreadable. (#750)
- **CtrlCenter has a documentation site**:
  [boostctrl.github.io/ctrlcenter](https://boostctrl.github.io/ctrlcenter/).
  It covers installing it, reverse proxies, alerts on your phone, single
  sign-on, moving from another dashboard and fixing what goes wrong, with a
  page for every integration, a reference for `config.yaml`, and all of the
  in-app Help to read before you install. The app's links to the README go
  there now. (#856)
- **The Security checklist says when an old copy of your config holds
  passwords or keys in plain text.** Encrypting them covers `config.yaml`,
  but `config.yaml.bak`, kept from before the last import, and
  `config.v2.bak.yaml`, kept from the upgrade to 3.0, still hold what they
  were written with, and a copy of the config folder carries them. Each
  gets a row saying when it was kept and what it holds, a two-factor secret
  among them, with **Delete**, which deletes that file once you've said yes,
  and confirmed it's you if you haven't lately. A copy that can't be read
  is named too. Nothing else deletes one, but an import replaces
  `config.yaml.bak` with a new one. (#888)

### Changed

- **Signing in on a new browser no longer asks which look to keep.** Your
  account's look, settings and dashboard come first, on every browser you
  sign in on; an account with none kept yet takes that browser's, and
  signing out puts the browser's own back. To keep a browser's own look and
  settings instead, the ones it shows signed out, choose **Use this browser's
  own** under My account, Preferences, **On this browser**; your dashboard,
  favorites included, still follows your account. (#1020)
- **On a phone, the bottom bar's Boards is now Menu**, named for what it
  holds: Sign in or the admin portal first, then the boards and pages, and
  Help. It takes the keyboard's focus while it's open, and a long board name
  shows whole. An admin's account page has a way to the **Admin portal**
  too, and the admin's own button for its pages on a phone is now called
  **Admin pages**. (#793)
- **Nine palettes have new names**, each for its colours rather than
  another project's theme: Gruvbox is now **Harvest**, Everforest **Moss**,
  Monokai **Neon Night**, Solarized **Shoal**, Nord **Fjord**, Tokyo
  **Midnight**, Dracula **Nightshade**, Catppuccin **Pastel** and Rosé
  **Blush**. All but Blush have had their colours moved a little too,
  keeping their character and contrast in light and dark. A look you made
  from one keeps its colours as they were; pick the palette again on the
  theme editor's **Colors** tab to take its new ones. (#919)
- **An *arr warning that stops downloads is worth a look.** An indexer or a
  download client that's unavailable, or a root folder that's missing, shows
  amber on the Integrations deck and the Overview, and Sonarr's and Radarr's
  cards count their warnings even when something landed
  recently. Routine warnings, such as an update, stay quiet. A service whose
  only trouble is worth a look (this, a torrent in error in qBittorrent, a TrueNAS
  warning) now has an amber dot on its card and on a board tile only you see, an amber arc
  on the deck's ring and a place on the deck's list under the red, shows
  under **Problems**, and is counted apart from the healthy ones on the
  Overview. One that needs fixing has a red dot on its card, where it was
  green. (#804)
- **Each Sonarr, Radarr and Seerr has its own inbound webhook.** With two
  Sonarrs, such as one for 4K, each now has its own address on **Inbound
  webhooks**, with its own token: its reports carry its name ("Sonarr 4K
  imported …"), its bursts are grouped apart from the other's, and
  regenerating one's token leaves the other's working. Before, both posted
  to one address and read as the same Sonarr. The webhook you already had
  moves to your first Sonarr (or Radarr, or Seerr), token and all, so the
  address pasted into it keeps working. One with no integration of its
  kind yet stays as it was, and moves to the first one you connect. A new
  webhook now needs the service connected on **Integrations** first, and
  its "Open in" link leads to the integration's address when its
  Application URL is blank. Disconnecting an integration says its webhook
  goes with it. In `config.yaml` it's the integration's `webhook:`. Going back to an earlier version, set the webhooks up again
  there. (#801)
- **Sonarr's and Radarr's queue says what's wrong.** A download that's
  stuck reads as the service puts it, "Import pending", "Import blocked" or
  "Download failed", with its first message underneath ("No files found are
  eligible for import"), where it said only "Needs a look", and the
  Downloading figure says the same ("1 import pending"). Paths on the
  server are left out. (#799)
- **The status page speaks plainly to the household.** Signed out or as a
  member, each service reads "Working", "Working, behind a sign-in", "Not
  responding", "Unreachable" or "Not working", on a phone and on a wider
  screen alike, where a working service only showed its percentage; its own
  page says the same, without the check's settings. An admin still sees the
  code and the reason ("Down for 5m · HTTP 503", "Down · Timed out after
  5s"), in the same words on a phone, on the list and on its page. (#803)
- **A kiosk's ambient view shows the whole board, and fills the screen.** It
  drew the clock, the weather, status, the calendar, countdowns and
  favorites, dropped every other widget without a word, and left a quiet
  week as an empty box. It still shows only what a signed-out visitor could
  see on the board; Help → Boards and widgets → A board as a kiosk has the
  rest. Now:
  - **The week is seven days**, each with its forecast and its events,
    across a tablet on its side and down one upright. A day with more on
    than fits lists a few of its events at a time and turns to the rest,
    saying which are on show ("3–4 of 10"); a week too full to read beside
    the panels takes the screen in its turn. On a tablet on its side, a
    week with something on has close to half the room under the clock, so
    a long name isn't cut short over panels with room to spare. A quiet
    week is a week of weather, each day's sky said in words where its row
    is as wide as the screen; with no weather either, "Nothing on this
    week" is a line under the date. An event that lasts several days is on
    each of them.
  - **The news is on it**: a feed's headlines, large, a page at a time with
    the feed they're from and their age, turning over on their own. A feed
    with nothing in it yet has no panel, and isn't called unreadable.
  - **So is the rest**: a notes card, world clocks beside the clock, and
    integration tiles, API cards and system stats as large numbers with
    their names, under **At a glance**. Applications and bookmarks cards
    are for pressing, so they aren't drawn. The apps pinned as favorites
    on the tablet are, large: every one of them, in one row that takes
    turns when there are more than it holds, with a red ring round the
    tile of one whose app is down. A tablet with none pinned says how to
    have them.
  - **The layout follows what there is.** One panel fills the width, two or
    three share it, and more than fit take turns; a long list turns its own
    pages, evenly, rather than dropping what doesn't fit or shrinking, and
    lists side by side turn together. Dots say which page is on: under the
    panels, beside a panel's heading, and under the favorites. Text stays
    at a size to read across a room (a very long headline or event name is
    shortened), or a little under it where that keeps a panel to one page,
    and a short note is set large enough to fill its panel.
    What room a list has left over is shared out between its items, and a
    wide panel sets them side by side, so no panel is a list at the top of
    an empty box. On a tablet on its side the clock, the world clocks, the
    weather and the ring share one row, on a 4:3 screen too; upright they
    take two; with none of them on the board, the date stands across from
    the time.
  - **Hold keeps what's on show.** A tap on the panels, or on **Hold**, a
    large button at the foot of the screen, stops everything that takes
    turns. Until you tap again, or two minutes pass, the screen stays laid
    out as it is and lists what it listed, with only the clocks and the
    status ring going on: what a calendar or a feed brings meanwhile joins
    it then. With reduced motion, pages swap without sliding.
  - **A board with little on it fills the screen too.** With no panels and
    nothing on the week, the clock and the date are set large: in the
    middle of the screen where they're all there is, and otherwise over a
    week of weather that takes the rest of it, each day with its sky in
    words and its high and low.
  - **It doesn't wait for what's slow.** The clock is up at once, with
    the week's and the panels' cards in their places on a tablet on its
    side, and what's in them, and the favorites, a moment later, once
    they've been laid out for the tablet's screen, so they're first shown
    as they'll stay. A calendar, feed or service slower than a second
    joins the screen when it answers. A calendar or a feed keeps its place
    until then and says it's being read, in the size of what will take its
    place: the week stands as tall as an ordinary week and stays that tall
    once its events arrive, its days turning through what doesn't fit, and
    the favorites have their room from the start, so the week's card, the
    panels and the favorites stay where they are when the events arrive,
    or when the status ring or the favorites do (only the days inside the
    week make room for what came). A week that turns out to have nothing on takes its own
    room when the pages next turn, not while you're reading. (#926)
  - **It says when something's wrong**: "Can't read the calendar" in place
    of a quiet week, and the same for a feed.
  - **On every kiosk, a corner reached with the keyboard shows its ring in
    the corner itself**, small and out of the board's way, where it was
    drawn over whatever the board had there (the clock's first digit, on
    this view), and the ring is plain to see. **Skip to content** is
    tucked into the corner on a kiosk too. Held with a finger or the
    mouse, a corner is as it was.
  - **A board's settings say what Ambient shows** of that board and what it
    leaves out, each with why, with a link to see it. (#847, #883, #892,
    #904, #905)
- **Connect a service lists services by kind**: network, storage and
  containers, media, then downloads. It opens on the first one you haven't
  connected rather than on Sonarr. Until you've put the Integrations page's
  cards in an order of your own, they go by the same kinds, so Gluetun and the
  download tools come last there too, as Downloads does among the totals at
  the top. (#876)
- **Seerr's page says what you're approving and that it's done.** A request
  shows 4K and the seasons asked for, approving one says so and moves to the
  next, and with actions off it tells you where to turn them on. An
  integration's **Dashboard** settings are now called **Page and tile**.
  (#800)
- **qBittorrent's page tells "Files missing" from "Error"**, offers
  **Recheck** on an errored torrent when actions are on, and sorting by
  status puts errored and stalled torrents first. (#798)
- **A channel's Send test sends what was waiting for it.** When alerts are
  waiting to be tried again and a test gets through (say, after you fixed its
  address), they're tried again within a minute, and the test's result says
  how many.
  (#843)
- **Setup's apps step takes a name before an address**
  ("AdGuard Home http://192.168.1.2"), so an app at a bare IP address isn't
  named after it, and says the apps are seen by everyone who signs in.
  (#788, #805)
- **The admin's search finds your own integrations and alert channels** by
  their names, and opens their editors: "sonarr" leads to where Sonarr's API
  key is changed, and "phone" to the channel called Phone. Stored credentials
  says its key is CtrlCenter's own. (#784)
- **The import preview shows what each check brings**: the responses it
  accepts, how often it runs, its retries and a certificate watch, and
  **Not brought in** is open. Uptime Kuma's certificate expiry warning comes
  across, a Kuma interval longer than an hour says it was cut to one, and
  Admin → Checks says when a certificate is watched. (#779)
- **A ping check that fails says why**: ping isn't allowed in the container
  (it needs NET_RAW), the name wasn't found, or no reply came in time. A ping
  monitor imported from Uptime Kuma says the container needs NET_RAW. (#781)
- **Importing Uptime Kuma with a Homepage file keeps Kuma's checks.** A
  monitor at an app's address puts its check on that app, a port monitor on
  an app's host and port is recognised as that app, and one that shares only
  a name says so. A monitor for an app you already have says which check it
  leaves for you to set. (#776, #777)
- **A push check can watch a daily or weekly job.** Its interval, how often
  the job runs, now goes up to a week: 1440 minutes for a nightly backup.
  A missed run still shows within minutes of being due. (#775)
- **The Quick start says what the Overview will ask about.** It says the
  `.env` password is a starting point to replace under **My account →
  Sign-in**, and to set `TRUSTED_PROXY_HOPS=0` when the app is reached
  without a reverse proxy; `.env.example` and `docker-compose.yml` list the
  setting. The Overview's password item says the same, and its button
  takes you there. (#791)

### Fixed

- **My account says whether your account has a change.** The line under
  Look, Preferences and Your dashboard said "Saved to your account" whatever
  happened; it now says when a change is on its way, when it couldn't be
  saved yet (it's kept in the browser and tried again, at once when you're
  back online), when you've been signed out (it's sent when you sign in
  there again), and when some of it is more than an account keeps, and how
  much. So does the badge by your name. (#1022)
- **An account that's too full says so, and keeps the rest.** Past a
  certain size, one kind of choice (most often hundreds of saved themes)
  was refused as "Not a set of preferences", and from then on nothing more
  from that browser reached the account. Now the page says how much it
  comes to, once, keeps that in the browser without sending it again until
  it changes, and still sends everything else. (#1023, #1053)
- **A change that waited doesn't undo a newer one.** A change a browser
  couldn't send went once it could, even hours later, over anything set
  since on another device. Now the newer one stays, on a page left open
  too, and the page says so. (#1024)
- **An account isn't greeted by a browser's name.** An account with no
  display name took the greeting name of the browser it first signed in on,
  and was greeted by it on every device. Signed in, the greeting uses only
  your display name. (#1029)
- **Enter on Cancel cancels**: in a dialog asking you to confirm, pressing
  Enter with Cancel focused made the change instead. (#1021)
- **Revealing an inbound webhook's token keeps your place**: the focus moves
  to the URL's **Copy**, where it fell to the top of the page when
  **Reveal** went away. (#928)
- **An icon or a wallpaper that's too big says how big it is**: "That image
  is 6.1 MB; an icon can be at most 512 KB." It read "Image must be 1 byte
  to 512 KB.", and an icon's is now said before anything is sent, and to a
  screen reader as well. The Help's link to the third-party notices, a long
  text file, opens it in a new tab. (#913)
- **An import with more integrations than fit says what to unpick on its
  held button**, "Unpick 15 integrations", rather than offering "Add 32
  items" it won't do. (#914)
- **The importer's preview says plainly why there's nothing to add.** Its
  button read "Nothing picked" for a file with nothing in it and for one
  whose every item is here already; it says which now. An app that comes
  without a status check says "no status check" beside its ticked box, not
  "not checked". Ticking a kind's box no longer ticks what's here already
  too, which made second copies. (#934)
- **The admin's list of pages on a phone holds the keyboard while it's
  open**, from its first entry, and Tab no longer walks out into the page
  behind it, which is dimmed now. A press outside it closes it, the bottom
  bar's Menu included, which opened its own sheet over it. Its rows are
  44px tall, Menu's **Admin portal** is marked as where you are in the
  admin, and **My account**'s label lines up with the others. (#940)
- **A news feed card's editor keeps a box to type its address into.** A card
  added and left empty came back without one, and its buttons named each
  address "RSS feed feed 1" for a screen reader; they say "URL 1" now. (#951)
- **A slow calendar or news feed no longer holds up the whole board.** The
  board appears straight away; a card whose source takes longer than a
  second says it's loading, and fills in when the source answers. A
  calendar set to hide when it's empty stays hidden until it does. (#955)
- **The security log lets go of entries older than 90 days as it's
  written.** On a server that ran for months without a restart,
  `security-events.jsonl` kept older addresses and browsers until the next
  one. (#931)
- **The Integrations deck's "and 10 more" opens the rest.** It was plain
  text that couldn't be pressed or reached with the keyboard; it now shows
  the **Problems** filter and takes you to it. The focus ring on the deck's
  list is drawn whole. In light mode, amber dots, bars and the ring's arcs
  are a brighter amber that can't be taken for red, as the dark brown they
  were could. The ring tells a screen reader what's offline, red or amber,
  not only how many answer; the Overview's rows for an integration open the
  deck with **Problems** on, and say "worth a look" once; and a phone's
  bottom bar no longer lets the page's text show through it. (#936)
- **The Integrations deck's totals count the lighter integrations.** DNS
  queries adds Pi-hole's to AdGuard's, and Downloads adds Transmission's and
  Deluge's speeds to qBittorrent's; each shows with only a lighter one
  connected, too. A lighter integration that reports a problem has a red
  dot, as the deck's ring already had it, rather than a green one. (#916)
- **A Test from Sonarr, Radarr or Seerr fails when no alert channel could
  send it.** The webhook answered that it had delivered the message even when
  every channel refused it, so the Test button read as a success. It now
  fails and says to look in **Admin → Alerts**, which shows what each channel
  did. A real event is still accepted, so the sender keeps sending, and no
  longer reads as delivered. (#928)
- **Skip to content takes the focus to the page's content**, so the next
  Tab goes on from there; it stayed at the top of the page. On a kiosk, a
  corner's ring for the keyboard is larger and darker, and "Nothing on this
  week" is no louder than the date over it. (#947)
- **An app's name shows on a phone in Admin → Apps** when it's private and
  not monitored, as an imported one is: the two labels pushed the name out
  of sight, and now go under it. (#756)
- **A feed card's “Entries to show” field stops at 15 as it is typed**, rather
  than accepting a larger number and silently saving 15. (#921) Thanks,
  @bugs0000.
- **A service's status detail shows the port its DNS or TCP check contacts.**
  DNS no longer shows the web interface's port, and its configured port is
  listed alongside the target. TCP follows its configured port, the URL's
  port, then the scheme default. (#898) Thanks, @Pranjhi.
- **A news card whose feed has nothing in it yet says so**, rather than
  "Couldn't load the feed right now". (#883)
- **A page no longer carries the signed-in person's own menu in its source.**
  Every page's code held the site bar of the "Page not found" page as its
  viewer would see it, so a wall tablet's kiosk, left signed in as the admin,
  had the admin's private apps and boards in its page source, though it never
  showed them. That page's bar is now a visitor's: signed in, you see **Sign
  in** there until you move on. (#882)
- **Connecting a service no longer says what isn't so**: that its card joins
  the end of the page, which depended on your order, and that a blank field
  keeps the key you saved, when there's none yet. The variable it suggests
  for Pi-hole's password is `PI_HOLE_KEY`, not `PIHOLE_PI_HOLE_KEY`. (#876)
- **An all-day event stays on the calendar until its day is over where you
  are.** West of Greenwich it left by the evening (bin day's reminder was gone
  by 6 PM in Chicago); east of it, yesterday's stayed into the morning.
  (#849)
- **A news story is dated by your own day.** A story from 7:58 in the evening
  in Chicago no longer reads as tomorrow's. (#851)
- **Sonarr and Radarr tiles say "6 upcoming"**, not "6 upcomings". (#850)
- **A mistake in `config.yaml` no longer costs you what you wrote.** An app,
  bookmark, group, card, board, integration or account with a mistake in it
  was left out without a word, and the next save in the admin deleted it from
  the file, comments and all. It now stays in the file as you wrote it, and
  the Overview's **Needs attention** and the log say what was left out and
  why, so you can fix it.
  A setting that isn't valid, like `statusInterval: 90`, is read as its
  default instead of making every page an error. (#885, #859)
- **A mistake in `config.yaml` no longer puts the file in the log**, with the
  password hashes and keys in it. The log says what's wrong and on which line.
  If you've shared a log from a time when every page said Internal Server
  Error, check what's in it. (#858)
- **You can change your password after a while away.** Ten minutes after
  signing in, "Confirm it's you" opened behind the password form, which then
  stayed on "Changing…". (#857)
- **The sample `.env` file is right about a `$` in the password.** In single
  quotes, write it once: it said twice, and then the password didn't work.
  (#856)
- **The Help no longer mentions the floating menu**, which 3.5 took away, and
  its search box's hint fits on a phone. (#856)
- **The Help is right about your data.** Signed in, your look, favorites and
  settings are kept with your account on the server, not only in your browser
  as it said. It also says now that an integration's tile can be shown to
  everyone, and that a kiosk shows only the apps that are for everyone. (#856)
- **Backups carry their date.** An export is saved as
  `ctrlcenter-config-2026-12-06.json`, so a week's backup no longer
  overwrites the last. (#787)
- **The Overview's place names no longer look like buttons.** "Apps",
  "Integrations" and "Alerts" beside each item are plain words now. (#787)
- **The status page groups its apps at every width.** The groups a phone
  showed (Media, Infrastructure, …) now head the list on a tablet and a
  desktop too. (#782)
- **Admin → Monitors fits its table at 1280px.** An app's state and its
  detail ("Up HTTP 200 · 103 ms") ran past the table's edge; the detail now
  sits under the word. (#748)
- **An alert to a port that can't be used fails at once.** A channel whose
  address is on a port web requests aren't allowed to use (9, 25, 6000 and
  the like) was tried again for an hour, reading **Trying again**. It now
  reads **Failed**, with the reason, straight away. (#754)
- **A theme's ⋯ menu opens over the other themes.** In Admin → Themes it
  opened behind the tiles below it, where most of it couldn't be seen or
  clicked. (#845)
- **The admin's menus stay on a phone's screen.** The last rows' ⋯ menu ended
  under the bottom bar, with **Delete** out of reach, and **Add widget** ran
  off the left of the screen. (#846)

### Security

- **Push check tokens and calendar addresses are encrypted in `config.yaml`.**
  Anyone with a push check's token can send it false reports, and a Google or
  iCloud calendar's secret address is all it takes to read the calendar. Like
  your stored passwords, both are now encrypted the next time a change is saved,
  and the admin still shows them as before. Before going back to an older
  version, see [Upgrading](https://boostctrl.github.io/ctrlcenter/start/upgrading/). (#889)
- **Two-factor secrets are encrypted in `config.yaml`.** They were in plain
  text, so anyone who could read the file, in a git repository or a backup,
  could make your sign-in codes. They're now encrypted like your stored
  passwords, the next time someone signs in or saves a change. If someone else
  may have seen your `config.yaml` or a copy of it, turn two-factor off and on
  again for a new secret. Keep `config.key` with your backups: without it, only
  a recovery code gets you past two-factor. Older copies beside it,
  `config.yaml.bak` and `config.v2.bak.yaml`, may still hold your old
  secrets in plain text: the Security checklist says which, and can delete
  them. Before going back to an older version, turn two-factor off, or put
  back the config folder it had. (#886)

## [3.6.0] - 2026-12-06

### Added

- **qBittorrent tells you about errored torrents.** A torrent in error, or
  whose files are missing, now has an alert of its own: turn on **A torrent
  errors** in the integration's **Alerts**. It's also listed under the
  Integrations page's problems. A stalled download is no longer counted as
  downloading on the tile, the card and the page: it's counted as stalled,
  and the card says when one is stalled or errored even while others
  download. (#722)
- **UniFi can let some devices be offline.** Wi-Fi cameras and other gear
  that comes and goes turned UniFi's tile red. Set **Devices allowed
  offline** in the integration's **Dashboard** settings, and until more
  than that many are offline its tile, its page, the Overview and its
  device alert say nothing. Within the allowance the tile reads "10 devices online · 2
  offline". (#723)
- **A Members level for who sees an app, a bookmark or a board.** Under
  **Visibility**, **Members** is every account that signs in, and no
  signed-out visitor. Boards offer it under **Who can open it**, and
  **Select** can set it on many apps or bookmarks at once. (#720)
- **Hide any card from your home board.** Signed in, **Customize** on the
  board your address opens now puts a **Hide** on every card, not only on
  apps and groups of apps: the clocks, the weather, a list you never read.
  It's hidden for you alone, and **Show** brings it back, there or under
  **My account → Your dashboard**. (#716)
- **One page for every stream.** The Integrations page's Streams number now
  opens a page of everything playing on Plex, Tautulli and Jellyfin together,
  where it used to open the first of them and the count could be more than
  that page showed. Each stream there, and on each service's own page, says
  whether it plays as Direct Play, Direct Stream or Transcode, and when it
  isn't playing direct, why: the video, the audio, the subtitles, the
  container or the bandwidth. (#721)
- **A notification bell for everyone who signs in.** Turn on **Members'
  notifications** on Admin → Alerts, and each person can follow the apps
  they can see under My account → Notifications. When one goes down or comes
  back, a little bell with the count shows on their menu, and Notifications
  opens a list of what happened, kept for 30 days. They can also be told of
  maintenance and of the status page's announcements and the banner. It's
  off until an admin turns it on, needs no alert channel, and warnings stay
  with the admin. Pick an email channel under **Their email goes through**
  and they can have the same by email too, once they've confirmed their
  address with a code and turned it on, with quiet hours of their own in
  their own time zone. A backup keeps what each person follows, and their
  address when it includes secrets. (#635, #724)
- **Docker hosts without Portainer.** A new **Docker** integration reads a
  host's containers through a Docker socket proxy, such as LinuxServer's
  socket-proxy with `CONTAINERS=1`, for stacks run with plain
  `docker compose`, Dockge or Komodo. Its page lists the containers, with any
  failing its health check first, and the command deck counts them in the
  Containers total beside Portainer's. Its alert can say when a container
  stops with an error or turns unhealthy. The Apps page offers the services
  the host runs, found by the same labels and Traefik and Caddy routes as
  Portainer's, at the address you give for its published ports. With actions
  on, you can start, stop and restart containers and read their logs, which
  needs `ALLOW_START`, `ALLOW_STOP` and `ALLOW_RESTARTS` on the proxy. If
  the proxy refuses an action, the page says which of these to set. It never
  needs `POST=1`. The README's "A Docker host without Portainer" shows how to
  set up the proxy. (#650)
- **An ambient view for a kiosk.** A wall tablet can show a board to read
  from across a room: a large clock and the weather, status as a ring, this
  week's calendar, what's coming up, and the favorites pinned on that tablet,
  large. Choose **Ambient** under **On a kiosk** in a board's settings on
  Admin → Boards & widgets. It's built from the widgets the board shows: a
  board without a calendar has no week, and one without a weather card has
  no weather. **As laid out** keeps the board's own layout, as before. Both
  hide the pointer, keep the screen on, reload after an upgrade, drift
  against burn-in and dim at night. (#649)
- The admin Overview says when your alerts aren't getting through: an alert
  channel whose last alert failed or is being tried again, or one that's
  switched on but missing something it needs, such as a chat ID. Each is
  listed under **Needs attention** with the reason and a link to the
  channel, and Alerts carries a count in the sidebar. A channel's **Send
  test** now shows in its **Recent deliveries**, so once you've fixed it,
  a test that gets through clears the warning. (#753)
- **A nightly image.** `ghcr.io/boostctrl/ctrlcenter:nightly` is built from
  the development branch each night it changes, to try what's coming before
  its release. It can break, and a config it moves to a newer version won't
  open in an older release: copy `config/` first, and keep `latest` where you
  depend on it. Releases now come out weekly.

### Changed

- **Search's "Add" results open the form.** In the search of the site bar
  and the admin, **Add an app**, **Add a bookmark**, **Add an account**,
  **Connect a service**, **Add a theme** and **Alert channels** used to open
  their page, and you then had to find the Add button, which on Apps is
  below the whole list. They now open the new item's form.
  **Maintenance windows** opens a new announcement set to Maintenance. The
  "No apps yet" link on the Checks page opens the new app's form too.
  (#735)
- **The sign-in page names the founding account only while it's the only
  one.** Once an install had members, "The founding account is admin"
  showed under Username to every one of them. It now shows only while
  `admin` is the install's one account. (#715)
- **Pressing a theme puts it on, and Edit opens its editor.** Under **My
  account → Look**, pressing a theme also opened its editor, which on a
  phone made the page several screens long when you only wanted to
  switch. Now a press only puts the theme on, and **Edit** at the top
  takes you into its editor as a second step. With the editor closed,
  **Dark** and **Light** sit at the top, to choose which look a theme
  goes on. A look that no theme holds has **Edit your own look**, with
  **Save as my theme**, and pressing a theme over it asks first, as **Use
  the site's theme** does, since it can't be recovered. (#717, #760, #765)
- **API tokens, the README and "Open an issue" are for admins.** They're
  for whoever runs the install, so a member's **My account** no longer has
  **API tokens**, and Help no longer ends with the project's README and
  issues for them. A member can't make a token any more; one they made
  before keeps working, and they can still see and revoke it on their
  account page. Help still names the README to someone who isn't signed
  in. (#718)
- **New apps and bookmarks start at Members, not Everyone.** So that
  nothing new is public by accident, an app or bookmark you add, find,
  paste in at setup or import is seen by the accounts that sign in, and
  not by signed-out visitors. Apps and bookmarks you already have keep
  what they were. On a wall tablet or kiosk that isn't signed in, set a
  new app to **Everyone** for it to show there. Signed out, a home page
  whose apps are all for members asks you to sign in to see them, with a
  link, rather than saying there's nothing here; a member with nothing to
  see is no longer offered to add apps. (#720, #758)
- **Setup ends on your new dashboard.** Finishing the guided setup now opens
  the dashboard it just made, rather than the admin's Overview, with a note
  that stays until you press **Got it**: it links **Apps** in the admin, to
  rename an app or change its icon, and on a phone says the layout editor
  is under **Boards**. Skip setup still goes to the Overview. (#687, #761)
- **Setup's pasted apps come out tidier.** An app pasted as only an IP
  address is named by its port when that's well known (8096 is Jellyfin,
  32400 Plex, 8989 Sonarr and so on), each app gets its icon when the icon
  set has one for its name, and the preview names any line it skipped
  because it isn't an address. A name that's an everyday word, such as
  cloud, nas or wiki, gets a letter tile rather than another brand's logo,
  here, in discovery and in the importers. (#685, #759)
- **Setup shows what a theme looks like.** Its theme step now shows each
  theme's card in its own design over its scene, dark and light, and the
  one you pick as a preview of the dashboard in both modes, rather than
  three colour swatches. (#686)
- A scheduled or running announcement or maintenance window says when it
  runs in its row on **Admin → Announcements**, so you don't have to open it
  to check. (#728)
- An alert channel with quiet hours says on its row what waits through them
  ("warnings and inbound webhooks wait 11:00 PM–7:00 AM"), rather than only
  "quiet 11:00 PM–7:00 AM", which read as if outages were held too. (#729)
- **Jump to a setting** finds more by everyday words: "outage" and
  "incident note" lead to the status page, "hide apps" and "visibility" to
  who sees an app, "homepage", "kuma" and "import" to bringing things in
  from another dashboard, and "internet", "safe to expose" and "coming up"
  to where those are. (#734)
- Turning on two-factor on the phone that has your authenticator app no
  longer means typing the key: **Open in an authenticator app** adds it from
  a link, and **Copy the key** copies it without its spaces. (#731)
- **Admin → Backup** says when an export is done and lists everything a
  backup holds, accounts, announcements and incident notes among them. It
  also reminds you that a copy of the data folder needs `config.key` beside
  `config.yaml`, and an import's confirmation says your accounts stay as
  they are. (#736)
- Each row of the **Security checklist** links to where it's set or
  explained: your sign-in, the Sign-in page, the Help's deployment notes,
  the README's environment variables, or the card on the page. (#737)
- After **Bring in from another dashboard** adds what you picked, the card
  says what came in, with links to it, and whether status checks or alerts
  are still off, rather than a message the page's reload took away. (#739)
- Setup's apps step offers to bring in another dashboard's setup: **Finish
  setup and open the importer** takes you to it, with Homepage's, Dashy's,
  Homer's, Heimdall's or Uptime Kuma's files at hand. (#740)
- On the **Overview**, an app that is down says how long it has been down,
  links to its outages on its status page, and is tagged **Apps**, where
  **Open its check** takes you. (#742)
- **A stopped app behind a proxy no longer passes as healthy.** When an
  app's check counts **Any response** as up, the proxy's own 502 Bad
  Gateway or 504 Gateway Timeout page kept it green. It still counts as
  up, as you chose, but it now shows amber with "Its proxy answered HTTP
  502: the app behind it isn't responding", and sends a warning alert.
  The Overview lists it under what needs attention, Admin → Monitors
  marks it beside its rule, and the app's check says to choose **2xx &
  3xx** to count it as down. (#667)
- **A check that gets no answer says why.** "Unreachable" used to cover a
  name CtrlCenter's server can't look up, a refused connection, a timeout
  and an untrusted certificate alike, and each has a different fix. The
  status page, the outage log, the down alert, Admin → Monitors and the
  app's check now name it: "Name not found", "DNS server didn't answer",
  "Connection refused", "Timed out after 5s", "Certificate not trusted",
  "Port not allowed for HTTP" and a few more. When the name is what failed, the app's check points to the
  README's section on split-horizon DNS. An alert channel whose test or
  delivery failed now says why, and for which address, where it said only
  "fetch failed". (#666)
- **The weather says where it's for.** The city you pick in setup or under
  Admin → General → Weather is kept with its coordinates, and the weather
  card, the weather page and the ambient view name it; before, only a place
  a visitor set themselves had a name. A place guessed from a visitor's IP
  address says so: "Near Arlington, US", and on the weather page "from your
  connection". A location set by typing its coordinates names no place, as
  before, and one kept from an earlier version has no name until you pick
  its city again. A new install's weather names its place, **Washington,
  District of Columbia, US**, until you choose another. (#741, #762)

### Fixed

- **A theme picked for the site keeps its light accent.** Picking a theme in
  setup or under Admin → Site look stored only its dark accent, so light mode
  wore that instead of the theme's own, and Look called light mode "your own
  look". A site that picked its theme before this can pick it again to get
  the light accent back. (#725)
- **Tidier on a phone for a new install.** Setup's buttons no longer leave
  the main one alone at the start of a line: it's a full-width button under
  Back and Skip. The app editor's tabs wrap onto a second line instead of
  cutting off "Wake-on-LAN" at the edge. And with no apps yet, the home
  page no longer asks you to pin one to Favorites. (#726)
- **Preferences no longer shows a time zone you didn't choose as if you
  had.** The browser's own zone was in the Time zone field as if typed,
  though it's never kept, and anything sent to you goes by the site's until
  you choose one. The field now holds only a zone you chose, says which is
  used when you haven't, and offers to keep the browser's. (#727)
- The deck's Downloads tile says how many torrents are **downloading**, and
  Gluetun's page how many are **downloading, stalled or seeding**, where
  both said "active" of different counts. (#733)
- Welcome's **Pick a look** step names its two rows of Light and Dark: one
  is **Light or dark**, what your browser shows, and the other is **Theme
  for**, which look a theme you press goes on. The theme editor's switch
  now reads **Editing**. (#730)
- An app's or bookmark's icon field says when no icon by the name you typed
  can be found, or an image address doesn't load, rather than quietly
  showing the app's first letter. (#732)
- The layout editor's toolbar stays on one row at 1280px once a change is
  saved, rather than putting **Done** on a row of its own. (#738)
- At 1024–1279px wide, such as a tablet held sideways, the layout editor's
  toolbar fits on one row: its UI scale, card gap and top gap open from
  **Size and spacing**, where **Revert**, **Reset** and **Done** used to
  drop onto a second row. (#746)
- **Times in your own time zone, named where it isn't the site's.** The
  Overview showed an announcement's times in the site's zone, Announcements
  in this browser's, and the status page in yours, none of them saying which.
  Now each is in your own zone: the one chosen in Preferences, else your
  browser's. Announcements' form takes its times in it and says which it is.
  Where your zone isn't the site's, a time carries its name: "9:00 PM
  Berlin". That covers the Overview, Announcements, the alert channels'
  deliveries, the status page and your notifications. (#747)
- While My account → Look or Welcome's look step is still loading, the
  **Theme for** switch no longer shows **Light** pressed on a dark screen,
  and the theme previews show the look on screen. (#745)
- Admin → Integrations' **Attention needed** list now names everything
  that turns a service red on its ring: an expired certificate or an
  offline proxy host, AdGuard with protection off, the internet or devices
  down on UniFi, a pool over 90% full, an unhealthy container, an *arr's
  health errors and a server where every stream is transcoding. Its verdict
  counts them too, so it no longer says all is well beside a red ring.
  (#743)
- The admin Overview lists the same problems and counts them as the
  sidebar does, "9 of 15 healthy · 6 need attention, 1 worth a look", where
  it said "14 of 14 healthy" while Integrations showed red. Those that need
  attention are the ones the sidebar and the Problems filter count; one
  worth a look is working, with something to note. (#743, #757)
- The integration pages follow your time zone too, like the rest of the
  admin: Sonarr's next airing and Radarr's next release,
  the dates beside what's coming up, the days of the week's activity, and
  the times on every page's charts. Where your zone isn't the site's, the
  times name it ("Today · 9:00 PM Berlin"). An API token's dates and the
  date a sign-in was linked under My account follow it as well. (#752)
- Help no longer says every outage offers **Add note**: only one that has
  ended does. For one still going on, post an incident announcement.
- **A username typed while the sign-in page loads is kept.** On a slow
  first load it was wiped as the page came alive. (#763)
- After your password, the **Authentication code** field has the cursor,
  ready to type in. (#764)
- The sign-in and setup pages have their own titles in the browser's tab
  and history, where both said the dashboard's. (#770)
- **A new push check waits for its first ping.** One nothing had pinged yet
  read Up at "100% · 0 ms", or Down, depending on how long the server had
  been running. It now says **Waiting for the first ping**, counts no
  uptime and sends no alert until a ping comes or its interval passes
  without one. Push checks no longer show a response time, since a ping
  has none. (#766)
- **The status page doesn't say all is well during an incident.** While an
  incident announcement is active, its headline and the status pill take
  the incident's title (or "Incidents in progress", for more than one), in
  amber, rather than "All systems operational". (#767)
- **Recent activity says which integration's key changed,** "Integration
  address or credentials changed: Sonarr", and now also records a change
  to an alert channel's address or credentials, naming the channel. (#768)
- An uptime timeline's **worst stretch** no longer starts before an app's
  first check or ends later than now. (#769)
- **An app's status page says when its outage began,** "Down since 12:26
  PM, for 3m", in the header rather than in a tooltip a phone can't show.
  On a phone, **Updated** sits under the state instead of squeezing it into
  a narrow column. "Updated 4m ago" no longer sits beside "for 3m": both
  now count whole minutes. (#771)
- **Names fit better on a phone.** Two-across app tiles give a name two
  lines, where "AdGuard Home" read "AdGuard…". On Integrations, the ring is
  smaller and sits beside the verdict, so the numbers start on the first
  screen, and the tiles, torrent names and stream rows wrap to a second
  line instead of cutting off the quality, the device or **Remote**.
  Customize's **Done** is a full-size tap target. (#772)
- A person's **API tokens**, under **Sessions & tokens** in People, say
  when they expire, "expires in 2d", where every one said "expires just
  now".
- **An imported keyword check counts only a working page as up,** a 2xx or
  3xx answer, as one you add by hand does. It passed on any answer, even an
  error page that happened to hold its word. (#710)
- **The site menu closes when you Tab out of it,** where it stayed open
  over whatever had focus. (#773)
- **The search field shows the same focus ring as every other control,**
  where it had a faint edge that was hard to see on a light theme. (#774)

## [3.5.1] - 2026-12-05

### Changed

- **My account is at `/account`.** The page moved from `/you`, and every
  link to it leads there now, as do the sign-in steps that end on it.
  Bookmarks and older links to `/you` and `/settings` still work, and
  keep the section they named. The welcome's last button reads **Open My
  account**, and messages that said "your account page" now say where on
  **My account** to go. (#698)

### Fixed

- **Turning on two-factor in the setup shows the recovery codes.** Since
  3.0.0, pressing **Activate** in the setup's **Protect the portal** step
  turned two-factor on and jumped straight to the next step, so the
  recovery codes were never shown. The setup now shows them, and stays on
  the step until you've saved them. If you turned on two-factor during
  the setup, turn it off and on again under **My account → Sign-in** to
  get recovery codes. (#699)
- **Uptime Kuma's DNS monitors come in checking the right server.** A
  Kuma DNS monitor asks a DNS server to resolve a name. The import put
  the name in the app's address, so the new app treated the name as the
  server to ask, and showed down. The app's address is now the DNS server
  Kuma asked, on its port. A note says that CtrlCenter asks it for
  `example.com`, not for the monitor's name. Help → Monitoring and the
  README now describe the DNS check as it works: it asks the DNS server
  at the app's address whether it answers. (#700)
- **On a phone, signed out, Sign in is in the Boards sheet.** It used to
  be reachable only through Settings. It's now at the end of the sheet
  the bottom bar's **Boards** opens, as on the larger screens' menu, and
  brings you back to the page you were on. (#701)
- **Sonarr's and Radarr's "this week" counts every grab and import.**
  The card counted only the 14 newest, the rows it keeps for its list, so
  a busy week read short. The service's page counted its total over the
  last seven days but its "grabbed · imported" over the last 7×24 hours,
  so the two could disagree. Every "this week" now counts every grab and
  import over the same seven days: on the card, on the page and in its
  strip, and in the Integrations deck's Library. (#702)
- **Saving the setup's alerts step again replaces its webhook.** Going
  back to **Status and alerts** in a resumed setup and saving it again
  added a second channel with the same id as the first. The Alerts page
  then mixed the two up, giving both the first one's address. It now
  replaces the webhook it added before. (#713)
- **Seerr's webhook instructions name Seerr's own menu.** Admin → Inbound
  webhooks and Help told you to paste Seerr's address into **Settings →
  Connect → Webhook** and set the method to POST, which is where Sonarr
  and Radarr take it. Seerr's is **Settings → Notifications → Webhook**,
  with no method to choose: keep its default JSON payload. (#703)
- **Four wrong or stale words in Integrations.** An integration's key or
  password hint gave `${SONARR_4K_KEY}` as its example on every service.
  It now names a variable for the one you're editing, such as
  `${SEERR_KEY}`. Sonarr 4K's page has **Open Sonarr 4K**, not **Open
  Sonarr**. Turning on actions points you to **My account → Sign-in**
  for two-factor, not "your account page". A service that turns down
  its key or password reads "refused the sign-in" on the Overview, in
  the Integrations deck's list of problems and on its page, not "can't be
  reached": it answered. Any other error reads "isn't working". (#704)
- **My account's Look line names a built-in theme.** After you picked a
  theme such as Bloom for one mode, the overview read "Look: Your own
  colors", while the Look tab said "Dark: Bloom". It now names the theme
  worn in the mode you're seeing, as the Look tab does. (#705)
- **Search no longer labels the web search "Enter".** The "Search
  DuckDuckGo for …" row always said **Enter**, even when Enter would open
  the app highlighted above it. Enter opens the highlighted row, and the
  web search no longer claims the key. (#706)
- **In Customize, the keyboard reaches each app's star.** Customize says
  to pin an app with its star, but the star was left out of the Tab order
  to keep the dashboard quick to move through. While you customize, Tab
  now stops on each star. On the dashboard, **P** still pins the focused
  app. (#707)
- **The welcome's app names no longer break mid-word on a phone.** The
  **Pin what you use** grid split names such as "Prowlar/r" and
  "Nextclo/ud" across two lines. Names now wrap only between words, a
  little more of each fits, and a name too long for its line ends in
  "…". (#709)
- **The city search works from the keyboard and with a screen reader.**
  In the setup, Admin → General's **Weather** and My account, the field
  is named by its label, the arrow keys move through the cities, Enter
  picks one and Escape closes the list. How many cities came back is
  announced, and a search that finds none says so, as does one that
  can't reach the search. Picking a city no longer opens the list again.
  (#683)
- **Picking a city offers its time zone.** In the setup, picking a city
  fills an empty **Time zone** with the city's. Where a time zone is
  already set and the city's differs, in the setup, Admin → General and
  My account, a **Use …** button beside the search sets it. (#684)
- **The README describes My account.** It said visitors have no accounts
  and set their look at `/settings`. It now describes **My account**, for
  accounts and visitors alike, at its new address. (#708)

### Security

- **Changing an outbound button asks you to confirm it's you.** A
  button's address can name an environment variable, so on the session
  alone, pointing a button somewhere new could carry a secret kept in the
  environment to another address. Adding a button, or changing a button's
  address, method or body, now asks for a recent confirmation, as an API
  widget's request does. So does turning off a button's **Ask first**.
  Renaming, reordering or removing a button doesn't. (#711)
- **The setup no longer sends a saved alert webhook's address to the
  browser.** If the setup was left unfinished after its alerts step, each
  time it opened it put the webhook's address, which holds the receiving
  service's secret, in the page. It now gets a placeholder, as the rest of
  the admin does. (#712)

## [3.5.0] - 2026-12-05

### Added

- **An alert a channel can't take is tried again.** When a channel can't
  be reached, say during the very internet outage the alert is about, the
  alert is kept and tried again at the status-check interval (Admin →
  Monitors, 5 minutes by default) for up to an hour, then dropped with a
  line in the log. It used to be tried once and lost. A channel's alerts go
  out in the order they happened, so a down alert is never overtaken by its
  recovery; when the app is back before its down alert got through, the
  channel gets one note instead: "Plex was down from 10:02 AM to 10:07 AM".
  Inbound webhook events and security notices are tried again the same
  way. A refusal that waiting won't fix, such as a wrong address or a
  rejected token, isn't, and neither is an Apprise server's answer that
  some of its services already have the message. What is waiting survives
  a restart. (#565)
- **Each alert channel shows its recent deliveries.** A channel's new
  **Recent deliveries** section (Admin → Alerts) lists what it was sent
  lately and what became of each: sent, being tried again, held for quiet
  hours, failed or dropped, with the answer it got ("HTTP 503"). It also
  lists the alerts it skipped and why: switched off, not one of the events
  it sends, or narrowed to other apps. Its row in the list says how its
  last delivery went, so a channel that stayed quiet can be explained
  without the container log. The last 20 deliveries and the last 10 skips
  are kept, across restarts; relayed webhook events and security notices
  are listed too. (#567)
- **Change who sees, or delete, several apps or bookmarks at once.**
  Select on Admin → Apps now has **Who sees them** and **Delete** beside
  moving to a group and adding a tag, and Admin → Bookmarks has the same
  Select mode: move to a group, change who sees them, delete. **Select
  all** ticks every row the filter shows. A delete asks once, naming how
  many, and one Undo puts them all back where they were. (#594)
- **Your choices follow you to every device.** Signed in, your look
  (theme, colors, design, scene, font, wallpaper, density, motion and saved
  themes), your favorites and your settings (time zone, units, weather
  place) are kept with your account, not just in one browser, and the page
  arrives already in them, with no flash of the site's look first. The
  first time you sign in on a browser that has choices of its own, you're
  asked which to keep: your account's (adding this browser's favorites, if
  you like) or this browser's, everywhere. Signing out puts the browser
  back the way it was. Visitors' choices stay in their browser, as before.
  An account keeps up to 256 KB, room for a hundred or so saved themes.
  Admin → Backup includes them, and removing an account removes them.
  The greeting now uses a signed-in account's name. (#637)
- **A site bar along the top of every page.** On a larger screen, every
  page now opens with a bar flush with its top edge, in place of the
  floating corner button and the strip of page links: a search field, and
  on the right a pill with a house, which takes you to your home board in
  one click from any page, and one menu behind your initials. The menu has
  two columns: the boards and the pages (Status, Weather, Calendar, Help)
  on one side, and on the other My account, Customize, Edit this dashboard
  (for an admin), the admin portal and Sign out (a visitor gets Settings,
  Customize and Sign in). Typing in the field lists the apps, bookmarks,
  boards and pages that match, under it, with a web search last; the
  arrows and Enter pick one, bangs work as before, and Ctrl K (⌘K) or /
  opens it from anywhere. The bar fades into the top of the page by
  default; Admin → Site look → **Site bar** offers **Toolbar** instead, a
  blurred band of the page's background, and puts the search field in the
  middle, at the left end of the bar, or on the right next to the menu.
  In the layout editor the bar shows as locked, with where the board's own
  layout begins. A board other than the first shows its name where the
  greeting goes. (#640, #672, #679)
- **A bottom bar on phones.** On a phone, the floating corner button and
  the strip of page links give way to a bar along the bottom edge:
  **Home**, **Boards** (the boards and pages, and for an admin the layout
  editor and the portal, in a sheet that rises from it), **Search** (the
  site bar's search, full screen), **Status** and **My account**
  (**Settings** for a visitor), with the one you're on marked. Every page
  ends above it, so nothing hides under it any more. Admin → General's
  switch for the corner menu is gone with it. (#641, #634)
- **The dashboard fits a phone.** On a phone, favorites come first, four
  across as icons; apps sit two across as compact tiles with their status
  dot; and each group of apps folds to its count, the first one open, so the
  sample home page is no longer four screens tall. **Customize**, beside
  Favorites, shows a star big enough to tap on every app, so favorites can
  be pinned by touch at last. The header card keeps the weather and the
  clock side by side on a phone, down to a 320px one, their figures a little
  smaller as the phone narrows, instead of stacking them with an empty half
  beside; on a narrower screen, where they must stack, they and the status
  line line up on the right. The weather's place now heads the card in full
  ("Chicago, Illinois, US"), centered over the weather and the clock with
  the line between them hanging from it, and no longer wraps the card at any
  width; only a name too long for the card is cut short. (#642, #633)
- **Hide what you don't use.** Signed in, **Customize** hides an app, or a
  whole group of apps, from your own dashboard: each app shows a small − on
  its corner, and each group a **Hide** beside its title. While you
  customize, what you hid stays in view, faded, to show again; under the
  page a line counts what is hidden, and **Back to the site's layout** shows
  it all. It goes with your account to every device and changes nobody
  else's dashboard; hiding a pinned app unpins it. Customize is in the menu
  now too, and beside the Favorites title on a larger screen; the admin's
  layout editor there is **Edit this dashboard**. **My account → Your
  dashboard** lists what you hid, each to show again, and sets a **Start
  board**: the board the site's address opens for you, the first keeping an
  address of its own in the menu. (#643)
- **My board.** Signed in, **My account → Your dashboard → Make my board**
  gives you a board only you see: your favorites first, then the widgets
  you choose from the site's boards, in your order. It is listed with the
  boards, marked **Only you**, and nobody else can open it; the site's
  widgets on it stay the admin's, so they change as the site's do. (#643)
- **A welcome at the first sign-in.** A new account's first sign-in opens
  a short flow, one step a screen: its own password, right there, when an
  admin set the first one; a look; the apps it uses, pinned; and a passkey,
  where one can work; then **You're set** and the dashboard. Every step
  after the password can be skipped, or all of them at once, and all of it
  is on the My account page afterwards. A second factor an admin requires
  is set up first, and the welcome follows. Accounts from before aren't
  asked. (#644)
- **Status and the calendar on a phone.** On a phone the status page lists
  a row a service, grouped as the dashboard is: its name, its last answer
  ("up · 401") and its uptime for the range you chose, each opening the
  service's own page, so 16 services take half the height they did. The
  calendar's month shows a dot an event in each day, and the day you press
  lists its events under the grid, today's to start. (#645)
- **Run actions from the search.** For an admin, the search in the site
  bar and on a phone lists what the integrations with actions on can do
  right now: approve or decline a Seerr request, pause, resume or delete a
  torrent, start, stop or restart a container. Type what to do and to what
  ("restart plex") and Enter runs it, through the same checks as the
  integration's own buttons; anything that can't be undone asks you to
  press it again first. (#546)
- **Outbound buttons.** Admin → Webhooks has an Outbound buttons card: a
  request you name (a method, an address and a body) and send from the
  search by typing "run" and its name, to start a Home Assistant scene or a
  script on another box. The address is kept like an API key; one marked
  **Ask first** waits to be pressed again. Like the integrations' actions,
  buttons are an admin's and need two-factor authentication on. (#546)
- **Wake-on-LAN.** An app's new Wake-on-LAN section takes its machine's
  MAC address (and a broadcast address, if not the local network's); the
  admin's search then offers "Wake" and its name, which sends a magic
  packet and says it was sent. From a container it needs host networking
  or a relay to reach the network: Help says how. (#546)
- **Request a movie or a series from the search.** With Seerr's actions on,
  typing "request" and a title lists what Seerr can still be asked for;
  Enter asks for it (a series whole), as you. (#546)
- **A board as a kiosk.** Any public board opens on a wall tablet with
  `?kiosk` on its address, or **Open as a kiosk** on Admin → Boards &
  widgets: the board as a visitor sees it, with no site bar or bottom bar
  and no editing. The pointer hides while it rests, the screen stays awake
  where the browser allows, the page keeps itself current and reloads after
  an upgrade, and against burn-in the layout drifts a little and the screen
  dims at night. Hold any corner for three seconds to leave. (#548)
- **Apps found on your servers.** With a TrueNAS or a Portainer connected,
  CtrlCenter looks every half hour for what they run that isn't an app
  yet: TrueNAS's apps at their web portals, and Docker containers labelled
  for a dashboard (`ctrlcenter.*`, or Homepage's `homepage.*` labels) or
  routed by Traefik or Caddy. Admin → Apps lists each with its name, icon,
  address and a suggested status check: **Add** it as it is, **Edit
  first**, or **Ignore** it. What's new is named on the Overview's **Needs
  attention** and counted beside **Apps** in the sidebar. Services you
  ignored are never counted there; they wait in a folded list on the Apps
  page, from which they can still be added, edited first or connected, and
  a backup keeps that list. Nothing reaches a board until you add it.
  (#542, #663)
- **Connect an integration for a service found.** A service found running
  Sonarr, Radarr, qBittorrent, AdGuard Home, Tautulli, Seerr, Portainer or
  UniFi, from any publisher's image, is offered **Connect**, even once it's
  an app: the integration opens with its address filled in, and is kept
  once its key is in and its connection check passes. A container running
  one of those images is found without labels, at the port its page is on.
  (#543)
- **Bring in another dashboard.** Admin → Backup has a **Bring in from
  another dashboard** card: choose or paste another dashboard's files, see
  what they hold, and pick what to add. Nothing you have is replaced, and
  what's already here starts unpicked. It reads Homepage (services,
  bookmarks and widgets, with its service widgets becoming integrations,
  keys and all), Dashy, Homer (its cards becoming integrations), Heimdall's
  export, a browser's exported bookmarks, and an Uptime Kuma backup, whose
  monitors become apps that are checked but on no board, and whose
  notifications become alert channels. Each file is recognised by itself,
  and its apps keep the checks they had. (#544, #662)
- **Jellyfin.** A new integration, with an API key (Jellyfin → Dashboard →
  API Keys). Its tile says who's watching and how much the server is
  transcoding, and the Streams total on the Integrations page counts
  Jellyfin's streams with Plex's. Its page lists each session (who, what,
  which app, direct play or transcode), the libraries and how much each
  holds, what was added lately with its artwork, the version and whether a
  newer one is out, and any scheduled task that failed. Read-only. A
  Jellyfin found on a server is offered it, and a Homepage Jellyfin widget
  brings it in. (#545)
- **Plex.** A new integration that talks to Plex Media Server directly,
  with the server owner's Plex token (in Plex Web, an item's Get Info →
  View XML shows it at the end of the address). Its tile says who's
  watching and how much the server is transcoding. Its page lists each
  session (who, what, which app, direct play or transcode), the libraries
  and how much each holds, what was added lately with its artwork, the
  version, and whether Plex has an update waiting. Read-only. The Streams
  total counts a server once when a Tautulli watches it too. A Plex found
  on a server is offered it, and a Homepage Plex widget or a Homer Plex
  card brings it in. (#664)
- **Nginx Proxy Manager.** A new integration, signed in as an NPM user
  (email and password, without two-factor). Its tile says how many proxy
  hosts it serves and whether a certificate is near its end or past it;
  its page lists each proxy host (its domains, where it forwards, HTTPS)
  and each certificate by when it ends. With it connected, the apps found
  on your servers are offered at the domains NPM gives them, matched by
  the host and port or container name it forwards to (checked so that an
  access list's sign-in page counts as up), and a proxy host that forwards
  to anything else is offered as an app of its own. An integration offered
  for one of them is pointed past the proxy, at the service itself. (#653)
- **Ask an assistant what's down.** A read-only MCP endpoint at `/api/mcp`
  lets an assistant such as Claude read CtrlCenter with a personal API
  token: each app's status and since when it's been down, its uptime, the
  outages of the last days with their notes, the maintenance windows and
  the banner, and, with an admin's token, a summary of each integration
  and the events their webhooks posted. It sees what the token's account
  sees and changes nothing. Off until turned on, on Admin → API tokens,
  which gives its address and how to connect. (#547)
- **"Confirm it's you" can accept the sign-in provider's remembered
  sign-in.** Confirming through a provider such as Nextcloud asks you to
  sign in there again every time, password and code included. Turn off
  **Confirming it's you asks the provider to sign in again**, in the
  provider's card, and a sign-in the provider still remembers confirms you
  instead, without typing anything. A stolen session used from another
  browser still has to sign in at the provider. Connecting an account
  always asks. (#668)
- **Put the integration cards in your own order.** On Admin →
  Integrations, drag a card by the grip at the bottom left of it, with a
  mouse or a long press on a touch screen, or use **Move earlier** and
  **Move later** in its settings' **Dashboard** section. A card can go
  anywhere, not only among services of its kind as before. Until you move
  one, the cards stay grouped by kind, and a service you connect later
  joins at the end. Moving a card never changes a name, such as which of two
  Sonarrs is "Sonarr 2". (#671)
- **An app can be a check alone, on no board.** Turn off **On boards**,
  under an app's Visibility, for something you only want watched, such as
  a router's ping or a DNS server. It's still checked, alerted on and
  listed on the status page and Admin → Monitors, but no Applications
  card, favorite or search shows it. **Select** on the Apps page takes
  several off boards at once, or puts them back. (#662)
- **Confirm it's you with a passkey.** When a change asks you to confirm
  it's you and your account has a passkey for the address you're at, the
  dialog offers **Confirm with a passkey**. It takes the place of the
  password and the authenticator code. Only your own account's passkeys
  are asked for, and an account with a passkey but no password is offered
  the passkey alone. (#676)

### Changed

- **Search is part of the site bar, not a widget.** The search field
  lives in the site bar on every page, so the Search widget leaves the
  layout editor, and its engine and custom bangs move from Boards &
  widgets to a **Search** card on Admin → General, whose switch hides the
  field. *On upgrade, a Search widget placed on a board is removed*: its
  search is in the bar at the top of that page, and everywhere else.
  Boards no longer filter their apps and bookmarks as you type; the
  results list under the field instead. (#640)
- **Your own settings are one page, My account.** Settings and Your
  account were two pages that didn't know about each other; now they're
  one, called **My account** once you've signed in and **Settings** before,
  laid out like the admin's: its sections down the side, each saying where
  it stands, and the open one beside them. Signed in, they're Profile,
  Look, Preferences, Your dashboard, Sign-in, Sessions and API tokens; as a
  visitor, Look, Preferences and Favorites. On a phone the sections are a
  list, and each opens full screen. Favorites can be put in order, unpinned
  or added there, and Look gains a quick density choice. It saves as you
  change it, with Save now for a signed-in account. A visitor no longer
  sees an Admin portal button there, and each of your sessions offers Sign
  out. It's at /you, and the old /settings and /account addresses lead to
  it. (#638, #677)
- **Your themes work like the admin's.** Under My account → Look, the
  site's themes and your own are tiles; pressing one puts it on and opens
  its editor under its row, with Dark and Light in its header and the parts
  of the theme (Colors, Design, Tune, Scene, Font) as tabs that wrap on a
  phone instead of running off it. A site theme is kept as it is: change
  one and **Save as my theme** keeps your version, and **Undo the changes**
  goes back. Your own themes carry Save, Copy as code, Rename and Delete in
  their editor, with Paste a code, Import a file and Export them all under
  them. Theme links now read `/you#theme=…`; older `/settings` ones still
  work. (#639)
- **The common answers to "counts as up" are one click, and a new app
  starts on 2xx & 3xx.** An HTTP check's **Counts as up when** gains **2xx &
  3xx + sign-in**, which counts a 401 or 403 as up as well: what an app
  behind a sign-in page or a proxy's access list answers. A new app, from
  the editor or the setup wizard, now starts on **2xx & 3xx** rather than
  Any response, so a reverse proxy's 502 for an app that has stopped shows
  it down. Apps you already have keep what they're set to. The app's
  Monitoring section and Admin → Monitors show the code each check got
  last ("Up · HTTP 401"), so it's clear which choice an app needs, and
  switching to **Custom** starts from the codes you had. (#569)
- **A long run of one kind folds on the Overview.** When one failure takes
  many apps or integrations down with it, the Overview's **Needs attention**
  lists the first three of each and folds the rest into one row, "5 more
  apps are down", that names them, links to Monitors or Integrations, and
  opens them in place. The rows still worth reading, such as a security
  item, no longer end up two screens down. The counts in the sidebar and
  over the list still count every item. (#603)
- **The admin has the site bar too.** Admin pages now open with the same
  site bar as every other page (the bottom bar on a phone), and its menu
  button with your boards, the other pages, My account and Sign out. Its
  search finds the admin's pages and settings by name, first while you're
  in the admin, so **/** then *time zone* and Enter still takes you to that
  setting; it finds them from a board too. That search takes the place of
  the sidebar's **Jump to a setting**, which stays only when the site bar's
  search field is turned off. The sidebar is now just the admin's pages, so
  it fits a laptop's screen without scrolling. (#669)
- **Admin settings pages are one card to a row.** Sign-in methods, Backup
  and Security no longer set a short card beside a long one. On a wide
  screen each card says what it is for on the left, with its settings on
  the right, so the text keeps a readable length and a switch sits near its
  label. **Site look** is now four cards (Theme, Fonts, Wallpaper, and Day
  and night, with its switch in the card's header) in place of one long
  Appearance card with folded sections. (#670)
- **Admin → Checks is now Monitors.** The page where status checks are
  switched on and every app's check is listed is called **Monitors** in
  the sidebar, on the Overview, in search and in Help, so it's no longer
  a bare "Checks". Its address is still /admin/checks. (#678)

### Fixed

- **The hourly forecast scrolls by keyboard on a phone.** Where the hours
  run past the edge of the screen, the strip is a Tab stop, so the arrow
  keys scroll it as a finger does. (#646)
- **The sign-in page no longer carries a hidden second copy of its
  form.** Now and then, on a slow load, the page held the form twice, one
  copy out of sight, where a password manager could fill the wrong one.
  It is now part of the page from the first byte. (#648)
- **A saved theme's buttons and an outage note's pencil are big enough to
  tap.** On a touch screen, a saved theme's rename and delete buttons (and,
  for an admin, add to the site's themes and set as the site theme) sit in a
  row under its tile, 44 px each, where they were crowded into its corner.
  With a mouse they stay in the corner, clear of the tick on the theme in
  use. The pencil beside an outage's note on the status page gets a 44 px
  target too, without making its row taller. (#630)
- **The status and weather pages no longer send visitors to the admin.**
  With status checks or the weather off, they told everyone to turn them on
  in "admin settings", which a visitor can't do and which no longer exists.
  They now say it's off; an admin is also pointed at Admin → Monitors or
  Admin → General. (#632)
- **The TrueNAS reply limit from 3.4.1 now holds from the first reading.**
  When a TrueNAS reading was the first thing CtrlCenter fetched after
  starting, the limit that stops a compressed reply from unpacking past
  4 MB wasn't applied until the next restart. It now always is. A host
  with many apps also reads in full over TrueNAS's newer API, as it did
  over the older one, instead of showing no apps. A dropped connection only
  mentions a reply being too large when a limit could have been the cause.
  (#661)
- **The "Signing in without the proxy" check is fairer.** In Admin →
  Security it no longer warns about a reverse proxy that can't sign anyone
  in yet (no proxy address set), and it counts an admin's passkey made at
  localhost, which still works at CtrlCenter's own address while the proxy
  is down. (#661)
- **Scaling the UI down keeps the page's full width.** Turning **Scale**
  down in the layout editor also narrowed every page, to 1152 px at 80%
  and 1008 px at 70%, leaving the sides empty on a wide screen. The page
  now keeps its width while everything on it gets smaller. Scaling up
  still widens the page. (#673)
- **Behind Cloudflare, the security alerts stop finding a "new address" in
  every Cloudflare server.** The app took the Cloudflare server that passed
  a request on for the visitor, and that changes from request to request. An
  open session kept sending **Session used from a new address**, and the
  login throttle counted Cloudflare's servers instead of the people behind
  them.
  - **New `TRUSTED_PROXIES` setting.** Set `TRUSTED_PROXIES=cloudflare` and
    the app steps past Cloudflare's servers to the visitor's own address,
    while reaching CtrlCenter on your network without Cloudflare keeps
    working with the same `TRUSTED_PROXY_HOPS`. It takes addresses and
    ranges too, for any other proxy in front on some paths.
  - **Fewer alerts before you set it.** The alerts count all of
    Cloudflare's servers as one place, and say when an address is one of
    them.
  - **Checklist.** Security's checklist points out sign-ins that come from
    Cloudflare.

  (#675)
- **Four dialogs were hard to read in light mode.** Confirm it's you, the
  two-factor setup, Change password and the icon picker showed dark text on
  a grey card. They now have the same solid card as the other dialogs, and
  no longer lift under the pointer. (#680)
- **A blocked location lookup is no longer repeated on every page.** When
  an ad blocker or a busy service stopped the first-visit weather location
  lookup, your browser asked again on every page you opened. It now waits
  until your next visit. (#691)
- **Leaving the setup partway no longer ends it.** Once you'd added your
  first apps, a reload, a closed tab or a sign-out took you to the Overview
  and the rest of the setup was gone. It now stays until you finish or skip
  it, and picks up at the step you'd reached. (#681)

## [3.4.1] - 2026-12-01

### Changed

- **A recovery alert says how long the outage lasted.** "Plex recovered"
  is now "Plex recovered after about 4 min", on every channel, so you no
  longer have to find the down alert and compare the times. It says
  "about" because an outage begins somewhere between two checks. The
  generic webhook's payload gains a `downtime` field, in seconds, on a
  recovery; its other fields are unchanged, and so is the email's
  subject. (#566)

### Fixed

- **Reorder and rename buttons big enough to tap.** The up and down arrows
  that reorder groups, feeds, clocks and disks in the admin, and the pencil
  that renames a bookmark group, were smaller than a fingertip. They are
  now a full 44 px on a touch screen and 24 px with a mouse, and the two
  arrows sit side by side everywhere. (#626)

### Security

- **A warning before a sign-in outage can lock every admin out.** With
  sign-in through a provider or the reverse proxy turned on, the security
  checklist (Admin → Security) now says whether an admin could still get in
  if that were down. For a provider, an admin needs a password or a passkey.
  For the reverse proxy only a password counts: with the proxy down you
  reach CtrlCenter at its own address, where a passkey made at the proxy's
  address doesn't work. The row is amber, with the fix, when no admin
  account has one. (#570)
- **A TrueNAS reply can no longer take more memory than its 4 MB limit.**
  CtrlCenter measured each reply from TrueNAS only once it had arrived
  whole, and a compressed reply could unpack to over a hundred megabytes
  first. Whatever answered at the TrueNAS address you saved could use that,
  once a minute, to strain a small container. The connection now stops at
  the limit while the reply is still arriving. A reply over the limit, like
  a dropped connection, shows on the card as "Connection lost, or the
  response was too large". (#624)

## [3.4.0] - 2026-12-01

### Added

- **Quiet hours for each alert channel.** A channel's new **Quiet hours**
  section (Admin → Alerts) holds some of its events back during a daily
  window, by your site's time zone: say no grab or import notices from
  11 PM to 7 AM. Warnings and inbound webhook events wait by default, while
  outages and security notices still come through; you choose which. An
  outage waits together with its recovery, and a warning with its clearing,
  so neither arrives without the other. When the window ends the channel
  gets one summary of what it held, with like events merged (a season
  imported overnight is one line), or nothing if you prefer. What is held
  survives a restart, and a test or a sample is always sent. Off by
  default. (#541)
- **The full report on Discord, Slack, Telegram, ntfy, Gotify and
  Pushover.** These channels used to get one line for an inbound webhook
  event. They now get what the email shows, each in its service's own
  formatting:
  - **Discord**: an embed, coloured by how the event went, with the facts as
    fields, the poster as its thumbnail and the headline linked back into
    the app.
  - **Slack**: blocks, with the facts two to a row and the poster beside
    the headline.
  - **Telegram**: the poster as a photo with the report as its caption, or
    a formatted message when there is no poster.
  - **Pushover**: a formatted message with the poster attached and a link
    that opens the app. Pushover takes no image by address, so CtrlCenter
    fetches the poster to send along, and only from TMDB or TheTVDB.
  - **ntfy** and **Gotify**: Markdown, with the poster and a tap that opens
    the app.

  The poster, facts table, synopsis and subject prefix switches in Admin →
  Inbound webhooks apply to all of them. Each of these channels has a **Full
  report** switch (Admin → Alerts), on by default: turn it off to get the
  one line again, which the ntfy app on iOS needs because it shows Markdown
  as typed. A generic webhook's JSON is unchanged. (#534)
- **An API widget can send alerts when its number crosses its thresholds.**
  Turn on **Send alerts** in the widget's settings: going past warn sends a
  warning, past critical a down alert, and coming back a recovery, through
  your alert channels and their Warnings, Down and Recovered switches. The
  server checks it at the widget's refresh, whether or not a page is open,
  and it takes as many readings in a row as an outage takes failed checks.
  An alert reads like "Pool used on Infra: 92 % (critical ≥ 90)". A channel
  narrowed to some apps lists these widgets beside them. Off by default.
  (#539)
- **A site address in Admin → General.** Where you open CtrlCenter,
  such as `https://home.example.com`. An alert about a widget links to its
  board there; left blank, it carries no link. (#539)
- **Gluetun, as a VPN guard for qBittorrent.** A new integration for the
  VPN container qBittorrent is often run behind. Its card and page show
  whether the tunnel is up, the address it comes out at and the port it
  forwards. Beside a qBittorrent it also catches what a healthy-looking
  qBittorrent hides: torrents moving while the tunnel is down, or from an
  address that isn't the VPN's. Either turns the card red and leads the
  Integrations page's list of problems. Two alerts go with it, both off by
  default: the tunnel goes down, and qBittorrent moves data around the VPN
  for more than five minutes (a time you can change). Comparing addresses
  needs qBittorrent 5.1 or later. Connect it in Admin → Integrations with
  the address of Gluetun's control server (port 8000) and an API key from an
  `apikey` role in Gluetun's auth config that lists `GET /v1/vpn/status`,
  `GET /v1/publicip/ip` and `GET /v1/portforward`. CtrlCenter only reads: it
  never pauses a torrent or restarts the VPN. (#205)
- **Alerts from your integrations.** An integration's **Alerts** section
  (Admin → Integrations → Configure) has a switch for each thing it can tell
  you about:
  - **TrueNAS**: a pool isn't healthy, TrueNAS raises an alert of its own (a
    failing disk, say), or an app stops or crashes.
  - **Sonarr and Radarr**: one of their health checks fails, such as an
    indexer or a download client they can't reach.
  - **Portainer**: a container that was running stops with an error, or one
    fails its health check. The alert names the container. One that
    finishes its job or is stopped cleanly says nothing.
  - **UniFi**: an access point, switch or other adopted device that was
    connected goes offline.
  - **qBittorrent**: a download gets no data for longer than a time you set,
    half an hour unless you change it.
  - **Gluetun**: the VPN tunnel goes down, or qBittorrent moves data from an
    address that isn't the VPN's (#205).

  Each sends a warning, and a cleared warning when it's over, through your
  alert channels. Several found at once arrive as one message: a switch
  that drops and takes five access points with it is one alert, not five.
  Turning a switch on says nothing about what was already stopped or
  offline; it tells you when something that was fine stops being fine. They
  are read from the once-a-minute snapshot the Integrations page shows, so
  they add next to nothing to what is asked of your services. While a
  service can't be reached they send nothing: its app's uptime check covers
  that. A channel narrowed to some apps lists these integrations beside
  them. Every switch is off by default. (#540)
- **The generic webhook says what an alert is about.** Its JSON gains
  `kind` (`app` for now) and `id`, the app's id, which stays the same when
  the app is renamed. Every field it sent before is unchanged. (#559)
- **Invite links for new accounts.** Adding an account no longer means
  making up a password and sending it over chat. **Add account** gives you a
  one-time link to pass on: the person opens it, chooses their own password,
  and lands signed in on their account page, where they can add a passkey or
  an authenticator straight away. The link works once, for 72 hours, and is
  shown once. **Send reset link** does the same for a forgotten password,
  and the old password keeps working until the link is used. Setting a first
  password to hand over is still there. A link never stands in for a second
  factor: an account that has one signs in the usual way afterwards. A link
  stops working once the admin who made it is removed, demoted or disabled,
  or once its account changes its password or is disabled. (#579, #616,
  #617)
- **An admin can remove an account's lost passkey.** The account's row lists
  its passkeys, with where each works and when it was last used, and
  **Remove** beside each, for the phone or security key that went missing.
  It asks you to confirm it's you, and is recorded with you as the one who
  did it. (#577)
- **Change your own display name** on your account page. Your sign-in name
  stays fixed. (#581)
- **The admin opens on an Overview.** What needs you across the site, worst
  first: an app that is down, an integration that can't be reached, an
  account that has to set up two-factor and hasn't, and anything red or
  amber on the security checklist, each with a link to where it is fixed.
  When there is nothing, it says **All clear**. Under that are the latest
  security activity and what is coming up: maintenance windows, and
  certificates near their end. It refreshes by itself every minute. (#591)
- **Counts in the admin's sidebar.** A page with something to look at says
  so beside its name, "1 down" on Checks or "1 error" on Integrations, the
  same things the Overview lists, so a problem shows from whichever page you
  are on. (#591)
- **Jump to a setting.** A field at the top of the admin's sidebar finds a
  page or a setting by name. Press `/`, type a few letters ("time zone",
  "passkey", "restore"), and Enter takes you there, to the card the setting
  is in. On a narrow screen `/` opens the menu with the field ready. (#591)

### Changed

- **TrueNAS is read over its WebSocket API.** TrueNAS deprecated the REST
  API CtrlCenter used in 25.04, raises an alert each time it is called from
  25.10.1, and removes it in TrueNAS 27. CtrlCenter now reads TrueNAS 25.04
  and later the way TrueNAS asks, over its WebSocket API, and asks for only
  the app fields it shows, so a TrueNAS with many apps answers much less.
  Add the TrueNAS user the API key belongs to (such as `truenas_admin`) as
  the integration's new **Key's user**: that is how TrueNAS wants a key
  signed in, and TrueNAS 28 will need it. **Test connection** names the user
  when the field is empty. A TrueNAS older than 25.04, one behind a reverse
  proxy that doesn't pass WebSockets on, and one at a plain http address
  are read over REST as before, and Test connection says so. TrueNAS
  revokes a key that reaches its WebSocket API without https, so a reverse
  proxy in front of TrueNAS has to reach it over https too. (#230)
- **Alerts arrive as reports too.** An outage, a recovery, a warning, a
  widget past its threshold or an integration's problem is laid out like a
  relayed event on every channel that shows reports, email included: what
  it is about and how it stands, what happened, and a link to the app or to
  where CtrlCenter shows it. Alerts from integrations and widgets list what
  they know as facts, such as each pool with its status, or a widget's
  number beside its thresholds; one message about several problems lists
  each. The time in an alert email is now in your site's time zone, and an
  email channel's subject template works as before. (#534)
- **"Email and Apprise report" is now "Report".** The card in Admin →
  Inbound webhooks covers every channel, and its preview shows the Markdown
  that ntfy and Gotify channels get as well as Apprise. (#534)
- **`/admin` is the Overview.** It used to send you on to Apps. Signing in,
  skipping or finishing the first-run setup, and the sidebar's first item
  all land there now; Apps is one click below it. Addresses from the old
  tabbed portal still lead to the page that replaced them. (#591)
- **The admin's sidebar keeps its last links in reach.** On a short window
  the list of pages scrolls by itself, with Jump to a setting above it and
  View dashboard and your account below it staying put. (#591)
- **Accounts & groups is a list that edits in place.** It was one long page
  of accounts, groups, an Add form that was always open and the sign-in
  provider settings, with up to seven buttons under each account.
  - **Accounts and Groups** are two views of the page. An account's row
    says how it signs in: Password only, Authenticator, how many passkeys,
    Invite not used yet, or Two-factor required, not set up.
  - **Press an account** and it opens in the editor the rest of the admin
    uses. **Profile** has its name, role and groups, which save as you
    change them. **Sign-in** has the reset link, the two-factor
    requirement, its passkeys and its sign-in provider. **Sessions &
    tokens** signs it out everywhere and revokes its API tokens.
  - **Disable and Remove** are in the editor's footer and the row's menu,
    apart from everything else.
  - **Sign-in methods** (the provider and the reverse proxy) and **API
    tokens** have been pages of their own since the sidebar arrived. (#580,
    #590)
- **Your account page is the one place for your own sign-in, admins
  included.** Password, authenticator app, passkeys and the sign-in provider
  are one **Sign-in** card that says at a glance whether you have two-factor;
  **Profile**, **Sessions** and **API tokens** are beside it. Admin →
  Security had its own Password, Two-factor and Passkeys cards, which
  drifted from this page; it now keeps what is about the site (the
  checklist, everyone's sessions, stored credentials, recent activity) and
  points here for the rest. (#578)
- **A passkey meets a two-factor requirement.** An account an admin requires
  to have two-factor that has a passkey is no longer told to "set it up": it
  is told to sign in with the passkey, and the admin's list shows it as
  covered. (#575)
- **The admin has one sidebar and a page for each subject.** It was a
  single page with four tabs under a row of site links and a row of
  buttons, and its Settings tab held a second menu of eight sections. One
  sidebar now lists everything, and each entry is a page with its own
  address, so Back, bookmarks and links work page by page:
  - **Content:** Apps, Bookmarks, Boards & widgets (Home layout and
    Widgets, together).
  - **Monitoring:** Checks, Integrations, Alerts, Announcements, Inbound
    webhooks. Monitoring's three cards are a page each.
  - **Appearance:** Themes, Site look (the default look, from General).
  - **People:** Accounts & groups, Sign-in methods, API tokens (the three
    parts of Users).
  - **System:** General, Security, Backup (Export and Import, which were
    buttons in the header).

  The sidebar also has **View dashboard** and a menu for your account,
  Help and signing out. On a narrow screen it folds into a menu button
  rather than stacking above the page. Settings still save as you change
  them, and a change keeps saving if you move to another page. The old
  addresses, in bookmarks and in alerts already sent, lead to the pages
  that replaced them. (#584)
- **Apps and bookmarks are edited in place.** The form that sat beside the
  list is gone. Click a row and it opens into an editor right there, with
  its settings in sections down the side: Details, Visibility and, for an
  app, Monitoring, each with a line saying what it holds.
  - **Changes save as you make them.** **Save now**, or Ctrl/⌘+S, saves at
    once. A change that can't be saved yet, such as a half-typed address,
    isn't sent: the editor says what is missing.
  - **Closing never loses work.** Close, Esc, clicking another row, Add and
    a link to another page all save first. If what's there can't be saved,
    you're asked whether to keep editing or discard it.
  - **A new item is added at the end,** where its editor opens, so nothing
    else moves. On Bookmarks each group ends with its own Add. A row's
    **⋯** menu has Move to top and Move to end, beside Move up and down.
  - **Rows are lighter.** A drag handle, the name, who sees it, an app's
    status, and the menu. Ticking apps for a group or tag is now a mode,
    **Select**. **Filter** narrows the list; Apps can show one group.
  - **Visibility** is one choice of three: everyone, admins only, or admins
    and the people you choose. It replaces Only show when logged in.
  - **Monitoring** shows an app's current state and its last 30 days above
    its check settings.
  - **Manage groups,** on both pages, replaces the Groups card on Boards &
    widgets. A new group starts from **New group…** in the Group field.
  - **The address follows the editor:** `/admin/apps?edit=<id>` opens that
    app, a reload reopens it, and Back closes it.
  - On a narrow screen the sections run across the top of the editor, and
    on a phone the editor takes the page, with a back button. (#585)
- **Themes is a gallery of tiles.** Every theme's whole editor used to be
  open at once, on a page some 4,600 pixels tall. Each theme is now a tile
  showing its dark and light looks, and clicking one opens its editor under
  that row.
  - **Four sections:** Look (name, design, scene, colors), Fonts, Fine-tune
    (the design's sliders and a wallpaper) and Gallery. A Dark / Light
    switch in the editor's header picks which look you're editing, and a
    preview beside the form follows every change.
  - **Changes save as you make them,** with **Save now** beside them, as
    everywhere else in the admin. Duplicate and Reset to original are in
    the editor's footer and the tile's menu.
  - **Site default is a switch on the theme,** in Gallery. A line above the
    tiles says which theme is the default, the day and night schedule and
    what visitors may change, with a link to Site look for the rest.
  - **New theme** opens a blank editor at the end of the gallery; nothing
    is added until you press Add theme.
  - **Reordering** is by a tile's handle, or Move earlier, later, to start
    and to end in its menu. (#587)
- **Boards & widgets shows one board at a time, and every widget edits in
  place.** The page listed every widget's whole settings at once under a
  card of boards, and its switches only ever showed or hid a widget on the
  home page.
  - **A board at a time.** Tabs pick the board. Under them is a small
    picture of its layout, then its widgets in page order, each with a
    **Shown** switch. The widgets it doesn't show wait below, saying which
    other boards they're on. This works for every board, not only the home
    page.
  - **Press a widget,** in the list or in the picture, and it opens in the
    editor apps and bookmarks use: **Settings** for what it shows, and
    **Placement** for whether it's on this board and how wide it is (a
    third, half, two thirds or full). The picture follows as you change it.
  - **Changes save as you make them,** with **Save now** beside them. A
    widget is saved by itself, exactly as it is from the panel beside a
    board, so an edit made in one place can no longer undo one made in the
    other.
  - **Add widget** lists every kind with what it shows, puts the new one at
    the end of the board and opens it. A row's **⋯** menu moves it up, down,
    to the top or to the end, as dragging its handle does, and **Remove
    widget** says which boards it comes off before deleting it.
  - **Board settings** holds a board's name, icon, who can open it, its
    theme, its place among the boards and Delete. **New board** starts an
    empty one. **Arrange on the board** opens the board itself, for exact
    sizes and heights.
  - **The search engine and custom bangs** are in the Search widget's
    editor. **Weather** (its location and units) and the **Floating
    navigation menu** switch moved to Admin → General.
  - **An integration's tile goes on a board from the integration:** under
    Dashboard in its editor, a switch for each board.
  - **The address follows the editor:** `/admin/boards?edit=<id>` opens that
    widget, and the board panel's links for site-wide settings lead straight
    to the right place. (#588)
- **Checks, Alerts, Announcements and Inbound webhooks are pages in their
  own right.** Each was one tall card: a switch, with everything it governed
  unfolded beneath it.
  - **Checks** lists every app's check in one table under the switch: how
    it's checked, what counts as up, how often, and how it's doing now.
    Press an app and its editor opens on Monitoring, which is still the one
    place a check is changed.
  - **Alerts** shows your channels as a list. Press one and it opens in
    place, with **Where it goes** (the service, its details and Send test)
    and **What it hears** (which events, about which apps, widgets and
    integrations). A channel's row has its on/off switch and says what it
    still needs before it can send. **Add channel** opens a blank one at
    the end; nothing is stored until you press Add channel.
  - **Announcements** is one list: the site banner first, then each
    status-page announcement and maintenance window with whether it's
    active, scheduled or expired. Each opens in place, and the banner's
    switch is on its row.
  - **Inbound webhooks** has a row per service with its switch, its address
    and its token, between how bursts are grouped and what the report
    carries.
  - **Channels and announcements save one at a time,** as you change them,
    from their own editor, with the same closing rules as apps and
    bookmarks. (#589)
- **Save now, everywhere something saves by itself.** Pages whose settings
  save as you change them (General, Site look, Checks, Alerts, Inbound
  webhooks, and a board's own changes on Boards & widgets) now have **Save
  now** beside their Saving / Saved status; Ctrl/⌘+S does the same. It sends
  a change at once instead of after the short pause, and tries again a save
  that failed. The widget panel beside a board has it too. (#589)
- **The Monitor is part of Integrations.** Admin → Integrations shows each
  service live as a card, under the status ring and totals. They were a
  Monitor page and a Settings section, two pages apart.
  - **Open** leads to the service's own page, now at
    `/admin/integrations/<id>`. **Configure** opens its settings right under
    its row, in the same editor apps and bookmarks use: Connection, with
    Test connection; Alerts, for the services that can send them; and
    Dashboard, for actions, the boards its tile is shown on, and its place
    among your services.
  - **Settings save as you change them,** with **Save now** beside them. An
    address that isn't one yet isn't sent, and closing never loses a change.
  - **A stored key or password is never shown again.** Its field is blank:
    leave it so to keep what's saved, or type to replace it.
  - **Connect a service** opens a blank one at the end of the grid, and the
    Not connected yet row starts one for that service. Nothing is stored
    until you press Connect.
  - **Problems** narrows the cards to the ones that need a look.
  - The corner menu's **Monitor** link reads **Integrations**, and old
    links, to the Monitor or to an integration's settings card, still lead
    to the right place. (#584, #586)
- **The TrueNAS page lists every active alert,** up to 50, where it stopped
  at six, and the Integrations page counts them all. (#540)
- **Help is a help center.** It was one page of 34 cards, thirteen screens
  tall on a computer and nearly forty on a phone. Now `/help` opens on a
  search box and the topics, and each topic is a page of its own, in one
  readable column, with the other topics beside it and what's on the page
  listed. Searching finds the part of a topic your words are in. Visitors
  and members see the topics about using CtrlCenter; the admin guide
  appears once you're signed in as an admin, grouped the way the admin
  portal's sidebar is, and every admin page now has a **Help** link to the
  topic about it. Links to the old page's sections still land in the right
  place.
- **The corner menu is grouped, and its button is a menu, not a gear.**
  Its links come in labelled groups, each with an icon: Boards, Pages,
  Help and settings, and what's yours (your account, signing in or out,
  and for an admin the portal, Integrations and Edit layout). The page
  you're on is marked rather than left out. On a phone the menu spans the
  screen, two groups to a row.
- **The README is current again.** Its screenshots are retaken from this
  release, with two new ones (an app's editor opened in place, and an alert
  channel's quiet hours), and its feature list now covers every check
  method, warning alerts and the admin pages as they are. (#604)

### Fixed

- **An ntfy notification keeps its title when the title isn't plain
  ASCII.** A title with an accent, an emoji or a symbol was left out, so
  every widget alert past a threshold ("Pool used: 95 % (critical ≥ 90)")
  arrived untitled while its recovery had one. A link with such characters
  in it no longer stops the notification from sending either. (#561)
- **The password card stopped talking about ADMIN_PASSWORD to everyone.**
  It said "Admin password" and explained the `ADMIN_PASSWORD` environment
  variable whoever was signed in, and even once a password was stored. It
  now says **Your password**, and mentions the variable only to the one
  account it still stands in for. (#576)
- **Alert settings save again once a channel has an address.** After a
  webhook, Gotify or Apprise channel was stored, any later change under
  Alerts (the confirmations, a channel's name or events, another channel)
  failed with "Channel URLs must start with http(s)" from the next page
  load on: the stored address is hidden from the form, and the stand-in
  the form sends back was refused. It now saves, keeping the stored
  address. (#599)
- **The site default follows edits to its theme.** Changing a theme in the
  admin's gallery didn't change the site's default look when that theme was
  the default: the site kept the copy it took when the theme was chosen,
  until you chose it again. Edits now reach the site as they save. Anything
  set separately on Site look, such as a different light-mode look, is left
  as it is. (#587)
- **Card headings no longer skip a level** on the account page and the
  admin's pages, so a screen reader's heading list reads in order. (#582)
- **Admins can find their passkeys.** Passkeys and personal API tokens are
  on your account page, and nothing took an admin there. The corner menu
  now has **Your account** for admins as well as members, and Admin →
  Security and your own row in Admin → Accounts & groups link to it.
  (#572)
- **Passkeys say why they can't be added.** Browsers offer passkeys only
  over HTTPS at a domain name. Over plain http the account page blamed the
  browser; at an IP address adding one failed without a reason; and behind
  a reverse proxy that doesn't pass on `X-Forwarded-Proto` and
  `X-Forwarded-Host`, your device made a passkey that CtrlCenter then
  turned down. The account page now says which of these is in the way and
  what to change before you try, and signing in with a passkey says the
  same. A proxy that sends the default port (`:443`) no longer breaks
  passkeys, and a passkey you don't name is called after your browser and
  device instead of "Passkey". (#573)
- **"Sign out everywhere else" on your account page signs out only you.**
  For an admin, that card listed every account's sessions as its own, and
  the button signed out every member and every other admin. It now covers
  your own sessions; Admin → Security still covers everyone's. (#574)
- **A restart no longer announces an open warning again.** An app still
  warning, such as a certificate near expiry, was announced once more every
  time CtrlCenter restarted or was upgraded, and its daily reminder started
  over. Open warnings are now kept in `alert-state.json` beside the config.
  (#559)
- **The status page's uptime figures line up.** On a wide screen, a row
  whose average response time had three digits wrapped its figures onto
  three lines while its neighbours used two; every row now fits them the
  same way. (#604)
- **A TrueNAS that a proxy turns CtrlCenter away from no longer reports
  "Invalid API key".** When a reverse proxy in front of TrueNAS refuses
  CtrlCenter, with an access list or a sign-in page, CtrlCenter now says the
  request was refused there and that the proxy is the likely cause, rather
  than blaming the key. Remember that to the proxy CtrlCenter is one more
  client, often on a Docker network rather than your LAN, so its access list
  has to let CtrlCenter's address through. (#230)
- **The TrueNAS integration says where TrueNAS keeps API keys.** It
  pointed at Settings → API Keys; TrueNAS 25.04 and later keep them under
  your user menu (top right) → My API Keys. (#230)
- **A pasted API key works even with a space or line break at either end.**
  A key copied with one used to be sent as it was and refused as a wrong
  key, for every integration that signs in with a key. (#230)
- **Settings with a three-way choice read properly on a phone.** On Site
  look, "Visitors can change" was squeezed into a column a word wide
  beside its choices; the choices now go under their label when there
  isn't room for both.
- **The calendar page no longer sends visitors to the admin.** With no
  calendar on any board it said "Enable it in admin settings", to
  everyone. Visitors now read that there's no calendar yet, and an admin
  is pointed at Boards & widgets.
- **The back arrow at the top of a page is easier to tap on a phone.**
- **The example configuration and the setup wizard's starter apps show
  an icon for every app.** The dashboard-icons set no longer has Immich's or
  Tautulli's icon, so new installs showed letters in their place: the
  starter Photos app is now PhotoPrism, and Tautulli shows its letter until
  the set has an icon for it again. Installs that already saved those icons
  keep them. (#614)
- **Status checks behind split-horizon DNS are documented.** When your
  apps' names resolve to a local proxy at home but to a public one outside,
  CtrlCenter's container has to ask your local DNS server, or every check
  goes out through the internet and a WAN outage marks every app down. The
  README, the compose file and the Status checks help topic now say how to
  set that up and check it. (#568)

### Security

- **An account that must set up two-factor stays held to its account page.**
  Until it set up its second factor, such an account could still read the
  admin portal's page data by sending a request header of its own on a page
  address with a dot in it, and an admin held this way could list and end
  every account's sessions and change the idle timeout. It now gets
  nothing beyond its own page, where it acts on its own sessions only.
  Pages at such addresses also get the Content-Security-Policy every other
  page has. (#618, #619)
- **Sending an alert channel's stored token somewhere new asks for your
  password.** Changing a saved channel's type, or its address while it
  keeps a stored token, or the Telegram chat or Pushover user it sends to,
  used to save on the session alone, keeping the stored token: a stolen
  session could have pointed a Telegram channel at its own server and
  collected the bot token with a test. Those changes now ask you to confirm
  your password first, as changing an email channel's server already did.
  (#621)
- **A webhook's poster is taken only from TMDB and TheTVDB.** The poster a
  Sonarr, Radarr or Seerr event names was handed on to Apprise, ntfy,
  Gotify, Telegram and the email as it came, and each of those fetches it:
  someone holding a leaked webhook address could have had your Apprise
  server, or a phone at home, request any address, such as your router's.
  A poster from anywhere else is now left out, everywhere. (#623)
- **Alerts show a service's own words as written in Slack and Discord.** An
  integration's alert can carry text the service got from elsewhere, such
  as a torrent's name or a health message. Sent as one line (a channel
  with its full report off), that text went to Slack and Discord as it
  was, so a torrent named with `<!channel>` paged a whole Slack channel and
  a Markdown link could pass a bad address off as a good one. It's now
  escaped there as it already was in full reports, and so are the one-line
  Discord messages from inbound webhooks. (#622)
- **A passkey alone is no longer called two-factor.** Your account page and
  Help said a passkey counts as two-factor on its own, but your password
  still signs in by itself unless the authenticator app is on too. They now
  say a passkey signs you in by itself, and an account with a passkey and no
  authenticator app reads as two-factor off, on your account page and the
  admin's Security page, with a suggestion to add the app. Where an admin
  requires two-factor, a passkey still meets it. (#620)
- **A warning for TrueNAS on plain http.** TrueNAS 25.04 and later revoke an
  API key the first time it arrives over plain http, and it stays unusable
  until it's reset in TrueNAS. The TrueNAS card now warns when its address
  is `http://`, a refused key on such an address says it may be why, and
  the security checklist has a row for it. The address still works as
  before, so a TrueNAS older than 25.04 on http keeps working. (#560)

## [3.3.1] - 2026-11-16

### Security

- **Signing in through a provider reaches only the account connected to
  it.** In 3.3.0 a "Sign in with …" provider signed in to whichever account
  here shared the provider's username, admins included. With a provider
  that lets people choose their own username (self-registration, or
  changing it), someone could have taken a name like `admin` there and
  signed in to that account here. Accounts now connect to their provider
  account once, from the account page (**Connect …**, after confirming
  it's you), and the provider sign-in and "Confirm it's you" match only on
  the provider's own stable id for the person. **After upgrading, connect
  your account once** before using the provider's button: sign in with your
  password, then choose **Connect** on your account page. An account the
  provider made for a new name in 3.3.0 has no password: an admin resets
  one for it first. New accounts made by **Make an account for a new name**
  are connected as they're made, and a name that's already an account here
  is refused rather than taken. Settings → Users shows which accounts are
  connected, and an admin can disconnect one. (#555)

- **One passkey, one account.** A passkey's id can now belong to one
  account only. Before, a member who learned another account's passkey id
  could add it under their own key and stop that account's passkey sign-ins
  from working (never sign in to it). Signing in also tries every account
  that already holds an id, so a duplicate from 3.3.0 blocks no one. (#557)
- **A warning for a sign-in provider on plain http.** The Sign in with a
  provider card and the security checklist now say when the provider's
  address is `http://`: over plain http anyone on the network between
  CtrlCenter and the provider could answer for it. (#558)
- **Forward-auth: the proxy must own the headers.** The README, the help
  page and the card now say that the reverse proxy must set or remove
  `Remote-User` and `Remote-Groups` on every request, including paths it
  lets through without signing in, or anyone could send their own through
  it. (#556)

## [3.3.0] - 2026-11-15

### Added

- **Groups as a list.** Settings → Users has a new Groups section listing
  every group, who is in it and what is shared with it. Add a group before
  anyone is in it, rename one, or merge two by renaming one onto the other;
  each change reaches every account and everything shared with the group.
  Removing a group says first what it changes, and anything shared with
  that group alone becomes visible to admins only. An account's groups are
  now picked from the list instead of typed, so a typo can no longer start
  a new group. (#505)

- **Sign in through Nextcloud or another OpenID Connect provider.**
  Settings → Users → **Sign in with a provider** puts a "Sign in with …"
  button on the sign-in page, for Nextcloud's OIDC Identity Provider app,
  Authentik, Authelia, Pocket ID and the like. It signs people in to the
  accounts you've added, matched by sign-in name, and the provider's groups
  that are on your groups list count for that sign-in. Optionally it makes
  a member account for a new name, and signing out can sign out of the
  provider too. An account with its own two-factor still enters its code
  after the provider, unless the provider reports a second factor or you
  say it requires one. "Confirm it's you" can go through the provider in a
  popup. Passwords keep working, and the client secret is stored encrypted
  or comes from `CTRLCENTER_OIDC_CLIENT_SECRET`. The README walks through
  setting it up with Nextcloud. (#504)

- **Sign in through your reverse proxy (forward-auth).** For a proxy that
  signs people in itself (Authelia, Authentik, oauth2-proxy), Settings →
  Users → **Sign in through the reverse proxy** signs each page load in to
  the account its `Remote-User` header names, with the `Remote-Groups`
  names that are on your groups list. The headers are believed only on a
  connection from the proxy addresses you list (the card shows where the
  page came from), so nobody reaching CtrlCenter another way can send
  them; this needs the Docker image. Signing out can go to the proxy's
  sign-out page, and a checklist row says whether the headers can be
  believed. (#504)

- **Personal API tokens.** Every account can make tokens on its account
  page, for a script, Home Assistant or an assistant to read CtrlCenter as
  that account (`Authorization: Bearer cct_…`): the status APIs, the
  Monitor's data and the app and bookmark lists, seeing what the account
  sees. An admin's token can also take the dashboard actions. Tokens never
  reach settings, accounts or backups, are shown once, can expire, and are
  stored only as hashes; Settings → Users lists every account's for an
  admin to revoke, and a first use from a new address is announced. (#538)

- **Passkeys.** Add a passkey on your account page and sign in with your
  fingerprint, face or device PIN instead of a password and code; the
  sign-in form has a button for it, and supporting browsers offer your
  passkey right in the username field. A passkey counts as two-factor on its
  own, so it also meets an admin's "require two-factor". Each works at the
  address it was added at, adding or removing one asks for your password
  again and is announced, and your password stays as the way back in.
  Settings → Users shows how many passkeys each account has. (#537)

### Fixed

- **The Add an account form fits a phone again.** Its fields ran off the
  right edge of the card at phone width. (#553)

### Security

- **Stored credentials are encrypted in config.yaml.** Integration
  passwords and API keys, alert channel tokens and webhook addresses,
  inbound webhook tokens, API widget header values, and the SMTP and
  calendar passwords are now written encrypted, so a copy of the file on
  its own gives none of them away. The key is `CONFIG_KEY` when
  you set one, otherwise a random key kept in `config.key` beside the
  config; back the two up together. Credentials already in the file are
  encrypted at the next save, or at once with **Encrypt now** in
  Settings → Security, where **Replace key** also saves them again under a
  new key and a checklist row reports how many are encrypted. `${NAME}`
  references stay readable. **Before going back to an older version,
  export a backup with secrets:** older versions can't read the encrypted
  values. (#370)

## [3.2.1] - 2026-11-15

### Added

- **The poster in Nextcloud Talk, by way of a link preview.** Talk can't
  take an image from Apprise, but it previews the first plain link in a
  message. Turn on an Apprise channel's new **TMDB link for a poster
  preview** switch, and each relayed Sonarr, Radarr or Seerr event ends
  with the title's TMDB page; Talk shows it as a card with the poster. The
  card also shows TMDB's overview, so the link is left out while the Poster
  or Synopsis switch is off. It's off by default because the link reaches
  every service behind the Apprise URL, and Discord and Slack preview it
  too. (#536)

### Changed

- **Apprise gets the whole report, not a one-liner.** A Sonarr, Radarr or
  Seerr event relayed to an Apprise channel now carries what the email
  shows, as Markdown:
  - the subject line as its title, then the headline;
  - the facts, the synopsis and a link back into the app;
  - the poster, attached.

  Apprise renders it for each service behind it: bold text and links on
  Discord, Slack, Telegram and Nextcloud Talk, an HTML mail, Pushover with
  the poster. Nextcloud Talk can't take the poster from Apprise; the new
  TMDB link (under Added) shows it in a link preview instead. The
  event's level sets Apprise's type, so a service that colours by it shows
  a failure red and an import green. The Email report switches (now Email and Apprise report)
  and the subject prefix apply to it as well, and the preview shows the
  Markdown once you have an Apprise channel. Uptime alerts go as Markdown
  too, with the status in bold and a link to the app. If the Apprise
  server refuses the poster, because attachments are off or the image is
  out of reach, the event goes again without it. ntfy and Gotify render
  the Markdown once `?format=markdown` is on their Apprise URL. (#532)

### Security

- **A relayed mention no longer notifies anyone through Apprise.** A
  direct Discord webhook already sent mentions as text (#401), but the
  services behind Apprise read mentions in the text they're handed. A
  Seerr user who wrote "@all" in an issue comment could notify a whole
  Nextcloud Talk conversation, and "@everyone" a whole Discord channel. So
  could "@room" on Matrix, or a service named that way. Everything
  CtrlCenter sends to Apprise now breaks, with an invisible space:
  - every `@` that starts a word;
  - `@everyone` and `@here`, wherever they appear;
  - Discord's `<@…>`, `<#…>` and `<!…>` tags.

  An email address is left alone. (#533, #535)

## [3.2.0] - 2026-11-15

### Added

- **The Monitor charts the last hour and the last day.** CtrlCenter takes
  a reading from each connected service once a minute, whether or not the
  page is open, and keeps a day of them beside the config, so a restart
  doesn't lose it. qBittorrent's speeds, Tautulli's streams and bandwidth,
  UniFi's clients and internet, Portainer's containers, TrueNAS's fullest
  pool and apps, and Seerr's requests are charted on their pages; point at
  a chart, or focus it and use the arrow keys, to read any moment. (#530)

- **Monitor pages link into the service.** Every integration's page has an
  "Open Sonarr"-style button. On the Sonarr, Radarr and Seerr pages each
  row shows the poster and opens that series, movie or request in a new
  tab; on Tautulli's, each stream and watched title opens its page in
  Tautulli. (#522)

### Changed

- **The Monitor dashboard opens on a command deck.** A status ring draws
  one arc per service, green when it's fine and red when it needs a look,
  around the count that are answering. Beside it sit the verdict and the
  totals across your services: download and upload speed, streams, DNS
  queries, network clients, free storage, containers, requests and this
  week's imports, each with its last hour as a trend line and linking to
  its page. Whatever needs attention is listed under it, each problem
  linking to the page that shows it. The tiles fill the width in one flow,
  and the services you haven't set up share one quiet row at the end
  instead of a tile each. (#509, #520)

- **Every integration's page on the Monitor is redesigned.** Each opens
  with the service's logo, name and what it is beside its live status,
  then its headline numbers in a row of tiles, charts, and titled sections
  with the same rows, status chips and progress bars throughout; cards side
  by side end on the same line. A service that can't be reached fills the
  page with what's wrong and a link to its settings, and a refresh that
  fails keeps showing the last data, marked stale, instead of emptying the
  page. (#508, #521) Each page shows more of its service than before:
  - **Sonarr and Radarr:** what's next; this week's grabs and imports, day
    by day; health checks most severe first; what's downloading, with its
    progress and time left, and any import that's stuck; the next two
    weeks by date; recent activity; what's missing; the room on each disk;
    and a donut of the library: what's on disk, what's missing and the
    rest. (#510, #523)
  - **Seerr:** the requests waiting for approval in a section of their own,
    with Approve and Deny when actions are on, apart from the other recent
    requests. (#511)
  - **Tautulli:** each stream's progress, player, and whether it's playing
    direct, transcoding or remote; plays per day over two weeks by TV,
    movies and music; a donut of plays by platform; the top viewers with
    their hours; each library's size; and what was watched lately. (#512,
    #525)
  - **qBittorrent:** speeds and totals, donuts of the torrents by state and
    of the space each category holds, then every torrent with its state,
    progress, category, tracker, seeds and peers and, past 25, a Show all.
    (#513, #524)
  - **Portainer:** container counts and a donut of them by state, every
    stack with its environment and whether it's active, and each
    environment with its images, Docker version, CPUs and memory, opening
    to its containers when actions are on. (#514, #529)
  - **TrueNAS:** alerts first; uptime, version and load; a donut of the
    space each pool uses and what's free; each pool colored by how full it
    is, with its last scrub or resilver and the errors it found; every disk
    with its model, pool and temperature, hottest first; and apps opening
    to their containers. (#515, #528)
  - **AdGuard Home:** queries and blocked share, their trend over the stats
    window, a donut of what happened to them (allowed, blocked by filters,
    stopped by Safe Browsing or parental control) with the filter lists in
    use, and the most-blocked domains, most-queried domains and busiest
    clients. (#516, #526)
  - **UniFi:** the internet connection and how busy it is, donuts of
    clients by network and devices by kind, the busiest clients with their
    network, address, signal and data moved, and every device with its
    kind, clients and uptime, offline ones first. (#517, #527)

- **The Monitor updates live.** The dashboard and every integration's page
  refresh on their own, as often as each service's numbers move: every 3
  seconds for qBittorrent, 5 for Tautulli, up to 30 for Sonarr, Radarr and
  TrueNAS. Before, the dashboard could show numbers over a minute old until
  the page was reloaded. Bars, donuts and rings glide to their new values
  (not with reduced motion), and a pulsing dot says the page is live.
  (#531)

- **The Monitor reads better with a screen reader.** Action buttons name
  what they act on ("Pause Dune.Part.Two…", "Approve Silo"), a tile names
  its service before its numbers and says when its data is stale, the
  dashboard says how serious each problem is, the containers of a TrueNAS
  app show their state in words as well as by color, and every chart says
  what it shows. (#518)

- **The help page describes the new Monitor:** the dashboard, what each
  integration's page shows, the charts and the readings behind them, how
  often it updates, and that actions need two-factor sign-in. (#518)

- **Inbound webhook notifications tie up three loose ends.** A Radarr
  upgrade arrives as one notification, as a Sonarr one does, instead of an
  "Upgraded" beside a "Deleted" for the file it replaced. A daily show's
  notification is titled by air date ("The Daily Show 2026-10-01") rather
  than Sonarr's year-and-number code (S2026E271), as its episode list
  already was. An upgraded season pack says what it replaced, as a single
  episode does. (#452)

### Fixed

- **The AdGuard Home tile reads a million queries as 1.0M.** 3.1.2 fixed
  this on AdGuard's own page, but the Monitor tile still showed 999,950 and
  more as "1000.0k". (#490)

- **The Monitor's dialogs work from the keyboard and read in light mode.**
  qBittorrent's delete confirmation and Portainer's log viewer now take
  focus when they open (Cancel first, for the delete), close with Escape,
  and give focus back to the button that opened them. Both sat as a
  see-through card over the dark backdrop, which left the delete
  confirmation's text unreadable in light mode. (#518)

## [3.1.3] - 2026-11-14

### Added

- **Require two-factor authentication for an account.** In Settings →
  Users, an admin can now require two-factor authentication when adding or
  editing an account. Until the account has set it up, signing in takes it
  to its account page, and the rest of the site stays closed to it. Once
  it's on, the account can't turn it off itself; an admin still can, for a
  lost device, and the account sets it up again at its next sign-in. (#449)

### Fixed

- **A fixed-height app or bookmark grid keeps its fade right as it
  changes.** When the tiles in a grid set to a fixed height changed, for
  example when a search narrowed them, the fade at the bottom stayed on after
  every row fit, or stayed off once rows were cut off. On the frosted designs
  the stale fade also took the blur off the tiles. It now updates as the
  tiles change. (#493)

- **Safari keyboard users can scroll a fixed-height card whose content
  grows.** A card set to a fixed height with nothing to click inside, such as
  Notes, System stats or Countdown, only became reachable with Tab if its
  content was already cut off when the page loaded. If it grew later, Safari
  keyboard users couldn't reach it to scroll it, and a card that stopped
  overflowing or gained a link kept an extra Tab stop. It now follows its
  content. (#494)

- **Two alert channels of the same kind are told apart everywhere.** With
  two unnamed webhooks, only the screen-reader names said "Webhook 2"; the
  channel's heading, its row in the webhook preview, the remove confirmation
  and the test results all said "Webhook" for both, as did the server log.
  They now all say "Webhook" and "Webhook 2". (#442)

- **Renaming a saved theme keeps it selected as the site's default.** The
  Default theme and Light mode look pickers in Settings → General matched
  saved themes by name, so renaming the theme in use left them blank (the
  site's look itself didn't change). They now keep track of the theme
  through a rename, as board themes and the day and night schedule already
  did. (#446)

- **Screen readers name the theme builder's color sets.** The Surface and
  Status colors wells on the Colors tab now announce the set they belong
  to, as the palettes already did. When visitors may only pick from the
  site's themes, the theme panel no longer points at a tab that isn't
  shown. (#435)

- **The "choose your own password" notice on the account page stands
  out.** It was meant to show in the warning color, but showed as a plain
  outlined box.

### Security

- **The file that holds pending webhook digests has a size limit.**
  `webhook-digest.json`, where grouped Sonarr, Radarr and Seerr
  notifications wait out their window, could grow to tens of MB if
  something with a valid webhook token flooded it. It now stays under
  1 MB: past that, the groups due soonest are saved and the rest are kept in
  memory, still sent on time but not across a restart, and the log says
  so. (#506)

## [3.1.2] - 2026-11-14

### Fixed

- **Alert email subjects show an app's name as written.** An app named with
  `$&` in it, such as "Price $& co", got "{service}" in its place in the
  subject, and a name containing "{status}" had that replaced with "down" or
  "up". The name now goes into the subject exactly as typed. (#480)

- **Calendar events show backslashes before an "n" correctly.** An event
  title or location with a backslash followed by "n", such as `C:\new`, showed
  as `C:\ ew`. It now shows as written. (#478)

- **Rain showers get the rain backdrop on the weather page.** During rain
  showers, the current-conditions card on /weather used the brighter snow
  wash behind it. It now uses the rain one, as its rain effect already did.
  (#485)

- **The weather page's sun arc uses the location's time.** The sun was
  placed on the sunrise-to-sunset arc by your device's clock, so when your
  time zone differed from the weather location's it sat in the wrong spot or
  at one end. It now follows the time at the location. (#486)

- **Status badges show the right uptime.** Some uptime figures on an app's
  status badge came out a hundredth of a percent low, so 0.29% showed as
  0.28% and 0.9% as 0.89%. They now show as they are, and an uptime short of
  perfect still never rounds up to 100%. (#481)

- **The AdGuard card shows a count just under a million as "1.0M".** Query
  and blocked counts from 999,950 to 999,999 showed as "1000.0k". They now
  show as "1.0M". (#490)

- **Sonarr and Radarr tiles count health problems as what they are.** With
  nothing landed recently, a tile counted every health entry as a warning,
  so a single error showed as "1 warning". Errors now show as errors and
  warnings as warnings. Sonarr's and Radarr's notices are no longer counted
  as either, and the card lists them in a muted color instead of the warning
  one. (#491)

- **Widgets with similar titles get different names in the pickers.** Three
  widgets titled "Notes", "Notes" and "Notes 2" were listed as "Notes",
  "Notes 2" and "Notes 2" in Settings and the layout editor, so two of them
  couldn't be told apart. The repeated one is now numbered past any name
  already in use: "Notes", "Notes 3", "Notes 2". (#484)

- **Board and group ids never end in a dash.** A long board or group name
  could get an id, the part of a board's address after `/b/`, that ended in
  a dash where the name was cut short. The dash is now dropped. (#483)

- **A damaged session file is cleaned up when it's read.** If a session in
  `sessions.json` had a malformed list of the addresses it was used from,
  for example after a hand edit, the bad value was kept and could trip the
  check that notices a session used from a new address. It's now dropped
  when the file is read. (#482)

- **Revealing a webhook token says why it failed.** When revealing a
  Sonarr, Radarr or Seerr webhook token failed, for example after too many
  wrong passwords, the message always said "Couldn't reveal the token". It
  now gives the reason. (#487)

- **Dragging a widget back where it was keeps Redo.** In the layout editor,
  after an Undo, dragging a widget out and back to where it started and
  letting go made Redo unavailable, though nothing had changed. Redo now
  stays as it was. (#488)

- **Advanced check settings stay open while you edit them.** Editing an app
  with a custom check interval, timeout or retry count and clearing that
  field to type a new one closed the Advanced check settings panel under the
  cursor. The panel now opens when the form does if the app has a custom
  setting, and then stays open or closed as you leave it. (#495)

- **The Traces backdrop is fully still with motion off.** With motion
  turned off, or reduced motion set on your device, the Traces scene's still
  frame still showed its glowing signal dots. It now shows only the traces
  and their pads. (#492)

- **An oversized icon download is cut off at the size limit.** When the icon
  CDN sent back something far bigger than an icon, such as a large error
  page, the server read all of it into memory before turning it down. It now
  stops reading as soon as the response passes the 512 KiB limit. (#479)

- **An outage open across a restart is kept when the history file opens
  late.** If the status history couldn't be opened at startup and an app
  that had been down went up and then down again before it could, the
  outage from before the restart was lost when the history was read in. It
  is now recorded, ending when the app was first seen up. (#474)

- **Daily status bars line up on the day clocks skip midnight.** In time
  zones where daylight saving time starts at midnight, such as Chile's, the
  status page's day bars started that day an hour early, so the day before
  showed twice in the labels and its last hour was counted in the next
  day's bar. That day now starts when the clocks do. (#475)

- **Theme schedules switch at the right moment around daylight saving
  changes, in every time zone.** A switch time inside the hour skipped when
  the clocks go forward fired an hour before the skip in some zones, such as
  New York, and just after it in others. It now always fires just after.
  Likewise, a switch time inside the hour repeated when the clocks go back
  now always fires the first time round; in some zones, such as Berlin, it
  fired the second time. (#476)

- **Status history starts saving again once its file is writable.** If
  `status-history.db` itself was read-only (for example mode 0444) in a
  folder the app could write to, new results weren't saved, and the "status
  history write failed" warning kept coming back every hour, even after the
  file was made writable. Saving now resumes at the next check after the
  file becomes writable, including where an earlier version already ran
  into this. (#439)

- **The UniFi card counts devices, not their roles.** The "devices online"
  count added up UniFi's per-role tallies, so a Dream Machine, which acts as
  a gateway and also as a switch or access point, counted twice. The card
  and its tile now count each device once, along with the devices that are
  offline or waiting to be adopted. Like UniFi Network's own count, they
  include other UniFi apps' devices, such as Protect cameras, and the UniFi
  page lists those devices too. (#467)

- **The UniFi card's WiFi client count matches UniFi Network.** The card
  took its client counts from UniFi's health summary, whose WiFi count can
  run a couple above the client list UniFi Network shows. It now counts
  clients from that list on controllers that provide it. (#502)

- **Calendar events on a daylight saving change land at the right time.**
  An event at a time the clocks skip, such as 2:30 AM on a spring-forward
  night, could show an hour early in some time zones, and one at a time
  that happens twice in autumn could show at the second one. Both now
  follow the calendar standard everywhere: a skipped time moves an hour
  later, to 3:30 AM, and a repeated time is the first one. (#503)

## [3.1.1] - 2026-11-14

### Fixed

- **Escape clears the Change password form.** Pressing Escape closed the
  Change password popover but left the current and new passwords typed in
  it, for the next person to open it to find; Cancel and a click outside
  already cleared them, and now Escape does too. (#489)

- **The UniFi page lists offline devices on a big network.** The device
  list, which puts offline gear first, only looked at the first 40 devices
  the controller listed, so on a bigger network an offline device further
  down never showed. Offline devices now come first from the whole list.
  (#468)

- **The Portainer card counts the containers in every environment.** With
  more than eight environments, the running, stopped, unhealthy and total
  counts covered only the eight the card lists. They now add up every
  environment, and the card still lists the first eight. (#469)

- **The weather page's hourly strip starts at the current hour all hour.**
  From a quarter past each hour, the 24-hour strip started at the next hour,
  and the current UV index and chance of rain were the next hour's. They now
  stay on the current hour until it ends. (#466)

- **A connection test always says how it went.** When a Test or Send test
  button got a reply that wasn't a result, such as a sign-in page from a
  proxy in front of CtrlCenter, the button went back to its label and showed
  nothing. It now shows "✗ Unexpected response". (#470)

- **A new push-check app keeps the group name you typed.** After adding an
  app with the push check under a new group, the form stays open to show
  the push URL, but its Group field showed a code like `g_abc123` instead of
  the name, and saving it again created a group with that code for a name.
  The field now keeps the name. (#473)

- **Applying colours to one mode keeps the other mode's accent.** In the
  theme builder, a pack or a colour set applied to dark mode alone also
  dropped the accent you'd picked for light mode, and the other way round.
  Each mode's accent is its own: applying colours to one mode now replaces
  only that mode's accent. (#477)

- **Retrying the setup's Apps step doesn't add apps twice.** When one of
  the addresses pasted into the first-run setup couldn't be added, pressing
  Save again added the ones before it a second time, so the dashboard showed
  them twice. A retry now adds only what's still missing. (#464)

- **The Portainer card no longer mixes up environments or logs.** Opening a
  slow environment and then another straight away could fill the second one
  with the first one's containers, and Start, Stop and Restart on those rows
  then went to the wrong environment. In the same way, a slow log could show
  up in the window opened for another container. A list or a log now only
  shows if it's for what's open at the time it arrives. (#463)

- **Adding several rows quickly keeps them all.** Pressing "+ Add" a few
  times in a row in a widget's list (world clocks, countdown dates, system
  stats disks, feed addresses, and an API widget's headers and rows) could
  keep only one new row, so a World clocks card seemed unable to show more
  than one clock. Every click now adds its row, in Settings → Widgets and
  in a widget's own settings panel alike. (#163)

- **The site default theme's fonts behave as expected.** In Settings →
  Theme, setting the light-mode default back to "same as dark" left light
  mode on the font of the light pack chosen before, instead of following the
  dark font, and so did applying a new default theme. Applying a default
  theme without fonts of its own also cleared your heading font while
  keeping your body font; now both stay. (#471)

### Security

- **A custom search bang can only lead to a web address.** A bang whose URL
  was a `javascript:` or `data:` address ran in the tab of whoever used it
  in the search bar. Only an admin can set bangs, but one that doesn't start
  with `http://` or `https://` is now ignored, and a built-in bang of the
  same name works in its place. (#465)

## [3.1.0] - 2026-11-14

### Added

- **Accounts: more than one person can sign in.** Settings → Users adds
  accounts, each with its own password, role and groups: an *admin* runs
  the portal as before, a *member* signs in to see the boards, apps and
  bookmarks shared with them. An admin hands over a first password, which
  the account replaces at its first sign-in, and can rename, regroup,
  disable, remove or sign out an account, reset its password or turn a lost
  second factor off; the steps that open a way in ask for the admin's
  password first. Every account has a page of its own at `/account` (a
  member finds it in the corner menu) for its password, second factor and
  sessions. (#423)

- **Sign in with a username.** The login form asks for a username as well
  as the password; yours is `admin`, with the password you already use, and
  the browser remembers the name. The activity log in Settings → Security
  and the Security alerts now say which account signed in, changed its
  password or its second factor, or had its sign-ins refused, and which
  admin took an action such as restarting a container, changing an
  integration or exporting the secrets. Wrong passwords are also counted per
  account, so a guessing run spread over many addresses is bounded for each
  one. For a single admin, nothing else changes. (#423)

- **A private board, app or bookmark can be shared with named accounts and
  groups.** Each gets an *audience*: the accounts and the groups that may
  see it besides the admins; one you haven't shared stays admin-only, as it
  was. A member who signs in sees the public boards and items plus the
  private ones shared with them, and nothing else; one with nothing shared
  yet is told so. The admin portal and its settings stay admin-only, and a
  member signs out from the corner menu. Tick who may see a private board
  under it in Settings → Home layout, and who may see a private app or
  bookmark in its form; or set
  `audience: { users: [sam], groups: [family] }` in `config.yaml`. (#423)

- **Sign in from the corner menu.** Anyone not signed in finds *Sign in*
  there, which opens the form at `/login` and brings them back to the board
  they were on; `/admin/login` still works and still leads to the portal.
  The username is prefilled with `admin` only while that is the one account;
  with more, the field starts empty (the browser remembers the last name
  used here) and says which account is the founding one. (#450)

- **Backups carry the accounts.** An export with secrets holds every
  account as it is, password and second factor included; one without holds
  the roster alone (name, role, groups), each account to be given a password
  by an admin after a restore. A restore adds the accounts the instance
  lacks and never changes or removes one it already has, the admin's
  credential included. (#423)

- **Webhook emails can link back into Seerr.** Each service under
  Settings → Monitoring → Inbound webhooks now has an **Application URL**
  beside its webhook URL. A Seerr event's email gets an *Open in Seerr*
  button leading there (Seerr sends no address with its events, so those
  emails had only the TMDB link), and a Sonarr or Radarr event falls back
  to it when the event carries no address, as it doesn't until the app's
  own Application URL is set. The push and chat channels get the same
  link, and the preview beside the setting shows it as you type. Empty by
  default, so existing configs and backups are unaffected. (#352)

- **Webhook bursts still waiting when CtrlCenter restarts are sent once it
  is back.** A burst held for its window — a season import, a run of
  requests — was dropped with the process; a restart or an update in the
  middle of one lost the notification. What is waiting is now kept in
  `webhook-digest.json` beside the config, read back when the server
  starts, and sent when it was due, and events arriving after the restart
  join it as before. (#351)

### Changed

- **The corner menu offers the Admin portal and the Monitor to admins
  only.** A visitor or a member no longer sees two entries that would only
  send them to the sign-in form or straight back; a visitor has *Sign in*
  there instead.

- **Two Seerr instances on one relay URL keep their bursts apart.** A Seerr
  event names no instance, so two Seerr servers posting to the same webhook
  URL were merged into one digest. Each one's Application URL under
  Settings → Monitoring → Inbound webhooks now tells them apart; with none
  saved, nothing changes. (#351)

### Fixed

- **The plain design is always one click away in the theme builder.** On a
  site whose default theme carries a tune, calmer or dimmer scene effects or
  its own status colors, "Reset to the design", the sliders back at 100%,
  "Reset to the scene", "Full" motion and "Reset to standard" all snapped
  back to the site's values, a just-applied theme showed "· modified" at once
  and Revert did nothing. Each of those now clears the part outright, a
  site theme or saved theme lands exactly as designed (what it doesn't carry
  is cleared, not left to the site's), and the page loads the same way it
  was left, with no flash under "themes only". That includes a theme's
  scene: one a visitor picks runs its scene as designed rather than under
  the site's calmer or dimmer setting. Reset theme still returns to the
  site's. (#395)

- **Renaming a site theme no longer unpins it.** Boards, the day & night
  schedule and visitors' "themes only" choices used to name the theme, so a
  rename in Settings → Themes quietly unpinned the boards, turned the
  schedule phase off and dropped visitors' picks. They now refer to the
  theme itself, so it can be renamed freely; pins, schedules and choices
  saved before this keep working as they are. (#395)

- **Turning the day & night schedule off no longer flashes the phase's
  theme on every load.** The switch is read with the first paint, so the
  site's usual theme shows from the start; the site's "Nothing" theming
  policy applies to it too, and Reset all settings clears it. A pinned or
  scheduled theme without fonts of its own now keeps the site's light-mode
  and heading fonts, as applying it yourself does. (#395)

- **Changing the accent recolours the animated scenes at once.** Starfield,
  Rain and the other particle scenes kept the old accent until the window
  was resized. Reduce motion also reaches further: the storm lightning on
  the weather page and the pulsing status dots go still under it and under a
  theme's Still level, and every scene reacts when the system's reduced
  motion setting changes while the page is open. (#395)

- **The theme builder's "Card opacity" runs from clear glass to a solid
  card.** The slider used to scale how much of the text color is mixed into
  a card's fill, so it brightened a card on a dark theme and greyed it on a
  light one, while the scene behind showed through exactly as before, and on
  the opaque designs it changed nothing you could call opacity. Now at 0% a
  card is clear: no tint, no texture and no frost, so the scene or wallpaper
  behind it shows through as it is. At 100% every design looks as it did,
  with "Blur" still setting the frost on its own, and by 300% the card is
  solid, in a card colour a shade apart from the page. (#444)

- **"Scene glow" has a visible effect on every design and scene.** The
  slider could only dim the backdrop, and on the default Glass design it
  already sat at the maximum, so raising it did nothing; on Flat, Minimal,
  Bold, Paper and Stripe it did nothing at all, and the canvas scenes
  (Starfield, Rain, …) never read it. It now dims the scene below 100% and
  leaves the design untouched at 100%. Above it the scene comes to full
  strength, brightening and saturating, every glow scene scales its own
  light with the knob, and the knob goes to 300%. (#445)

- **Duplicating a theme with a long name no longer freezes the page.** In
  Settings → Themes, duplicating a theme with a name of 40 characters, or a
  name of 36 or more twice, hung the browser tab. The copy's name now makes
  room for its number within the 40-character limit, so "Copy 2" and "Copy 3"
  work at any length. A name one character short of the limit also no longer
  gets a copy that looks just like it. (#458)

- **The header card keeps the clock beside the weather on a 13-inch
  laptop.** On a 1280-pixel-wide window, a screen at 250% scaling, the
  stock card is a few pixels under the width at which the two sat side by
  side, so the clock dropped under the weather. The card now pairs them
  from a narrower width, with slightly tighter spacing there, and never
  clips either. (#453)

- **Undo during a drag no longer splits the drag in two.** Pressing Ctrl+Z
  in the layout editor while an edge resize was in progress took back the
  part already dragged, and the rest of the resize then counted as a
  separate change, so one resize took two presses to undo and the first of
  them also reverted something older. On a touch screen, a second finger
  tapping the Undo or Redo button did the same. Undo and Redo, the hotkeys
  and the buttons alike, now wait until the drag, the held stepper or the
  card move is over. (#424, #432)

- **The sign-in form no longer hangs when CtrlCenter can't be reached.**
  If the server was restarting or the connection dropped when you pressed
  *Sign in*, the button stayed on "Signing in…" until the page was reloaded.
  The form now says it couldn't reach CtrlCenter and can be sent again. (#462)

- **One bad search bang in a hand-edited config no longer takes every page
  down.** A `bangs` entry that wasn't a key and a URL, or a `bangs` value that
  wasn't a list at all, made every page fail to load, the sign-in page
  included. The bad entry is now skipped. In the same way, a countdown, world
  clocks or system stats widget with one malformed row keeps its title and its
  other rows instead of disappearing. (#459)

- **A 2.x config with more feed cards than fit no longer locks every widget
  save.** CtrlCenter holds at most 8 RSS feed cards (and 20 API widgets), but
  a hand-edited 2.x file with more was upgraded as it was, after which every
  widget save — an edit in the layout editor or in Settings → Widgets —
  failed until enough were deleted, with nothing saying why. The upgrade
  banner and the log now name the widgets past the limit, and such a list
  saves as long as the save doesn't add another of that kind, so you can
  edit it and trim it down; adding one more is still refused with a message
  naming the limit. (#426)

- **A 2.x config with more than 64 widgets in all no longer locks every
  widget save either.** CtrlCenter holds at most 64 widgets, but a
  hand-edited 2.x file with more — fifty-odd feed cards, say — was upgraded
  as it was, after which every widget save failed with a bare "too big" and
  nothing named the limit. As with a list past the feed-card limit, the
  upgrade banner and the log now name the widgets past it, and the list
  saves as long as the save doesn't add a widget, so you can edit it and
  trim it down; adding one is refused with a message naming the limit.
  (#438)

- **One malformed character code no longer breaks a whole RSS feed.** A
  feed with a numeric character reference that names no character, such as
  `&#x110000;`, showed as "Couldn't connect" and none of its items appeared.
  That one character now shows as a replacement mark, and the rest of the feed
  reads as normal. (#460)

- **A huge Portainer log tail shows its end instead of "Response too large".**
  A container whose last 200 log lines ran past 4 MB — one writing enormous
  lines — was refused outright since 3.0.1, where it used to show the last
  256 KB. The tail is now read as it streams and only its last 256 KB are
  kept, so the end of any tail shows, however much the container writes, and
  the app never holds more than that in memory. A tail still running past
  32 MB is refused as before, so a stream that never ends can't hold the
  request. (#427)

- **The uptime history still shows from a read-only volume.** With the
  history database on a volume the app can't write to, the status pages
  started out empty after every restart: the file held the history, but the
  app only ever opened it for writing, and when that failed it ran on from
  memory. It now reads the saved history from the file anyway, keeps new
  readings in memory and keeps trying to write them, so the pages show the
  saved history along with what has been checked since, and the log says the
  history is read-only rather than unavailable. (#428)

- **A season upgrade is one notification, not two.** Sonarr posts a delete
  for the file each upgrade replaces beside the import, so an upgraded
  season arrived as "Sonarr deleted 8 episodes of The Bear" next to "Sonarr
  upgraded 8 episodes of The Bear". The delete now goes with the import,
  which already says what it replaced; a delete whose import never arrives
  still goes out on its own, and a manual delete is still its own news.
  (#351)

- **A daily series is named by its air dates, not episode codes.** Sonarr
  numbers a daily series' episodes by year and order (S2026E274), so a
  burst of them was summed up with a code range that means nothing to a
  reader, and each episode was listed by that code — `S2026E271 "Day 1"`.
  The notification and the email now range over the air dates instead —
  "Sonarr imported 7 episodes of The Daily Show (2026-10-01 - 2026-10-07)",
  or the one date when they all aired the same day — and each episode reads
  `2026-10-01 "Day 1"`, the way Sonarr names the file, in a single event's
  report and in a digest alike. An episode with no air date yet keeps its
  code and leaves the range out rather than wrong. (#351)

- **Upgrades say Upgraded.** A run of imports that each replaced an
  existing file was labelled Imported, as a burst mixing new files and
  upgrades still is; one made of nothing but upgrades now reads "Sonarr
  upgraded 6 episodes of The Bear", in the email's subject and label too. A
  single season pack that replaced its files says Upgraded as well, as a
  single upgraded episode always did. (#351)

- **Long relayed notifications reach Discord.** Discord takes at most 2,000
  characters in a message and refuses a longer one, so a relayed notification
  whose text ran past that — a digest of many titles behind a long link, say
  — never arrived at all. The text is now cut to fit, ending in an ellipsis,
  and the link stays whole. (#425)

- **A long Telegram message with a long link arrives instead of being
  refused.** The text of a relayed notification was cut to leave room for
  its link, but a link near the 2,048-character bound could still carry the
  whole message past Telegram's 4,096-character cap, and Telegram then
  dropped it whole. The text now makes room for the whole link, as it does
  on Discord, and only a link too long to leave any room is cut with it.
  The cuts made as an event is read — a name, a title, an overview — could
  also end in the middle of an emoji; they now land between characters.
  (#441)

- **A service named with an "@everyone" can't page a Discord channel from an
  uptime alert.** Down and recovery alerts to a Discord webhook now carry the
  same no-mentions setting and 2,000-character cut as relayed notifications,
  so a mention in a service's name shows as plain text and an alert too long
  for Discord is cut to fit instead of refused. The text cuts for Telegram,
  Gotify, Pushover and Apprise also land between characters now, so a long
  message never ends in half an emoji. (#433)

- **A backup exported without secrets keeps the inbound webhooks'
  Application URLs and subject prefix.** The whole inbound-webhook section
  counted as secret, so an export without secrets blanked each service's
  Application URL and the email subject prefix along with its token, and a
  backup restored on another instance lost them for nothing. Only the tokens
  are secret: a file without secrets still leaves them out (and a restore
  onto this instance still fills them back in), while the rest of the
  section now goes in as written. (#437)

- **A screen reader hears which set a theme-builder tile belongs to, and
  which channel a Send test is for.** The design, font, heading-font, palette
  and theme tiles in the theme builder are now named groups, announced with
  the heading over them ("Palettes", "Your themes"), as the scene rows and
  wallpaper patterns already were. In Settings → Monitoring → Alerts, each
  channel's Send test button is named for its channel ("Send test from
  Chat"). Two channels with no name and the same service, two webhooks say,
  are numbered by their place in the list ("Send test from Webhook 2",
  "Remove Webhook 2"), as are their Send sample buttons under Inbound
  webhooks, so no two controls sound alike. Nothing visible changes. (#350,
  #434)

### Security

- **A calendar widget without a password no longer shows another widget's
  private events.** When two calendar widgets used the same address, one with
  a username and password and one without, the one without could show the
  private calendar's events for several minutes after the other had loaded
  them. Each set of credentials now has its own copy, and a widget without
  any gets only what the calendar shows without signing in. (#461)

- **Next.js and nodemailer updated past their latest advisories.** 3.0.1
  shipped Next.js 16.4.3, and seven advisories against it were fixed in
  16.4.5. None of them reaches
  CtrlCenter: the image optimizer is switched off, and the app has no Edge
  routes, no `use cache` functions and no route that passes a fetched
  response through unchanged. The image now carries Next.js 16.4.6 all the
  same, so a dependency audit of it comes back clean. nodemailer's fix for
  alert email addresses that could be delivered to a different domain than
  the one they name comes along, with the routine minor updates. (#499)

## [3.0.1] - 2026-11-01

### Changed

- **Clearer words on what a backup holds.** The export dialog, the API widget
  editor and the Help page now say that an API widget's address and request
  body go into a backup as written, so a token belongs in a header or a
  `${NAME}` reference. The Help page's Backup card also matches the export
  dialog again: a default export leaves credentials out. (#408)
- **The first-visit location lookup is documented and can be turned off.**
  With the weather widget on, a visitor's browser asks ipwho.is for a rough
  location from their IP address the first time they open the dashboard, so
  the weather starts out local. The README, the Help page and SECURITY.md now
  say so, and Settings → Widgets → Weather has a switch to turn it off, in
  which case everyone starts at the site's default location. (#404)

### Fixed

- **The uptime history no longer piles up in memory while its database is
  unavailable.** On a read-only volume, a full disk or a file locked at
  start-up, the poller kept every unsaved reading forever and logged a warning
  every minute (43,000 readings and 1,440 lines after a day with 30 services).
  It now keeps only the 90 minutes the database would hold anyway, warns once
  an hour, and once the database can be opened it loads the saved history
  first and then writes, so a restart that found the file briefly locked no
  longer loses the history for the rest of the run or overwrites the current
  hour's counts with the few checks since boot. (#401)
- **Checks run on time.** A check could land a few milliseconds short of its
  interval and then wait a whole extra minute, so a 1-minute check sometimes
  ran every 2 minutes, and every 1-minute check skipped the first regular
  tick after start-up. (#401)
- **The 30d and 90d timelines show real calendar days.** Their bars were
  rolling 24- and 72-hour spans labelled with the date they started on, so an
  outage at 8 in the morning of the 12th showed under the 11th, and the
  screen-reader summary repeated it. The bars are now your calendar days, in
  your time zone, with today as the last bar; a bar covering several days
  (the 90d strip's) says so, as "Oct 10 – 12". (#401)
- **Relayed notifications can't page your whole chat.** Text relayed from an
  inbound webhook — including a Seerr user's issue report or comment — was
  posted to Discord and Slack as written, so an "@everyone" or "<!channel>"
  in it rang the whole channel and a masked link rendered. Discord now gets
  the text with mentions switched off, and Slack gets it escaped so it shows
  as written. (#401)
- **Long bookmark categories survive the upgrade from 2.x.** A bookmark
  category longer than 60 characters became a group the dashboard then
  dropped, so its bookmarks appeared under a bare id and the first save of
  the groups list lost the name for good. The upgrade now shortens such a
  name to fit, keeping two that then read the same apart. It also makes
  groups of at most 100 categories: any past that are named in the upgrade
  banner and the log, and their bookmarks stay listed under the category's
  id until you move them into a group. (#403)
- **Import says what it can't keep.** Restoring a backup quietly dropped a
  board, widget, group or integration whose entry it couldn't read (an
  integration id with a space in it, say), and accepted more feed cards or
  API widgets than any save allows, after which every widget save failed
  until some were deleted. Import now refuses such a file with a message
  naming the entry or the limit, and changes nothing. (#403)
- **Number fields keep what you type.** The API widget's thresholds, gauge
  size and refresh interval, the weather coordinates and the other number
  fields in Settings re-read the value on every keystroke, so `0.8` turned
  into 8, `-5` into 5, `30` into 150 in a field whose minimum is 15, and a
  longitude typed over the old one came out as a number the save then
  rejected. The fields now leave the text alone while you type, say which
  range they take when a value falls outside it, and move an out-of-range
  value to the nearest limit only once you leave the field. (#397)
- **Escape during a drag no longer closes the layout editor.** Pressing
  Escape while moving a card cancelled the move but also left edit mode and
  threw away the undo history, and during an edge resize it could leave the
  editor silently unable to save anything else until the page was reloaded.
  Escape now only cancels the drag. Undo also skips a step that changed
  nothing (End on a card already at full width, say) instead of discarding
  what Redo could restore, and undoing a widget you have just added from the
  palette puts it in the tray rather than making it vanish until a reload.
  (#400)
- **The page keeps up with the theme builder and with an OS light/dark
  switch.** "Build a palette from this accent" used to leave the page on the
  old colors under the new status colors, while the pickers showed the new
  palette, until the next change or a reload. And in the default "system"
  appearance mode, an OS switch between light and dark painted the theme the
  page had loaded with: a design changed in the builder since then, a pinned
  board's theme or the day/night phase was painted over, with the scene
  staying on the current one. Both now paint the look that's current. (#394)
- **Builds no longer depend on Google Fonts.** The twelve selectable fonts
  were downloaded from Google every time the app was built, and an odd
  response from Google could fail a build outright, the release build
  included. The faces now come bundled with the source instead, so a build
  needs no network for them. Nothing changes for visitors: their browsers
  were already served the fonts from this site. (#412)
- **Two admin tabs no longer overwrite each other's widgets, integrations and
  boards.** Settings → Widgets, Settings → Integrations, Settings → Layout
  and the layout editor's board menu saved their whole lists from the copy
  loaded with the page, so a widget added in the layout editor was deleted
  by the next unrelated edit in Settings, an in-place edit was reverted, and
  a board renamed in one tab could delete a board another tab had just
  created or set it back to public. Each form now saves only what it
  changed. (#396)
- **Merging or deleting a group no longer leaves widgets pointing at it.**
  After merging two groups, an Applications or Bookmarks widget filtered to
  the merged-away group kept the old filter in the open Settings tab, so a
  later edit emptied the card, and a merge made from the Bookmarks tab could
  recreate the old group as a ghost on the next app save. The merge now moves
  the widget filters everywhere at once, and a group that a widget is
  filtered to counts as in use, so it can't be deleted out from under the
  widget. (#398)
- **A UniFi controller on a self-signed certificate can no longer freeze its
  tile.** With *Allow self-signed certificate* on, a controller that kept
  sending its reply a few bytes at a time, or dropped the connection partway
  through, was never given up on: the tile then showed stale data for good,
  and until a first reply came in, the Monitor page and any board with that
  tile waited with it. The request now has the same six-second limit as every
  other integration, reply included, and a connection that drops mid-reply
  counts as a failed check. (#402)
- **Portainer's log tail is bounded before it is read.** A container's last
  200 log lines were read into memory in full before the size limit applied,
  so a container writing enormous lines could have the app buffer all of it.
  The tail is now read under the same 4 MB limit as every other integration
  reply, and one over it reports "Response too large". (#402)
- **A mistyped integration address no longer puts its key in the server
  log.** An address that looks right but isn't one, such as
  `http://192.168.1.300:8181`, used to fail only inside the request, whose
  error message quoted the whole address, an `apikey=` in it included. Such an
  address is now refused with "Set a valid http(s) URL" before any request is
  made, and the error for any other address that won't parse no longer repeats
  it. (#402)
- **Admin paper cuts.** When your admin session ends or idles out while
  you're editing, the next save now asks you to sign in again right there
  and then saves, instead of showing "Unauthorized" in a corner and losing
  the edits on reload. Deleting an uploaded icon asks first (and its ✕ is
  reachable by keyboard and on touch screens), regenerating an inbound
  webhook token asks first, a failed reorder of apps or bookmarks says so
  and puts the order back, an edit still pending when you leave the admin is
  no longer dropped when it is large, and the first-run setup now shows its
  messages. (#399)

### Security

- **Next.js, nodemailer and zod updated past their published advisories.**
  3.0.0 shipped Next.js 16.4.0, and three advisories against it, two rated
  critical, were published on 2026-10-22. None of them reaches CtrlCenter: the
  image optimizer is switched off, and the app has no Server Actions and no
  `use cache` functions. The image now carries Next.js 16.4.3 all the same,
  so a dependency audit of it comes back clean. nodemailer's address-parser
  fixes and zod's memory-use fix come along, with the routine minor updates.
  (#422)
- **A hostile or broken RSS feed can no longer stall the server.** The feed
  reader's tag matching backtracked badly on crafted input: a feed of eighty
  thousand unclosed `<item>` tags took seconds to give up on, and one at the
  3 MB size cap would have frozen every page, status check and alert for
  minutes. Feeds, and the web pages checked for feed links, are now scanned
  in a single pass, a parse stops after 200 entries, and a feed that fails to
  load isn't fetched again for a minute. (#393)
- **Sign-in throttling closes the gaps a patient attacker could use.** An
  IPv6 client is now counted by its /64 block, so rotating through the
  addresses of one allotment no longer earns a fresh budget each time. Wrong
  authentication codes are counted across every address, and after twenty in
  five minutes code checks pause for a while and your Security channels hear
  about it, since only someone who already has the password can get that
  far. The current-password check when changing the password is throttled and
  logged like a confirmation. Repeated notices of one kind go out at most
  every ten minutes, and a flood of failures from many addresses folds into
  one audit-log line instead of pushing older entries out. (#392)
- **Two-factor admins are no longer locked out by their own sign-ins.** A
  sign-in or confirmation with a code was charged twice against the throttle
  and refunded once, so four quick sign-ins locked the account for five
  minutes and raised a false lockout alert. Signing out over HTTPS now also
  clears the cookie from the browser, not just the session on the server.
  (#392)
- **A shared theme link asks before it applies.** Opening a
  `/settings#theme=<code>` link used to apply the theme and save it to your
  browser at once. A code can carry a wallpaper hosted anywhere, and once
  saved that image loads on every page, so whoever hosts it sees each of your
  visits. The link now says what it would apply, names any wallpaper host
  that isn't this site's, and changes nothing until you accept. (#413)
- **Config backups are made private on start.** 3.0.0 began writing
  `config.yaml` and its backups readable only by the app's own user, but a
  file made before that kept its old permissions until it was next rewritten,
  and the 2.x rollback copy never is. Every start now tightens the config,
  its backups, the session and security-log files and the upgrade notice to
  owner-only. (#408)
- **A stolen session can no longer read your stored credentials.** The admin
  page and its APIs used to carry every stored password, key and token to
  the browser, so a session cookie taken more than ten minutes after sign-in
  could read them all from the forms. The forms now show a placeholder for
  each stored credential and keep it unless you type a new one or clear the
  field; the Test buttons still work with what is stored. Reading an
  inbound-webhook token back asks for your password, like an export with
  secrets, and is logged. Silencing a Security alert channel and lengthening
  the idle timeout ask for the password too, and a session used from an
  address other than the one it signed in from is announced on your
  Security channels and in Settings → Security, once per address.
  SECURITY.md's wording is back to what 3.0.0 had promised. (#382)
- **Alert deliveries follow a redirect only on the same host.** Gotify sends
  its app token in a header, and a redirect to another host used to carry it
  along, so a Gotify address that answers with a 307 or 308 pointing elsewhere
  handed the token to that host. Alert channels now follow a redirect only
  within the host you saved, as integration requests already do, and a
  refused one shows up as the channel's result in *Send test*. A channel that
  relied on a redirect to another host needs its address updated to the final
  one. (#402)

## [3.0.0] - 2026-10-16

### Added

- **Boards: more than one dashboard.** Add boards in Settings →
  Layout (a Media board, an Infra board…), each with its own arrangement of
  widgets and its own address, `/b/<name>`. The first board is still the
  home page. Rename, reorder and delete them there, and *Arrange* opens one
  in the layout editor. A board set to *Only me* is private: signed-out
  visitors get a "not found" page and never see it in their menu. In a
  hand-edited config, a visibility other than `public` or `private` keeps
  the board private. Switch boards from the floating corner menu, or with
  the `1`–`9`, `[` and `]` keys. Widgets are shared, so one notes card can
  sit on two boards. Your current layout becomes the home board on upgrade.
  (#298, #388)
- **Groups and tags for apps and bookmarks.** Apps can belong to a
  group and carry tags, and an Applications widget can show one group or
  tag, or leave out (or show only) your private apps, so a board can have
  separate "Media" and "Infra" cards. Bookmark categories are now groups too,
  shared with apps: rename and reorder them from the Bookmarks tab or
  Settings → Layout → Groups, and a Bookmarks widget can show one group.
  Tick several apps to move them to a group or tag them at once. Search also
  matches app tags. On upgrade your categories become groups in the same
  order, and "Group private apps separately" becomes a second Applications
  widget showing only private apps. (#299)
- **Any number of each integration.** The Monitor's connections are
  now a list: add a 4K Sonarr beside an HD one, or a Portainer per host, each
  with its own name, tile and detail page. Any credential can be written as
  `${ENV_VAR}` to read it from the environment instead of the config file.
  Your existing integrations come through unchanged (same Monitor addresses),
  and the old `CTRLCENTER_SONARR_KEY`-style variables keep working for them.
  (#300)
- **Integration tiles on boards.** Any service from Settings →
  Integrations can sit on a board as a tile, the same one the Monitor page
  shows (Settings → Widgets → Integration tiles). Tiles are yours alone
  unless you set one to Everyone, and then visitors see only counts and
  states — never names, titles, hosts, users or error messages. (#301)
- **API widgets.** Show values from any JSON endpoint — a NAS, a
  router, a home-automation hub, your own script — as a single stat, a gauge,
  label/value rows or a list (Settings → Widgets → API widgets). Point each
  value at its place in the response with a JSONPath such as
  `$.pool.used_pct`; *Test* shows the raw response beside what the widget
  would show. Add headers or a POST body, keep tokens in the environment with
  `${NAME}` references, tint a stat or gauge with warning and critical
  thresholds, and pick how often it refreshes. Widgets are yours alone unless
  you set one to Everyone, and then visitors see only the values you picked
  out — never the URL, headers or the rest of the response. (#302)
- **Add and set up widgets right on the page.** The layout editor's
  *Add widget* lists every kind of widget with a line on what it shows; pick
  one and it lands after the selected card with its settings open beside the
  page (a sheet from the bottom on a phone), saved as you type, so a new
  notes card or feed is one step instead of a trip to Settings and back.
  *Configure* on a selected card, or on its chip in the tray, opens the same
  settings for a widget already there, and Settings → Widgets gains an *Edit
  in place* link for each one. *Remove widget* at the foot of those
  settings deletes a widget for good, off every board, after a confirmation
  that names the boards it's on. A *Board* menu in the editor switches between
  boards' editors, renames or reorders the current board, sets who can open
  it, deletes it, and starts a new one. (#303, #318)
- **Resize from any corner.** In edit mode every corner of a card takes a
  diagonal drag for width and height together, not just the bottom-right
  one. Pull a corner away from the card to grow it. (#343)
- **Icons for boards, icons and colors for groups.** Give a board an
  icon in Settings → Layout → Boards and it shows beside the board's name in
  the corner menu and the page links (on a phone, in place of the name).
  Give a group an icon and a color in Settings → Layout → Groups and they
  mark its bookmark card's heading and its apps' group tags. Colors come
  from a small palette that stays readable in light and dark mode. The icon
  picker also takes a pasted image address, and offers *No icon* to clear
  one. (#316)
- **First-run setup.** A new install now opens on a short guided
  setup after you first sign in: where you are (search a city or use your
  browser's location), your time zone and units; your first apps, pasted as a
  list of addresses, with optional examples; status checks and an alert
  webhook; and a theme. Skip any step, or the whole thing, and change it all
  later in Settings. It appears only while the dashboard has no apps and no
  bookmarks, and never again once finished or skipped — an upgraded install
  goes straight to the admin page. (#304)
- **Sessions you can see and end.** Settings → Security lists every browser
  the portal is signed in on — which device, from where, when it signed in
  and was last seen — with a way to end any one of them, and a *Sign out
  everywhere else* button for after using a shared device. (#365)
- **An idle timeout for admin sessions.** A session unused for a day ends on
  its own; *Sign out after* in Settings → Security sets it anywhere from an
  hour to a week. Every session still ends seven days after it signed in.
  (#365)
- **A security checklist.** Settings → Security opens with what the app can
  see of your deployment — two-factor authentication, where the password
  comes from, whether sign-ins arrive over HTTPS and through the proxy you
  configured (a direct sign-in can be told from a proxied one when the app
  runs from the Docker image), the session secret, dashboard actions, the
  idle timeout — each row green, amber or red with the fix. The red rows
  are also logged when the server starts. The first-run setup gains a step
  that offers two-factor authentication. (#367, #383)
- **A record of sign-ins and security changes.** Settings → Security lists
  recent activity — sign-ins and failed attempts, sign-outs, sessions
  ended, password and two-factor changes, confirmations, exports with
  secrets, credential edits and dashboard actions — with when, from which
  address and which browser. Kept for 90 days in `security-events.jsonl`
  beside `config.yaml`; never a password or code. (#368)
- **Security notifications through your alert channels.** A sign-in from
  an address not seen in a month, the login throttle locking an address
  out, two-factor authentication turned off, the password changed, and
  dashboard actions turned on now go out through every alert channel with
  *Security* on (on for every channel; turn it off per channel in
  Settings → Monitoring). (#368)
- **Export without secrets.** *Export* now asks what to include: by default
  the file leaves out integration passwords and keys, calendar addresses
  and credentials, email credentials and webhook tokens, and restoring it
  onto this instance keeps the ones already stored. Tick *Include secrets*
  for a full backup; that asks for your password first. (#366, #380)
- **One notification for a whole season.** Inbound webhooks that arrive in a
  burst — Sonarr importing a season, Radarr grabbing several movies, a run
  of Seerr requests — now go out as one message once the burst goes quiet,
  with the episodes listed and the title carrying a range like
  `S04E01-E08`. *Settings → Monitoring → Inbound webhooks → Group bursts
  for* sets the wait (a minute by default); Off keeps one message per
  event. Health issues, updates, failed downloads and a sender's Test are
  never held, and the relay now accepts larger bursts. (#346)
- **Group a busy minute into one notification.** Inbound webhooks grouped
  only like events: a season import was one message, but the grab before
  it, the files it replaced and a Radarr grab in the same minute each
  arrived on their own. *Group together*, beside *Group bursts for* in
  Settings → Monitoring → Inbound webhooks, now chooses what a burst holds:
  like events, as before; everything one app posts in the window — "Sonarr:
  3 updates", each on its own line with its own facts in the email; or
  everything every service posts — "Sonarr and Radarr: 4 updates". The
  preview gains *A busy minute* to show what that looks like. (#359)
- **See webhook notifications before they arrive.** *Settings → Monitoring
  → Inbound webhooks* now has an *Email report* block — switch the poster,
  the facts table and the synopsis on or off, and set a subject prefix for
  your mail rules — and a live preview that renders a sample Sonarr, Radarr
  or Seerr event as the email, in light and dark mode, and as the one-liner
  the push channels get, updating as you type. Each channel that takes
  inbound webhooks gets a *Send sample* button, like the uptime *Send
  test*. (#347)
- **A theme gallery you curate.** The admin Themes tab now holds the
  whole list visitors pick from: add themes of your own, duplicate one as a
  starting point, hide any built-in from visitors, and drag (or use the
  arrows) to reorder; each card previews the theme as visitors will see it,
  in its own design, scene, colours and fonts, for light and dark. A theme
  can give light mode its own design and scene. From the theme builder, an
  admin can add a saved theme to the gallery in one tap. Existing edits to
  built-in themes carry over unchanged. (#334)
- **A theme builder that shows its work.** A live miniature of the
  dashboard (greeting, an app card, buttons and text at every level) sits
  beside the builder's tabs, and above them on a phone, where the real page
  is off-screen while you edit. Theme and palette tiles now mark the one in
  use, and theme tiles draw their design over their scene instead of a
  colour bar. Once you tweak a theme, the builder says what it's based on
  and offers to revert. (#328)
- **Fine-tune any design.** The theme builder's new *Tune* tab puts
  six sliders over the design you chose: corner radius, border weight,
  blur, shadow depth, card opacity and the scene glow, each as a percentage
  of the design's own value, so 100% everywhere is the design as drawn and
  any design stays the recipe underneath. Tuned per light and dark theme,
  saved with your themes, carried by export and import, and promoted with
  a saved theme to the site default. Admins can also give a built-in theme
  its own tune in the Themes tab. (#326)
- **Scene intensity, motion and a None scene.** The theme builder's
  Scene tab gains an intensity slider (how strongly the backdrop shows) and a
  motion choice for each theme: full, calm (half speed, half the work) or
  still. A new *None* scene is a plain surface with no backdrop. Saved with
  your themes and promoted with them. Preferences gains a *Motion* switch:
  *Reduced* stills the scene and the surface animations in this browser
  whatever the theme says, like the system setting does. (#327)
- **Heading fonts and density.** The theme builder's Font tab gains
  a separate face for titles and section headings (or the body font), and
  a density choice: compact, comfortable or spacious, which tightens or
  loosens every padding and gap without changing text sizes. Both are per
  light and dark theme, saved with your themes, and promotable to the site
  default, which also gets a heading font and density in Settings →
  General. A built-in theme can now carry a body and heading font of its
  own (Themes tab); the ones that don't leave your choice alone. (#330)
- **Status colors are part of the theme.** The green, red, amber and
  blue of status dots, errors, warnings, badges and notices are now theme
  tokens, so a theme can carry its own up, down, warning and info colours
  per light and dark mode: pick them in the builder's Colors tab, save them
  with your themes, share them in codes, and promote them to the site
  default; built-in themes may carry their own. Nothing changes until you
  do: the standard colours stay exactly as they were. (#331)
- **A palette from one colour.** In the builder's Colors tab, *Build
  a palette from this accent* derives everything else from the accent you
  chose: surfaces tinted toward its hue, ink, a second accent stop (an
  analogous hue, or a complementary one) and the four status colours, for
  both light and dark, each fitted so text reads at 7:1, accents at 3:1 and
  status colours at 4.5:1 on their surface. Then tweak anything. (#332)
- **Wallpapers.** A photo can sit behind the scene: in the builder's
  Scene tab, give it a web address, then blur it, dim it toward the page
  colour and choose how it fits (fill, fit or tile), per light and dark
  theme. It is saved with your themes and shared in codes. Admins can
  upload a wallpaper (PNG, JPEG or WebP, up to 4 MB) there, set one as the
  site default in Settings → General, and give a built-in theme one in the
  Themes tab. (#333)
- **Manage uploaded wallpapers.** Settings → General lists every wallpaper
  uploaded to the site, says which theme uses it, and deletes the ones you
  no longer need. (#339)
- **Bundled backgrounds.** Five patterns ship with the app and sit in a
  *Bundled* row wherever a wallpaper is chosen (the builder's Scene tab,
  Settings → General and the Themes tab): Linen, Hatch, Honeycomb, Grain
  and a Vignette that darkens the corners. Pick one and it is there, with
  no address or upload needed; blur, dim and fit still apply, and it is
  saved in themes and share codes like any wallpaper. They are not uploads,
  so *Uploaded wallpapers* does not list them. (#348)
- **Seven new scenes.** Topography, a still map of nested contour lines;
  Snow, round flakes drifting down in three depths on a shared gust; Embers,
  sparks lifting off the base and fading as they climb; Bokeh, out-of-focus
  discs of light drifting by; Beams, diagonal bars of light sweeping slowly;
  Bubbles, rings rising, wobbling and popping; and Glyphs, terminal glyphs
  raining down and catching the accent as they fall. Each recolours with
  your palette and follows the intensity and motion controls, and the
  scenes that never move (Peaks, Blueprint, Topography) now say *Still* in
  the picker. (#348)
- **Four new themes.** *Hearth*, amber to ember over rising sparks on the
  Emboss surface; *Alpine*, frost and pine under falling snow, pressed into
  the page by Carve; *Atelier*, a studio's paper, graphite, ochre and
  vermilion with hand-drawn Sketch outlines over still contour lines on the
  bundled Linen background, the first built-in theme with a wallpaper; and
  *Terminal*, green-on-black phosphor, the Console panel over glyph rain in
  JetBrains Mono. Each reads in light and dark and clears the same contrast
  checks as every other built-in. (#348)
- **Share a theme as a code.** *Copy as code* in the theme builder
  puts the current look on the clipboard as a short text code; *Paste a
  code* in another browser applies it and saves it to that browser's
  themes. A link of the form `/settings#theme=<code>` does the same when
  opened. Codes carry both modes, the fine-tune and the scene effects, and
  a code from a newer version still lands. (#329)
- **Decide how much visitors can theme.** *Visitors can change* in
  Settings → General: everything (as before), the site's themes and the
  light/dark mode only, or nothing — the site theme is final, for kiosks,
  wall tablets and shared screens. A browser customized before the policy
  changed falls back at once, before the first paint. Signed-in admins are
  never limited. (#335)
- **A day theme and a night theme.** *Day & night schedule* in
  Settings → General switches the site between two gallery themes by time
  of day: at sunrise and sunset, worked out for the weather location with
  no network, or at fixed times in the site's time zone, each with its own
  appearance mode if you like. The first paint is already right, and an
  open page switches on time without a reload. Visitors' own choices still
  win, and a *Day & night theme* switch in their Settings keeps the usual
  theme instead. (#336)
- **A theme per board.** Pin one of the site's themes on a board, in
  Settings → Layout → Boards or from the editor's Board menu, so an Infra
  board can be Circuit while the home board stays as it is. It paints from
  the first byte, follows you between boards and stays on its board: the
  rest of the site keeps its own theme and day/night schedule. Visitors'
  own choices still apply over it. (#337, #385)
- **An upgrade note in the help.** The help page explains what the 3.0
  upgrade did with a 2.x config, where the backup is and how to roll back,
  and now also covers two-factor authentication, the Reduced motion
  preference and what a backup carries. (#360)
- **Screenshots in the README.** The dashboard, the theme builder, the
  layout editor, the status and weather pages and the admin portal, with
  the feature list brought up to date for 3.0. (#361)

### Changed

- **Upgrading from 2.x.** Your `config.yaml` is converted to the 3.0
  shape on first start, keeping your comments (but those on the settings
  that move, which stay in the backup): the home page layout becomes the
  first board, each widget becomes its own item in `widgets:`, bookmark
  categories become groups, connected services become a list under
  `integrations:`, and an alert webhook or email set up before 2.13's
  channel list becomes the list's first entries, sending as before. The
  2.x file is kept beside it as `config.v2.bak.yaml` and never overwritten:
  if a different copy from an earlier upgrade (a release candidate you
  rolled back from, say) already has that name, it's left alone and this
  upgrade's copy is saved as `config.v2.bak.YYYY-MM-DD.yaml`. The log says
  what was converted and which file to restore, and /admin shows a one-time
  banner with the same summary. 2.x can't read a 3.0 config — to roll back,
  restore that backup as `config.yaml` and run the `:2.13` image. The
  README's "Upgrading to 3.0" section has the details. (#306, #320, #386)
- **Every widget can appear any number of times.** Each widget on the
  home page is now its own item with its own content: two notes cards, a
  calendar per person, a feed per topic. In Settings → Widgets each kind
  lists its widgets, with *Add*, *Remove*, and an *On the home page* switch
  for each. Your configuration is upgraded automatically on first start
  and the home page looks exactly as before. (#297)
- Feed cards and calendars no longer have a separate on/off switch: whether
  one shows is the same *On the home page* switch (or the layout editor) as
  every other widget, and one you had switched off comes through hidden.
  The calendar page shows every calendar on a board you can open, merged. The
  `CTRLCENTER_CALDAV_PASS` variable keeps applying to your existing
  calendar, and only to it. (#297)
- **Drag cards to move and resize them.** Grab a card anywhere to move
  it, with a mouse or by touch (press and hold first, so swiping still
  scrolls). The page shows where everything will land before you let go,
  scrolls when you reach the top or bottom, and Esc cancels. Drag a card
  onto the tray to hide it, or a hidden widget from the tray to exactly
  where you want it. Resize from the right edge, the bottom edge or the new
  corner handle: the 24 columns show while you change a width, heights snap
  to 20px steps and back to automatic near the content's own height, and
  the size shows beside the pointer instead of over the card. A drag is one
  undo step, and saving waits until you let go. (#312)
- **A calmer layout editor.** The editor now shows the page exactly as
  visitors see it, each card outlined with its name, instead of a strip of
  controls on every card that changed their heights. Click a card to select
  it: its controls appear in one small toolbar above it (on a phone, in the
  bar at the bottom). With the keyboard, Tab to a card, press Enter, then use
  the arrow keys to move it and Shift with the arrow keys to resize it; Esc
  deselects. (#313)
- **Four designs now look like themselves in light mode.** Console, Sketch,
  Minimal and Outline were told apart on the dark surface by hairlines,
  dashes and glows that all but vanished on the pale one. In light mode,
  Minimal is now a borderless flat slab, Outline draws a heavier outline in
  the accent, Sketch gets a firmer pencil line with a second offset stroke
  on a paper-white wash, and Console shows its scanlines and a firmer frame
  around its accent rule. Sketch's corners are now a little uneven in both
  modes, like a hand-drawn rectangle. (#308)
- **A tidier Scene tab.** The theme builder's Scene tab opens on the scene
  in use — its intensity, motion and a way to turn it off, always in view —
  then lists the scenes in rows by kind (light, sky, water, land, lines)
  instead of one long grid, and the wallpaper block leads with *None* and
  the bundled patterns before the box for an image of your own, with blur,
  dim and fit below once there is one. The same wallpaper order applies in
  Settings → General and the Themes tab. Each group of tiles is named for
  assistive tech. (#358)
- **Seerr, by its new name.** Overseerr and Jellyseerr merged into Seerr, and
  the inbound-webhook settings, the help page and the example config now
  call it that. An Overseerr or Jellyseerr install from before the merge
  keeps working with the same webhook URL. (#342)
- **Webhook emails are now a report.** An event relayed from Sonarr, Radarr
  or Seerr arrives with a short subject — `[Sonarr] Imported: The Bear
  S04E03-E04` — and a body that shows the title, the poster, the facts
  (quality, size, release group, indexer, requester…), the message and a
  button back into the app, in light and dark mode. Other alert channels
  keep their one-line summary. (#345)

### Removed

- Compatibility with very old saved data that the 3.0 upgrade settles for
  good. A theme override from before 1.9 keeps working: the upgrade gives it
  the key newer ones have. A theme naming a scene retired in 1.4 goes back to
  Aurora. A visitor's design, scene or font choice saved by 1.x (before light
  and dark were chosen separately) is no longer read, so they see the site
  default until they choose again. An old link to the admin's
  "announcement" settings section opens General. (#305)

### Fixed

- **Admin tabs.** Switching between the admin tabs no longer shows an old
  copy of your apps and bookmarks: an app added, edited or removed is listed
  as it is now when you come back, and Settings sees it straight away (its
  app filters, tags and group counts). Settings and Themes also keep your
  place and any edits in progress across a switch, and Settings' theme
  pickers show a theme renamed or recoloured in Themes. Before, editing an
  app from the old list could undo a change made since. (#317)
- **Notes headings.** A note's headings now follow on from its card's
  title, so one that starts with `##` no longer skips a heading level for
  screen readers.
- **Layout editor undo.** Ctrl+Z now takes back one action at a time: a
  resize drag or a held − / + button is one step however long it takes, and
  showing a widget and then resizing it are two. **Redo** is new: the Redo
  button, Ctrl+Shift+Z or Ctrl+Y. (#314)
- **Layout editor tray.** *Show* now scrolls to the widget, outlines it
  for a moment and moves focus there, instead of seeming to do nothing when
  the widget lands far up the page. A widget that's empty can be hidden again
  from the tray (it used to have no button), says it will appear once it has
  content, and its hint about what to add is no longer cut off. (#315)
- **Resizing a widget no longer scrolls the page to the top.** In edit
  mode, selecting or resizing a card below the fold — with the steppers,
  the arrow keys or a drag of an edge — jumped the page to the top on every
  step. The page now stays where it is. (#341)
- **Card shadows in sized widgets.** A widget given an explicit height
  clipped everything to its square cell, cutting its cards' shadows flat — a
  hard line under the last row of apps, a header card with its drop shadow
  sliced off. The heading now stays put and the content scrolls inside the
  card itself; app, favorite and bookmark grids scroll in a box with room
  for their shadows and a soft fade where a row is cut off (on Glass, Aero,
  Frost and Gradient, a clean cut at the padded edge, so their tiles keep
  their blur); centered widgets clip a gap's width outside the cell.
  (#353, #356)
- **Sized header cards keep their shadow in Safari.** A greeting, header
  card, clock, weather or status widget at an explicit height clips inside a
  box that stands a gap's width off the cell, in every browser; Safari,
  which has no clip margin, had cut the card's shadow flat at the cell's
  bottom edge. (#354)
- **Scroll a sized card from the keyboard.** A Notes, System stats or
  Countdown card cut short of its content can now be reached with Tab and
  scrolled with the arrow keys in every browser, Safari included: while it
  overflows, the card is a named region in the Tab order, with a visible
  focus ring. A card whose content fits, or one with links inside, gains no
  extra stop. (#355)
- **Accent buttons stay readable with any accent.** The text on an accent
  button (Save theme, the selected option's tick, today in the calendar) is
  now black or white by measured contrast against the colour it sits on.
  Before, a bright start colour with a darker end colour got white text:
  on the Forest, Monokai and Mariana looks it fell to under 2:1. The
  greeting's accent mark also deepens on the light surface like the scenes
  do, instead of washing out. (#321)
- **Secondary text keeps its contrast on every palette.** The dimmer text
  (hints, descriptions, timestamps) was tuned to pass 4.5:1 only on the
  default colours; on Everforest, Tokyo, Nord, Catppuccin and others it fell
  under. Each look now sets its own lift so the dimmest common step reads at
  4.5:1 on that look's cards. Everforest's light-mode ink is a step deeper
  for the same reason. The smoke check in CI renders the home page under
  every built-in theme and palette, in both modes, so a new look can't ship
  under the line. (#322)
- **The corner menu is in a sensible order.** Monitor sat between Settings
  and Admin portal; it now sits with the pages (after Calendar), and the
  menu ends with Help, Settings and Admin portal. (#374)
- **Two-factor authentication in Settings stays up to date.** After you
  turn it on, Settings → Security no longer goes back to offering *Enable*
  when you switch sections, and *Allow actions from the dashboard* unlocks
  straight away instead of after a reload. Setting up two-factor
  authentication while it's already on is now refused: before, doing that
  quietly replaced your authenticator and recovery codes, so the ones you'd
  saved stopped working. To move to a new authenticator, turn it off first.
  Its setup dialog, and the one for a new password, now open over the whole
  page instead of inside their cards, where the next card could cover
  their buttons. (#384, #409)
- **Two ways a single setting could take pages down.** A dismissible
  announcement no longer sends every page to the error screen for visitors
  whose browser blocks site data; for them, dismissing it lasts until the
  next page. A countdown date that doesn't exist, like `2026-13-01` in a
  hand-edited config, no longer breaks its board: that row is left out and
  the date is cleared. (#390)
- **Alerts no longer go missing, fire for an outage that has ended, or stay
  muted.**
  - With the default of two failed checks before an alert, a restart
    between the first failure and the second, such as a container update,
    used to swallow the down alert. When the app came back, only "recovered"
    went out. Now a restart picks up the count where it was.
  - An app with a long timeout and retries could make one round of checks
    overrun the next. Its late results could then reopen an outage that had
    already ended, and alert for it. One round now finishes before the next
    begins.
  - A maintenance window whose end is before its start, like an overnight
    window entered as 11 pm to 1 am on the same date, or whose end can't be
    read, held its apps' alerts and kept their downtime out of uptime for
    good. It now counts as over, and Settings → Announcements warns about
    it. (#391)
- **A card made taller than its content now gets taller.** Dragging a
  Notes, Calendar, RSS feed, Countdown, World clocks or System stats card's
  bottom edge down only grew its outline in the layout editor, and the card
  stayed its content's height with empty space below. It now fills the
  height you set, on the board as in the editor. A card made shorter than
  its content still scrolls. (#411)

### Security

- **Sensitive changes ask for your password again.** Changing the password,
  turning two-factor authentication on or off, editing an integration's
  address or credentials or turning its actions on, changing an API
  widget's address, headers or body, a calendar's address or sign-in or an
  email channel's mail server, exporting with secrets, restoring a backup,
  and the destructive dashboard actions (delete, stop, restart, decline)
  now need the password — and the authenticator code when the second
  factor is on — to have been confirmed in the last ten minutes. Signing in
  counts; after that a *Confirm it's you* dialog asks once (in the layout
  editor too) and the change goes through. A session someone else got hold
  of can no longer lock you out, take a backup with your credentials or
  send a secret from the environment to a server of its own, and
  `${ADMIN_PASSWORD}` and `${SESSION_SECRET}` can't be referenced from a
  widget or an integration at all. (#366, #378)
- **Dashboard actions need two-factor authentication.** *Allow actions from
  the dashboard* can only be turned on once the second factor is, every
  action checks it again on the server, and turning two-factor
  authentication off turns actions off with it. (#367)
- **Signing out now ends the session.** Signing out used to only clear the
  cookie: a copy of it taken beforehand kept working for up to seven days.
  The server now keeps a record of each session, kept in `sessions.json`
  beside `config.yaml`, and a session that was signed out, ended from the
  list or left idle stops working at once. Sessions signed in before this
  release sign in again once. (#365)
- **The session cookie is bound to the host over HTTPS.** It now carries
  the `__Host-` prefix when the portal is reached over HTTPS, so a cookie
  set by another host, path or over plain HTTP can't stand in for it.
  Plain-HTTP deployments keep working with the bare name. Sessions signed
  in before this release sign in again once. (#369)
- **Opt-in HSTS.** Set `HSTS=1` to have the app send
  `Strict-Transport-Security` on HTTPS responses, for a reverse proxy that
  doesn't add it itself. (#369)
- **Longer lockouts for repeated wrong passwords.** Five wrong attempts
  from one address still lock it out for five minutes; each further
  lockout lasts twice as long, up to an hour, until a sign-in succeeds.
  Confirming your password for a sensitive change is throttled the same
  way. (#369)
- **A new password must be at least 12 characters**, and can't be the
  current one or the container's `ADMIN_PASSWORD`. Existing passwords are
  not affected. (#369)
- **Monitor actions reach only the container or torrent you picked.** A
  crafted request could steer a Portainer start, or the log viewer, to
  other parts of the Docker API — pruning volumes, or reading a container's
  settings and secrets — or make one qBittorrent pause or delete act on
  every torrent. Actions and logs now accept only a real container id or
  torrent hash. (#379)
- **Signing in can't send you to another site.** A sign-in link with a
  disguised `?next=` address (a hidden tab or line break in it) could take
  you to another website once you'd signed in. Sign-in now continues only
  to a page on your own dashboard, and to the admin portal otherwise. (#23)
- **Your config files are private to the app.** `config.yaml`,
  `config.yaml.bak` and the 2.x backup hold your password hash, two-factor
  secret and service keys. They're now readable only by the account
  CtrlCenter runs as (mode 600), where before every account on the host
  could read them and a `chmod` you set was undone by the next save. Saves
  are also flushed to disk before they replace the file, and an empty
  `config.yaml` no longer overwrites the last `config.yaml.bak`. Use `sudo`
  to read them on the host. (#386)
- **A public board sends visitors only what each widget shows.** In the
  3.0 release candidates, a public board's page carried each widget's full
  settings: a calendar's address (such as a Google "secret address" or a
  share link), feed URLs and the system stats widget's disk paths. 2.x
  never sent them, and 3.0.0 doesn't either. If you ran a release candidate
  with a private calendar address on a public board, reset that address
  (in Google Calendar, *Reset* the secret address) and paste in the new
  one. (#380)
- **A calendar event can no longer take the dashboard down.** A recurring
  event with an absurd repeat interval in a calendar you subscribe to could
  stall the whole server — pages, status checks and alerts — or make every
  page showing that calendar fail to load, and long-running series cost
  seconds of work on every page view. Anyone who can add an event to that
  calendar could do it. Repeats now stay within sensible bounds, an event
  that can't be worked out is left off instead of breaking the rest of the
  calendar, and working out a calendar's repeats takes milliseconds. (#381)
- **Integrations no longer follow a redirect to another host.** A service
  that redirected elsewhere, such as a Sonarr behind a sign-in proxy or a
  LAN address that forwards to a public name, used to receive the request
  again at the new host, with its API key, any API widget headers, and a
  qBittorrent or UniFi sign-in. Now only a redirect on the same host (or an
  upgrade to https) is followed. Anything else shows "Redirected to another
  host — check the URL"; save the address the service ends up at. (#389)

## [2.13.0] - 2026-10-09

### Added

- **Check settings per app.** Under *Advanced check settings* in an app's
  form you can give it its own check interval, a longer timeout for a slow
  service (the default is still 5 seconds), and a few quick retries so a brief
  blip doesn't paint the timeline red or set off an alert. Leave them blank to
  use the defaults. (#292)
- **Choose which apps are monitored.** A new *Monitor this app* switch in the
  app form turns status checks off for things that don't need watching — no
  status dot, no status-page row, no alerts — and back on without losing
  their history. Every app stays monitored unless you switch it off. When you
  add an app, its check method now follows the address you type: a bare
  `host:22` gets a TCP check and port 53 a DNS check, until you pick one
  yourself. (#296)
- **JSON query checks.** A new check method fetches a JSON endpoint and
  checks one field — `$.status == "ok"`, `$.queue.depth < 50`, or just
  `$.healthy` — so an app whose health endpoint answers but reports a
  problem counts as down. (#294)
- **Push (heartbeat) checks** for cron jobs, backups and anything else that
  runs on a schedule. The app gets a secret URL that the job calls each time
  it runs (`curl -fsS <url>` is enough); when a run is missed, the app counts
  as down and alerts fire like for any other outage. Set the app's interval to
  how often the job runs. The URL is shown in the app form and never on a
  public page. (#294)
- **TLS certificate checks.** A new check method reads a site's certificate
  and warns a set number of days before it expires (14 by default) — the
  app's dot turns amber and the status page says how long is left — then
  counts as down once it has expired. Any HTTPS check can watch its
  certificate the same way, from *Certificate warning* under Advanced.
  (#294)
- **Alert channels.** Alerts can now go to any number of channels, and
  besides webhooks and email there are **Telegram**, **Gotify**,
  **Pushover** and **Apprise** (an Apprise API server reaches dozens more
  services). Each channel picks which events it sends (downs, recoveries,
  inbound webhook events) and for which apps, and has its own *Send test*
  button. Your existing webhook and email alerts keep working as they are;
  *Move into the channel list* in Settings turns them into channels you can
  filter. (#291)
- **Maintenance windows.** A maintenance announcement on the status page can
  now name the apps it covers. While it runs, their alerts are held, and
  downtime shows as *Under maintenance* in blue on the dashboard and status
  pages, with the time marked in blue on the timeline and left out of the
  uptime figures. An app still down when the window ends alerts as usual.
  (#293)
- **Status badges and a status feed.** Every monitored app has a
  shields-style SVG badge at `/api/status/badge/<id>.svg` showing whether
  it's up, or with `?type=uptime` / `?type=response` its uptime or response
  time over a range. The status page also has an Atom feed of outages, with
  your incident notes, and announcements at `/status/feed.xml`. Private apps
  stay out of both for signed-out visitors. (#295)
- **Warning alerts.** When an app starts warning, for instance a certificate
  about to expire, its alert channels now hear about it, with a reminder once
  a day while it lasts and a note when it clears. Each channel can switch
  warnings off. (#310)

### Fixed

- **Export keeps your incident notes.** Notes you wrote on outages live with
  the uptime history rather than the config, so exporting and importing to
  move hosts used to lose them. Export now bundles each noted outage, and
  Import restores it. (#309)
- Clearing an app's TCP or DNS port in the admin portal now actually removes
  it, rather than keeping the old one. (#292)
- The home page's service-status link now presents its visible text to
  screen readers and voice control, so "Uptime & outages" can be spoken to
  open it. (#294)
- The kind label on status page announcements ("Maintenance", "Incident",
  "Notice") is now readable in light mode. (#293)

## [2.12.0] - 2026-10-09

### Changed

- **Safer rollbacks.** If you go back to an older version after an upgrade
  has updated your config, CtrlCenter now refuses to load the newer file and
  says why — restore the backup or upgrade again — instead of quietly dropping
  the settings it doesn't understand. Importing a backup from a newer version
  explains the same thing. (#288)
- **Quieter background tabs.** The dashboard, Status, Weather and Monitor
  pages stop checking for updates while their tab is hidden and catch up as
  soon as you come back to it, so a dashboard left open in the background no
  longer keeps polling your server and the weather API. (#286)
- **Each app is checked once per interval.** The status dots on the
  dashboard now show the same background checks as the status page and its
  history, instead of probing every app a second time on their own 30-second
  schedule. The "Uptime check interval" in Settings now sets how fresh the
  dots are too. An app you've just added or edited is checked straight away.
  (#278)
- **Uptime history is stored in a database.** The history now lives in
  `status-history.db` (SQLite, built into Node) beside your config, and each
  check adds a few rows instead of rewriting 90 days of history to disk.
  Your existing history is carried over automatically the first time the new
  version starts. The old `status-history.json` is left untouched so you can
  still go back to an earlier version, and you can delete it once you're
  happy. If the history file is ever damaged, it's set aside and a fresh one
  is started instead of the checks failing. (#278)

### Fixed

- **Saving from the admin portal keeps your config.yaml comments.** Editing
  settings, apps or bookmarks in the UI used to rewrite the whole file, which
  threw away your comments and formatting and filled it with every default
  value. Now only what you changed is written: comments, key order and
  quoting stay as you left them, and settings you never set stay out of the
  file. A file using YAML anchors or merge keys is still written out in full,
  since editing it in place could change other parts that share them. (#279)

## [2.11.0] - 2026-10-09

### Added

- **Undo for deletes in the admin portal.** Deleting an app or bookmark shows
  an Undo button for a few seconds; it brings the item back exactly where it
  was, with its uptime history and favorites intact. (#307)
- **Smoother admin setup.** Widget cards in Settings (Notes, Countdown, World
  clocks, System stats) have their own "show on the home page" switch, so you
  no longer have to visit the layout editor just to turn one on. App and
  bookmark URLs accept a bare address like `plex.local:32400` and add the
  `http://` for you. The app form says when status checks are switched off,
  and the Monitor page's "Set up" buttons open that service's settings
  directly. (#277)

### Changed

- **Pages load about five times lighter.** A first visit to the dashboard
  downloaded around 1.8 MB, mostly an icon index and every selectable font.
  It now fetches only the icon details it needs and only the font in use,
  bringing a cold load to roughly 350 KB — noticeably faster on phones and
  slow connections. (#276)
- **Better keyboard navigation.** Everything you can Tab to now shows a clear
  focus ring, a "Skip to content" link comes first on every page, and each
  app card is a single Tab stop — press **P** on a focused card to pin or
  unpin it. While you search, the match that Enter will open is outlined, and
  the search box shows its **/** shortcut. Screen readers get proper page
  landmarks and heading order in the admin portal. (#274)
- **Layout polish.** The corner menu button no longer covers the end of a page,
  and its menu is opaque instead of see-through. The Settings page groups its
  fields without gaps and keeps "Reset all settings" apart from them. A
  service's status page shows the full address being checked. Bold scenes
  like Horizon and Rays are softened in light mode so card text stays clear.
  The Help page opens with a table of contents linking to every section, and
  the menu labels the status page "Status", matching the rest of the site.
  (#277)

### Fixed

- **The home page weather shows a moon at night.** The header card used the
  daytime icon around the clock; it now matches the /weather page. White
  weather icons (clouds, fog, snow) also stay visible in light mode. (#270)
- **A clear message when no admin password is set.** A fresh install without
  `ADMIN_PASSWORD` used to show a normal sign-in form that rejected every
  password. The sign-in page now explains what to set, and the server log
  says so at startup. (#275)
- **The delete confirmation is readable in light mode** and names what you're
  deleting ("Delete “Plex”?"). For destructive actions it now starts on
  Cancel, so a reflexive Enter backs out instead of deleting. (#269)
- **Edit layout works on phones.** The editing toolbar is now a bar along the
  bottom of the screen with Done and Undo always in reach (it used to grow
  into a circle that ran off-screen), each widget shows a single row of
  controls, and the page no longer scrolls sideways while editing. On large
  screens the toolbar stays on one line. (#271)
- **The admin portal fits a phone screen.** The Applications and Bookmarks
  lists no longer scroll sideways, an "Add" button at the top jumps to the
  form, and tapping Edit brings the form into view. The selected admin tab
  stays visible, the header buttons sit in a tidy grid, and the page links
  at the top of every page fit on one line. (#272)
- **Text is easier to read in light mode.** Secondary text, error and warning
  messages, and status labels now meet the WCAG AA contrast standard across
  all designs, in both light and dark mode, and Delete buttons no longer look
  disabled. A service that's down shows a hollow ring instead of a solid dot,
  so up and down are distinguishable without relying on color. (#273)
- **Signing in successfully no longer counts toward the login limit.** Only
  wrong passwords and codes do, so signing in a few times in a row can't lock
  you out. (#277)
## [2.10.1] - 2026-10-09

### Security

- **The login limit works without a reverse proxy.** When CtrlCenter is
  reached directly (`TRUSTED_PROXY_HOPS=0`), the Docker image now limits
  sign-in attempts per visitor by their actual connection, instead of one
  shared limit — so someone guessing passwords can no longer lock you out of
  your own dashboard, and can't dodge the limit by faking their address.
  (#257)

## [2.10.0] - 2026-10-07

### Added

- **Friendlier "page not found" and error pages.** A mistyped address now gets
  a proper page in your theme with a way back to the dashboard, and an
  unexpected error — including a config file that can't be read — shows a
  clear message with a retry button instead of a bare browser-style error.
  (#264)

### Changed

- **The Docker image now runs on Node.js 24** (the current long-term-support
  release), on a base image pinned by digest so every rebuild of a version is
  identical. The image also carries its own health check, so `docker run` and
  orchestrators see it without extra config; the example compose file drops
  its copy and adds `no-new-privileges`. (#258)

### Fixed

- **An open Settings tab no longer undoes changes made elsewhere.** Settings
  now saves only what you changed in it, so a layout arranged on the home
  page, a theme from the theme builder, or a reordered bookmark category stays
  put even if Settings was open in another tab at the time. (#261)
- **Uptime history forgets deleted services.** Their history is no longer kept
  (and rewritten) indefinitely, and history that can't be saved — a full disk,
  say — is now reported in the logs instead of silently. Several open
  dashboards also no longer multiply the status checks sent to your services.
  (#262)

### Security

- **Admin pages and APIs now check your sign-in themselves.** Next.js 16.2.9
  had an advisory (GHSA-6gpp-xcg3-4w24) that could let requests skip the layer
  that checks the admin session. Some admin endpoints — including the config
  export, settings, and app/bookmark changes — and the admin pages relied on
  that layer alone. They now verify the session in every request as well, so
  they stay protected even if that layer is ever bypassed. Upgrading is
  strongly recommended. (#248)
- **Updated Next.js to 16.4.0 and refreshed dependencies.** This picks up fixes
  for the advisory above and other Next.js advisories, the image libraries'
  (libvips/libheif/librsvg) vulnerabilities, and advisories in the email
  (nodemailer) and YAML libraries. (#209, #224)
- **Turned off Next.js's built-in image optimizer.** CtrlCenter never used it,
  and it has had its own security advisories, so it's no longer served at all.
- **Local Docker builds no longer copy your config into the image.** If you
  build the image yourself from a checkout you've also run locally, your
  `config/` folder (with the password hash and integration credentials) is now
  excluded. The published images were never affected.
- **Admin changes must come from CtrlCenter's own pages.** A page on another
  site — including another service on the same domain — can no longer make
  changes, sign you in, or sign you out using your admin session. If saving
  in the admin starts failing with "Unauthorized" behind a reverse proxy
  served over plain HTTP, make the proxy pass the original `Host` header (or
  set `X-Forwarded-Host`). (#252)
- **"Test connection" no longer sends credentials kept in environment
  variables to a URL you've just typed.** An integration key or password set
  through a `CTRLCENTER_*` variable is only used for that service's saved URL;
  testing any other URL uses just what's in the form. (#253)
- **Sessions are signed with a random secret by default.** If you don't set
  `SESSION_SECRET`, CtrlCenter now generates one on first start and keeps it in
  your config folder, instead of deriving it from `ADMIN_PASSWORD`. You'll be
  signed out once after upgrading. (#254)
- **Two-factor codes work only once.** A code that's already been used can't
  be used again, and a recovery code can't be spent by two sign-ins at the
  same moment. (#255)
- **Alert emails only link web addresses.** A link in a webhook-triggered
  email is clickable only if it's an http(s) address; anything else is shown
  as plain text. (#256)

## [2.9.0] - 2026-07-25

### Added

- **Inbound webhooks — your media apps can push events to CtrlCenter.** Sonarr,
  Radarr, and Overseerr / Jellyseerr can now POST events the moment they happen —
  a grab, an import, a request awaiting approval, a health issue — and CtrlCenter
  relays them straight out through your existing alert channels (Discord, Slack,
  ntfy, a generic webhook, or email). Turn it on under **Settings → Alerts →
  Inbound webhooks**, enable a service, and paste its URL into that app's webhook
  connection. Each service has its own token in the URL, which you can regenerate
  if it ever leaks. (#204)

### Changed

- **The Portainer detail page opens on real container detail.** When container
  actions are on, it auto-expands the first environment instead of leaving you a
  wall of collapsed rows to click through. (#234)

### Fixed

- **Portainer log tails no longer show stray characters on very large logs.** The
  viewer now trims the tail on whole decoded lines rather than raw bytes, so a
  huge log can't leave Docker frame-header bytes at the start of a line. (#218)

## [2.8.7] - 2026-07-25

### Changed

- **The Monitor follows your theme again.** The fixed heads-up-display skin from
  2.8.6 is gone; the Monitor's tiles and panels now take on your chosen design
  and accent like the rest of the app. You can still get the instrument-panel
  look — pick a design such as Cyber or Console with a cyan accent — or keep it
  clean with Glass. (#236)

### Fixed

- **Monitor health alerts stack vertically.** When something needs attention,
  each alert — a failing drive, an offline service — gets its own line instead
  of being crammed into one comma-separated line that ran off the edge. (#236)
- **Removed a stray fade at the bottom of the Monitor page.** (#236)

## [2.8.6] - 2026-07-24

### Changed

- **The Monitor gets an instrument-panel look.** The Monitor and its per-service
  pages are reskinned as a cockpit of glowing, chamfered "tech-panel" tiles on a
  faint grid, with section rails, a warning-triangle alert banner, and crisp
  technical labels — the same information and layout, a sharper heads-up-display
  feel. It follows your accent colour, so it re-tints with your theme. (#235)

## [2.8.5] - 2026-07-24

### Changed

- **Every Monitor service page opens on the same tidy header and fills the
  width.** Click a tile on the Monitor and its detail page now leads with a live
  status pill — Live, Stale, or Offline, with how long ago it last refreshed.
  Its content lays out in columns that use the whole width instead of one thin
  list with each row's details flung to the far edge: Upcoming beside Recent on
  Sonarr and Radarr, what's playing beside recent history on Tautulli, protection
  stats beside the query-activity chart on AdGuard, and the UniFi devices, Seerr
  requests, and TrueNAS apps in two columns. The Monitor page itself gains the
  same "updated moments ago" read, so the whole dashboard shares one freshness
  signal. (#233)

## [2.8.4] - 2026-07-24

### Added

- **See your UniFi devices on the Monitor page.** The UniFi detail page now lists
  your access points, switches, and gateway — each with whether it's online, how
  many clients it's serving, and its uptime (offline gear first) — instead of
  only echoing the health counts. (#231)

### Changed

- **Sort qBittorrent torrents by status.** The qBittorrent detail page gains a
  sort control: group all your downloading torrents together, then stalled,
  seeding, and paused, or sort by name or progress. (#231)
- **Alerts are easier to spot.** TrueNAS alerts now lead its detail page with
  clear Critical/Warning badges instead of sitting below the whole app list, and
  when the Monitor reads "Attention needed" it names the actual alerts and any
  offline services rather than a reassuring service count. (#231, #232)
- **At-a-glance tidy-ups.** Seerr shows "processing" instead of "downloading" for
  requests still being handled (one may still be searching, not yet downloading);
  the TrueNAS tile drops its confusing per-pool bars (the ring already shows
  capacity); and a service you aren't using, like Portainer, collapses to a
  compact chip again instead of claiming a full slot. (#232)

## [2.8.3] - 2026-07-24

### Changed

- **The at-a-glance media tiles now show what you actually care about.** Seerr no
  longer leads with a "pending" count (useless when requests auto-approve) —
  it shows what's downloading and the most recent request instead. Sonarr and
  Radarr swap their "upcoming" calendar for recent activity: how much was grabbed
  this week, the latest grab, and a 7-day cadence strip. The Media section is now
  laid out as a tidy 3 + 2 (Seerr, Radarr, Sonarr, then Tautulli, qBittorrent)
  and sits below Network and Storage, so your infrastructure leads the page. (#228)
- **The TrueNAS tile is more informative, and its detail page lists every app.**
  The at-a-glance tile now shows running vs. total apps and a capacity bar for
  each pool (not just the fullest), and the detail page no longer stops at eight
  apps. Hosts with many apps that previously showed only a handful (or none at
  all, when the larger response tripped a size limit) now list their full
  roster. (#229)

## [2.8.2] - 2026-07-24

### Added

- **The TrueNAS detail page now lists every container.** Each app expands to show
  its containers with a status dot (running, exited, or transitional) and image,
  instead of only a container count — so you can see exactly what's up or down
  without opening the TrueNAS UI. The at-a-glance TrueNAS tile also shows total
  free space alongside pool count. Still strictly read-only. (#227)

### Changed

- **The Monitor at-a-glance tiles are more consistent and informative.** Every
  tile now earns its visual: services with a real proportion (qBittorrent,
  Tautulli, AdGuard, capacity, containers) keep a ring gauge, while count-based
  services get a purposeful mini-visual instead of a plain ring — Sonarr and
  Radarr show a next-7-days strip of what's coming, and Seerr shows a
  pending/processing/available breakdown. qBittorrent moves to the end of the
  Media row so downloads no longer lead the section, and status wording is
  capitalized consistently. (#226)

## [2.8.1] - 2026-07-24

### Added

- **Service detail pages now show history and trends, not just the current
  state.** Open a service from the Monitor page to see more of its story:
  AdGuard Home gets a trend chart of query volume and blocked queries across its
  stats window; Tautulli lists what was recently watched, by whom, and when (and
  whether it was a transcode); and Sonarr and Radarr show a fuller feed of recent
  grabs and imports. It all comes from each service's own data — nothing new is
  stored. (#223)

### Changed

- **The Monitor page is now a proper instrument dashboard.** Each service on the
  at-a-glance page is a compact "dial": a ring gauge with a headline reading and
  a few live stats beside it, instead of a single number. You now see, at a
  glance, qBittorrent's up/down speeds and what's downloading, the next episode
  or movie and when it lands, who's watching what on Plex, your wifi/wired client
  split and internet latency, per-pool storage capacity, running vs. stopped
  containers, and a small trend line of AdGuard's DNS query volume. The ring
  turns red only for real trouble — a nearly full pool, an unhealthy container, a
  downed internet link — so problems stand out without the page ever looking
  alarming. (#225)

## [2.8.0] - 2026-07-24

### Added

- **See your TrueNAS apps on the Monitor page.** TrueNAS now surfaces the apps
  running on its Docker engine (TrueNAS SCALE Electric Eel / Fangtooth and
  newer): the Monitor page shows an at-a-glance apps summary, and the TrueNAS
  detail page lists every app with a status dot (running, stopped, crashed, or
  deploying), its container count, and an "update" badge when a newer version is
  available. Stopped and crashed apps sort to the top so problems stand out.
  It's read-only, so you can keep an eye on your containers without also opening
  Portainer. (#220)

### Changed

- **The Monitor page is now an at-a-glance dashboard, and every service opens
  its own detail page.** The grid of separate cards has been replaced by one
  cohesive surface — a system-health summary above domain-grouped clusters
  (Media, Network, Storage & Containers), where each service is a compact tile
  showing its headline stat and a status dot. Click any service to open a
  dedicated detail page with its full information: qBittorrent lists every
  torrent with session and all-time transfer totals, Sonarr and Radarr show
  their complete upcoming and recent queues, TrueNAS its full apps list, and so
  on. Services you're using grow to fill the space while unused ones stay
  quietly dimmed, so the page looks deliberate whether one service or all nine
  are connected, and it reflows cleanly to phone width. Service controls for
  qBittorrent, Seerr, and Portainer now live on each service's detail page.
  (#222, #221, #219)

## [2.7.0] - 2026-07-24

### Changed

- **The Monitor page is now a cohesive command center.** The admin Monitor page
  has been redesigned from a plain grid of cards into a single, deliberate
  instrument panel. A system-health bar across the top summarizes everything at
  a glance — how many services are live, stale, offline, turned off, or not yet
  set up, plus activity like active downloads, streams, and storage alerts —
  above a fixed “bento” of tiles, one per service. Every service always keeps
  its place: one that’s disabled, unreachable, or not yet connected shows a
  calm, on-brand tile in that spot (clearly off, a quiet offline notice, or an
  inviting “Connect” prompt) instead of leaving a hole, so the page looks
  intentional whether you’ve connected a single integration or all nine. The
  whole layout reflows cleanly down to phone width, making it a genuine
  home-screen control center. (#208, #206)

## [2.6.0] - 2026-07-23

### Added

- **Control qBittorrent from the Monitor page.** Each torrent on the
  qBittorrent card gains Pause/Resume and Delete buttons. Deleting asks first
  and makes the choice explicit — remove the torrent but keep its files, or
  delete the data too. Actions are off by default: turn on “Allow actions from
  the dashboard” for qBittorrent in Settings → Integrations to enable them. The
  card stays read-only until you do, actions require an admin sign-in, and every
  one is logged on the server. (#201)
- **Approve or deny Seerr requests from the Monitor page.** Pending requests on
  the Seerr card gain Approve and Deny buttons; denying asks first. Like every
  action, it’s off until you turn on “Allow actions from the dashboard” for
  Seerr in Settings → Integrations, needs an admin sign-in, and is logged. (#202)
- **Start, stop, and restart Portainer containers, and read their logs.** Expand
  an environment on the Portainer card to list its containers; each can be
  started, stopped, or restarted (stop and restart ask first), and “Logs” opens
  a read-only, capped tail of its output — no shell, no console. Off until you
  turn on “Allow actions from the dashboard” for Portainer in Settings →
  Integrations; admin-only and logged. (#203)

## [2.5.1] - 2026-07-23

### Changed

- **The qBittorrent card polls more efficiently.** It now uses qBittorrent's
  incremental sync API — fetching the full torrent list once and only the
  changes on each refresh after that — so a large instance (thousands of
  torrents) no longer re-downloads and re-parses its whole list every 30
  seconds. Small setups behave exactly as before. (#210)
- **Quicker Monitor updates after back-to-back settings edits.** The Monitor
  page's snapshot cache no longer forces a redundant blocking refetch when a
  connection is edited twice in quick succession. (#211)

### Fixed

- **The Settings "test" buttons match the app's button style.** The Test
  connection, Test feed, and Send test alert buttons now use the shared button
  recipe, so their corners follow your theme (square or pill) like every other
  button instead of a fixed rounded shape. (#213)

## [2.5.0] - 2026-07-23

### Added

- **Opt-in two-factor authentication for the admin.** Turn on TOTP in
  Settings → Security: scan the QR code with any authenticator app (or enter
  the secret by hand), confirm a code, and save the one-time recovery codes.
  Sign-in then asks for a 6-digit code after your password; a recovery code
  works if you lose your device. Strictly optional — password-only setups are
  unchanged — and disabling it requires a current code. (#198)

### Security

- **Integration-layer security review (#199).** Reviewed the read-only
  integration layer before any write-capable actions ship: the admin-only
  boundary is enforced twice over (proxy prefix and in-route session check),
  snapshots carry no URLs or credentials, and secrets never reach logs or
  public surfaces. As defense in depth, the public config now fully
  neutralizes every integration — blanking URLs/credentials and forcing the
  enabled flags off — so no public page can reveal even which integrations are
  configured.

## [2.4.1] - 2026-07-22

### Fixed

- **The qBittorrent card works with qBittorrent 5.2 and later.** qBittorrent
  5.2 renamed its WebUI session cookie (from `SID` to `QBT_SID_<port>`), which
  the card didn't recognize — so it captured no session and every refresh
  failed with a 403. It now reads the new cookie name (and still the old one),
  so 5.2+ instances connect. (#217)

## [2.4.0] - 2026-07-22

### Fixed

- **The qBittorrent card works when the WebUI bypasses authentication.** With
  qBittorrent's "Bypass authentication for clients on localhost" (or for
  whitelisted subnets) enabled, a successful login returns no session cookie —
  which the card was misreading as "Login succeeded but no session cookie came
  back". It now connects without one. (#216)

### Added

- **AdGuard Home on the Monitor page.** Connect AdGuard Home
  (Settings → Integrations) and the private Monitor dashboard shows whether
  protection is on, DNS query volume and blocked share over the stats window,
  and the most blocked domains — read-only, admins only. The password can
  live in the `CTRLCENTER_ADGUARD_PASS` environment variable instead of the
  config file. (#192)
- **Tautulli on the Monitor page.** Connect Tautulli and the Monitor
  dashboard shows who's watching Plex right now: stream count, total
  bandwidth, and each session's progress and whether it's a direct play or a
  transcode. The API key can live in `CTRLCENTER_TAUTULLI_KEY`. (#195)
- **Seerr on the Monitor page.** Connect Seerr (the merged successor to
  Overseerr and Jellyseerr) and the Monitor dashboard shows the pending
  request count and the most recent requests — title, who asked, and where
  each stands (pending, approved, downloading, or available). The API key can
  live in `CTRLCENTER_SEERR_KEY`. (#196)
- **Portainer on the Monitor page.** Connect Portainer and the Monitor
  dashboard shows container states — running, stopped, and unhealthy — across
  every environment it manages, the health signal for the self-hosted apps
  that expose no API of their own. The API key can live in
  `CTRLCENTER_PORTAINER_KEY`. (#197)
- **TrueNAS on the Monitor page.** Connect TrueNAS SCALE and the Monitor
  dashboard shows each pool's health and capacity and the active alerts
  (SMART failures, replication problems, and the like). Strictly read-only.
  The API key can live in `CTRLCENTER_TRUENAS_KEY`. (#193)
- **UniFi on the Monitor page.** Connect a UniFi Network controller (UniFi OS
  gateways like the UDM/UDR, or a classic self-hosted controller — both are
  auto-detected) and the Monitor dashboard shows internet/WAN status, the
  connected-client count, and UniFi device health. The password can live in
  `CTRLCENTER_UNIFI_PASS`. Because self-hosted controllers ship a self-signed
  certificate, the card includes an opt-in **"Allow self-signed certificate"**
  toggle. (#194)

## [2.3.3] - 2026-07-22

### Fixed

- **The qBittorrent integration works with qBittorrent 5.2 and later.** Newer
  qBittorrent versions answer a successful login with an empty "204 No Content"
  response, which the card and the Test-connection button were misreading as
  "Empty response — is the URL a qBittorrent WebUI?". Login now succeeds against
  those versions while still reporting a genuinely wrong URL or bad credentials
  clearly. (#215)

## [2.3.2] - 2026-07-22

### Fixed

- **Integrations no longer fail with "Response too large" on normal-sized
  instances.** A service (or a proxy in front of it) sending a `Content-Length`
  header that didn't match its actual body could make even a few-byte response
  — including the Test-connection check — wrongly report as too large. The
  integration clients now read the real body and cap on its actual size, and a
  qBittorrent URL that isn't a WebUI reports that plainly instead. (#214)

## [2.3.1] - 2026-07-22

### Changed

- **Sonarr and Radarr cards now show what's coming and what just landed.** Instead
  of a list of raw release file names, each card shows the next couple of weeks of
  your calendar (upcoming episodes / movie releases) and the most recent grabs and
  imports, with health warnings underneath. (#191)

### Fixed

- **The qBittorrent card no longer fails with "Response too large" on a big
  instance.** The torrent list is fetched with a much larger size budget, so
  dashboards with thousands of torrents load instead of erroring. (#210)

## [2.3.0] - 2026-07-22

### Added

- **A private Monitor page for your services.** Sign in and open **Monitor**
  (from the corner menu or the admin portal) for a live, read-only view of
  the services you connect — refreshed automatically while the tab is open.
  The page and everything it shows are admin-only: visitors never see it,
  and none of its data ever appears on the public dashboard. (#207)
- **Integrations: qBittorrent, Sonarr, and Radarr.** Connect them under
  **Admin → Settings → Integrations** (each with a test-connection button)
  and the Monitor page shows current transfer speeds and the active torrent
  list for qBittorrent, and the download queue, missing counts, and health
  warnings for Sonarr and Radarr. Connections are read-only, polled gently
  through a shared server-side cache, and credentials never leave the server
  — each can also come from an environment variable
  (`CTRLCENTER_QBITTORRENT_PASS`, `CTRLCENTER_SONARR_KEY`,
  `CTRLCENTER_RADARR_KEY`) instead of the config file. (#189, #190, #191)

## [2.2.1] - 2026-07-20

### Changed

- **The admin portal reads as one tool across every tab.** The Applications,
  Bookmarks, and Themes managers now share the same card headers, form
  controls, switches, and buttons the Settings tab already used. So the "Only
  show when logged in" control is a proper switch, every dropdown carries the
  same chevron, and the list rows and their Edit/Delete actions match
  throughout. Purely a visual tidy-up — nothing about how apps, bookmarks, or
  themes work has changed. (#185)

## [2.2.0] - 2026-07-20

### Added

- **Private apps can now sit in their own section.** Turn on **Group private
  apps separately** under Settings → Layout and every app marked *Only show
  when logged in* collects into a dedicated **Private Applications** group
  beneath your public apps. Because private apps are only ever shown to a
  signed-in admin, the group appears only to you. (#188)

## [2.1.2] - 2026-07-20

### Fixed

- **A placed RSS card no longer vanishes after you save settings.** Saving
  the settings form (or the layout editor) dropped the internal id that binds
  a feed card to its place on the dashboard, so a card you'd shown would
  silently disappear on the next load — worst of all for a second feed card.
  Feed cards now keep their placement across every save. (#187)
- **The layout editor's toolbar no longer covers the widget tray.** While
  editing, the floating toolbar could sit on top of the "Not on the live
  page" tray at the bottom, hiding the **Show** buttons — so a hidden widget
  (an RSS card, say) looked like it had vanished with no way to bring it
  back. The page now reserves room below the tray so every widget stays
  reachable.

### Changed

- **The site-wide announcement banner looks cleaner in every tone.** Instead
  of a heavy tinted fill — which turned muddy brown for the warning tone on
  the dark theme — the strip is now a light wash of the tone's colour with a
  crisp coloured underline and icon carrying the meaning, so info, warning,
  success, and accent banners all read sharp on both light and dark themes.

## [2.1.1] - 2026-07-20

### Security

- **The icon cache can no longer grow without bound on disk.** Icons fetched
  from the icon CDN are cached beside your config; that cache is now capped
  (64 MB by default, set `CTRLCENTER_ICON_CACHE_MAX_BYTES` to change it) and
  evicts the least-recently-used icons past the cap, so it can't be pre-warmed
  to fill a small data volume. An evicted icon is re-fetched the next time it's
  shown. (#183)
- **The System Stats card no longer exposes a disk's mount path to
  signed-out visitors.** When an extra disk row was left without a label,
  the card showed its raw server path (e.g. `/mnt/nas/media`) to everyone,
  including anonymous visitors on a public dashboard. A blank label now
  falls back to just the folder name, and the path is never sent to the
  browser at all. (#184)

### Changed

- **Calendars no longer slow the home page when their host is slow.** The
  calendar cache now serves the last fetched events immediately and
  refreshes in the background, so a lagging ICS/CalDAV server can't hold up
  the page render — the same behaviour the RSS feeds already have. (#186)
- **The site-wide announcement banner has a cleaner background.** Its tone
  tint now sits on a solid surface instead of layering over the moving
  page background, so the full-width strip is one even color edge to edge
  rather than letting the scene show through and look muddy. The /status
  page's announcement cards are unchanged.

## [2.1.0] - 2026-07-18

### Added

- **You can now have more than one RSS card.** Add separate feed cards for
  topical sources — a News card and a Releases card, say — in Settings →
  Widgets → RSS feed, each with its own feeds, title, entry count and
  summaries setting, and place each one independently on the dashboard in
  the layout editor. Your existing single feed carries over unchanged as
  the first card. (#167)
- **The RSS card can show entry summaries.** Turn on **Show summaries** in
  Settings → Widgets → RSS feed to add a one-to-two-line snippet from each
  entry under its headline — always plain text, never raw HTML. Off (the
  default) keeps today's compact headline list. (#165)
- **Paste a site's home page and the RSS card finds its feed for you.**
  Finding a site's actual feed URL is the fiddly part of setting the card
  up; now the Test feed button, given an ordinary web page, reads the
  page's feed-autodiscovery links and offers the feed URL(s) as one-click
  fills. (#171)
- **Each feed URL in Settings now shows its fetch health.** Next to every
  URL row you'll see what the home page's own fetches last saw — "OK · 12
  entries · 3 min ago" or "HTTP 500 · 2 h ago" — so when one of several
  feeds quietly dies, you can tell which one and when. The Test feed
  button remains the on-demand fresh probe. (#168)
- **The RSS card now reads JSON Feed sources.** Sites that publish a
  `feed.json` (jsonfeed.org) instead of RSS or Atom work like any other
  feed — same merging, caching, and safety rules. The Test feed button
  recognizes them too. (#170)

### Changed

- **Feed refreshes now ask "anything new?" instead of re-downloading.**
  Cached feeds revalidate with ETag / If-Modified-Since, so hosts that
  support conditional requests answer an unchanged feed with a tiny 304
  instead of the full body — less bandwidth for you, politer to feed
  hosts that rate-limit heavy pollers. (#172)
- **A slow feed no longer stalls the home page.** When the RSS cache goes
  stale, the page now shows the cached entries immediately and refreshes
  them in the background — only the very first load after a restart waits
  on the network. Concurrent visitors share a single refresh per feed.
  (#166)
- **The RSS card no longer shows the same story twice.** When two of your
  feeds carry the same article (common with overlapping news sources), the
  duplicate is dropped and only the better-ranked copy stays — and the list
  still fills to your configured entry count. (#169)

## [2.0.5] - 2026-07-18

### Changed

- **The admin Settings tab now looks redesigned, not just reorganized.**
  2.0.4 restructured the tab but kept its old look; this release restyles
  it: real sliding toggle switches (filled with your accent color) replace
  the bare checkboxes, every dropdown gets a consistent chevron, each card
  opens with a proper title over a divider, field labels are heavier and
  easier to scan, the editable lists — feeds, search bangs, countdown
  dates, world clocks, extra disks — sit in their own bordered panels, and
  fields respond to hover. (#180)
- **The two card columns on wide screens now stay level.** Cards that share
  a row share a height, so a short card no longer leaves a hole in the page
  beside a tall neighbor — the imbalance that has dogged this tab since its
  first two-column layout. (#64, #180)

## [2.0.4] - 2026-07-17

### Changed

- **The admin Settings tab got a ground-up redesign** instead of a fifth
  round of patches. Settings are now grouped by what you're doing: **General**
  (site identity and default look), **Home layout**, **Widgets** (only what
  each home-page widget shows), a new **Monitoring** section for status
  checks and alerts, **Announcements** gathering the site-wide banner and the
  status page's notices in one place, and **Security**. Each section names
  itself with a short description, every card follows one consistent shape —
  a feature's on/off switch now always sits in its card header — and on wide
  screens cards lay out on a predictable two-column grid instead of a masonry
  flow that reshuffled as cards expanded. Old
  `?section=announcement` links keep working. (#180)

### Fixed

- Time-zone suggestions now appear for the World clocks zone fields (they
  previously only worked for the default time zone in General), and opening
  the General section no longer triggers a React hydration warning when the
  server and browser disagree on the time-zone list. (#180)

## [2.0.3] - 2026-07-17

### Security

- **The icon cache can no longer be driven to exhaust server memory.** To
  make the dashboard work offline, the app caches each service icon on the
  server the first time it's needed, and remembers which icon names the
  source didn't have so it doesn't re-request them on every page render. That
  "known-missing" list is now capped: a visitor firing off a stream of
  made-up icon names can no longer grow it without bound and push the server
  out of memory. Part of the security review of the features added in 2.0.0
  (status detail pages, the system-stats widget, and this offline icon
  cache). (#155)

## [2.0.2] - 2026-07-17

### Added

- **Incident notes on the outage log.** On a service's detail page, a
  signed-in admin can attach a short note to any recorded outage — "planned
  maintenance", "ISP fault" — right where the outage is listed, and every
  visitor who can see the service sees the note alongside the duration.
  Notes live with the recorded outage history (not the config file), so
  they survive restarts and follow the same 90-day window as the log
  itself. (#176)

### Changed

- **The README caught up with the app.** The feature list now covers the
  status detail pages with their response-time analytics and outage log,
  incident notes, status announcements, private apps and bookmarks, the
  world-clocks and system-stats widgets, the in-app help page, and the
  shared navigation strip; the configuration sample gained the status
  default range and an honest pointer to the settings sections it omits.
  (#179)

- **The help page is reorganized and brought current.** The admin material
  is grouped by task — content & search, monitoring, the home page,
  appearance & operations — instead of one long wall of cards, and a new
  "Getting around" card explains the navigation strip, the floating menu,
  and the header's status entry. The guide now covers this release's
  features too: exact outage times, incident notes, and the fully
  clickable status cards. (#178)

- **The whole service card on the status page is now clickable.** Anywhere
  on a card opens that service's detail page, not just its name — the card
  highlights under the pointer like the link it now is. The heartbeat strip
  keeps its own touch and keyboard interaction: tapping a pill still shows
  its readout instead of navigating. (#181)

- **The status page is easier to find from the home page.** The status
  glance in the header card now names its destination — a quiet
  "Uptime & outages" label at the end of the row — so it reads as the link
  it has always been instead of a bare status readout. (#177)

- **The outage log keeps exact times.** A completed outage is now recorded
  the moment the service recovers, with the exact start and end the checker
  observed, and stays that way for the full 90-day history window. Outage
  entries no longer degrade to hour-granular bounds with an "approximate"
  tag about 90 minutes after the outage ends; the tag now only appears on
  outages from before this version, which exist only as hourly tallies.
  (#175)

## [2.0.1] - 2026-07-17

### Changed

- **Security reports are now requested as GitHub issues.** The security
  policy asks reporters to file findings in the open issue tracker (with the
  `security` label) so triage and the fix stay in one visible place; GitHub's
  private reporting remains available for findings too sensitive to post
  publicly.

- **Navigation is consistent across the site.** Every page outside the home
  dashboard — weather, status and its detail pages, calendar, help, settings,
  and the admin portal — now opens with the same slim navigation strip: the
  dashboard link plus the site's pages, with the page you're on highlighted.
  Jumping between pages no longer means going home first or opening the
  corner menu, and each page's one-off back links are gone. The dashboard
  itself stays exactly as it was, and the floating corner menu still works
  everywhere. (#164)

- **Status page rows are calmer, especially during an outage.** The figures
  beside each uptime strip now show just the essentials — the uptime
  percentage with its average latency, and a short red "Down for 23m" while a
  service is out. The HTTP status codes and live check latency that used to
  crowd the row (and wrap onto extra lines mid-outage) moved to where the
  diagnosis lives: click the service's name for its detail page. (#174)

- **The weather hero's light now truly comes from the icon, and every
  condition got a realism pass.** The sun/moon glow is measured to the
  condition icon's actual position instead of a fixed corner offset, so it no
  longer pops out above the icon. Sunlight was redrawn: layered warm glow and
  soft, uneven light beams that shimmer and slowly turn — replacing the six
  rigid spokes that read as a pinwheel. Clouds are now flat-based cumulus
  shapes with brighter tops and shading that follows the light. Clear nights
  get a hazier layered moonglow and an occasional shooting star. Fog banks
  breathe vertically and pool along the bottom edge, and near snowflakes
  flutter more than the far sheet. Rain, splashes, and lightning keep their
  2.0.0 behavior. (#173)

- **The Add bookmark and Add application forms get more room on wide
  screens.** On the full-width admin page the form card no longer stays
  pinned at its narrow width; on displays 1280px and wider it grows a little
  so fields like URL have more breathing room. Smaller screens keep the
  previous size. (#161)

## [2.0.0] - 2026-07-16

### Changed

- **The admin settings page uses the full width of your screen.** Instead of a
  single narrow column stranded in the middle of a wide monitor, the settings
  cards now flow into two columns on a wide display (and the Themes tab shows
  three across), so far more is visible at once without scrolling. Narrow
  screens and phones are unchanged. (#161)

- **The weather page's hero effects got a realism pass.** Rain now falls as a
  layered field — a soft, slow sheet in the distance behind sharper, faster
  streaks up front — swaying with slowly gusting wind instead of a fixed
  slant, and drops near the front land as small splash rings at the card's
  bottom edge (storms gust harder; drizzle stays fine and splashless).
  Thunderstorms actually strike now: branched lightning with a glowing hot
  core forks down through the rain every few seconds — sometimes twice at
  once — and the whole card flickers with the flash. And
  the light now comes from where the light is: every glow radiates from
  behind the hero's condition icon at the top left, so on a clear day the sun
  icon is visibly the source of the warm glow and its slow-turning rays, a
  clear night glows moonlight from behind a moon icon — the icon itself now
  switches to a moon after dark — and cloud puffs take their highlight from
  the same corner. Visitors who prefer reduced motion keep a still frame, as
  before. (#160)

### Added

- **The server's weather can come from your own Open-Meteo.** Set
  `CTRLCENTER_WEATHER_API` to a self-hosted Open-Meteo instance and the
  server sends its weather requests there instead of the public API — handy
  for keeping traffic on your own network. (#160)

- **Every monitored service now has its own status detail page.** Click a
  service's name on the status page to open a deep-linkable view with a
  larger, three-times-finer uptime graph, a response-time chart over the same
  window, every range's uptime percentage side by side (each with its own
  "since …" note when the data doesn't reach back that far), an outage log —
  poll-exact for recent outages, hour-approximate for older ones, with the
  ongoing outage ticking live — and a read-only summary of how the check is
  configured. The service rows themselves stay lean; deeper analytics live
  here from now on. A service marked private shows its detail only to the
  admin — for anyone else the page doesn't exist. (#150)

- **Name-picked icons now work offline.** The server fetches each
  dashboard-icons icon once, keeps a copy in its data folder, and serves it
  locally from then on — so every icon your dashboard actually uses keeps
  rendering with no internet connection, and a CDN hiccup can no longer blank
  random icons. Visitors' browsers stop talking to the CDN entirely; only
  browsing the full set in the admin icon picker still needs a connection.
  Light/dark icon variants are cached the same way. (#128)

- **A System stats widget.** A new home-page card with a meter for each
  reading: CPU load, memory pressure, and how full your disks are, refreshed
  on every page load. The card says what it's measuring, because the two are
  genuinely different: in a container (the usual Docker install) it reports
  the container's own resources against its limits, while on a bare machine —
  or with the host's `/proc` mounted into the container (one read-only bind
  mount, see the README) — it reports the whole host. The app's data volume
  is always listed, and more disks can be added under Settings → Widgets →
  System stats. Like the other newer cards it ships hidden; switch it on in
  the home-page layout editor. (#153)

### Removed

- **Config settings retired during 1.9.x are removed — an older config file
  now upgrades itself.** The first start on 2.0.0 rewrites an out-of-date
  `config.yaml` to the current shape automatically: the old single-URL RSS
  setting becomes a one-entry feed list, and home-page layouts saved by much
  older versions (width presets, 12-column spans, the old below-card spacing
  value) become their modern equivalents. Before anything is rewritten, the
  untouched original is snapshotted to `config.yaml.bak` — the same safety net
  an import uses. Importing a backup exported by any earlier version keeps
  working too; it's upgraded the same way as it's restored. (#152)
- **The status history API's unused 7-day (`d7`) fields.** Deprecated in
  1.9.2, they're no longer part of the `/api/status/history` payload. The
  status page never displayed a 7-day window, so only external integrations
  reading that field are affected. (#152)

### Fixed

- **Adding several rows quickly in a settings list no longer loses some of
  them.** Clicking "+ Add" a few times in a row to line up entries — for a
  handful of world clocks, countdown dates, feed URLs, disks, bangs, or status
  announcements — could collapse those clicks into a single row, so it looked
  like the widget only accepted one. Every one of them now keeps all the rows
  you add. (#163)

- **A hand-edited countdown date can no longer break the whole dashboard.**
  Writing a countdown date in `config.yaml` without quotes
  (`date: 2026-09-01`) — the natural way to type one — made every page fail
  to load, because YAML treats the bare value as a timestamp rather than
  text. The date is now read back as the text you wrote. (#162)

- **A missing icon shows its letter fallback instead of a broken-image
  glyph.** When an icon failed to load before the page finished waking up,
  the browser's broken-image icon could stick in the tile; the fallback
  letter now takes over no matter when the failure happens. (#128)

- **Two admin changes saved at the same moment can no longer overwrite each
  other.** Edits arriving through different admin endpoints at once — say a
  settings autosave landing while an app edit saves — used to be guarded by
  separate write locks, so one save could clobber the other's change to the
  config file. All config writes now share a single queue. (#152)

## [1.9.9] - 2026-07-14

### Security

- **The calendar and uptime-alert credentials never leave the server.** The
  shared accessor behind every public page now strips the calendar's username
  and password and the alert webhook and SMTP details before the page is built,
  so they can't be exposed to a signed-out visitor — they stay server-side where
  the calendar fetch and outage notifications use them. (#157)
- **A stranger guessing your password can no longer lock you out of the admin
  login.** The global limit that guards against brute-force attempts now counts
  only failed logins, so the correct password always signs you in — even while
  someone else is hammering the form from elsewhere. (#158)
- **Uptime checks reject a malformed service address** (a host beginning with a
  dash) instead of handing it to the system `ping` command, closing a small
  hardening gap in the reachability probes. (#159)

## [1.9.8] - 2026-07-14

### Added

- **A precipitation reading on the weather page.** The full forecast's stat
  tiles now show the current precipitation amount in your selected units (mm or
  inches), next to the existing chance-of-precip figure — the reading was
  already being fetched but had never been displayed. (#156)

### Fixed

- **The hourly forecast strip fills the full width of its card.** On wide
  screens the next 24 hours now spread edge to edge instead of leaving empty
  space on the right; narrower screens still scroll the strip as before. (#156)

### Removed

- **The weather page's visibility tile,** so the stat grid keeps the same
  compact size now that the precipitation reading has taken a slot. (#156)

## [1.9.7] - 2026-07-12

### Changed

- **The app's segmented toggles are now one consistent control.** The status
  page's range picker, the appearance-mode and units switches, the uptime-check
  interval and default-range pickers, the announcement kind, and the theme
  builder's mode and accent switches all share a single implementation, so they
  look and behave the same everywhere. As a bonus, any of them now shows a
  read-only chip when a hand-edited config value matches none of the presets —
  the control never looks like nothing is selected. (#140)

- **More horizontal strips fade at a clipped edge.** The admin tab row and the
  hourly forecast strip now fade out on whichever side has more to scroll to —
  the same cue the theme builder's tabs already used — so it's clear there's
  more content just off-screen. (#143)

### Fixed

- **A confirmation dialog can't be accepted by the keypress that opened it.**
  Pressing Enter to commit an action that then asks you to confirm — for
  example renaming a bookmark category onto an existing one, which asks before
  merging — now reliably opens the dialog and waits for a deliberate response,
  instead of that same in-flight Enter occasionally approving it on its own.
  (#146)

- **Duplicate saved-theme names are pointed out.** If two saved themes share a
  name (which older versions allowed), the theme builder now nudges you to
  rename them, so saving a look under that name updates the theme you mean
  rather than silently recapturing into whichever one came first. (#144)

## [1.9.6] - 2026-07-12

### Added

- **A World Clocks widget.** A new home-page card that shows the current time
  in the time zones you follow — one row per zone with its live clock and its
  own local date, so a glance tells you it's already tomorrow in Tokyo. Add
  zones (each with an optional label; leave it blank to use the zone's city
  name) under Settings → Widgets → World clocks. Like the other newer cards it
  ships hidden, so switch it on in the home-page layout editor once it's set
  up. (#79)

### Changed

- **The RSS feed widget can follow several feeds at once.** Add more than one
  RSS or Atom URL under Settings → Widgets → RSS feed and the card shows a
  single list merged newest-first, with each entry labelled by its source so a
  combined list stays readable. A slow or unreachable feed no longer empties or
  delays the card — it shows whatever the reachable feeds returned. The entries
  count now caps the combined list, and the card title falls back to the first
  feed's own title. (#107)

- **The in-app Help page is clearer and up to date.** The layout-editor
  section is now a scannable list (and documents the UI-scale control), the
  RSS and new World Clocks cards are described, and a few stale details are
  corrected: icons are fetched from an online set (so they need internet), and
  a note reminds you that a backup file holds your calendar and SMTP
  credentials in clear text. (#131)

### Deprecated

- **The old single-feed RSS setting.** A dashboard that pointed the RSS widget
  at a single URL keeps working untouched — that URL is read as a one-entry
  feed list — but the setting is superseded by the new feed list and will be
  removed in 2.0.0, which migrates any remaining single-feed config
  automatically. (#107)

### Fixed

- **The clock/weather/status header card scales cleanly at every width.** In
  the range between a desktop and a phone — where the card widens to fill the
  screen — the weather and clock no longer fly to opposite edges across a
  sparse gap; the card's contents stay a balanced, centered cluster. The
  narrow desktop card and the phone layout are unchanged. (#154)

- **Card grids drop a column before tile names get cut off.** When an
  applications, favorites, or bookmarks card is set to show several cards per
  row (or on a wide default dashboard), the grid now steps down to fewer,
  wider tiles as the card narrows instead of holding the column count until
  names ellipsize to half a word. A multi-word name like "Network Attached
  Storage" wraps onto a second line rather than being clipped. The earlier
  1.9.5 fix moved this to measure the card's own width, but the steps still
  fired too late; each step now leaves noticeably more room. (#145)

## [1.9.5] - 2026-07-11

### Added

- **A saved theme can be promoted to the site theme.** Signed-in admins get a
  globe button on each saved theme in the theme builder: one click (behind a
  confirmation) makes that look — colors, design, scene, and font, in both
  light and dark — the default every visitor sees. The promotion is a copy,
  so editing the saved theme afterwards doesn't silently restyle the site,
  and visitors' own customizations still apply on top. The site default can
  now also carry separate light-mode accent colors, so a theme with
  different accents per mode promotes faithfully. (#142)

- **Bookmarks can be marked "Only show when logged in", just like apps.** The
  bookmark form gains the same checkbox apps got in 1.9.4, for links that
  shouldn't be advertised to every visitor — an internal wiki, a router's
  admin page, a billing portal. A private bookmark disappears from the home
  page and its search results for signed-out visitors, and a category whose
  bookmarks are all private disappears with them; filtering happens on the
  server, so nothing about the bookmark reaches a signed-out browser. (#149)

### Changed

- **The admin portal remembers where you are.** The active tab — and inside
  Settings, the active section — now lives in the page address, so a refresh
  no longer bounces you back to Applications, and a link like
  `/admin?tab=settings&section=widgets` opens exactly that view. Alongside
  that, three small admin fixes: a login lockout now says how long to wait
  ("Try again in 4 minutes") instead of just "later"; the password dialog
  opens with its first field focused and keeps Tab inside the dialog (the
  confirmation dialog traps Tab too); and removing a middle custom-bang or
  countdown row can no longer confuse the rows below it. (#132)

- **Admin Settings is a shorter, single-column layout.** The settings rail is
  down to five entries — General, Home layout, Widgets, Announcement, and
  Security — and each opens a single top-to-bottom column of cards at a
  comfortable reading width instead of a two-column shuffle. Everything that
  configures a home-page widget now lives under **Widgets**: the search engine
  and custom bangs, weather, calendar, RSS feed, notes, countdown, and the
  status row with its alerts and status-page announcements, all in one place.
  (#134)

### Fixed

- **App tile names no longer truncate to half a word.** A tile's name now
  wraps to a second line before it ellipsizes, and the card grid steps down
  to three and four columns a little later, so an app called "Password
  Manager" reads as "Password Manager" — not "Passw…" — at every width.
  (#145)

- **Editing an app or bookmark now reports the real reason a save failed.** When
  saving a change to an application, a bookmark, or a bookmark category's name
  couldn't be written for a reason other than the item being gone — a full disk,
  a permissions problem — the admin used to see a misleading "Not found" for an
  item that was plainly still in the list. These now surface a proper save
  error, and "Not found" is reserved for an item that genuinely no longer
  exists. (#148)

### Security

- **Private items are now filtered at one enforced chokepoint instead of
  per-page convention.** Public pages read their configuration through a
  single accessor that has already removed private apps and bookmarks (and
  never carries the admin credential), and a test pins the short list of
  server paths allowed to see the unfiltered data — so a future page or API
  can't accidentally leak a private item by forgetting a filter. No behavior
  changes today; this hardens the guarantee the private flag makes. (#147)

## [1.9.4] - 2026-07-10

### Added

- **Apps can be marked "Only show when logged in".** A new checkbox in the
  application form keeps private services — a router admin, a hypervisor, a
  backup UI — off the dashboard for anyone who isn't signed in. The app
  vanishes from the home page, its search results and bang, the status page,
  and the public status feeds; filtering happens on the server, so nothing
  about the app reaches a signed-out browser. Monitoring and alerts still
  cover it. (#133)

- **Bookmarks reorder by dragging, just like applications.** Grab the ⠿ grip on
  a bookmark to drag it into a new spot within its category, or grab a category
  heading's grip to reorder whole categories. The ▲ / ▼ arrows are still there
  for keyboard and touch. (#127)

- **Bookmark categories can be renamed in place.** A pencil button on each
  category heading in the admin Bookmarks tab turns it into a text box — rename
  the category and every bookmark in it moves across in one step, keeping its
  spot in the category order. Renaming a category to the name of an existing one
  merges the two after a quick confirm. (#130)

- **Importing a configuration now confirms first and keeps a safety copy.**
  Choosing a file to import opens a confirmation that spells out what the file
  holds — how many apps and bookmarks, and the dashboard title it will set —
  before anything is replaced, since an import swaps your whole configuration
  at once. And whatever was live is written to `config.yaml.bak`, beside the
  config file, right before the import, so a mistaken or unwanted import is
  recoverable. (#129)

### Fixed

- **Card grids now collapse based on the card's own width, not the window's.**
  1.9.3's extra column step still measured the browser window, so a widget
  narrower than the full page (or a dashboard with UI scale turned up) kept
  4 tiles across long after they'd become uncomfortably narrow, and each step
  arrived too late. Applications, bookmarks, and favorites grids now drop a
  column exactly when their own card would squeeze tiles below a comfortable
  width — whatever the widget's span, window size, or UI scale, and live as
  you resize a widget in the layout editor. (#145)

- **Selecting an application's URL no longer starts a drag.** In the admin
  applications list, dragging across a row's text with the mouse now selects
  it as expected; reordering happens only from the ⠿ grip. (#127)

## [1.9.3] - 2026-07-10

### Added

- **The site's default font can be set from the admin.** Settings → General →
  Appearance gains a Default font select — all 12 faces, each shown in its own
  typeface — plus a Light mode font for giving a separate light look its own
  face, mirroring how the light design and scene diverge. Previously the only
  way to change the font every visitor starts with was editing `font:` in
  `config.yaml` by hand. (#123)

- **Saved themes can now be updated, renamed, and moved between browsers.**
  Saving a look under a name you've already used offers to update that theme in
  place instead of quietly adding a second copy with the same name. Each saved
  theme has a pencil button to rename it without re-saving. And a new Export
  button downloads your saved themes as a file that an Import button on another
  browser (or after clearing this one) reads back in — duplicates are skipped,
  so re-importing the same file is safe. (#124)

### Fixed

- **Settings and theme-builder polish.** On a phone, the theme builder's tab
  row now fades out at an edge with more tabs to scroll to, so it's clear the
  row keeps going. The Appearance mode and Units toggles announce their active
  choice to screen readers instead of showing it by color alone. "Reset all
  settings" now says up front that your saved themes and favorites survive it.
  And a greeting name typed with stray spaces around it no longer keeps them.
  (#125)

- **Card grids no longer jump from 4 columns straight to 2.** Shrinking the
  window with a 4-across Applications (or bookmarks/favorites) widget now
  passes through a 3-column step on the way down, and 3-across grids reach
  their third column one breakpoint sooner. Columns collapse one at a time.
  (#138)

### Removed

- **The live "now" dot at the end of each heartbeat strip.** However it was
  drawn, a live marker inside the timeline read as part of the history it
  wasn't part of. The strip now shows history only; whether a service is down
  *right now* still shows three ways on the same row — the status dot, the
  red "Unreachable for …" detail, and the row's red tint. (#141)

## [1.9.2] - 2026-07-09

### Added

- **Announcements on the status page.** Tell your household about a maintenance
  window or an upcoming change right where they check whether things are up — a
  dedicated section at the top of `/status`, separate from the site-wide banner.
  Each notice takes a kind (maintenance, incident, or a general notice) that
  tints its card, a title, and a message in the same inline markdown. Give one
  an optional start and end and it schedules itself: it waits as "scheduled"
  until its window opens, shows while it's on, and disappears on its own once
  the end passes — all in each visitor's own time zone. The section shows even
  when status checks are turned off. Add them under Settings → Monitoring →
  Announcements. (#118)

- **The status page timeline is now reachable with a keyboard and a screen
  reader.** Each uptime heartbeat strip reads as a single control: it announces
  a spoken summary ("24h uptime timeline: 91.7% up, worst Jul 7, 5:54 – 6:42 PM
  at 0% up, currently up"), takes keyboard focus, and steps through its buckets
  with the arrow keys (Home/End jump to the ends) — the focused bucket shows a
  marker and its exact reading appears beside the strip. Tapping a bar on a
  touchscreen does the same, so the per-bucket detail is no longer a
  mouse-hover-only feature. (#116)

### Changed

- **The status page's figures column and live "now" marker are easier on the
  eyes.** 1.9.1 stacked up to four lines beside each service; the uptime %
  and its average latency now share one line ("100.0% · avg 22 ms"), so a
  healthy service reads as two. And the live marker at the end of each
  heartbeat strip is a small centered dot instead of another full-height
  pill — it no longer passes for a 31st history bar, and its outage pulse is
  a good deal calmer. A long outage's "Unreachable for 11h 23m" now wraps
  onto a second line instead of being cut off mid-number. All the underlying
  data is unchanged. (#137)

### Deprecated

- **The status history API's unused `d7` (7-day) fields.** The
  `/api/status/history` payload still carries a 7-day uptime and latency
  window that nothing in the app displays. They stay for now so existing
  integrations keep working, but they are deprecated and will be removed
  in 2.0.0. (#117)

### Fixed

- **Status indicators now respect reduced-motion and announce which range is
  selected.** The pulsing status dots — on the dashboard, the header status row,
  and every service on the status page — hold still for visitors who ask their
  system for reduced motion, keeping their solid up/down color. The status
  page's range toggle (1h/24h/30d/90d) and the admin interval and default-range
  toggles now tell a screen reader which option is active, instead of signaling
  it by color alone. (#116)
- **TCP and ping checks now work for apps with an IPv6-literal URL.** An app
  configured as `http://[::1]:8096` reported down for TCP and ICMP checks —
  the brackets URLs use to write an IPv6 address were being passed straight
  through to the connection/ping call, which doesn't understand them. Both
  check types now strip the brackets and reach the address correctly. (#136)
- **Status tooltips and timings now read honestly.** An offline app's dot now
  shows the HTTP code it saw ("Offline · HTTP 404") instead of a bare
  "Offline"; the status page's "Updated" line grows past minutes into hours
  and days ("2h ago", "3d ago") rather than "1440m ago"; and on the 24h and 1h
  views each timeline bar's tooltip labels the time range it covers ("Jul 7,
  5:54 – 6:42 PM") instead of a single instant, so a dip can be pinned to a
  real window. (#117)
- **The uptime check interval always shows the value it's set to.** A
  hand-edited interval that matched none of the 1/5/15-minute presets left the
  control looking like nothing was selected; it now surfaces the actual value
  (e.g. "30 min") as its own selected chip. (#117)
- **Failed status-history recording is now logged.** When the background poller
  can't read its config or write the history file, it leaves a warning in the
  server log instead of failing silently, so a stalled uptime history is
  traceable. (#117)

## [1.9.1] - 2026-07-08

### Added

- **Alert channels can be tested with one click.** A "Send test alert" button
  in Settings → Monitoring pushes a test notification through the real
  webhook and email delivery paths and reports each channel's outcome
  separately — so a typo'd webhook URL or a wrong SMTP port shows up now,
  not during your next outage. (#111)
- **The status page now tracks response times.** Every check's round-trip
  time is recorded into the uptime history: each service shows its average
  latency for the selected range next to the uptime %, and the timeline
  bars carry per-bucket averages in their tooltips — a service that's up
  but getting slower is visible before it breaks. Existing history files
  carry over untouched (they just have no latency until now). (#115)
- **Uptime percentages now say how much data backs them.** When a service's
  recorded history covers materially less than the selected range — a
  freshly added app showing "100.0%" over 90 days — a small "since Jul 4"
  note under the figure says how far back the data really goes. (#112)
- **Active outages are now visible at a glance.** Down services say how long
  they've been down ("Unreachable for 23m", with the exact start time on
  hover) — and it survives server restarts. Every heartbeat strip also ends
  in a live "now" pill fed by the latest check, pulsing red during an
  outage, so "down right now" shows at every time range even when a long
  range's averaging would wash a fresh outage green. (#113)

### Changed

- **The DNS check now tests the server, not just the name.** A DNS check
  sends a real query to the app's host and counts it up when it answers —
  "is my Pi-hole actually resolving?" — instead of only checking that the
  host's own name resolves somewhere. Resolvers on a nonstandard port get a
  Port field in the app form. (#114)

### Fixed

- **Servers that mishandle HEAD requests no longer read as down.** Status
  checks retry with a full GET when a server rejects the lightweight HEAD
  probe (a 400/403 answer, a dropped connection, …), so services that work
  fine in a browser stop showing false outages. (#114)

## [1.9.0] - 2026-07-08

### Added

- **The layout editor can undo mistakes and start over.** Ctrl+Z (or the new
  Undo button in the edit toolbar) takes back your last change one step at a
  time — a mis-drag no longer forces a full Revert — and a new Reset button
  restores the stock arrangement, UI scale and card spacing (after asking
  first), so a regretted layout is never permanent. (#101)
- **The space above the first row of widgets is now adjustable.** A "Top gap"
  stepper in the edit toolbar tunes the air between the top of the page and
  the first widget (0–160px) — dense dashboards no longer have to live with
  the fixed padding. The default matches the old spacing exactly, so existing
  dashboards don't shift, and small screens cap the value at the old 48px so
  a roomy desktop setting doesn't waste phone space. (#106)

### Fixed

- **A sized header card no longer clips its status row on phones.** An
  explicit card height is tuned against the desktop layout; below the
  large-screen breakpoint the header card's contents stack taller and the
  fixed height silently cropped the status row (a sized greeting could clip
  the same way). Heights now apply on large screens only for cards that
  center their content — scrolling widgets (notes, feeds, lists) keep their
  height everywhere, since they scroll instead of clipping. (#105)
- **The header card now degrades gracefully as its pieces are toggled off.**
  With weather (or the clock) disabled, the lone remaining block used to hug
  the left edge with a slab of dead space beside it; it now centers. With
  only status checks left, the card renders as the proper standalone status
  pill instead of a bare sliver. The layout editor's tray also points out
  the separate Clock, Weather and Status widgets as an alternative to the
  combined card. (#105)
- **The layout editor's controls now work for touch and keyboard, not just a
  mouse.** The −/+ steppers auto-repeat while held, so walking a width across
  the grid or a height through its range no longer takes dozens of taps. The
  resize handles are real sliders: focusable, arrow-key operable (Home/End
  jump the range, Delete returns a height to Auto) instead of carrying a
  slider role they didn't honor. On touch screens the move arrows, steppers
  and resize handles grow to comfortable target sizes — the move buttons are
  the only way to reorder by touch and were barely 16px tall. The editor's
  tiny labels and badges also got a contrast bump. (#102)

### Changed

- **The edit toolbar's steppers now carry labels.** "Scale", "Card gap" and
  "Top gap" are written right on the controls instead of hiding in hover
  tooltips that touch screens never see. (#104, #106)
- **Layout editor paper cuts smoothed over.** Dragging a card over a
  full-width card now shows the insertion bar above or below it, instead of a
  vertical bar that wrongly promised a side-by-side insert. The Fill button
  no longer pops in and out while you drag-resize, and narrow cards tuck
  their height stepper into the More menu, so the control strip stops
  reflowing mid-gesture. The move arrows now say — and on large screens
  show — "earlier/later" (◀ ▶) to match how side-by-side cards actually
  move. The width stepper explains itself in plain words ("8 of 24 columns")
  and is dimmed on screens where widths don't apply. And Escape closes an
  open More menu, then exits edit mode just like Done. (#104)

## [1.8.5] - 2026-07-08

### Added

- **Set your weather location by searching for a city.** The Preferences card
  now has a city search next to "Use my location", so you can pick any city
  by name — the only way to personalize weather on plain-HTTP installs, where
  device geolocation isn't available (the error message even said to "set it
  manually", but there was no way to). A Reset button returns to the site
  default once you've set your own. (#122)

### Fixed

- **Destructive settings actions now ask first.** "Reset all settings",
  "Reset theme", deleting a saved theme, and resetting an edited theme in the
  admin portal all fired instantly with no way back — one stray click could
  discard a look you'd just spent time building. Each now shows a
  confirmation. The delete button on saved themes is also visible all the
  time instead of only on hover, so themes can finally be deleted on phones
  and tablets. (#121)
- **The layout editor now shows the page as visitors will see it.** Hidden and
  empty widgets used to occupy full-size cells while editing, so the editor's
  rows never matched the live page (on a fresh install the edit view was more
  than twice the page's real height). They now collapse into a "Not on the
  live page" tray below the grid — hidden widgets can be shown from there to
  place them, and empty ones say what would give them content — so the grid
  you arrange is exactly the grid visitors get. (#98)
- **Dragging a card no longer smears a text selection.** In the layout editor,
  grabbing a card's body used to sweep a blue selection across its labels and
  content instead of doing anything useful. Text selection is off while
  editing, and a card can now be dragged by its whole title row — not just the
  small ⠿ grip, which also got easier to see. (#99)
- **The per-card More menu closes like every other menu.** It now closes when
  you click anywhere else or press Escape, instead of staying open until you
  clicked its own button again — so menus no longer pile up and cover the
  card next door. (#100)
- **Service names no longer get cut off on phones.** The status page reserved
  a fixed-width column for the uptime figures at every screen size, squeezing
  names on small screens down to stubs like "Home A…". On phones the figures
  now sit beside the heartbeat strip on its own line and the name gets the
  full width; desktop keeps the aligned columns. (#110)
- **The status page's 1h view no longer shows false gaps.** With the default
  5-minute check interval the hourly timeline used to render an alternating
  comb of filled and empty pills that looked like flapping. Each check now
  counts until the next one runs, so the strip reads continuously at any
  interval — while a genuinely stalled poller still shows a gap. (#108)

## [1.8.4] - 2026-07-07

### Fixed

- **Edits made just before leaving a page are no longer lost.** Autosaved
  forms (the admin settings, theme overrides, and the layout editor) wait a
  moment before writing. Making a change and immediately navigating away —
  or closing the tab — used to drop that last edit silently, sometimes while
  the status still read "Saving…". The pending change is now saved on the way
  out. (#103)
- **Applying a saved theme now switches everything at once.** Clicking a saved
  theme applied its colors immediately but kept the previous design, scene
  styling, and font until you toggled the appearance mode or reloaded the
  page. The design, scene, and font now switch the moment the theme is
  applied. (#120)
- **Saving a theme now works on plain-HTTP deployments.** On a server reached
  over plain HTTP (a NAS or home-lab IP, the common self-hosted setup), the
  theme builder's Save button silently did nothing — the id generator it used
  only exists on HTTPS/localhost. Saving now works everywhere, and if the
  browser genuinely can't persist the theme (blocked storage, private mode),
  the builder says so instead of staying silent. (#119)
- **Deleting an app or bookmark now reports failure honestly.** When a delete
  failed (server error, dropped connection, or a session signed out elsewhere),
  the admin page still removed the row and said "deleted" — and the item
  quietly reappeared on the next reload. The row now stays put and the actual
  error is shown, matching how saving and reordering already behave. (#126)
- **Keyword status checks no longer buffer huge responses.** A keyword check
  pointed at a very large response (say, a download link instead of a landing
  page) used to load the entire body into memory on every poll. Bodies are now
  capped at 2 MB, and a page whose keyword can't be verified within the cap
  counts as down. (#109)

## [1.8.3] - 2026-07-03

### Changed

- **Server-side logging.** Failures that used to be silent — a timed-out or
  unreachable weather/RSS/calendar fetch, a rejected or undelivered alert — are
  now logged to the container's output so problems are easier to trace. Set the
  verbosity with the `LOG_LEVEL` environment variable (`debug`, `info`, `warn`,
  `error`; default `info`). (#97)

### Fixed

- **The page no longer hangs when weather is slow.** Weather requests are now
  time-boxed, and the home page fetches weather, the calendar, and the RSS feed
  at the same time instead of one after another — so an unresponsive weather
  service can't stall the whole page. The weather widget just fills in once it's
  reachable. (#96)

## [1.8.2] - 2026-07-03

### Changed

- **More room on large screens.** The page now uses up to 1440px of width
  (was 1280px), so the dashboard and every other page make better use of a big
  display while staying centered. Tablet and mobile layouts are unchanged. (#94)
- **Tidier admin Settings.** The Settings sections are grouped into fewer entries
  (Appearance folds into General, the content widgets share one Widgets section,
  and Status + Alerts share Monitoring), and each section now fills the width
  instead of sitting in a narrow column with empty space beside it. (#95)

### Fixed

- **The status heartbeats now line up across every service.** Each service's
  uptime strip starts and ends in the same place regardless of how wide its
  uptime figure or status text is, and the pills have a touch more space between
  them so the strip reads less crammed. (#93)

## [1.8.1] - 2026-07-03

### Fixed

- **The layout editor now shows exactly what the live page will look like.**
  Cards pack up their columns while you arrange them — the same way they do on
  the live page — and they stay in the order you place them instead of
  reshuffling as you make small changes. No more tuning the layout and getting a
  different result after you hit Done. (#92)
- **Space a card on any side, not just below.** The per-card spacing control now
  adds room above, below, or beside a card (for cards that share a row), so you
  can separate sections in the direction you actually need. Spacing you set in an
  earlier version is kept as space below the card. (#92)

### Changed

- **Resize cards by dragging their edges.** Drag a card's right edge to set its
  width and its bottom edge to set its height, right on the dashboard — the
  steppers are still there for precise, keyboard-friendly adjustments. The
  less-used controls (per-side spacing, cards-per-row, heading on/off) now live
  behind a tidy **More** menu on each card, so the editor is far less cluttered.
  (#92)

## [1.8.0] - 2026-07-03

### Added

- **Set any card's height.** The layout editor's height control now sets how
  tall a card actually is — on every widget, not just the content cards. Make a
  card taller than its content to give it presence (the greeting and header card
  center in it), or shorter so a long list scrolls inside. (#90)
- **Control the spacing.** A spacing stepper in the edit toolbar sets the
  vertical gap between all cards, and a per-widget space-below stepper adds extra
  padding beneath a specific card — so you can space the dashboard the way you
  want. (#90)
- **Bolder status heartbeat.** The uptime timeline now draws 30 wider pills per
  range instead of 60, filling the same strip — easier to read at a glance. (#91)

### Fixed

- **The header follows its old layout again.** After the vertical-packing change
  in 1.7.0 the greeting was pinned to the top instead of centering beside the
  header card. Giving the header widgets a height now centers their content, and
  the packing respects the new height and spacing controls. (#90)

## [1.7.0] - 2026-07-03

### Added

- **Announcement banner.** A purpose-built banner across the top of every page
  for notices, maintenance windows, or a heads-up for the household — turn it on
  in admin Settings → Announcement, write the message (safe inline **bold**,
  *italic* and [links](https://…)), pick a tone (info, warning, success, or your
  accent), and optionally let visitors dismiss it (it returns when you change
  the message). No more repurposing the Notes card. (#89)
- **Fill dead space in the layout editor.** When a widget doesn't reach the end
  of its row, a **Fill** button widens it to close the gap — and any space still
  left over is now backfilled automatically by the next card that fits, so
  partial rows no longer strand empty columns. (#86)
- **Per-widget section-label toggle.** Each titled section (Applications,
  Bookmarks, Favorites, Calendar, Notes, RSS feed, Countdown) gains a
  **Label on/off** control in the layout editor to hide its heading while
  keeping the card itself. (#86)
- **Cards pack up the columns.** The dashboard now packs vertically like a
  masonry board — a short card rises into the empty space beside a taller
  neighbour instead of leaving a ragged gap — so mixed-width layouts stay tight.
  (#87)
- **Per-widget height cap.** Content cards (Applications, Bookmarks, Favorites,
  Calendar, Notes, RSS feed, Countdown) take a max-height control in the layout
  editor, so a long list becomes a compact card that scrolls inside instead of
  running the full length of its content — pair it with the width to size a
  widget into any rectangle. (#88)

### Changed

- **Consistent status timeline.** The uptime heartbeat now sits inline in each
  service's row (beside the uptime figure) and draws the same number of
  equally-sized pills for every range, so the strip keeps its size when you
  switch between 1h, 24h, 30d and 90d — only the data underneath changes,
  instead of the bar stretching or shrinking per range. (#85)

## [1.6.0] - 2026-07-02

### Added

- **A Countdown widget.** Labeled dates shown as "in N days" rows — domain
  renewals, birthdays, deadlines — managed in admin Settings → Countdown.
  Days count in each visitor's own time zone; today and tomorrow get an
  accent chip, past dates dim and sink below upcoming ones. Ships hidden.
  (#79)
- **An RSS feed widget.** Show the latest headlines from any RSS or Atom feed
  on the home page. Configure the URL and entry count in admin Settings → RSS
  feed (with a Test feed button), and show the card from the layout editor.
  Entries are fetched server-side and cached for a few minutes; only safe
  http(s) links are rendered. Ships hidden. (#79)
- **A Notes widget.** A free-form card for the home page — reminders, runbook
  snippets, a message for the household — written in admin Settings → Notes
  using a safe markdown subset (headings, bold/italic, links, lists, quotes,
  code blocks). Raw HTML is displayed as text, never rendered. Ships hidden;
  show it from the home-page layout editor. (#79)
- **Living weather hero.** The weather page's hero now plays a subtle
  animated effect matching the current conditions — falling rain or snow,
  storm flashes of lightning, rolling fog, drifting clouds, a warm sun glow
  by day or twinkling stars at night. Effects respect the reduced-motion
  preference by rendering a single still frame.

### Changed

- **Consistent status heartbeat pills.** The uptime timeline on the status
  page now draws the same slim rounded pill for every time range, anchored to
  the right edge so "now" stays put when switching ranges — instead of bars
  stretching into wide blocks on the shorter ranges.

## [1.5.0] - 2026-07-02

### Added

- **A Stone palette.** A fairly neutral warm-gray palette — greige surfaces
  with muted stone accents — joins Mono at the neutral end of the preset row
  (21 palettes in all).
- **Six new designs.** Aura (borderless, haloed in accent glow), Emboss
  (soft-raised from the page), Carve (recessed, pressed into the page), Stripe
  (crisp card with an accent top bar), Sketch (hand-drawn dashed outlines) and
  Console (terminal panel with an accent edge) — 18 designs in all.
- **Two new scenes.** Petals (cherry-blossom petals adrift on the breeze) and
  Comets (shooting stars with fading trails) — 18 scenes in all. The Bloom
  theme now drifts Petals through its rose-and-violet look instead of Nebula.
- **Six new fonts.** Outfit, Space Grotesk, Manrope, Rubik, Playfair Display
  and Quicksand — 12 typefaces in all.

### Changed

- **Light and dark accents are now independent.** The accent gradient set in
  the theme builder applies only to the mode being edited, so each mode can
  carry its own accent. An accent saved before this release keeps applying to
  both modes until changed.
- **Buttons now follow the active design's personality.** Button corner
  rounding is its own design token, separate from the card radius — square on
  Bold and Console, pills on Soft and Clay — instead of one fixed rounding
  everywhere. Existing designs also got small polish tweaks: a heavier Frost
  fill and sheen, and a richer Gradient accent wash.
- **The Admin portal is easier to reach and quieter to look at.** It's now in
  the floating navigation menu on every page, and the button on the Settings
  page uses the standard quiet button style instead of the loud accent fill,
  so it sits cohesively with the rest of the theme.
- **Backups now include your uploaded icons.** Export bundles the uploaded
  icon files into the single JSON backup and Import restores them, so a config
  moved to a new instance keeps its custom icons instead of showing broken
  images. Backups made before this release still import as before. (#72)

### Fixed

- **The admin tab row no longer overflows the page on phones.** At narrow
  widths the row scrolls within itself instead of forcing the whole page
  sideways and cutting off content. (#74)
- **The Settings page no longer throws a hydration error.** The time-zone
  suggestion list is now filled in after load — the server's and the
  browser's time-zone databases can differ, so rendering it server-side
  guaranteed a mismatch that made React re-render the page. (#84)

## [1.4.1] - 2026-07-02

### Changed

- **The theme builder was redesigned around tabs.** Themes, Colors, Design,
  Scene and Font each get their own tab instead of one long stack of grids,
  with the light/dark Editing switch always visible in the header and the
  save/reset actions in a footer. The colors tab now makes the moving parts
  clear: palette swatches show their dark and light halves (picking one
  recolors both modes), the surface pickers are labelled as editing only the
  current mode, and the accent is edited on the gradient itself — a bar with
  a color well at each end, plus a Solid toggle for single-color accents.

## [1.4.0] - 2026-07-02

### Added

- **Seven new scenes.** Horizon (a retro sun sinking to a glowing horizon),
  Orbit (orbital rings with wandering planets), Peaks (layered mountain
  ridgelines), Rain (gentle falling accent streaks), Fireflies (wandering,
  softly pulsing lights), Blueprint (drafting-paper grid with construction
  marks) and Prisms (drifting translucent geometric shards) — 16 scenes in
  all. (#80, #81)
- **Four new palettes.** Terracotta, Citrus, Everforest and Cobalt round the
  preset row out to 20. (#82)

### Changed

- **Palette presets now apply to both modes at once.** A palette is a cohesive
  light + dark pair; picking one used to restyle only the mode being edited
  (while still changing the shared accent), leaving the other mode a mismatch
  of two palettes. Swatches now show the full palette — surface, ink and
  accent — instead of just the accent gradient. (#82)
- **The Glow, Vortex and Mesh scenes were retired** (all three were soft
  gradient washes that Aurora and Nebula already cover). Saved references —
  visitor choices, admin defaults, theme-pack overrides — fall back to Aurora;
  the Daybreak, Singularity and Frostbite packs re-point to Horizon, Orbit and
  Peaks. (#80)

### Fixed

- **The Save (theme builder) and Admin portal (settings) buttons** now use the
  app's canonical button recipe instead of one-off styles, and the decorative
  arrow is gone from the Admin portal link. (#83)
- A stored admin default theme referencing a retired design/scene id now
  coerces to the default instead of failing the whole config load. (#80)

- **Cards-per-row control for the Applications, Bookmarks and Favorites
  widgets.** Each gets a second stepper in the layout editor that forces how
  many cards sit side by side (1–4) instead of the automatic span-derived
  split; an **Auto** button returns to the old behavior. Overrides still
  collapse responsively on small screens. (#75)
- **A site-wide UI scale.** A stepper in the layout editor's toolbar (70–150%,
  in 5% steps) resizes every element uniformly — text, paddings, cards — with
  live feedback while editing. Rendered server-side, so pages load at the saved
  scale with no flash. (#76)

### Changed

- **The widget grid doubles from 12 to 24 columns** for finer widget sizing.
  Saved layouts migrate automatically on their next load/save (spans double
  onto the new grid; a `columns` marker in the stored layout keeps the
  migration one-shot), and pre-1.3 `width` layouts still load too. (#77)
- **The clock/weather/status cards now adapt to their grid cell.** The
  combined header card (and the standalone clock/weather widgets) fill their
  cell, so resizing them in the editor is actually visible; the time/weather
  row sits side by side when the cell is wide and stacks vertically when it's
  narrow, instead of clipping. (#78)

## [1.3.0] - 2026-07-01

### Added

- **A drag-and-drop home-page layout editor.** Signed-in admins get an **Edit
  layout** entry in the floating corner menu (or the **Arrange the home page**
  link in admin Settings → Layout) that turns the home page itself into the
  editor: drag widgets to reorder, resize them with a 1–12 column stepper, and
  show or hide anything in place. Changes autosave, **Revert** restores the
  arrangement you entered with, and every control is a real button, so the
  editor is keyboard- and touch-friendly — mouse drag is just a shortcut.
- **A 12-column widget grid.** The dashboard grid doubles from 6 to 12 columns
  for much finer widget sizing; rows still pack automatically with
  content-driven heights.
- **The header is now widgets.** The greeting and the clock/weather/status
  card are placeable like everything else — and the combined card can be
  swapped for separate **clock**, **weather**, and **status** widgets (hidden
  by default) for a fully custom top row.

### Changed

- **The admin Settings tab was redesigned around a section nav rail** (a
  sticky list on desktop, wrapping pills on mobile) showing one focused
  section at a time, with the old "Dashboard" grab-bag split into proper
  Search and Status sections.
- **Admin Settings → Layout → Arrangement moved to the home page.** The
  settings list is replaced by a link to the on-page editor; the visibility
  checkboxes remain and now drive the same per-widget `hidden` flags the
  editor uses.
- Saved layouts from earlier versions (`width: full|twoThirds|half|third`)
  still load, render identically, and migrate to the new `span` shape on the
  next save; old config exports import cleanly. On tablet widths (below the
  large breakpoint) the greeting and header card now stack vertically — the
  grid packs side-by-side from the large breakpoint up.

## [1.2.2] - 2026-07-01

### Added

- **Two-thirds and one-third section widths.** Admin **Settings → Layout →
  Arrangement** now offers two-thirds and one-third widths alongside full and
  half, so up to three dashboard sections can share a row (for example
  Applications at two-thirds beside Bookmarks at one-third).

### Changed

- **The Help page is now full-width**, matching the other pages, with a
  three-column card layout on wide screens. Its copy was also tightened and
  reworked for easier reading.
- **Applications and Favorites reflow to match their column width.** They show
  three cards across at full width and one per row once the column is half-width
  or narrower, the same way Bookmarks already stack.
- **The navigation menu labels the status page "Service Status"** for clarity;
  it continues to list only the pages for features the admin has enabled.
- **Accent buttons restyled.** Buttons that used the accent gradient now fill
  with the primary accent color and light up a secondary-accent border on hover,
  rather than showing a static two-color gradient.

## [1.2.1] - 2026-07-01

### Changed

- **Navigate from anywhere.** The floating corner button is now a menu linking to
  every enabled page — Dashboard, Weather, Status, Calendar, Help, Settings — so
  you can move between them without returning to the dashboard first, and the Help
  page is reachable from every page (not just Settings). The admin toggle is now
  labelled "Floating navigation menu".

### Fixed

- The home calendar widget now uses the same section title as the other widgets,
  so it no longer looks out of place when set to half-width.
- At half-width, the Bookmarks section shows one category per row instead of
  squeezing two into a narrow column.
- The **/calendar** month view now fills the page width instead of being capped
  to a narrow column.

## [1.2.0] - 2026-07-01

### Added

- **Arrange the home page.** Admin **Settings → Layout → Arrangement** now lets you
  reorder the dashboard sections (search, calendar, favorites, apps, bookmarks) and
  set each to full- or half-width — two half-width sections in a row sit side by
  side. Visibility toggles are unchanged, and the default arrangement matches the
  previous fixed layout.
- **A month view for the calendar.** The **/calendar** page now opens on a month
  grid, with a Month/Agenda switch to fall back to the upcoming-events list.
  Recurring events fill each day and everything shows in each visitor's own time
  zone, with prev/next month navigation. The home calendar widget can be switched
  from the agenda to a compact month calendar (that links through to the full
  page) via **admin Settings → Calendar → Home widget view**; the agenda stays
  the default there.

### Changed

- **The Help page is now a full guide.** What was a quick overview is now a
  comprehensive reference: visitor cards for search, `!bang` shortcuts,
  favorites, per-visitor preferences, the theme builder, the extra pages,
  privacy, and installing as a PWA — plus a much deeper **For admins** section
  covering apps/bookmarks/icons, the search engine and custom bangs, uptime
  monitoring, alerts, the calendar feed, home-page components, the themes
  editor, config backup, passwords, and deployment.

## [1.1.4] - 2026-07-01

### Security

- **The admin password is no longer part of config export/import.** Exporting a
  backup from the admin portal previously included the stored password hash and
  salt; it's now stripped from the download. Importing a config no longer
  changes the password either — the on-disk credential is always preserved, so
  restoring an older or hand-made backup can't silently wipe it and drop the
  instance to passwordless. Password changes still go only through the admin
  Change Password flow.
- **Hardened the pre-paint theme script against HTML injection.** The inline
  theme script now HTML-escapes the serialized theme, so a crafted theme
  `preset`/`presetLight` value (settable through the settings API or an imported
  backup) can't break out of the `<script>` tag and inject markup into the pages
  served to every visitor.

### Changed

- **/help gained a For-admins section.** The help page is now split into "For
  everyone" and "For admins", with a new **Deployment & security** card that
  documents running behind a reverse proxy and setting `TRUSTED_PROXY_HOPS=0`
  when the app is exposed directly, so a spoofed `X-Forwarded-For` can't slip
  past the per-IP login throttle. (#36)

## [1.1.3] - 2026-06-30

### Added

- **An in-app Help page.** A new **/help** page (alongside /weather, /status and
  /calendar) documents how to use ctrlcenter — search and keyboard shortcuts,
  `!bang` shortcuts (built-ins plus app-name/subtitle/custom bangs), pinning
  favorites, the extra pages, per-visitor personalization, and a pointer to the
  admin portal and README. Linked from **/settings** (reachable via the gear on
  every page). (#71)
- **Calendar: hide the home card when nothing's coming up.** A new **Hide when
  no upcoming events** toggle in the Calendar settings drops the home-page
  "Upcoming" card entirely when the agenda is empty (default off, so the
  always-visible empty state from 1.1.2 is unchanged). The /calendar page still
  shows its own empty state. (#68)
- **Search bangs now also match app subtitles.** Alongside the auto-generated
  `!appname` shortcuts, each app's subtitle becomes an alias (e.g. an app named
  "Jellyfin" with subtitle "Media" also answers to `!media`). App names always
  win a slug collision with another app's subtitle. (#70)

### Changed

- **The search bar sits above the calendar** on the home page — it's now the
  first thing under the header. The agenda card tucks in just below it and steps
  aside during an active search so results stay next to the input. (#69)
- **Admin Settings columns balance themselves.** The two-column layout now flows
  its cards into balancing masonry columns, so enabling or disabling any section
  keeps the columns roughly even instead of stranding one short. (#64)

## [1.1.2] - 2026-06-30

### Changed

- **The agenda is now discoverable.** A dedicated **/calendar** page (like
  /weather and /status) shows the full agenda; the home "Upcoming" card links to
  it and shows "No upcoming events" instead of vanishing when the feed is empty;
  and the admin Calendar settings gained a **Test feed** button that reports
  whether the feed is reachable and how many upcoming events it has. (#65)
- **Webhook and email alerts are independent channels.** The webhook now has its
  own enable toggle, symmetric with email, under the master Alerts switch — so
  email can be used on its own without configuring a webhook. (#61)
- **Alert emails are HTML-formatted** with a configurable **subject** template
  (`{service}` / `{status}` variables; blank uses the default). (#66)

### Security

- **Capped the calendar fetch response size** (5 MB) so a huge or malicious feed
  can't exhaust server memory — the fetch is reachable from anonymous page loads.
  (#67)
- Bounded sharp's decoded input pixels and squared output size on icon upload,
  added CR/LF sanitization to the templated email subject, and warn in the admin
  when a private calendar URL is plain http (credentials sent in cleartext). (#67)

## [1.1.1] - 2026-06-30

### Added

- **Private calendars (CalDAV/WebDAV).** The agenda can now read a password-
  protected calendar — paste a Nextcloud (or ownCloud/Radicale/Baikal) DAV
  calendar URL with an optional username + app-password. A bare collection URL is
  fetched via its `?export` ICS endpoint. The password can instead come from the
  `CTRLCENTER_CALDAV_PASS` env var. (#62)

### Changed

- **Webhook and email alerts are now clearly independent channels.** The Alerts
  settings present the webhook (optional — leave the URL blank to skip) and email
  (its own toggle) as separate channels under one master switch, so you can use
  email alone without configuring a webhook. (#61)
- **The floating settings button now appears on the weather and status pages**,
  not just the home page, so visitors can reach their settings from anywhere.
  (#63)

### Fixed

- **The header time/weather card no longer stretches across the page.** A 1.1.0
  change moved its class into a template literal, which made Tailwind drop the
  `sm:w-auto` rule, so the card fell back to full width; it's content-width again.
  (#59)
- **Uploaded icons keep their aspect ratio.** A non-square image (e.g. a wide
  wordmark used as the favicon) is now centered on a square transparent canvas on
  upload, so it isn't stretched in the browser tab or PWA. (#60)
- **The admin Settings columns are balanced again** — the Layout section moved to
  the left column, so the two columns are even rather than lopsided. (#64)

## [1.1.0] - 2026-06-30

### Added

- **Uptime alerts.** With service status checks on, the background poller can now
  notify you as a service goes **down** or **recovers** — to a **webhook**
  (generic JSON, Discord, Slack, or ntfy) and/or by **email** over SMTP (works
  with SMTP2GO, Gmail, Fastmail, or any relay; the password can come from a
  `CTRLCENTER_SMTP_PASS` env var so it stays out of the config file).
  Flap-dampening **confirmations** require a few consecutive failed checks before
  declaring an app down, and a restart won't re-alert one that was already down.
  Configure it under admin → Alerts. (#50, #56)
- **Search bangs.** Start a query with `!` to jump straight out: built-ins
  (`!gh`, `!yt`, `!w`, `!npm`, `!maps`, `!so`, `!g`, …), your own custom bangs
  (admin → Search), and an auto-bang for every app, so `!plex` opens Plex. An
  unrecognized bang falls back to a web search. (#51)
- **Favorites.** Pin your most-used apps to a Favorites row at the top of the
  dashboard. Per-visitor, stored in the browser, no account needed. (#52)
- **Agenda widget.** A new **Upcoming** card shows the next few events from any
  published iCal (`.ics`) URL — a Google Calendar secret address, Fastmail,
  Nextcloud, and the like. Recurring events (daily/weekly/monthly, honoring
  EXDATE cancellations and per-instance overrides) are expanded over the coming
  weeks, and times render in each visitor's own time zone. Configure it under
  admin → Calendar. (#53, #54, #55)
- **Show or hide home-page components.** A new admin **Layout** section toggles
  individual parts of the home page on or off — greeting, date/clock, search,
  applications, bookmarks, the favorites row, and the floating settings button —
  alongside the existing weather, status, and agenda toggles. (#57)

### Fixed

- **The favicon icon picker no longer hides behind other settings cards.** Its
  overlay was trapped in the General card's stacking context (a side effect of
  the card's `backdrop-filter`); it now renders through a portal so it sits above
  everything. (#58)

## [1.0.2] - 2026-06-30

### Changed

- **Scene backdrops read richer in light mode.** The accent-driven scenes
  (Aurora, Nebula, Rays, …) now deepen and saturate their colours on light
  surfaces — from the first paint, via the no-flash script — so they land as a
  colour burst instead of washing out. Dark mode is unchanged.
- **The secondary accent colour is now actually used.** The end colour of a
  two-tone accent gradient barely showed; it now colours the section labels
  (bookmark group headers, drawn as a from→to gradient) and adds a second layer
  to the card hover glow, so both accent colours read across the dashboard. (#47)
- **One consistent "Back to dashboard" control on every page.** Settings,
  weather, status, and admin shared differently-worded back links and the admin
  login had none; they now use the same control, and the login screen finally has
  a way home. (#46)

### Fixed

- **A favicon set in the admin portal now takes effect.** The bundled default
  icon (a Next.js file-convention icon) overrode the configured one before it
  reached the browser tab; the default is now only a fallback, so your favicon
  shows. (#48)
- **Accent-gradient buttons keep legible text in any theme.** Buttons like the
  **Admin portal** one used a fixed black label that could turn unreadable on a
  dark accent; the text colour is now derived from the accent's brightness and
  works in both light and dark mode. (#45)

## [1.0.1] - 2026-06-26

### Changed

- The status page rows now show each app's **subtitle** next to its host (e.g.
  `Nextcloud · files.example.com`), matching how apps read in the admin
  ordering cards; rows with no subtitle still show just the host.
- In the theme builder, switching the light/dark **Editing** toggle now previews
  that mode live so you can see the edits you're making. The preview is
  temporary — it never changes your saved Appearance mode and reverts when you
  leave the page — and the toggle always starts on the mode currently on screen.

### Fixed

- The admin **Settings** tab's two columns no longer leave dead space between
  their cards; each column now stacks its cards flush from the top.

## [1.0.0] - 2026-06-26

### Added

- The home page header now surfaces the **status page**: a health row (e.g.
  `All systems operational`) sits beneath the time/weather row inside the same
  header card and links to `/status`, so it's reachable from the top of the page
  instead of only via a pill tucked beside the Applications heading. The header
  keeps its width, and a single poller backs both this row and the per-app dots.
- The theme builder's light/dark **Editing** toggle now switches the whole theme,
  not just the palette. Light and dark are independent looks — each with its own
  design, scene, font, and colors — so you can run, say, a Cyber/Grid dark theme
  alongside a Paper/Waves light theme. Tapping a preset fills only the mode you're
  editing, and saved themes capture both modes.
- The admin **Settings → Appearance** section gained a **Light mode look** picker,
  letting the site-wide default use a wholly different design/scene/colors in
  light mode (leave it on _Same as default_ to mirror the dark default).

### Changed

- The Reset all settings button on the visitor settings panel now matches the
  height of the Units toggle on the same row.
- The two columns in the admin **Settings** tab now render at equal height, so
  their tops and bottoms line up.

### Fixed

- The add/edit form on the admin Applications and Bookmarks tabs now lines up
  with the top of the list instead of sitting slightly lower.
- The status page uptime timeline now reads in your time zone instead of UTC —
  both the displayed times and the daily-bar boundaries align to your local
  calendar day.
- Drag-to-reorder in the admin now shows an insertion line that points to exactly
  where the row will land, instead of a whole-row highlight that read as
  off-by-one.
- Changing the admin **default theme** now applies fully. Previously its surface
  colors were ignored for any visitor who had used the light/dark toggle (only
  the design, scene, and accent changed); the default theme's colors now apply
  regardless of mode choice.
- An invalid time zone (a hand-edited config value or stale per-visitor
  preference) no longer crashes the dashboard. The date/time helpers fall back
  to UTC instead of throwing, and invalid stored zones are dropped.
- A single malformed app/bookmark/theme entry in a hand-edited `config.yaml` no
  longer takes down every page — the offending row is skipped on load while the
  rest of the config still applies. Importing a config file is still validated
  strictly.
- Native controls, scrollbars, and `<select>` dropdown lists now match the
  active light/dark theme instead of rendering light-on-light.
- The header weather widget no longer shows `NaN°` when the weather API omits a
  field.
- Admin Settings autosave no longer risks persisting a stale value when a save
  is slower than the next edit.
- Config writes are now atomic (temp file + rename), so a concurrent read can
  never see a half-written file.
- Cleared the React hydration warning (#418) logged on load from the no-flash
  theme script.

### Security

- Documented that `TRUSTED_PROXY_HOPS` must be set to `0` for directly-exposed
  deployments, otherwise a spoofed `X-Forwarded-For` can evade the per-IP login
  throttle.

## [0.9.9] - 2026-06-25

### Added

- **Custom icon upload.** The admin icon picker now has an **Upload image**
  button (PNG, JPEG, WebP, GIF, SVG, ICO). Uploaded icons are stored beside
  `config.yaml` (in `uploads/`) and served by the app, and appear under **Your
  icons** for reuse. Icon fields also accept a `data:` URI.
- **More uptime check methods.** Besides HTTP, an app can now be monitored by
  **TCP port**, a **keyword** in the response body, **DNS** resolution, or
  **ICMP ping**. ICMP needs the `NET_RAW` capability in containers (see
  `docker-compose.yml`); the others work anywhere.
- **Font picker** in the theme builder — Plus Jakarta Sans (default), Inter,
  Poppins, Nunito, Lora, and JetBrains Mono.
- Four new **themes** (Frostbite, Halftone, Singularity, Daybreak), four new
  **designs** (Frost, Outline, Paper, Gradient), and four new **scenes** (Dots,
  Glow, Vortex, Mesh).

### Changed

- **Settings:** "Reset all settings" now sits in the preferences grid in line
  with Units, instead of hanging off the bottom.
- **Admin Settings:** the Security (password) section moved to the first column
  so the two columns are more balanced.
- The dashboard greeting is slightly smaller.

### Removed

- The bundled automotive sample icons (`rockauto`, `car`, `tire`,
  `car-battery`, `steering-wheel`) — superseded by custom icon upload.

## [0.9.8] - 2026-06-24

### Added

- The **default uptime range** (1h / 24h / 30d / 90d) the status page opens on is
  now configurable in admin settings.

### Changed

- **Admin Settings and Themes now autosave** as you edit (no more Save button),
  matching Applications/Bookmarks. The password reset moved into the settings
  card grid instead of hanging off the bottom.
- **Uptime bars** use a finer colour scale: green ≥95%, amber 75–95%, a new
  darker orange 50–75%, red below 50%.
- The **Admin portal** is now a prominent button in the settings header.
- The theme builder's **Editing (dark/light)** toggle defaults to the mode the
  app is currently set to.
- The search box placeholder is just **"Search"**, and the `/` badge was removed
  (the keyboard shortcut still works).

## [0.9.7] - 2026-06-24

### Added

- **Traces** scene — a motherboard / circuit-board backdrop with signal pulses
  travelling along the traces (used by the Circuit theme).

### Changed

- The light/dark/system **mode selector moved to Preferences**; the theme builder
  now has its own "Editing: dark / light" toggle so both modes can be designed
  independently of what the app is currently showing.
- **Wider pages** — all pages grew from 1152px to 1280px.
- **Starfield** now mixes a dense star field with a few linked constellations
  (the old Constellation scene folded into it).

### Removed

- The "oldest left, now right…" caption under the uptime bars.
- The standalone Constellation scene (merged into Starfield).

## [0.9.6] - 2026-06-24

### Fixed

- Uptime bars no longer show a stray segment at the opposite end after switching
  from the 1h view to 24h / 30d / 90d (a duplicate-key rendering bug).

### Changed

- Admin **Settings → Appearance** is now a simple **Default mode + Default theme**
  picker instead of duplicating the Themes editor's design/scene/colour controls.
- The admin **Themes** editor shows an accent gradient preview, not just the
  start/end colour pickers.
- The uptime monitor drops the **7-day** range (now 1h / 24h / 30d / 90d) and
  renders periods with no data as clearly empty, with an "oldest left, now right"
  note so gaps don't look out of order.

## [0.9.5] - 2026-06-24

### Added

- **Rename the built-in themes** from the admin Themes tab (alongside recoloring
  and changing their design/scene).
- A **Visibility** tile on the weather page, which also evens out the stat grid.

### Changed

- The theme builder's **palette swatches** show the accent gradient on its own
  again (clearer than washing it over the background).
- The admin **Settings** page is reorganized into a tidy two-column layout of
  section cards, with the password reset grouped as a Security card.

## [0.9.4] - 2026-06-23

### Changed

- **Scenes are now visible in light mode** — Aurora, Nebula, Rays, Starfield and
  Constellation were washed out on light surfaces and now read clearly.
- **More distinct backdrops:** replaced Mesh with **Rays** (sweeping beams of
  accent light) and redesigned **Nebula** into a denser, textured cloudbank, so
  it no longer looks like Aurora.
- **Rebalanced the 16 palettes** to span the colour wheel instead of clustering
  on purple/blue (added Mono, Crimson, Indigo; retuned others).
- **Redesigned the Bloom theme**, light mode first.
- **Theme builder clarity:** the colour pickers are now grouped under a
  **Palette** section ("Customize (this mode)"), making clear they build the
  palette and the accent is just its gradient. Theme and scene preview swatches
  now follow the active light/dark mode.

## [0.9.3] - 2026-06-23

### Added

- **Admin theme editor.** A new **Themes** tab in the admin portal lets you edit
  the built-in themes — recolor them and change their design and scene — applied
  site-wide, with a reset-to-default on each.
- **Bigger theming catalog:** now **8 designs** (new: Clay), **8 scenes** (new:
  Mesh, Constellation), **16 palettes** (added Dracula, Solarized, Gruvbox,
  Catppuccin, Tokyo, Monokai, Grape, Aqua), and **8 themes** (added Bloom,
  Lagoon, Circuit).

## [0.9.2] - 2026-06-23

### Added

- **1h range** on the status timeline, showing each individual poll as its own
  bar (kept in a short ring of raw readings alongside the hourly buckets) plus a
  matching 1h uptime figure.

### Changed

- The status timeline now defaults to the **24h** view (was 90d).
- Timeline bars have **rounded edges** for a cleaner look at every range.

## [0.9.1] - 2026-06-23

### Fixed

- **Uptime history now accrues and shows recent activity.** The history store is
  shared correctly between the background poller and the page (it could freeze on
  the first reading before), and the status timeline now shows **hourly bars for
  the 24h range** so activity is visible right away instead of only as days pass.
- **Status summary names the affected service.** Exactly one service down reads
  "{name} is down"; more than one reads "Multiple services down" (was the
  ungrammatical "1 of N service down") — in both the status page and the
  dashboard pill.
- **Admin app form:** the "Custom" up-when option now works from every preset and
  the help text updates per option.

### Changed

- The **admin portal** matches the rest of the app's width.
- **Change password** is now a "Reset password" button that opens a modal.
- Documented escaping special characters in `ADMIN_PASSWORD` (quote the value;
  double a literal `$` for docker compose) — a complex password can otherwise be
  mangled by `.env`/compose before the app sees it.

## [0.9.0] - 2026-06-23

### Added

- **Richer, redesigned weather page.** `/weather` now shows "feels like", an
  hourly forecast, a 7-day outlook with temperature range bars, a sunrise/sunset
  arc, and tiles for wind (speed + direction), chance of precipitation, humidity,
  UV, pressure, and cloud cover — in a refreshed layout that follows the active
  theme (with a subtle condition/time-aware accent on the hero).
- **Uptime history & charting on the status page.** `/status` shows a per-service
  uptime % (24h / 7d / 30d / 90d) and a 90-day daily timeline, recorded by a
  background poller that runs independent of page views. The check interval is
  admin-configurable (1 / 5 / 15 min).
- **Per-service status by HTTP code.** Each app can define which response codes
  count as "up" (e.g. `200-299`), so a reachable host returning a `404` reads as
  **down** rather than up. Set via an "Up when" control in the admin app form.
- **MIT license.**

### Changed

- Renamed the weather page's "Next 24 hours" heading to "Hourly forecast".

## [0.8.3] - 2026-06-22

### Added

- A **"Default" theme** at the top of the theme list (badged) that restores the
  app's stock look — Glass design, Aurora scene, and the default colors.

### Changed

- The **settings page is full-width**, and the preferences section is reorganized
  into a cleaner two-column layout with a clearer "Reset all settings" control.
- **Theme builder reorganized:** the Themes presets are grouped in their own
  section, visually separated by a "Customize" divider from the design/scene/
  color controls; naming and saving a theme now sits with the Themes section;
  and a dedicated **"Reset theme to default"** resets only the theme (distinct
  from "Reset all settings").

### Fixed

- Design-preview swatches no longer lift/shadow oddly when hovering the theme
  builder.
- The admin icon preview no longer sticks on the fallback letter after a
  transient load failure or while editing the slug.
- The "Use my location" button no longer reports a false timeout while the
  browser's permission prompt is still open (timeout raised to 30s).

## [0.8.2] - 2026-06-22

### Changed

- **Renamed the project to ctrlcenter.** Existing visitor theme/preference data
  (stored under the old `homepage:*` localStorage keys) resets to defaults; the
  admin config export is now `ctrlcenter-config.json`.
- **Theme builder: Themes now come first**, before Design and Scene.
- **Background overlays moved out of designs and into scenes.** Designs are
  surface-only now; the Grid scene gained a full-page grid backdrop so it serves
  as the replacement for the grid look the Bold and Cyber designs used to bake
  in — usable under any design.

## [0.8.1] - 2026-06-22

### Fixed

- **Admin login now works on the first attempt** — it previously bounced back to
  the login form and only succeeded after a manual reload.
- **The weather widget and the `/weather` page now refresh and stay in sync.**
  They were serving independently-cached snapshots that drifted apart and never
  refreshed within a session; both now fetch live on load and every 10 minutes.
- **Particle scenes read correctly on light backgrounds.** Starfield's stars and
  Abyss's marine snow were washing out on light; their effect colors now deepen
  to contrast with a light surface (dark is unchanged).

### Changed

- The settings page sections stack in a single column (theme builder last).
- The admin Settings tab and the `/weather` and `/status` pages now match the
  width of the rest of the UI instead of being narrower.

## [0.8.0] - 2026-06-22

### Added

- **Four new scenes** in the theme builder: _Nebula_ (drifting clouds of accent
  light), _Grid_ (a perspective grid to the horizon — synthwave on dark, a clean
  blueprint on light), _Starfield_ (twinkling, drifting stars), and _Waves_
  (layered waves along the base). Each has a cohesive light and dark treatment
  and honors `prefers-reduced-motion`.
- **Four new themes** showcasing them: _Nebula_, _Outrun_, _Observatory_, and
  _Tide_.

### Changed

- **"Packs" are now "Themes," and built-in and saved themes share one list.** A
  Theme is a scene + design + palette tailored for both light and dark; saving
  the current look adds a Theme alongside the built-ins, and saved ones can be
  removed inline.
- Removed the Abyss scene's depth-gauge ornament (it crowded the dashboard);
  Abyss keeps its bioluminescent backdrop and drifting marine snow.

### Fixed

- Light-mode legibility of faint text: bookmark category labels (previously a
  fixed light violet that washed out) now follow the theme accent and stay
  readable in both modes; app subtitles, section titles, and status-page hosts
  are no longer too pale on light backgrounds; and admin toasts read clearly on
  light pages.

## [0.7.0] - 2026-06-21

### Added

- **Theme scenes**: a new backdrop-and-ornament layer chosen in the theme
  builder, independent of the palette and design. _Aurora_ (the floating accent
  glow, default) and _Abyss_ — a deep-sea scene with a bioluminescent backdrop,
  drifting marine snow, and a depth-gauge ornament. All motion respects
  `prefers-reduced-motion`.
- **Theme packs**: one-tap curated looks that set a palette, design, and scene
  together (still tweakable afterward), starting with _Mariana_.
- **Uptime status page** at `/status`: every app with its up/down state, HTTP
  code, response time, and a live "last checked" time, plus an overall health
  summary and a manual refresh. A health pill by the dashboard's "Applications"
  heading links to it. Gated by the existing status-checks setting; 30-day
  uptime history is tracked in #26.

### Changed

- **Every look now has a cohesive light _and_ dark variant**, and the
  light/dark/system toggle is always live: switching modes keeps the active look
  (palette, pack, scene) and swaps its colors instead of dropping it. Palettes
  and the Mariana pack ship hand-tuned light and dark; scenes adapt (Abyss
  becomes "sunlit shallows" in light); designs use mode-aware shadows. Admin
  custom default colors are now a light/dark pair.
- The app reachability **dot** is now backed by the full `/status` page; the
  per-card dots remain.

## [0.6.0] - 2026-06-21

### Added

- **Admin-configurable favicon** (Admin → Settings → General): set the
  browser-tab icon to a dashboard-icons slug, a bundled local icon, or an image
  URL — using the same icon picker as apps/bookmarks. (#15)
- **Sortable bookmark categories**: reorder categories from the admin Bookmarks
  tab (move buttons on each category); the dashboard honors the saved order. (#20)
- **Weather forecast page**: the weather widget now links to a `/weather` page
  with current conditions, a next-24-hours hourly strip, and a 7-day outlook for
  the visitor's location/units. (#21)

### Changed

- **Designs now have distinct backdrops** that reinforce each look: Glass/Aero
  keep the accent glow (Aero adds a top light wash), Soft a gentle ambient
  radial, Flat a faint top wash, Bold a monochrome grid, Cyber a neon-accent
  grid, Minimal stays clean — all driven by tokens so any palette still works.
  (#19)
- The light/dark/system **mode** selector moved into the theme builder, next to
  the design and color controls. (#17)
- The **admin portal** link moved into the settings panel footer instead of a
  separate card below it. (#16)

### Fixed

- **"Use my location"** now works: the `Permissions-Policy` header was disabling
  geolocation for all origins (`geolocation=()`); it's now allowed for the app's
  own origin. The button also reports a clear reason when it can't get a fix
  (insecure/non-HTTPS origin, denied permission, or timeout) instead of failing
  silently. (#18)

### Security

- **Login rate limit** no longer trusts the client-supplied (leftmost)
  `X-Forwarded-For`; it derives the client from the trusted-proxy hop count
  (`TRUSTED_PROXY_HOPS`, default 1) and adds a global attempt cap so a spoofed-IP
  flood can't bypass throttling or exhaust CPU on PBKDF2. (#4)
- **Nonce-based CSP**: `script-src` now uses a per-request nonce +
  `'strict-dynamic'` instead of `'unsafe-inline'`, tightening XSS protection.
  (#5)
- **Open redirect** after login fixed: the `?next=` target is only followed when
  it's a same-site path. (#23)
- **Revocable sessions**: changing the admin password now invalidates all
  existing session tokens (even with a dedicated `SESSION_SECRET`); the admin who
  changes it is reissued a fresh session. (#24)

## [0.5.3] - 2026-06-21

### Added

- **Bundled local icons** for logos the dashboard-icons CDN doesn't carry —
  `rockauto` plus `car`, `tire`, `car-battery`, and `steering-wheel`. They're
  selectable like any other icon; add more by dropping an SVG in `public/icons/`
  and listing its slug in `LOCAL_ICONS`.
- **Theme-aware icons**: app/bookmark icons that ship light/dark variants now
  use the one that stays legible on the current surface (so a near-white logo no
  longer disappears on a light theme, and vice-versa), including custom themes
  via background luminance. Icons without variants are unchanged. (#10)
- **Admin default theme** (Admin → Settings → Appearance): set the site-wide
  default mode (light/dark/system), design, accent gradient, and optional custom
  background/text colors. It's the baseline an un-customized visitor sees, and
  every part is still overridable per-browser from the settings page.
  "Reset to site default" now also reverts a visitor's theme to this default.

### Changed

- The theme builder's accent preset swatches were removed — the gradient preview
  bar and the Start / End color pickers now cover everything. For a solid accent,
  set both ends to the same color.
- The server `accent` setting (a fixed named preset) is replaced by the richer
  `theme` block above. **Note:** existing `accent` values in `config.yaml` are
  dropped; set the accent under `settings.theme` instead.

## [0.5.2] - 2026-06-21

### Added

- **Designs** in the theme builder: choose a look-and-feel — **Glass** (default),
  **Aero**, **Flat**, **Soft**, **Minimal**, **Bold**, or **Cyber**. A design
  restyles every surface (rounding, blur, borders, shadows, background glow)
  while your colors keep applying on top, and it's applied before first paint
  (no flash). Per-visitor. Saved themes capture the chosen design too, so
  applying one restores its look-and-feel.

### Changed

- The theme builder's color presets (Midnight, Paper, Nord, …) are now a
  separate **Palettes** row, distinct from the new design picker.
- **Accent is now controlled only in the theme builder** (per-visitor), with a
  clearer UI: a live gradient preview bar, the curated preset swatches, and
  plainly labelled **Start** / **End** custom color pickers. The admin accent
  picker was removed; the configured `accent` remains the site-wide default.

## [0.5.1] - 2026-06-21

### Added

- **Base themes** in the theme builder: a gallery of preset starting points
  (Midnight, Paper, Nord, Forest, Ember, Slate, Rosé, Sand) to apply with one
  tap and then tweak.
- **Accent picker** in the theme builder: choose a preset or custom accent on
  its own — the background and text colors are left as-is, so you can recolor
  without committing to a full custom theme.
- **Greeting name** is now a per-visitor preference, set on the **/settings**
  page so each browser personalizes its own "Good evening, …" greeting.

### Changed

- The **/settings** page lays its panels out in two columns on large screens
  (and a single column on smaller ones) instead of a narrow fixed-width column.
- The admin **Settings** form is wider, matching the other admin sections.

### Removed

- The admin **Greeting name** field — the greeting name is now per-visitor (see
  Added). Existing config values are ignored.

## [0.5.0] - 2026-06-20

### Added

- **Theme builder** (Settings → Theme builder): craft a custom theme from color
  pickers (background, text/surfaces, accent gradient) with a live preview, save
  named themes, and switch between them. Per-visitor and applied before first
  paint (no flash). (#11)
- A dedicated **/settings** page for per-visitor preferences (theme, time zone,
  weather location, units), reached from a floating settings button pinned to
  the bottom-right corner — replacing the header gear popover. (#8, #9)

### Changed

- The header now shows the live date and clock inside the weather widget; the
  greeting stands on its own. (#7)
- The default `config.yaml` ships generic example apps (Media Server, Photos,
  …) instead of personally-named services. Existing deployments are unaffected
  (they use their own bind-mounted config). (#12)

## [0.4.0] - 2026-06-20

### Security

- Resolved the transitive `postcss` advisory (GHSA-qx2v-qp2m-jg93) by pinning
  `postcss` to a patched version (`^8.5.10`) via an npm `overrides`, deduping
  the vulnerable copy bundled under `next`. `npm audit` is now clean. (postcss
  is build-time tooling, so this never affected the running app.)

### Added

- Admin: searchable time-zone picker, and a city search (Open-Meteo geocoding)
  to set the default weather location by name instead of typing coordinates.

### Changed

- Per-visitor preferences are now grouped into a **Settings** panel opened from
  a gear button in the header. It holds everything a visitor can change without
  admin rights — theme, time zone, and (with weather on) location and units —
  plus the link to the admin portal. Replaces the clock-click popover and the
  "Manage" footer link.
- Admin bookmarks are now grouped by category, each reorderable within its
  group, matching how they appear on the dashboard.
- The admin Settings tab is organized into labeled sections (General,
  Appearance, Dashboard, Weather).
- Admin delete actions use a styled confirmation dialog instead of the
  browser's native prompt.

## [0.3.1] - 2026-06-20

### Fixed

- Plain-HTTP LAN deployments were broken by the `upgrade-insecure-requests` CSP
  directive added in 0.2.1. On a non-localhost HTTP origin (e.g.
  `http://<nas-ip>:3000`) it upgraded same-origin asset and API requests to
  HTTPS — which has no listener — so styles failed to load (the page looked
  unthemed) and the admin login/portal became unreachable. The directive has
  been removed; HTTPS deployments should rely on their reverse proxy/HSTS for
  upgrades. (Localhost was exempt from the upgrade, which is why it wasn't
  caught earlier.)

## [0.3.0] - 2026-06-20

### Added

- Light/dark mode: a per-visitor theme switch (System / Light / Dark) in the
  time/location popover. Defaults to following the OS, persists per browser, and
  is applied before first paint (no flash). Implemented via a themeable color
  token so the whole UI flips cleanly.
- Icon browser: a "Browse icons" button in the app and bookmark forms opens a
  searchable grid of the dashboard-icons set, so you can pick an icon by sight
  instead of having to know its slug.
- Change the admin password from the UI (Settings → Change password). The new
  password is stored hashed (PBKDF2-SHA-256, per-password salt) in the config;
  `ADMIN_PASSWORD` becomes the bootstrap/fallback credential. Changing it
  requires the current password even with a valid session.
- Custom search engine for the search bar (Settings → Search bar engine):
  choose DuckDuckGo, Google, Bing, Brave, or a custom `%s` URL template.
  Pressing Enter opens the top match, or searches the web when nothing matches;
  the no-results state offers an explicit "Search … for …" link.
- Auto-detected, per-visitor location and time zone: the header detects each
  visitor's time zone automatically and (when the weather widget is on) their
  approximate location by IP, with a discreet editor — click the time/location
  line — to correct the time zone, switch units, or use precise device
  location. Preferences are stored per-browser and never change the shared site
  config, so any visitor can fix their own view.

### Changed

- The admin applications list now shows each app's subtitle alongside its URL.

## [0.2.1] - 2026-06-20

### Security

- App and bookmark URLs are now restricted to `http(s)`. `javascript:`, `data:`,
  and `vbscript:` schemes were previously accepted and, rendered as links on the
  public dashboard, could have been stored XSS.
- Session signing now fails closed: if neither `SESSION_SECRET` nor
  `ADMIN_PASSWORD` is set, the app refuses to sign or verify sessions rather than
  deriving a key from an empty string (a known value that could forge sessions).
- Added security response headers — Content-Security-Policy, `X-Frame-Options`,
  `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`.
- The public `/api/status` endpoint now caches results briefly so it can't be
  hammered to amplify outbound pings.

## [0.2.0] - 2026-06-20

### Added

- Configurable accent color (Settings → Accent): pick from a set of presets
  that recolor the gradient heading, primary buttons, focus rings, and
  background glow via CSS variables, applied server-side (no flash).
- Service status indicators: an optional setting that shows an online/offline
  dot on each application card, backed by a server-side `/api/status` check
  that pings the configured app URLs.
- Config import/export in the admin header: download the whole configuration
  as JSON for backup, and restore it by importing a file (validated before it
  replaces the current config).

### Changed

- Reordering apps and bookmarks now works on touch and via the keyboard, using
  accessible up/down buttons alongside the existing mouse drag-and-drop.
- Admin feedback now uses toast notifications instead of inline text, and
  validation errors are shown as readable messages rather than raw JSON.

## [0.1.3] - 2026-06-20

### Changed

- The container now fixes ownership of the bind-mounted `/config` volume on
  startup (via an entrypoint that chowns the mount, then drops from root to the
  non-root app user with `su-exec`). Self-hosters no longer need to `chown`
  `./config` to uid `1001` by hand — read/write works regardless of the host
  directory's original owner.

## [0.1.2] - 2026-06-19

### Fixed

- Docker reachability: the standalone server now binds all interfaces via
  `HOSTNAME=0.0.0.0` instead of the Docker-assigned container-ID hostname,
  which could leave the published port unreachable and the healthcheck
  failing.
- First-run `docker compose up` no longer aborts on a missing `ADMIN_PASSWORD`:
  the `.env.example` referenced by the quick start is now included (it had been
  excluded by `.gitignore`).
- `/admin` save failures from bind-mount permissions are now documented — the
  container runs as uid/gid `1001`, so the `./config` directory must be owned
  by that user.
- The web app manifest and browser favicon now resolve to a bundled SVG app
  icon instead of a non-existent `/favicon.ico`.

## [0.1.1] - 2026-06-19

### Added

- Automated release notes: the release workflow now publishes the GitHub
  release from the matching `CHANGELOG.md` section.

### Fixed

- Admin login on plain-HTTP deployments. The session cookie is now marked
  `Secure` based on the request protocol (honoring `X-Forwarded-Proto`)
  rather than `NODE_ENV`, so browsers no longer drop it on non-HTTPS,
  non-localhost origins such as `http://<nas-ip>:3000`.

## [0.1.0] - 2026-06-19

Initial release.

### Added

- Self-hosted dashboard with an applications grid and bookmarks grouped by
  category.
- Header showing the localized date, a time-of-day greeting, and a
  live-ticking clock.
- Weather widget powered by Open-Meteo, with configurable location and
  imperial/metric units.
- Instant client-side search across applications and bookmarks (`/` to focus,
  `Esc` to clear).
- Drag-to-reorder for applications and bookmarks in the admin UI.
- Password-protected admin UI for managing applications, bookmarks, and
  settings, backed by a single `config.yaml` file.
- Signed-cookie admin sessions with an optional dedicated `SESSION_SECRET`,
  and per-IP rate limiting on the login endpoint.
- Icon resolution from the [dashboard-icons](https://github.com/homarr-labs/dashboard-icons)
  set by slug, or any direct image URL.
- Installable PWA via a generated web app manifest, plus an `/api/health`
  liveness endpoint.
- Multi-architecture (`linux/amd64`, `linux/arm64`) Docker image published to
  GHCR, with a Docker Compose setup.
- GitHub Actions pipelines: CI (lint, tests, build) and a tag-driven release
  that builds and publishes the image.
- Vitest test suite covering config read/write and merge semantics, schema
  validation, authentication, and login rate limiting.

[Unreleased]: https://github.com/boostctrl/ctrlcenter/compare/v3.10.0-rc.1...HEAD
[3.10.0-rc.1]: https://github.com/boostctrl/ctrlcenter/compare/v3.9.0...v3.10.0-rc.1
[3.9.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.8.0...v3.9.0
[3.8.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.7.1...v3.8.0
[3.7.1]: https://github.com/boostctrl/ctrlcenter/compare/v3.7.0...v3.7.1
[3.7.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.6.0...v3.7.0
[3.6.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.5.1...v3.6.0
[3.5.1]: https://github.com/boostctrl/ctrlcenter/compare/v3.5.0...v3.5.1
[3.5.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.4.1...v3.5.0
[3.4.1]: https://github.com/boostctrl/ctrlcenter/compare/v3.4.0...v3.4.1
[3.4.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.3.1...v3.4.0
[3.3.1]: https://github.com/boostctrl/ctrlcenter/compare/v3.3.0...v3.3.1
[3.3.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.2.1...v3.3.0
[3.2.1]: https://github.com/boostctrl/ctrlcenter/compare/v3.2.0...v3.2.1
[3.2.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.1.3...v3.2.0
[3.1.3]: https://github.com/boostctrl/ctrlcenter/compare/v3.1.2...v3.1.3
[3.1.2]: https://github.com/boostctrl/ctrlcenter/compare/v3.1.1...v3.1.2
[3.1.1]: https://github.com/boostctrl/ctrlcenter/compare/v3.1.0...v3.1.1
[3.1.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.0.1...v3.1.0
[3.0.1]: https://github.com/boostctrl/ctrlcenter/compare/v3.0.0...v3.0.1
[3.0.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.13.0...v3.0.0
[2.13.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.12.0...v2.13.0
[2.12.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.11.0...v2.12.0
[2.11.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.10.1...v2.11.0
[2.10.1]: https://github.com/boostctrl/ctrlcenter/compare/v2.10.0...v2.10.1
[2.10.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.9.0...v2.10.0
[2.9.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.8.7...v2.9.0
[2.8.7]: https://github.com/boostctrl/ctrlcenter/compare/v2.8.6...v2.8.7
[2.8.6]: https://github.com/boostctrl/ctrlcenter/compare/v2.8.5...v2.8.6
[2.8.5]: https://github.com/boostctrl/ctrlcenter/compare/v2.8.4...v2.8.5
[2.8.4]: https://github.com/boostctrl/ctrlcenter/compare/v2.8.3...v2.8.4
[2.8.3]: https://github.com/boostctrl/ctrlcenter/compare/v2.8.2...v2.8.3
[2.8.2]: https://github.com/boostctrl/ctrlcenter/compare/v2.8.1...v2.8.2
[2.8.1]: https://github.com/boostctrl/ctrlcenter/compare/v2.8.0...v2.8.1
[2.8.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.7.0...v2.8.0
[2.7.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.6.0...v2.7.0
[2.6.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.5.1...v2.6.0
[2.5.1]: https://github.com/boostctrl/ctrlcenter/compare/v2.5.0...v2.5.1
[2.5.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.4.1...v2.5.0
[2.4.1]: https://github.com/boostctrl/ctrlcenter/compare/v2.4.0...v2.4.1
[2.4.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.3.3...v2.4.0
[2.3.3]: https://github.com/boostctrl/ctrlcenter/compare/v2.3.2...v2.3.3
[2.3.2]: https://github.com/boostctrl/ctrlcenter/compare/v2.3.1...v2.3.2
[2.3.1]: https://github.com/boostctrl/ctrlcenter/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.2.1...v2.3.0
[2.2.1]: https://github.com/boostctrl/ctrlcenter/compare/v2.2.0...v2.2.1
[2.2.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.1.2...v2.2.0
[2.1.2]: https://github.com/boostctrl/ctrlcenter/compare/v2.1.1...v2.1.2
[2.1.1]: https://github.com/boostctrl/ctrlcenter/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/boostctrl/ctrlcenter/compare/v2.0.5...v2.1.0
[2.0.5]: https://github.com/boostctrl/ctrlcenter/compare/v2.0.4...v2.0.5
[2.0.4]: https://github.com/boostctrl/ctrlcenter/compare/v2.0.3...v2.0.4
[2.0.3]: https://github.com/boostctrl/ctrlcenter/compare/v2.0.2...v2.0.3
[2.0.2]: https://github.com/boostctrl/ctrlcenter/compare/v2.0.1...v2.0.2
[2.0.1]: https://github.com/boostctrl/ctrlcenter/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.9...v2.0.0
[1.9.9]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.8...v1.9.9
[1.9.8]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.7...v1.9.8
[1.9.7]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.6...v1.9.7
[1.9.6]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.5...v1.9.6
[1.9.5]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.4...v1.9.5
[1.9.4]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.3...v1.9.4
[1.9.3]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.2...v1.9.3
[1.9.2]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.1...v1.9.2
[1.9.1]: https://github.com/boostctrl/ctrlcenter/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.8.5...v1.9.0
[1.8.5]: https://github.com/boostctrl/ctrlcenter/compare/v1.8.4...v1.8.5
[1.8.4]: https://github.com/boostctrl/ctrlcenter/compare/v1.8.3...v1.8.4
[1.8.3]: https://github.com/boostctrl/ctrlcenter/compare/v1.8.2...v1.8.3
[1.8.2]: https://github.com/boostctrl/ctrlcenter/compare/v1.8.1...v1.8.2
[1.8.1]: https://github.com/boostctrl/ctrlcenter/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.4.1...v1.5.0
[1.4.1]: https://github.com/boostctrl/ctrlcenter/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.2.2...v1.3.0
[1.2.2]: https://github.com/boostctrl/ctrlcenter/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/boostctrl/ctrlcenter/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.1.4...v1.2.0
[1.1.4]: https://github.com/boostctrl/ctrlcenter/compare/v1.1.3...v1.1.4
[1.1.3]: https://github.com/boostctrl/ctrlcenter/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/boostctrl/ctrlcenter/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/boostctrl/ctrlcenter/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/boostctrl/ctrlcenter/compare/v1.0.2...v1.1.0
[1.0.2]: https://github.com/boostctrl/ctrlcenter/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/boostctrl/ctrlcenter/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.9...v1.0.0
[0.9.9]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.8...v0.9.9
[0.9.8]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.7...v0.9.8
[0.9.7]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.6...v0.9.7
[0.9.6]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.5...v0.9.6
[0.9.5]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.4...v0.9.5
[0.9.4]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/boostctrl/ctrlcenter/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/boostctrl/ctrlcenter/compare/v0.8.3...v0.9.0
[0.8.3]: https://github.com/boostctrl/ctrlcenter/compare/v0.8.2...v0.8.3
[0.8.2]: https://github.com/boostctrl/ctrlcenter/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/boostctrl/ctrlcenter/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/boostctrl/ctrlcenter/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/boostctrl/ctrlcenter/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/boostctrl/ctrlcenter/compare/v0.5.3...v0.6.0
[0.5.3]: https://github.com/boostctrl/ctrlcenter/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/boostctrl/ctrlcenter/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/boostctrl/ctrlcenter/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/boostctrl/ctrlcenter/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/boostctrl/ctrlcenter/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/boostctrl/ctrlcenter/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/boostctrl/ctrlcenter/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/boostctrl/ctrlcenter/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/boostctrl/ctrlcenter/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/boostctrl/ctrlcenter/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/boostctrl/ctrlcenter/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/boostctrl/ctrlcenter/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/boostctrl/ctrlcenter/releases/tag/v0.1.0
