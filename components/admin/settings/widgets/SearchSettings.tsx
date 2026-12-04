"use client";

import { SEARCH_ENGINES, SEARCH_ENGINE_KEYS, type SearchEngine } from "@/lib/search";
import { AddButton, Card, Hint, ListPanel, RemoveButton, SelectField, TextField, controlClasses, fieldLabelClasses } from "../../ui";
import type { SettingsDraft } from "../useSettingsDraft";

// The Search card on Admin → General (#640): search is a fixture of the
// site bar on every page, not a widget, so where it goes (the engine) and
// your own bangs sit with the site. Its switch hides the field; the bar and
// its menu stay. Where the field sits is on Site look's Site bar card, which
// can turn it off too (#672).
export default function SearchSettings({ d }: { d: SettingsDraft }) {
  const { settings, setSettings, bangs, bangRows, updateBang } = d;
  return (
    <Card
      title="Search"
      intro="The field in the site bar, on every page: it finds apps, bookmarks, boards and pages as you type, and searches the web on Enter. Ctrl K or / opens it from anywhere. Where it sits in the bar is on Site look."
      toggle={{
        checked: settings.search.field,
        onChange: (field) => setSettings({ ...settings, search: { ...settings.search, field } }),
        label: "Search field in the site bar",
      }}
    >
        <SelectField
          label="Search engine"
          value={settings.search.engine}
          onChange={(e) =>
            setSettings({
              ...settings,
              search: { ...settings.search, engine: e.target.value as SearchEngine },
            })
          }
        >
          {SEARCH_ENGINE_KEYS.map((key) => (
            <option key={key} value={key}>
              {key === "custom" ? "Custom…" : SEARCH_ENGINES[key].label}
            </option>
          ))}
        </SelectField>
        {settings.search.engine === "custom" && (
          <TextField
            label="Custom search URL (use %s for the query)"
            placeholder="https://example.com/search?q=%s"
            value={settings.search.customUrl}
            onChange={(e) =>
              setSettings({
                ...settings,
                search: { ...settings.search, customUrl: e.target.value },
              })
            }
          />
        )}
        <Hint>
          Pressing Enter in the search field opens the top match, or searches
          here when nothing matches.
        </Hint>
      <div role="group" aria-labelledby="search-bangs" className="flex flex-col gap-2">
        <span id="search-bangs" className={fieldLabelClasses}>
          Custom bangs
        </span>
        <Hint>
          Type <span className="text-ink-60">!key term</span> in the search field to jump to a site (use{" "}
          <span className="text-ink-60">%s</span> for the term). Built-ins (<span className="text-ink-60">!yt</span>,{" "}
          <span className="text-ink-60">!gh</span>, <span className="text-ink-60">!w</span>…) plus your app names and
          subtitles work already.
        </Hint>
        <ListPanel>
          {bangs.map((b, i) => (
            <div key={bangRows.keys[i] ?? i} className="flex items-center gap-2">
              <span className="text-ink-40">!</span>
              <input
                value={b.key}
                onChange={(e) =>
                  updateBang(i, {
                    key: e.target.value.replace(/[^a-z0-9]/gi, "").toLowerCase(),
                  })
                }
                placeholder="key"
                aria-label={`Bang ${i + 1} key`}
                className={`${controlClasses} w-24`}
              />
              <input
                value={b.url}
                onChange={(e) => updateBang(i, { url: e.target.value })}
                placeholder="https://example.com/search?q=%s"
                aria-label={`Bang ${i + 1} URL`}
                className={`${controlClasses} min-w-0 flex-1`}
              />
              <RemoveButton
                label={`Remove bang ${i + 1}`}
                onClick={() => bangRows.removeAt(i)}
              />
            </div>
          ))}
          <AddButton onClick={() => bangRows.add({ key: "", url: "" })}>
            + Add bang
          </AddButton>
        </ListPanel>
      </div>
    </Card>
  );
}
