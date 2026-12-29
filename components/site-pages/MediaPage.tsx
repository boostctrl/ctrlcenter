import Link from "next/link";
import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import type { PublicConfig } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { canSeeMedia, mediaOpenTo, readMediaPage, type MediaPage as MediaRows, type MediaRow } from "@/lib/media";
import MediaShelf, { type ShelfKind } from "@/components/media/MediaShelf";
import MediaRefresh from "@/components/media/MediaRefresh";
import LateRedraw from "@/components/LateRedraw";

// The household's Media page (#840): what's new on the media servers and
// what's coming from the *arrs, for the people the admin chose. `rows` is
// null when the page is off, which only an admin is shown (anyone else is
// told it isn't there, by the route). `chosen`: whether integrations are
// chosen for it, which then aren't switched on or set up if nothing feeds
// it.
// `zone` is the site's time zone, which the page left open redraws itself
// at the day's change in.
export default function MediaPage({
  rows,
  isAdmin,
  chosen = false,
  zone = "UTC",
  bar,
}: {
  rows: MediaRows | null;
  isAdmin: boolean;
  chosen?: boolean;
  zone?: string;
  bar: ReactNode;
}) {
  const s = (n: number) => (n === 1 ? "" : "s");
  const shelves: { row: MediaRow; title: string; kind: ShelfKind; empty: string; more: (n: number) => string }[] = rows
    ? [
        { row: rows.recent, title: "Recently added", kind: "added", empty: "Nothing new yet.", more: (n) => `And ${n} more.` },
        { row: rows.episodes, title: "This week on TV", kind: "airs", empty: "No episodes this week.", more: (n) => `And ${n} more episode${s(n)} this week.` },
        { row: rows.movies, title: "Coming soon", kind: "out", empty: "No films on the way.", more: (n) => `And ${n} more film${s(n)} to come.` },
      ]
    : [];
  // The rows something feeds, and on an admin's page one nothing feeds that
  // has something to tell them, as the only Sonarr switched off (#840's
  // second try-out: its row was gone without a word).
  const fed = shelves.filter((s) => s.row.fed || (s.row.trouble?.length ?? 0) > 0);
  const anyFed = shelves.some((s) => s.row.fed);
  // What's still being read, for the page to be drawn again with.
  const late = shelves.filter((s) => s.row.late || s.row.stale).map((s) => s.kind).join(" ");
  return (
    <>
      {bar}
      {rows && anyFed && <MediaRefresh zone={zone} drawnAt={rows.at} />}
      {rows && late && <LateRedraw late={late} drawnAt={rows.at} />}
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-10 px-6 pt-12 pb-24 sm:px-10 md:pt-7">
        <div>
          <h1 className="on-page-plain mt-3 text-3xl font-bold">Media</h1>
          {rows && anyFed && <p className="on-page mt-1 text-ink-60">What&apos;s new to watch, and what&apos;s coming.</p>}
        </div>

        {!rows ? (
          // Only an admin gets here while it's off.
          <p className="on-page text-ink-60">
            The Media page is off, so nobody else can open it. Turn it on, and choose who sees it, in{" "}
            <Link href="/admin/general#settings-card-media-page" className="underline hover:text-ink-80">
              Admin → General
            </Link>
            .
          </p>
        ) : !anyFed ? (
          <p className="on-page text-ink-60">
            Nothing feeds this page yet.
            {isAdmin &&
              (chosen ? (
                // Chosen already: what they need is on their own page.
                <>
                  {" "}
                  The integrations chosen for it are switched off or not set up. Switch one on, or finish setting it up, in{" "}
                  <Link href="/admin/integrations" className="underline hover:text-ink-80">
                    Admin → Integrations
                  </Link>
                  .
                </>
              ) : (
                <>
                  {" "}
                  Choose a Plex, Jellyfin, Sonarr or Radarr for it in{" "}
                  <Link href="/admin/general#settings-card-media-page" className="underline hover:text-ink-80">
                    Admin → General
                  </Link>
                  .
                </>
              ))}
          </p>
        ) : (
          fed.map((s) => (
            <MediaShelf
              key={s.kind}
              title={s.title}
              kind={s.kind}
              cards={s.row.cards}
              empty={!s.row.fed ? "Nothing feeds this row." : s.row.unread ? "Can't be read just now. Try again later." : s.empty}
              more={s.row.more > 0 ? s.more(s.row.more) : null}
              notes={s.row.notes}
              trouble={s.row.trouble ?? []}
            />
          ))
        )}
      </main>
    </>
  );
}

// The page for whoever `pub` reads as: the site's own viewer, or a member
// under View as (#948). A visitor who isn't signed in, while it's for
// members and something feeds it, is sent to sign in and back here, as
// the notifications page sends them: a household's shared link works for
// whoever signs in, which tells a stranger the page is there (the
// maintainer's choice, #840). Whoever else may not open it (anyone while
// it's off or nothing feeds it, but an admin) gets the same "not found" as
// an address that was never there, as the menu doesn't offer it them.
export async function MediaRoutePage({ pub, bar }: { pub: PublicConfig; bar: ReactNode }) {
  const { settings, integrations } = await readConfigInternal();
  const open = canSeeMedia(settings.media, pub.access);
  if (!pub.isAdmin && !mediaOpenTo(settings.media, pub.access, integrations)) {
    if (pub.viewer === null && mediaOpenTo(settings.media, pub.signedInAccess, integrations)) redirect(`/login?next=${encodeURIComponent("/media")}`);
    notFound();
  }
  // An admin's page says which integration failed, and why; under View as,
  // the member's doesn't.
  const rows = open ? await readMediaPage(settings.media, integrations, { zone: settings.timezone, admin: pub.isAdmin }) : null;
  const chosen = integrations.some((i) => settings.media.integrations.includes(i.id));
  return <MediaPage rows={rows} isAdmin={pub.isAdmin} chosen={chosen} zone={settings.timezone} bar={bar} />;
}
