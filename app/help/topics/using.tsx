// Using CtrlCenter: the help topics for everyone who opens the dashboard. Moved from the one long
// help page (#277) into its topics; each Part is a section with its own
// heading and anchor (app/help/ui.tsx).
import { A, Code, ForAdmins, Kbd, LIST_CLASS, P, Part } from "../ui";
import { BUILTIN_BANGS } from "@/lib/search";
import { BASE_THEMES, DESIGNS, PALETTE_GROUPS, SCENES } from "@/lib/theme";
import { FONTS } from "@/lib/fonts";

export function GettingAround() {
  return (
    <>
      <Part title="The pages and the menu">
        <P>
          On a larger screen every page opens with the <strong>site bar</strong>{" "}
          along its top edge: the search field (in the middle, unless the
          admin has moved it), and a pill on the right. The house at its
          left end takes you home, to your start board, in one click; the
          button with three lines and your initials opens the menu. The
          menu has two columns: on the left the{" "}
          <strong>Boards</strong> and the <strong>Pages</strong>: status
          and weather, when the admin has them on; the calendar; Media,
          when the admin shows it to you; Reading, once a board you can
          open has a feed card; and Help. On
          the right what is yours: <strong>My account</strong>,{" "}
          <strong>Customize</strong> on a board, the admin portal for an
          admin, and <strong>Sign out</strong> (a visitor gets Settings,
          Customize and <strong>Sign in</strong>). The page you are on is
          marked. <Kbd>Esc</Kbd> or a click outside it closes it. A board other
          than the first shows its name in its greeting, or at its top when
          it has no greeting card. Without one, the first board, and a
          kiosk, name themselves only to a screen reader.
        </P>
        <P>
          On a phone, the <strong>bottom bar</strong> does the same work
          along the bottom edge: <strong>Home</strong>,{" "}
          <strong>Menu</strong> (the other boards and pages, in a sheet that
          rises from it, with <strong>Settings</strong> at its top for a
          visitor, the <strong>Admin portal</strong> for an admin, and{" "}
          <strong>Sign out</strong> at its foot), <strong>Search</strong> (full screen),{" "}
          <strong>Status</strong> when the admin has it on, and{" "}
          <strong>My account</strong> (<strong>Sign in</strong> for a
          visitor). The one you&apos;re on is marked, and every page ends
          above the bar.
        </P>
        <P>
          The status glance in the dashboard&apos;s header card — the pulse
          dot with <em>Uptime &amp; outages</em> beside it — is the quick
          way into the <A href="/status">status page</A>. When something is
          down it names it, and says since when, as the status page and
          the wall screen do, in the same words. An app that&apos;s down
          says so on its tile too: press <em>Down</em> there to read more
          about it.
          <ForAdmins>
            {" "}For an admin it also says when an integration needs fixing
            or hasn&apos;t answered for five minutes, and then leads to it.
            So does the Status page.
          </ForAdmins>
        </P>
      </Part>
    </>
  );
}

export function Search() {
  return (
    <>
      <Part title="Searching">
        <P>
          The search field is in the site bar at the top of every page.
          Start typing and what matches shows under it, in groups: your
          apps and bookmarks (by name, subtitle, address, an app&apos;s tags
          and a bookmark&apos;s group), the boards and pages, and a search of
          the web. It finds <strong>Customize</strong>, for the board
          you&apos;re on or else your home board, and the layout editor for
          an admin; and <em>down</em>, <em>wifi</em> or <em>internet</em>{" "}
          finds Status, with any announcement there that has the word. An app or a bookmark
          opens where you&apos;ve said apps open, under Preferences (a new
          tab, to begin with); a board or a page in this one. Hold Ctrl or
          Shift, or press the middle button, for a new tab whatever it is.
        </P>
        <ul className="flex flex-col gap-2 text-sm text-ink-70">
          <li className="flex items-baseline gap-3">
            <Kbd>Ctrl K</Kbd>
            <span>
              Open the search from anywhere (<Kbd>⌘ K</Kbd> on a Mac), or{" "}
              <Kbd>/</Kbd> when you&apos;re not already typing in a field.
            </span>
          </li>
          <li className="flex items-baseline gap-3">
            <Kbd>↑ ↓</Kbd>
            <span>Move through the results.</span>
          </li>
          <li className="flex items-baseline gap-3">
            <Kbd>Enter</Kbd>
            <span>
              Open the highlighted result, the first one to begin with. A{" "}
              <Code>!bang</Code> takes priority, and when nothing else matches
              it runs a web search.
            </span>
          </li>
          <li className="flex items-baseline gap-3">
            <Kbd>Esc</Kbd>
            <span>Clear the field, and press it again to leave it.</span>
          </li>
          <li className="flex items-baseline gap-3">
            <Kbd>P</Kbd>
            <span>
              With an app card focused (<Kbd>Tab</Kbd> to it), pin it to or
              unpin it from your favorites.
            </span>
          </li>
          <li className="flex items-baseline gap-3">
            <Kbd>J</Kbd>
            <span>
              With a story open, go on to the next one, or back to the one
              before it with <Kbd>K</Kbd>.
            </span>
          </li>
        </ul>
        <P>
          For an admin the search runs actions too. From the integrations
          with <strong>Allow actions from the dashboard</strong> on: approve
          or decline a Seerr request, pause, resume, recheck or delete a torrent (its
          files kept), start, stop or restart a container, and ask Seerr
          for a movie or a series: <em>request</em> and its title lists
          what can still be asked for. Then run one of the outbound
          buttons, or wake an app&apos;s machine. Type what to do and to
          what (&ldquo;restart plex&rdquo;, &ldquo;request dune&rdquo;,
          &ldquo;wake nas&rdquo;) and <Kbd>Enter</Kbd> runs it.
          Anything that can&apos;t be undone asks first: press it again to
          confirm, or <Kbd>Esc</Kbd> to take it back.
        </P>
      </Part>
      <Part title="Bang shortcuts">
        <P>
          Begin a query with <Code>!</Code> to jump straight to a site
          instead of searching here. <Code>!key term</Code> searches that site,
          and <Code>!key</Code> on its own opens its home page. An
          unrecognized bang falls back to a web search of your text.
        </P>
        <div>
          <p className="mb-1.5 text-xs tracking-wide text-ink-45 section-label">
            Built-in
          </p>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(BUILTIN_BANGS).map(([key, b]) => (
              <span
                key={key}
                title={b.label}
                className="rounded-md border border-fg/10 bg-fg/[0.04] px-2 py-1 text-xs text-ink-70"
              >
                <span className="font-mono text-ink-90">!{key}</span>{" "}
                <span className="text-ink-45">{b.label}</span>
              </span>
            ))}
          </div>
        </div>
        <P>
          Every app also gets its own bang from its name and subtitle, so an
          app named &ldquo;Plex&rdquo; answers to <Code>!plex</Code>. The
          admin can add custom bangs too, and those take priority over the
          built-ins.
        </P>
      </Part>
    </>
  );
}

