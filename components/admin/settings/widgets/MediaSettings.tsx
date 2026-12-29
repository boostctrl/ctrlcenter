"use client";

import { Fragment } from "react";
import Link from "next/link";
import { Card, ControlRow, Hint, ToggleRow } from "../../ui";
import { ChipGroup } from "@/components/ChipGroup";
import type { SettingsDraft } from "../useSettingsDraft";
import MediaLibraries from "./MediaLibraries";
import { isMediaSource, MEDIA_AUDIENCES, MEDIA_SOURCES, type MediaAudience } from "@/lib/schema/media";
import { integrationLabels, SERVICE_LABELS } from "@/lib/services/ids";

const PERMISSIONS_LINK = (
  <Link href="/admin/people?view=permissions" className="underline underline-offset-2 hover:text-ink-80">
    Permissions
  </Link>
);

const WHO: Record<MediaAudience, string> = { members: "Members", everyone: "Everyone" };

// The Media page's card on Admin → General (#840): off until it's turned
// on, who sees it, and which integrations feed it. It shows people who
// aren't admins what those integrations know, so each is chosen by name.
// `membersHave`: whether Members' permission set has the page (#1183). Without
// it, it's for admins and any group given it, which this choice can't say.
export default function MediaSettings({ d, membersHave = true }: { d: SettingsDraft; membersHave?: boolean }) {
  const { settings, setSettings, integrations } = d;
  const media = settings.media;
  // By kind, the Plexes first, then the Jellyfins, the Sonarrs and the
  // Radarrs, each kind in the config's order.
  const sources = integrations
    .filter((i) => isMediaSource(i.type))
    .sort((a, b) => MEDIA_SOURCES.indexOf(a.type as (typeof MEDIA_SOURCES)[number]) - MEDIA_SOURCES.indexOf(b.type as (typeof MEDIA_SOURCES)[number]));
  const labels = integrationLabels(integrations);
  // Its name, and its kind beside a name of its own that doesn't say it:
  // "Living room (Plex)", but "Plex 2" and "Sonarr 4K" as they are. The
  // kind as a word of the name: "Complex" doesn't say Plex.
  const named = (i: (typeof sources)[number]) => {
    const kind = SERVICE_LABELS[i.type];
    // (Plex, Jellyfin, Sonarr and Radarr are plain words, nothing to escape.)
    const word = new RegExp(`(^|[^\\p{L}\\p{N}])${kind}($|[^\\p{L}\\p{N}])`, "iu");
    return word.test(labels[i.id]) ? labels[i.id] : `${labels[i.id]} (${kind})`;
  };
  // Why one would feed nothing, chosen or not: as the page's own rule
  // (lib/media-access.ts's feedsMedia) has it.
  const idle = (i: (typeof sources)[number]) =>
    !i.enabled ? "It's switched off, so it feeds nothing." : i.url.trim() === "" ? "It isn't set up (it has no address), so it feeds nothing." : "";
  const set = (patch: Partial<typeof media>) => setSettings((s) => ({ ...s, media: { ...s.media, ...patch } }));
  return (
    <Card
      title="Media page"
      intro="A page for the household: what's new on Plex and Jellyfin, this week's episodes from Sonarr and the films coming from Radarr, with their posters. It reads only, and shows no server's name or address."
      toggle={{
        checked: media.enabled,
        label: "Show the Media page",
        // Turned on with nothing chosen, it takes every one it can.
        onChange: (enabled) =>
          set(enabled && media.integrations.length === 0 ? { enabled, integrations: sources.map((i) => i.id) } : { enabled }),
      }}
    >
      {media.enabled && (
        <>
          {membersHave ? (
            <ControlRow label="Who sees it" hint={<>Members are everyone signed in. Everyone takes in visitors who aren&apos;t. Admins always do. {PERMISSIONS_LINK} has it too, beside the rest of what people see.</>}>
              <ChipGroup label="Who sees the Media page" shrink options={MEDIA_AUDIENCES.map((v) => ({ value: v, label: WHO[v] }))} value={media.who} onChange={(who) => set({ who })} />
            </ControlRow>
          ) : (
            <p className="text-sm text-ink-70">
              Admins see it, and any group given it: members don&apos;t have it. Change that under {PERMISSIONS_LINK}.
            </p>
          )}
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm text-ink-70">What feeds it</legend>
            {sources.length === 0 ? (
              <Hint>
                Connect a Plex, Jellyfin, Sonarr or Radarr in{" "}
                <Link href="/admin/integrations" className="underline underline-offset-2 hover:text-ink-80">
                  Integrations
                </Link>{" "}
                first.
              </Hint>
            ) : (
              sources.map((i) => (
                <Fragment key={i.id}>
                  <ToggleRow
                    label={named(i)}
                    hint={
                      <>
                        {i.type === "sonarr" ? "This week's episodes" : i.type === "radarr" ? "The films coming out" : "What was added lately"}
                        {/* One switched off, or with no address, feeds nothing
                            though it's ticked (#840's second try-out): said,
                            with the way to it. */}
                        {idle(i) && (
                          <>
                            . {idle(i)}{" "}
                            <Link
                              href={`/admin/integrations?edit=${encodeURIComponent(i.id)}`}
                              className="underline underline-offset-2 hover:text-ink-80 max-md:inline-flex max-md:min-h-11 max-md:items-center"
                            >
                              Open it in Integrations
                            </Link>
                          </>
                        )}
                      </>
                    }
                    checked={media.integrations.includes(i.id)}
                    onChange={(on) =>
                      set({ integrations: on ? [...media.integrations.filter((id) => id !== i.id), i.id] : media.integrations.filter((id) => id !== i.id) })
                    }
                  />
                  {(i.type === "plex" || i.type === "jellyfin") && media.integrations.includes(i.id) && !idle(i) && (
                    <MediaLibraries
                      integration={i.id}
                      name={labels[i.id]}
                      never={i.type === "plex" ? "music and photos" : "music, photos and home videos"}
                      leftOut={media.leaveOut.filter((l) => l.integration === i.id)}
                      onChange={(own) => set({ leaveOut: [...media.leaveOut.filter((l) => l.integration !== i.id), ...own] })}
                    />
                  )}
                </Fragment>
              ))
            )}
          </fieldset>
          {/* The calendar page goes by this card too (#839). */}
          <Hint>
            The same people see Sonarr&apos;s episodes and Radarr&apos;s releases on the{" "}
            <Link href="/calendar" className="underline underline-offset-2 hover:text-ink-80">
              calendar page
            </Link>
            , on their dates: each its title and its time, with an episode&apos;s number and name or how a film comes out,
            and no poster. They see its rows on a board too, as the cards Added lately, This week&apos;s episodes and Films
            coming.
          </Hint>
          <Hint>
            Open it at{" "}
            <Link href="/media" className="underline underline-offset-2 hover:text-ink-80">
              /media
            </Link>
            ; the site bar&apos;s menu lists it for whoever may (on a phone, under Menu in the bottom bar), once something feeds it.
          </Hint>
        </>
      )}
    </Card>
  );
}
