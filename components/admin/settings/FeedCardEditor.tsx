"use client";

import type { InstanceOf } from "@/lib/schema";
import type { InstancePatch } from "./instancePatch";
import { MAX_FEED_URLS, type FeedReading } from "@/lib/schema";
import { AddButton, ListPanel, ListRow, MoveButtons, NumberRow, RemoveButton, SelectField, TextField, ToggleRow, controlClasses } from "../ui";
import FeedTest from "../FeedTest";
import { FeedHealthBadge, SitesAway } from "../FeedHealth";
import type { FeedHealth } from "@/lib/feed";
import { useKeyedRows } from "./useKeyedRows";

// One feed widget's fields in its editor on Admin → Boards & widgets (#167,
// #297): its URL list (each row with a Test/autodiscover button and passive
// fetch-health badge), title, entry count, summaries and pictures toggles, how it's
// shown on the Reading page (#1147), and whether a story's article is fetched
// for it (#1437). The editor
// around it carries the name, the Shown switch and Remove. Owns its
// URL-rows keying, so it must be its own component (hooks can't be called
// inside the parent's map).
export function FeedCardEditor({
  feed,
  label,
  health,
  onChange,
}: {
  feed: InstanceOf<"feed">;
  label: string;
  health: Record<string, FeedHealth> | null;
  onChange: (patch: InstancePatch<InstanceOf<"feed">>) => void;
}) {
  const setUrls = (update: (prev: string[]) => string[]) => onChange((prev) => ({ urls: update(prev.urls) }));
  const urlRows = useKeyedRows(feed.urls, setUrls);
  const updateUrl = (i: number, url: string) =>
    setUrls((urls) => urls.map((u, idx) => (idx === i ? url : u)));
  return (
    <>
      <ListPanel label="Feed URLs (RSS, Atom, or JSON Feed)">
        {feed.urls.map((url, i) => (
          <div key={urlRows.keys[i] ?? i} className="flex flex-col gap-1.5">
            <ListRow
              ruled={false}
              move={
                feed.urls.length > 1 && (
                  <MoveButtons
                    index={i}
                    count={feed.urls.length}
                    label={`${label} URL ${i + 1}`}
                    onMove={urlRows.move}
                  />
                )
              }
              first={
                <input
                  value={url}
                  onChange={(e) => updateUrl(i, e.target.value)}
                  placeholder="https://example.com/feed.xml"
                  aria-label={`${label} URL ${i + 1}`}
                  className={`${controlClasses} min-w-0 flex-1`}
                />
              }
              // Named as its box is: the type's label is "RSS feed" already,
              // and "Remove RSS feed feed 1" said it twice (#951).
              remove={
                <RemoveButton
                  label={`Remove ${label} URL ${i + 1}`}
                  onClick={() => urlRows.removeAt(i)}
                />
              }
            />
            {url.trim() !== "" && (
              <div className="flex flex-col gap-1.5">
                <FeedTest url={url} onPick={(picked) => updateUrl(i, picked)} />
                <FeedHealthBadge health={health?.[url.trim()]} />
                {feed.fullArticles && feed.reading !== "hidden" && <SitesAway health={health?.[url.trim()]} />}
              </div>
            )}
          </div>
        ))}
        {feed.urls.length < MAX_FEED_URLS && (
          <AddButton onClick={() => urlRows.add("")}>+ Add feed</AddButton>
        )}
      </ListPanel>
      <TextField
        label="Card title (optional — defaults to the first feed's own)"
        placeholder=""
        value={feed.title}
        onChange={(e) => onChange({ title: e.target.value })}
      />
      <NumberRow
        label="Entries to show"
        min={1}
        max={15}
        clampOnInput
        value={feed.count}
        onChange={(count) => onChange({ count })}
      />
      <ToggleRow
        label="Show summaries"
        hint="Add a short snippet from each entry under its headline."
        checked={feed.summaries}
        onChange={(summaries) => onChange({ summaries })}
      />
      <ToggleRow
        label="Show pictures"
        hint="A small picture beside each entry that has one, where the card is wide enough: half the board on a large screen."
        checked={feed.pictures}
        onChange={(pictures) => onChange({ pictures })}
      />
      <SelectField
        label="On the Reading page"
        hint="Reading shows every feed card's stories together, with more of each. The card on its board stays as it is."
        value={feed.reading}
        onChange={(e) => onChange({ reading: e.target.value as FeedReading })}
      >
        <option value="shown">Its stories and their pictures</option>
        <option value="noPictures">Its stories, without pictures</option>
        <option value="hidden">Not shown</option>
      </SelectField>
      {feed.reading !== "hidden" && (
        <ToggleRow
          label="Fetch full articles"
          hint="When a feed has only a summary or the start of a story, opening it on Reading fetches its page from its site, once a day at most, and shows the article. Some sites don't allow it: their stories open there. Permissions, in Accounts & groups, says for whom."
          checked={feed.fullArticles}
          onChange={(fullArticles) => onChange({ fullArticles })}
        />
      )}
    </>
  );
}