export function Favorites() {
  return (
    <>
      <Part title="Your first sign-in">
        <P>
          A new account&apos;s first sign-in opens a short welcome, one
          step a screen: your own password, when an admin set the first
          one; a look; the apps you use, pinned; and a passkey, where one
          can work. Every step after the password can be skipped, or all of
          them with <strong>Skip the rest</strong>, and everything in it is
          on the <strong>My account</strong> page afterwards. If an admin requires
          two-factor, you set that up first, and the welcome follows.
        </P>
      </Part>
      <Part title="Pinning an app">
        <P>
          Hover an app card and click the star (
          <span
            className="align-middle text-[color:var(--accent-from)]"
            aria-hidden
          >
            ★
          </span>
          ) to pin it, then click again to unpin. Pinned apps collect in a{" "}
          <strong>Favorites</strong> row on the dashboard, in the order you
          pinned them, or put them in on{" "}
          <A href="/account?section=dashboard">My account</A>. On a phone,
          press <strong>Customize</strong> beside Favorites: every app shows
          its star, big enough to tap, until <strong>Done</strong>. A phone
          shows your favorites first, four across as icons, each with its dot
          and, under its name, what&apos;s wrong when something is, and with a star
          to unpin it by while you customize; the apps sit two
          across, and each group of them folds to its count, and how many are
          down, the first one open. No account is needed: a visitor&apos;s favorites live in
          their browser, and a signed-in account&apos;s go with it to every
          device. <strong>Customize</strong> is in the menu too, on any
          screen, and beside the Favorites title on a larger one.
        </P>
      </Part>
      <Part title="Hiding apps, groups and cards">
        <P>
          Signed in, you can hide what you don&apos;t use from your own
          dashboard; nobody else&apos;s changes. Press{" "}
          <strong>Customize</strong>: each app shows a small{" "}
          <strong>−</strong> on its corner, and each group of apps a{" "}
          <strong>Hide</strong> beside its title. On your home board, the
          one the site&apos;s address opens for you, every other card has a{" "}
          <strong>Hide</strong> on its corner too: the clocks, the weather,
          a list you never read. While you customize, what
          you hid stays in view, faded, with a <strong>+</strong> or{" "}
          <strong>Show</strong> to bring it back; a pinned app leaves your
          favorites while it&apos;s hidden. Under the page a line counts what is hidden, and{" "}
          <strong>Back to the site&apos;s layout, on every board</strong>{" "}
          shows it all again, with an <strong>Undo</strong> after it.
          What you hide goes with your account to every device.
        </P>
        <P>
          Customize doesn&apos;t move or resize cards. For a board arranged
          your own way, make <strong>My board</strong> on My account →{" "}
          <strong>Your dashboard</strong>, where you can also put your
          favorites in order.
        </P>
        <P>
          An admin&apos;s Customize starts with a switch:{" "}
          <strong>Just for me</strong> is all of the above, and the other
          side is the layout editor, which changes the board for everyone
          who opens it. It&apos;s named for them: <strong>For everyone</strong>,
          or on a private board <strong>For members</strong>,{" "}
          <strong>For admins</strong>, or For admins and as many more as
          it&apos;s shared with, and the editor says so beside the
          board&apos;s name. Going
          from one to the other keeps the editor&apos;s Undo until Customize
          is closed. The menu&apos;s Customize opens on the side you were on
          last, in this browser, and at Just for me the first time;
          Favorites&apos; opens at Just for me.
          Members and visitors have no switch: their Customize is theirs
          alone.
        </P>
      </Part>
      <Part title="Your start board">
        <P>
          Signed in, <strong>My account → Your dashboard</strong> sets your{" "}
          <strong>Start board</strong>: the board the site&apos;s address
          opens for you, and where Home takes you, one of the site&apos;s or
          My board, once you&apos;ve made it. The site&apos;s first
          board stays in the menu, at an address of its own. If you chose one
          of the site&apos;s and nothing on it is for you any more, the
          first opens instead until something is; My board opens whatever
          is on it. The same page
          lists what you hid with Customize, each with{" "}
          <strong>Show</strong>.
        </P>
      </Part>
      <Part title="My board">
        <P>
          Signed in, <strong>Make my board</strong> on{" "}
          <strong>My account → Your dashboard</strong> gives you a board only you
          see, at <code>/mine</code>: your favorites first, then the widgets
          you add there, from the site&apos;s boards you can open, in your
          order. It is listed with the boards, marked{" "}
          <strong>Only you</strong>. The widgets stay the site&apos;s: what
          the admin changes in one shows on your board too. Customize works
          on it as on any board.
        </P>
      </Part>
      <Part title="Notifications">
        <P>
          When an admin has turned members&apos; notifications on, signing
          in gives you a bell. Choose what it tells you about under{" "}
          <strong>My account → Notifications</strong>: the apps you follow,
          from the ones you can see that have a status check, and whether
          you want the site&apos;s maintenance and announcements.
          Maintenance on an app you follow comes either way. When a
          followed app goes down or comes back, the count of what&apos;s
          new shows on your avatar, in the site bar or, on a phone, on the
          My account tab, and{" "}
          <strong>Notifications</strong> in the menu opens the list: what
          happened, when, and for maintenance when it ends, in your own time
          zone. Opening it marks everything read; <strong>Clear all</strong>{" "}
          empties it. It keeps 30 days. Warnings, such as a certificate near
          its end, stay with the admin.
        </P>
        <P>
          When the admin offers it, you can have the same notifications by
          email too. Enter your address, then the code it&apos;s sent, and
          turn on <strong>Email me these too</strong>; nothing goes to an
          address until its code is entered. <strong>Quiet hours</strong>{" "}
          hold your email back through a daily window, by your own time
          zone from Preferences, and what waited comes as one email when it
          ends. Your avatar still counts as things happen.
        </P>
      </Part>
    </>
  );
}

export function YourSettings() {
  return (
    <>
      <Part title="Your preferences">
        <P>
          Your own settings are one page: <A href="/account">My account</A> once
          you&apos;ve signed in, <strong>Settings</strong> before (in the site
          bar&apos;s menu, and the bottom bar&apos;s Menu on a phone). Its sections run down the side, each saying
          where it stands, and open beside them; on a phone they&apos;re a
          list, and each opens full screen. Signed in, you have Profile,
          Look, Preferences, Your dashboard, Notifications (while an admin
          has them on), Sign-in and Sessions, and an admin has API tokens; as
          a visitor, Look, Preferences and Favorites. Everything
          saves as you change it. As a visitor, it&apos;s saved in this
          browser only. Signed in, it&apos;s kept with your account too, so
          your look, favorites and settings follow you to every device and
          are there from the first moment a page appears. A page left open
          picks up what you change on another device when you come back to
          it, and within a minute while it&apos;s in sight, as on a wall
          tablet. It shows in place: nothing you have open is closed. A
          start board or My board changed elsewhere, or a first pin, which
          moves the cards under your favorites, waits until you
          haven&apos;t used the page for a minute, and never comes over
          text you&apos;re typing or an open dialog. The line at the
          foot of a section says whether your account has a change yet:
          saving, saved, or not saved yet, kept in this browser and tried
          again, naming the section it was made in; <em>Save now</em> sends a change at once.
          While a change is on its way or waiting, or one made here
          wasn&apos;t kept, the line stays in sight at the foot of the
          screen as you scroll, and for a few seconds once a change is
          saved.
          A section with a change not saved yet has a cloud beside it in
          the list, and your avatar has a ring, in the site bar and the
          bottom bar, wherever the change was made: the menu says why
          beside My account.
          A change that waited, made offline or on a page closed before it
          went, is only saved if nothing has changed that setting in your
          account since it was made. A change another device saved to your
          account while it waited is kept instead, and the page says so,
          even when the one here was made later, or the other device set it
          back to what it was: your account goes by what reached it first,
          as a device&apos;s clock can&apos;t be trusted. The page shows
          what your account kept at once, and My account names the setting
          until you press <em>Got it</em> or change something. Your
          favorites and what you hide are merged instead: what each device
          pinned, unpinned, hid or showed is kept, in your account&apos;s
          order with what was pinned here after it. An app that&apos;s hidden
          isn&apos;t shown among your favorites: where one device pinned it
          as another hid it, the pin is kept out of sight, and it&apos;s
          among your favorites again once you show the app. Where both
          chose a start board, or changed My board, the one that reached
          your account first is kept, and the page says so. One waiting
          when you&apos;re signed out from elsewhere is sent when you sign
          in there again: the menu says so beside <em>Sign in</em>.
        </P>
        <P>
          Signed in, your account&apos;s choices come first: a browser you
          sign in on shows them at once, whatever it had of its own, and an
          account with none kept yet takes that browser&apos;s. Signing out
          puts the browser back the way it was before. A browser&apos;s
          greeting name stays with the browser: signed in, the greeting uses
          your display name, from Profile. To keep a
          browser&apos;s own look and settings there instead, the ones it
          shows signed out, set <strong>On this browser</strong> to{" "}
          <em>Use this browser&apos;s own</em> under My account, Preferences:
          what you change there then stays in that browser, while your
          dashboard, favorites included, still follows your account; and{" "}
          <em>Follow my account</em> brings your account&apos;s back. An
          account keeps up to 256&nbsp;KB, room for hundreds of saved
          themes; past that, a change stays in the
          browser it was made in, and the page says so.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Mode.</strong> Light, dark, or follow your device.
          </li>
          <li>
            <strong>Motion.</strong> <em>Reduced</em> stills the scene
            behind the page and the surface animations, whatever the theme
            says.
          </li>
          <li>
            <strong>Density.</strong> Compact, comfortable or spacious: how
            much room there is around everything, in both modes. A site theme
            can set it too; choose one that doesn&apos;t and yours is back.
            A theme of your own has the density it was saved with.
          </li>
          <li>
            <strong>Text size.</strong> <em>As themed</em>, small, standard
            or large. It&apos;s yours, as Motion is: your pages are at the
            size you choose in both modes, whatever a theme, the site, a
            board or the time of day sets, and no theme changes with it.{" "}
            <em>As themed</em> leaves it to the theme. The text changes
            size and the paddings and icons keep
            theirs. What&apos;s fitted to its place doesn&apos;t grow: the
            header card where it&apos;s narrow, the bar at a phone&apos;s
            foot, the calendar&apos;s month where its days are narrow, a
            tile&apos;s dial and its big figure, and a wall screen&apos;s kiosk view,
            which sizes its text by the screen.
          </li>
          <li>
            <strong>Favorites.</strong> The apps you pinned, in the order
            they show; move one up or down, unpin it, or add one without
            going to the dashboard.
          </li>
          <li>
            <strong>Greeting name.</strong> The name shown in &ldquo;Good
            evening, …&rdquo;. Signed in, it&apos;s your account&apos;s name,
            changed under <A href="/account?section=profile">Profile</A>.
          </li>
          <li>
            <strong>Time zone.</strong> Used by the clock and the calendar,
            and for the times on the status page and, for an admin, the
            admin pages. Where it isn&apos;t the site&apos;s, those times
            name it: &ldquo;9:00 PM Berlin&rdquo;. A city you search for
            below, in another time zone than this one, offers its own.
          </li>
          <li>
            <strong>Clock.</strong> 12-hour (9:00 PM) or 24-hour (21:00),
            for the times you&apos;re shown; a field you type one into follows
            your browser. <em>As the site</em>, where it starts, follows
            what the admin set. Signed in, the alerts you&apos;re emailed
            follow it too.
          </li>
          <li>
            <strong>Weeks start on.</strong> Sunday or Monday, on the
            calendar page and on a board&apos;s calendar card that shows the
            month (its <em>Home widget view</em>). <em>As the site</em>,
            where it starts, follows what the admin set.
          </li>
          <li>
            <strong>Open apps in.</strong> <em>A new tab</em> leaves the
            dashboard open behind the app; <em>The same tab</em> puts the
            app in its place, and the browser&apos;s Back returns here. It
            covers apps, bookmarks and searches of the web, wherever you
            open one. A story&apos;s own site and a link in a note always
            open in a new tab, and so does everything on a kiosk, or on a
            tablet that goes back to one by itself.
          </li>
          <li>
            <strong>Open stories.</strong> <em>Here</em>, where it starts,
            opens a story from a feed card or{" "}
            <A href="/reading">Reading</A> on a page of its own when its text
            can be read here, and on its site when it can&apos;t.{" "}
            <em>On their sites</em> opens every one there, as a
            kiosk&apos;s own cards always do. It&apos;s listed once a board you
            can open has a feed card.
          </li>
          <li>
            <strong>Weather location and units.</strong> Search a city or
            tap <em>Use my location</em>, and switch between °F and °C (when the
            admin has weather on). On a first visit your browser asks
            ipwho.is for a rough location from its IP address, unless the
            admin has turned that off. The weather then says it&apos;s a
            guess: &ldquo;Near Arlington, US&rdquo;, and on the weather page
            &ldquo;from your connection&rdquo;. If it gets no answer, it asks
            again on your next visit, not on every page. <em>Use my location</em> asks
            bigdatacloud.net for the place name. Setting a location yourself
            stops both.
          </li>
          <li>
            <strong>Reset all settings.</strong> Wipe your personalizations
            back to the site defaults.
          </li>
        </ul>
      </Part>
      <Part title="Themes and looks">
        <P>
          The theme builder, under <A href="/account?section=look">Look</A>, makes
          the dashboard yours. The site&apos;s themes and your own are tiles;
          press one to put it on, and <em>Edit</em> opens its editor under
          its row, with <em>Dark</em> and <em>Light</em> in its header and the parts of
          the theme as tabs: Colors, Design, Tune, Scene, Font and Icons. Everything
          applies live, and the theme in use is marked. <em>New theme</em>,
          beside <em>Edit</em>, starts one from blank (Mono&apos;s grays, Soft
          cards and no scene, in dark and light). Until it&apos;s saved it
          stays open, in this browser, wherever you go and come back from.
          Closing it unsaved, or pressing another theme, asks first once
          you&apos;ve changed it, and a look the other theme isn&apos;t for goes back to
          what it was. A site theme is kept
          as it is: change it and <em>Save as my theme</em> keeps your
          version among your own, where <em>Save</em> updates it, and{" "}
          <em>Undo the changes</em> goes back to the theme as it was. Both
          stay in sight at the foot of the editor once something is changed,
          and are there however much later you come back: until then the look
          goes by its theme&apos;s name, as in &ldquo;Mariana with
          changes&rdquo;. With a theme of yours on dark and another on light,
          or the other way round, they&apos;re for the one that&apos;s yours, and the
          theme keeps what it has for the other. A theme of yours is kept whole, its fonts included,
          whatever the site&apos;s look becomes later, and so is its name, up
          to 120 characters. Once you have more than a dozen, a search over
          them finds one by name. An update can give one of the site&apos;s
          themes new cards and icons. One you had on by then stays as you
          know it, named as such (&ldquo;Bloom as it was before 3.9&rdquo;),
          and pressing its tile again has the new ones. With those on,{" "}
          <em>Use its look from before 3.9</em>, above the themes, goes back.
          Where the site lets you pick a theme and nothing more, it has the
          new ones at once, and there&apos;s no <em>New theme</em> or <em>Edit</em>.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Design.</strong> How cards are drawn, {DESIGNS.length}{" "}
            ways in five groups: glass, solid, lines, raised, and materials
            such as Paper, Press and Metal.
          </li>
          <li>
            <strong>Tune.</strong> Sliders over the chosen design: corner
            radius, border weight, blur, shadow depth, card opacity and the
            scene glow, each as a percentage of the design&apos;s own value.
            The paper scenes don&apos;t glow, so that one leaves them be.
          </li>
          <li>
            <strong>Scene.</strong> The background, behind everything:
            Aurora, Starfield, Petals, Comets, and more ({SCENES.length - 1}{" "}
            in all), or none. The tab opens on the scene in use, with how
            strongly it shows, whether it moves at full speed, calmly or
            not at all, and a way to turn it off; below it the scenes sit
            in rows by kind — light, sky, water, land, lines, paper — with
            the still ones marked. The paper row is for a calm page:
            Vellum, Wash, Graph paper and Noise never move, and stay quiet
            behind what you read. Put a wallpaper behind it, blurred and dimmed to taste: one of
            the bundled patterns (linen, hatch, honeycomb, grain or a
            vignette), a photo by its web address, or an upload if you are
            the admin; <em>None</em> in the same row takes it away again.
            Cards let less of a bright one through, so what&apos;s on them stays
            easy to read. A photo by its web address can&apos;t be looked at
            first, so it&apos;s treated as a bright one.
          </li>
          <li>
            <strong>Colors.</strong> Start from one of {BASE_THEMES.length}{" "}
            palettes, ready-made colors for the page, its text and its
            accents, in rows by kind:{" "}
            {PALETTE_GROUPS.map((g) => g.name.toLowerCase()).join(", ")}.
            Pressing one recolors dark and light at once, and leaves the
            design, the scene, the font and the status colors as they are;
            a <em>Solid</em> accent stays one color. Your look then goes by
            both names, such as &ldquo;Mariana in Fjord colors&rdquo;, until
            you save it as a theme.
            For the easiest reading, the high contrast ones are black and
            white, and turn the scene&apos;s Intensity down with them, a
            paper scene&apos;s aside. Under
            them you can pick each color yourself: the accent
            gradient, the surface, and the status colors (up, down,
            warning and info) for how apps are doing, errors and notices.{" "}
            <em>Color-blind safe</em> sets those four, in dark and light, to
            ones easier to tell apart with any kind of color vision. Or pick
            one accent and let <em>Build a palette</em> derive the rest
            for both modes, with contrast checked.
          </li>
          <li>
            <strong>Font.</strong> Choose what to set, the <em>Text</em>,
            the <em>Headings</em> or the <em>Numbers</em>, then one of{" "}
            {FONTS.length} typefaces, each shown in its own face and sorted
            by kind: sans, serif, rounded, mono and display, with any an admin
            has uploaded ahead of them. Search finds
            one by its name or its kind. The headings and the numbers are
            in the text&apos;s font until you give them their own. A
            display face is made for headings, and the tab says so when you
            put the text in one. Each has its settings with it. The text:
            its <em>size</em>, small, standard or large, which is the
            theme&apos;s: where you&apos;ve chosen a Text size of your own,
            above, your pages use yours, and the tab says so. The headings:
            their <em>weight</em>, their <em>letter spacing</em>, and
            whether section labels such as FAVORITES are in capitals, as
            written or in small capitals. The numbers&apos; font is for the
            clock, stats, uptimes and counts, with figures of one width
            where the font has them, so a ticking clock stays put. A
            tile&apos;s dial and its big figure stay in the text&apos;s
            font, as they keep their size: each sits in a box of a set
            size, which a wider font would be cut by. Below is
            the density: compact, comfortable or spacious.
          </li>
          <li>
            <strong>Icons.</strong> How the icons of apps, bookmarks and
            integrations are drawn, the same in dark and light. Their{" "}
            <em>color</em>: each in its own, in two tones of the text&apos;s
            color, or in two tones of the accent. What&apos;s{" "}
            <em>behind them</em>: a circle, a rounded square or a squircle
            in the accent behind every one, nothing at all, or as standard, a
            gray tile on an app&apos;s card and nothing beside a bookmark.
            And their <em>size</em>. In the accent, the icons of a card that
            has an accent of its own are in that one.
          </li>
        </ul>
        <P>
          Three of the themes that come with CtrlCenter are made for an
          office: <em>Ledger</em>, <em>Letterhead</em> and{" "}
          <em>Envelope</em>. Each is light first, with a dark side: quiet
          colors, solid cards, easy-to-read type, a compact page, and a
          paper background that never moves.
        </P>
        <P>
          Light and dark can carry wholly independent looks. Like the rest of
          your preferences, everything stays on your device, so each visitor
          gets their own, and a signed-in account keeps them with it. A
          site&apos;s admin may limit this to picking one of the site&apos;s
          themes, or lock the theme altogether; Look says so when they have.
          Motion and Text size stay yours either way.
          A site that switches its theme by time of day shows a{" "}
          <em>Day and night</em> switch in Look, to follow it or keep the
          usual theme.
        </P>
        <P>
          To carry a look elsewhere, <em>Copy as code</em> in
          one of your themes&apos; editors puts it on the clipboard as a short
          code; <em>Paste a code</em> in another browser applies and saves
          it. <em>Copy as link</em> makes a link to this site that
          offers the theme to whoever opens it, and changes nothing until they
          accept. Both name any wallpaper host that isn&apos;t this
          site&apos;s first, and say when the theme has a part this version
          doesn&apos;t.{" "}
          <em>Import a file</em> and <em>Export them all</em> move your whole
          list as a file.
        </P>
        <P>
          A signed-in admin&apos;s own themes have two more:{" "}
          <em>Set as site theme</em> makes that look the default every
          visitor starts from, and <em>Add to site themes</em> puts it in the
          gallery for every visitor to pick, asking first and saying what
          it&apos;ll be called there: a site theme&apos;s name has 40
          characters at most, and one that&apos;s taken gets a number. Both
          are copies, so editing your theme later doesn&apos;t change the
          site.
        </P>
      </Part>
    </>
  );
}

export function Pages() {
  return (
    <>
      <Part title="The pages">
        <P>
          Each has a page of its own: weather and status when the admin
          has them on, the calendar always, Media when the admin shows it
          to you, and Reading once a board you can open has a feed card.
          Weather, status and the calendar have cards a board can show
          too.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <A href="/weather">Weather</A> shows current conditions with an
            hourly and 7-day forecast, sunrise and sunset, and detail tiles
            for your location and units.
          </li>
          <li>
            <A href="/status">Status</A> reports per-service uptime over a
            range you pick, with a 90-day timeline for each monitored
            service. Its summary at the top says what&apos;s down and since
            when, for how long: of all of them where several went down
            together, else of the one down longest, by name, or of the
            first to go where several went first together. An app with a
            warning is named there, by an amber dot, as needing a look. One
            that <em>needs an admin</em>, there or on a board, has something
            wrong behind it for an admin to see to, and may work for you all
            the same. Click anywhere on a service&apos;s card to open its
            detail view: a larger, finer-grained uptime graph,
            response-time analytics, every range&apos;s uptime at once, the
            outage log — exact start and end times, with any note the admin
            has attached to an incident — and, for an admin, how the check
            is configured. On a phone it lists each service on a row, grouped as
            the dashboard is, with its last answer and its uptime; a tap
            opens the detail view. Each service&apos;s answer reads in plain
            words: &ldquo;Working&rdquo;, &ldquo;Working, at its own
            sign-in page&rdquo; (the app&apos;s own, not CtrlCenter&apos;s),
            &ldquo;Asks for its own sign-in&rdquo; (the same page, where
            its check counts that as down), &ldquo;Not responding&rdquo;,
            &ldquo;Unreachable&rdquo; or &ldquo;Not working&rdquo;. An admin
            sees the check&apos;s own answer instead (&ldquo;Up · HTTP
            401&rdquo;, &ldquo;Down for 5m · HTTP 503&rdquo;, &ldquo;Down ·
            Timed out after 5s&rdquo;), the clue to fixing it. An app that
            answers can have something wrong inside it all the same: where
            its card on a board tells you so, as &ldquo;1&nbsp;download
            stuck&rdquo;, it&apos;s beside that here too.
          </li>
          <li>
            <A href="/calendar">Calendar</A> opens on today: the date, what&apos;s
            on, the weather, sunrise and sunset, and the moon. Under it is
            everything with a date: the events of the calendars on your
            boards, announcements and maintenance, countdowns, public
            holidays where the admin chose a country, and upcoming episodes
            and films where the admin shows them. The next seven days carry
            their forecast for your own place, with the chance of rain or
            snow where there&apos;s room, and the moon is marked at its quarters (in a phone&apos;s
            month, press the day for both). It&apos;s
            there with a calendar or without, unless the admin keeps it
            from you. Choose{" "}
            <strong>Month</strong>, <strong>Week</strong> or{" "}
            <strong>Agenda</strong>; the arrows page through them and{" "}
            <strong>Today</strong> comes back. A phone opens on the agenda, and
            its week starts from today, with the days before it under{" "}
            <strong>Earlier this week</strong>. In
            the month, pick a day for everything on it, with that day&apos;s
            sun and moon, or one of the next month&apos;s to turn to it; on a phone each day shows a dot for each of its
            first three events, and the day you press is listed under the
            month. With the keyboard the
            month is one stop: the arrow keys move between its days, on
            into the months either side, <Kbd>Home</Kbd> and <Kbd>End</Kbd>{" "}
            go to the ends of a week, <Kbd>Page Up</Kbd> and{" "}
            <Kbd>Page Down</Kbd> go a month at a time, and{" "}
            <Kbd>Enter</Kbd> picks a day. Each calendar and each kind of date
            has a color and a chip: press a chip to hide it or show it
            again (on a phone, the chips fold under a <strong>Showing</strong> button).
            A day, today among them, says what the hidden ones have on it, and shows them again. Press an event for its details: its time in your own time
            zone, its place, its notes, with any links in them, and which calendar it&apos;s from. The
            view and what you hid are remembered in this browser, and the day
            you turned to is in the page&apos;s address, so Back comes back to
            it. Left open, the page brings itself up to date.
          </li>
          <li>
            <A href="/media">Media</A> shows what&apos;s new to watch and
            what&apos;s coming: what was added lately on the media servers,
            with where to watch it, this week&apos;s episodes, and the films
            on the way. On a phone, swipe a row sideways for more. Left
            open, as on a tablet on the wall, it brings itself up to date
            every couple of minutes while it&apos;s on screen, and when the
            day changes. The admin chooses who sees it.
          </li>
          <li>
            <A href="/reading">Reading</A> puts the stories from every
            feed card on the boards you can open together, newest first,
            each with its summary and picture when the feed has them. Up
            top it says what&apos;s new since you last looked: a story is
            new when it wasn&apos;t on the page the last time, and stays
            marked <strong>New</strong> while you come and go for half an
            hour. Up to three of the day&apos;s stories lead the page, larger
            than the rest: unread ones and those with pictures first, one
            from each feed where it can; the rest are
            under their days, each with its time. Press anywhere on a story
            to open it. There&apos;s a chip for each feed, to show only the
            feeds you pick (on a phone with several feeds, under{" "}
            <strong>All feeds</strong>), and <strong>Show every feed</strong>{" "}
            to go back. <strong>More in Reading</strong> on a feed card opens
            the page on that card&apos;s feeds. A story you open is dimmed from
            then on, here and on its feed card, whichever you open it from; the circle beside each marks it read or unread, and{" "}
            <strong>Mark all as read</strong> does the whole list, with{" "}
            <strong>Undo</strong> to put it back. What&apos;s read,
            what&apos;s new and the chips you picked are remembered in that
            browser, on that device alone (the chips until CtrlCenter next
            restarts). The page shows each card&apos;s
            newest 30 stories, and says at its foot when a card has more.
            It&apos;s in the menu once a board you can open has a feed
            card.
          </li>
          <li>
            A story opens here, on a page of its own, when its feed carries
            its text (or a comic&apos;s picture): its text and its pictures,
            then the stories before and after it. Opened from Reading, those
            are the ones around it there, from whichever feeds you were
            looking at, in the order they stood in; opened from a board, or
            once the page is reloaded, they&apos;re its own feed&apos;s.{" "}
            <Kbd>J</Kbd> goes to the next and <Kbd>K</Kbd> to the one before,
            and <strong>Next</strong> is at the top of a story too. A
            wide screen has more of that feed&apos;s stories beside it.{" "}
            Press a picture to see it as large as the screen allows, and turn
            the phone for a wide one: <strong>Close</strong>,{" "}
            <Kbd>Esc</Kbd> or the phone&apos;s Back puts it away, with the
            story where it was. One that&apos;s a link goes where it leads,
            and one that&apos;s at its full size already stays as it is.{" "}
            <strong>Open the original</strong> leads to its own site, and
            the link over the title goes back to where you were, on the board
            or the page you opened it from. Any other story opens on its site,
            in a new tab, and has a small arrow out of a box beside it. One
            that its feed says is a video, or has one, is marked too.{" "}
            <strong>Open stories</strong>, under{" "}
            <A href="/account?section=preferences">Preferences</A>, opens them
            all there. Opening a story marks it read, and <strong>Mark as unread</strong>{" "}
            under its title takes that back. Under the title is also about how
            long it takes to read. Leave one partway and it opens where you
            left off the next time, on that device, with a way back to its
            top: it&apos;s kept for the last 200 stories.
          </li>
        </ul>
      </Part>
    </>
  );
}

export function YourAccount() {
  return (
    <>
      <Part title="Passkeys">
        <P>
          <strong>Passkeys</strong>, under <strong>My account → Sign-in</strong>{" "}
          (<strong>My account</strong> in the site bar&apos;s menu and the bottom
          bar), sign in with a
          fingerprint, face or device PIN instead of the password and code:
          add one there, then choose <strong>Sign in with a
          passkey</strong> (or the browser&apos;s offer in the username
          field). Signing in with a passkey counts as two-factor, and it
          works at the address it was added at. The password stays as the
          way back in, and signs in by itself unless the authenticator app
          is on as well. Browsers offer passkeys only over HTTPS at a domain name, not
          over plain http or at an IP address.
          <ForAdmins>
            {" "}Behind a reverse proxy, it
            must pass on <Code>X-Forwarded-Proto</Code> and{" "}
            <Code>X-Forwarded-Host</Code>.
          </ForAdmins>
        </P>
      </Part>
      <Part title="Two-factor authentication">
        <P>
          <strong>Two-factor authentication</strong>, on your account
          page, adds a time-based code from
          an authenticator app to sign-in. On the phone that has the app,
          choose <strong>Open in an authenticator app</strong> under the
          code to scan, or copy the key into it. Turning it on shows one-time
          recovery codes — keep them somewhere safe, they are the way back
          in without the app — and signs out your account everywhere else,
          so each device signs in again with a code. Turning it off asks
          for a current code. The same line says how many recovery codes
          are left, and <strong>New recovery codes</strong> there gives you ten
          new ones in their place, once you&apos;ve confirmed it&apos;s you.
          <ForAdmins>
            {" "}It is optional for signing in, but an admin runs dashboard
            actions on integrations only with it on their own account, or
            after signing in with a passkey: without either, actions can be
            turned off but not on, and aren&apos;t offered.
          </ForAdmins>
        </P>
      </Part>
      <Part title="Confirming it's you">
        <P>
          Some changes ask you to confirm it&apos;s you, such as adding a
          passkey or making new recovery codes: with your password or, with
          two-factor authentication on, with a code from your authenticator
          instead. The question says what it&apos;s for, and ten wrong codes in
          a day sign you out.
          <ForAdmins>
            {" "}For an admin they&apos;re also editing an integration&apos;s
            address, credentials or self-signed certificate setting or
            turning its actions on, testing a saved
            key, password or header anywhere but where it&apos;s saved,
            exporting with
            secrets, restoring a backup, and the destructive dashboard
            actions.
          </ForAdmins>{" "}
          Signing in counts for ten minutes; after that a{" "}
          <strong>Confirm it&apos;s you</strong> dialog asks once. If your
          account has a passkey for the address you&apos;re at,{" "}
          <strong>Confirm with a passkey</strong> does it in place of the
          password or the code.
        </P>
        <P>
          Changing your password asks for the one you have now, which counts
          as confirming it&apos;s you. With a second factor on, you may be
          asked to confirm too.
        </P>
      </Part>
      <Part title="Sessions">
        <P>
          <strong>Sessions</strong>, under{" "}
          <A href="/account?section=sessions">My account</A>, lists the
          browsers you are signed in on and lets you end any of them, or
          sign out everywhere else after using a shared device.
          <ForAdmins>
            {" "}<strong>Admin → Security</strong> lists everyone&apos;s, and its{" "}
            <em>Sign out after</em> sets how long one can go unused.
          </ForAdmins>{" "}
          A session unused for a day ends on its own, unless an admin has set
          another time, and every session ends seven days after
          it signed in.
        </P>
      </Part>
      <Part title="API tokens" forAdmins>
        <P>
          <strong>API tokens</strong>, on an admin&apos;s account page,
          let a script, Home Assistant or an assistant read CtrlCenter as
          that account with <Code>Authorization: Bearer &lt;token&gt;</Code>:
          the status APIs, the Integrations page&apos;s data and the app and
          bookmark lists. A token can also take the dashboard actions, if it
          was made to. It never changes settings or accounts, is shown once
          when made, and can expire. Only an admin makes them; a member who
          made one before keeps it working and can revoke it on their own
          page. Admin → API tokens lists every account&apos;s for an admin
          to revoke.
        </P>
      </Part>
      <Part title="An assistant, over MCP" forAdmins>
        <P>
          With the <strong>MCP endpoint</strong> turned on (an admin does
          that, on <strong>Admin → API tokens</strong>), an assistant such as
          Claude can read CtrlCenter through the Model Context Protocol, at{" "}
          <Code>/api/mcp</Code> over HTTP, with an API token in its{" "}
          <Code>Authorization: Bearer</Code> header. It sees what the
          token&apos;s account sees: each app&apos;s status now and since when it&apos;s
          been down, its uptime, the outages of the last days with the notes
          written about them, the maintenance windows and the banner; an
          admin&apos;s token also reads the integrations&apos; numbers and
          the events their webhooks posted. It reads only. For Claude Code:{" "}
          <Code>{"claude mcp add --transport http ctrlcenter https://your-host/api/mcp --header \"Authorization: Bearer cct_…\""}</Code>
        </P>
      </Part>
    </>
  );
}

export function Privacy() {
  return (
    <>
      <Part title="Your data">
        <P>
          What you personalize (your look, greeting, time zone, weather
          location and favorites) is yours alone. While you&apos;re signed
          out it&apos;s kept in this browser and nowhere else. Signed in,
          it&apos;s kept with your account too, on the CtrlCenter server, so
          it follows you to every device, but for the look and settings of a
          browser set to keep its own.{" "}
          <em>Reset all settings</em> clears it, but for your saved
          themes and your favorites. The stories you&apos;ve read, and
          how far into one you got, are remembered only in the browser you
          read them in, and that keeps them too.
        </P>
      </Part>
      <Part title="Installing it as an app">
        <P>
          CtrlCenter is a progressive web app, so you can install it from
          your browser&apos;s menu (&ldquo;Install&rdquo; on desktop, or
          &ldquo;Add to Home Screen&rdquo; on mobile). It then opens in its
          own window, using the name and icon the admin has set.
        </P>
      </Part>
    </>
  );
}
