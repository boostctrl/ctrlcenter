"use client";

import { useId, useRef, useState } from "react";
import {
  API_DISPLAYS,
  API_FORMATS,
  MAX_API_FIELDS,
  MAX_API_HEADERS,
  MAX_API_REFRESH,
  MIN_API_REFRESH,
  type ApiFormat,
  type InstanceOf,
} from "@/lib/schema";
import type { ApiListPath, ApiView } from "@/lib/api-widget";
import { apiIsMeasured, formatApiNumber } from "@/lib/api-format";
import {
  AddButton,
  Button,
  Hint,
  ListPanel,
  ListRow,
  NumberField,
  NumberRow,
  RemoveButton,
  SelectField,
  TextArea,
  TextField,
  ToggleRow,
  controlClasses,
} from "../../ui";
import { ApiMore, ApiRowLine } from "@/components/widgets/ApiWidget";
import { onEachBoard, type InstanceEditorProps } from "./index";
import { fetchConfirming } from "@/components/admin/reauth";

type Api = InstanceOf<"api">;
type Field = Api["fields"][number];

const DISPLAY_LABELS: Record<Api["display"], string> = {
  stat: "A number (stat)",
  gauge: "A gauge",
  kv: "Key/value rows",
  list: "A list",
};

// How a value reads (#1416), each with what it looks like.
const FORMAT_LABELS: Record<ApiFormat, string> = {
  bytes: "A size (1.2 TiB)",
  rate: "A speed (12 MiB/s)",
  percent: "A percentage (91.3%)",
  duration: "A duration (3d 4h)",
  date: "A date (Dec 30, 8:00 AM)",
  since: "Time since (3h ago)",
};
// What a format is read from, for a card with a value in it.
const READ_FROM: Partial<Record<ApiFormat, string>> = {
  bytes: "A size is read from bytes",
  rate: "A speed is read from bytes a second",
  percent: "A percentage is read from 0 to 100, so 0.62 is under 1%",
  duration: "A duration is read from seconds",
};
// And so what a threshold is typed in.
const TYPED_IN: Partial<Record<ApiFormat, string>> = { bytes: " (bytes)", rate: " (bytes a second)", percent: " (%)", duration: " (seconds)" };
const formatOptions = [
  <option key="" value="">
    As it comes
  </option>,
  ...API_FORMATS.map((f) => (
    <option key={f} value={f}>
      {FORMAT_LABELS[f]}
    </option>
  )),
];
const formatOf = (value: string): ApiFormat | undefined => API_FORMATS.find((f) => f === value);

const BLANK_FIELD: Field = { label: "", path: "", unit: "" };

// The two adds compose on the latest instance, so quick clicks batched in one
// tick each add a row (#163).
const addField = (prev: Api): Partial<Api> => {
  const fields = prev.fields.length > 0 ? prev.fields : [BLANK_FIELD];
  return fields.length < MAX_API_FIELDS ? { fields: [...fields, BLANK_FIELD] } : {};
};
const addHeader = (prev: Api): Partial<Api> =>
  prev.headers.length < MAX_API_HEADERS ? { headers: [...prev.headers, { name: "", value: "" }] } : {};

// Counts the list a path reaches (#1518).
const countList =
  ({ of, path }: ApiListPath) =>
  (prev: Api): Partial<Api> => {
    const counted = `${path}.length`;
    if (typeof of !== "number") return { list: { ...prev.list, [of]: counted } };
    const fields = prev.fields.length > 0 ? prev.fields : [BLANK_FIELD];
    return { fields: fields.map((f, i) => (i === of ? { ...f, path: counted } : f)) };
  };
// Where a path of the form's is now, to tell whether it's still the one tested.
const pathAt = (w: Api, of: ApiListPath["of"]): string => (typeof of === "number" ? w.fields[of]?.path : w.list[of])?.trim() || "$";

// An API widget's fields in its editor (Admin → Boards & widgets) (#302): where to fetch,
// what to pick out with JSONPath, how to show it and who sees it — and a Test
// button that shows the raw response beside what the paths pick.
export default function ApiSettings({ w, onChange, boards }: InstanceEditorProps<"api">) {
  const api: Api = w;
  const fields = api.fields.length > 0 ? api.fields : [{ label: "", path: "", unit: "" }];
  const setField = (i: number, patch: Partial<Field>) =>
    onChange({ fields: fields.map((f, idx) => (idx === i ? { ...f, ...patch } : f)) });
  const setThreshold = (key: "warn" | "critical", value: number | null) =>
    onChange({ thresholds: { ...api.thresholds, [key]: value } });
  const single = api.display === "stat" || api.display === "gauge";
  const formats = api.display === "list" ? [api.list.format] : (single ? fields.slice(0, 1) : fields).map((f) => f.format);
  const readFrom = [...new Set(formats)].flatMap((f) => (f && READ_FROM[f]) || []);
  const measured = apiIsMeasured(api);
  // A threshold is typed as the number comes, and says how it reads.
  const typedIn = (fields[0].format && TYPED_IN[fields[0].format]) || "";
  const reads = (n: number | null) => (n !== null && fields[0].format ? `Reads as ${formatApiNumber(n, fields[0].format)}` : undefined);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <TextField
          label="URL"
          placeholder="http://nas.lan/api/pool"
          value={api.url}
          onChange={(e) => onChange({ url: e.target.value })}
        />
        <SelectField
          label="Method"
          value={api.method}
          onChange={(e) => onChange({ method: e.target.value === "POST" ? "POST" : "GET" })}
        >
          <option value="GET">GET</option>
          <option value="POST">POST</option>
        </SelectField>
      </div>
      <ListPanel label="Headers">
        {api.headers.map((h, i) => (
          <ListRow
            key={i}
            first={
              <input
                value={h.name}
                onChange={(e) =>
                  onChange({ headers: api.headers.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)) })
                }
                placeholder="Authorization"
                aria-label={`Header ${i + 1} name`}
                className={`${controlClasses} min-w-0 flex-1`}
              />
            }
            second={
              <input
                type="password"
                autoComplete="off"
                value={h.value}
                onChange={(e) =>
                  onChange({ headers: api.headers.map((x, idx) => (idx === i ? { ...x, value: e.target.value } : x)) })
                }
                placeholder="Bearer ${NAS_TOKEN}"
                aria-label={`Header ${i + 1} value`}
                className={`${controlClasses} min-w-0 flex-1`}
              />
            }
            remove={
              <RemoveButton
                label={`Remove header ${i + 1}`}
                onClick={() => onChange({ headers: api.headers.filter((_, idx) => idx !== i) })}
              />
            }
          />
        ))}
        {api.headers.length < MAX_API_HEADERS && (
          <AddButton onClick={() => onChange(addHeader)}>
            + Add header
          </AddButton>
        )}
      </ListPanel>
      <Hint>
        Keep secrets out of the config: a header value like{" "}
        <code>{"Bearer ${NAS_TOKEN}"}</code> reads the token from that
        environment variable on the server. A token in the URL itself or in
        the request body is stored, and backed up, as written, so put it in a
        header instead.
      </Hint>
      {api.method === "POST" && (
        <TextArea
          label="Body (JSON)"
          mono
          rows={4}
          value={api.body}
          onChange={(e) => onChange({ body: e.target.value })}
        />
      )}

      <SelectField
        label="Show it as"
        value={api.display}
        onChange={(e) => onChange({ display: e.target.value as Api["display"] })}
      >
        {API_DISPLAYS.map((d) => (
          <option key={d} value={d}>
            {DISPLAY_LABELS[d]}
          </option>
        ))}
      </SelectField>

      {api.display === "list" ? (
        <div className="grid gap-4 @sm:grid-cols-2">
          <TextField
            label="List path"
            placeholder="$.items"
            value={api.list.path}
            onChange={(e) => onChange({ list: { ...api.list, path: e.target.value } })}
          />
          <TextField
            label="Each item's label"
            placeholder="$.name"
            value={api.list.label}
            onChange={(e) => onChange({ list: { ...api.list, label: e.target.value } })}
          />
          <TextField
            label="Each item's value (optional)"
            placeholder="$.status"
            value={api.list.value}
            onChange={(e) => onChange({ list: { ...api.list, value: e.target.value } })}
          />
          <SelectField
            label="The value reads as"
            value={api.list.format ?? ""}
            onChange={(e) => onChange({ list: { ...api.list, format: formatOf(e.target.value) } })}
          >
            {formatOptions}
          </SelectField>
        </div>
      ) : (
        <ListPanel label={single ? "Value" : "Rows"}>
          {(single ? fields.slice(0, 1) : fields).map((f, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input
                value={f.label}
                onChange={(e) => setField(i, { label: e.target.value })}
                placeholder="Label"
                aria-label={`Field ${i + 1} label`}
                className={`${controlClasses} min-w-0 flex-1 basis-28`}
              />
              <input
                value={f.path}
                onChange={(e) => setField(i, { path: e.target.value })}
                placeholder="$.used_pct"
                aria-label={`Field ${i + 1} JSONPath`}
                className={`${controlClasses} min-w-0 flex-[2] basis-40 font-mono text-xs`}
              />
              <select
                value={f.format ?? ""}
                onChange={(e) => setField(i, { format: formatOf(e.target.value) })}
                aria-label={`Field ${i + 1} reads as`}
                className={`${controlClasses} min-w-0 flex-1 basis-40`}
              >
                {formatOptions}
              </select>
              {/* A format has a unit of its own. */}
              {!f.format && (
                <input
                  value={f.unit}
                  onChange={(e) => setField(i, { unit: e.target.value })}
                  placeholder="Unit"
                  aria-label={`Field ${i + 1} unit`}
                  className={`${controlClasses} w-20 max-sm:flex-1`}
                />
              )}
              {!single && fields.length > 1 && (
                <RemoveButton
                  label={`Remove field ${i + 1}`}
                  onClick={() => onChange({ fields: fields.filter((_, idx) => idx !== i) })}
                />
              )}
            </div>
          ))}
          {!single && fields.length < MAX_API_FIELDS && (
            <AddButton onClick={() => onChange(addField)}>
              + Add row
            </AddButton>
          )}
        </ListPanel>
      )}
      <Hint>
        Paths pick a field out of the JSON: <code>$.status</code>,{" "}
        <code>{`$["disk usage"]`}</code>. <code>$.pools.length</code> counts a
        list, and <code>$.pools[0].used</code> takes from the first item in it.
        {api.display === "list" && " An item's paths start from the item."}
        {readFrom.length > 0 && ` ${readFrom.join(". ")}. A value that isn't a number shows as it comes.`}
      </Hint>

      {single && measured && (
        <div className="grid gap-4 @sm:grid-cols-2 @xl:grid-cols-3">
          {api.display === "gauge" && (
            <NumberField
              label={`Full at${typedIn}`}
              decimal
              positive
              value={api.max}
              hint={reads(api.max)}
              onChange={(max) => onChange({ max })}
            />
          )}
          <NumberField
            label={`Warn at${typedIn}`}
            decimal
            optional
            placeholder="None"
            value={api.thresholds.warn}
            hint={reads(api.thresholds.warn)}
            onChange={(warn) => setThreshold("warn", warn)}
          />
          <NumberField
            label={`Critical at${typedIn}`}
            decimal
            optional
            placeholder="None"
            value={api.thresholds.critical}
            hint={reads(api.thresholds.critical)}
            onChange={(critical) => setThreshold("critical", critical)}
          />
          <SelectField
            label="Counting"
            value={api.thresholds.direction}
            onChange={(e) =>
              onChange({ thresholds: { ...api.thresholds, direction: e.target.value === "below" ? "below" : "above" } })
            }
          >
            <option value="above">Up (at or above)</option>
            <option value="below">Down (at or below)</option>
          </SelectField>
        </div>
      )}
      {single && measured && (
        <ToggleRow
          label="Send alerts"
          hint={
            api.thresholds.warn === null && api.thresholds.critical === null
              ? "Set a warn or critical threshold to alert on."
              : "Past warn sends a warning, past critical a down alert, and coming back a recovery, through the channels in Monitoring → Alerts. Checked on the server at each refresh, whether or not a page is open."
          }
          checked={api.alerts === true}
          onChange={(alerts) => onChange({ alerts: alerts || undefined })}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Card title"
          maxLength={60}
          placeholder="API"
          value={api.title}
          onChange={(e) => onChange({ title: e.target.value })}
        />
        <SelectField
          label="Who sees it"
          value={api.visibility}
          onChange={(e) => onChange({ visibility: e.target.value === "public" || e.target.value === "members" ? e.target.value : "admin" })}
        >
          <option value="admin">Admins only</option>
          <option value="members">Members</option>
          <option value="public">Everyone</option>
        </SelectField>
      </div>
      {/* What each choice shows, as an integration tile's says (#1173). */}
      <Hint>
        {api.visibility === "admin"
          ? "Only admins, signed in, see this card."
          : `${api.visibility === "public" ? "Everyone gets this card, visitors and wall screens too" : "Anyone signed in gets this card"}: the values it picks out, never the URL, the headers or the rest of the response.`}
        {onEachBoard(boards)}
      </Hint>
      <NumberRow
        label="Refresh every (seconds)"
        min={MIN_API_REFRESH}
        max={MAX_API_REFRESH}
        value={api.refresh}
        onChange={(refresh) => onChange({ refresh })}
      />
      <ApiTest widget={api} onCount={(at) => onChange(countList(at))} />
    </>
  );
}

type TestResult = { ok: boolean; raw?: string; view?: ApiView; lists?: ApiListPath[]; error?: string };

// What the answer of a test depends on.
const shapeOf = (w: Api | null) =>
  w && JSON.stringify([w.url, w.method, w.headers, w.body, w.display, w.fields, w.list, w.thresholds, w.max]);

// What a test came to, for a screen reader, whose place stays on the button.
function said({ ok, view, error }: TestResult): string {
  if (!ok || !view) return `The test failed: ${error}`;
  if ("rows" in view) return `The widget shows ${view.rows.length === 1 ? "1 row" : `${view.rows.length} rows`}`;
  return `The widget shows ${[view.label, view.value, view.unit].filter(Boolean).join(" ")}`;
}

// Fetch with the form's values and show the raw response and what the paths
// picked out of it. A path that reached a list has a button that counts it.
function ApiTest({ widget, onCount }: { widget: Api; onCount: (at: ApiListPath) => void }) {
  const testButton = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [tested, setTested] = useState<Api | null>(null);
  const run = async () => {
    setBusy(true);
    setTested(widget);
    try {
      const res = await fetchConfirming("/api/widgets/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ widget }),
      });
      setResult(res.ok ? await res.json() : { ok: false, error: `HTTP ${res.status}` });
    } catch {
      setResult({ ok: false, error: "Network error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <Button ref={testButton} type="button" variant="ghost" size="sm" className="self-start" disabled={busy || !widget.url.trim()} onClick={run}>
        {busy ? "Testing…" : "Test"}
      </Button>
      <p role="status" className="sr-only">
        {!busy && result && said(result)}
      </p>
      {result && (
        // One column is as wide as the form too, not as the response's longest line.
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-ink-60">Response</span>
            {/* A stop for the keyboard, which couldn't scroll it. */}
            <pre tabIndex={0} role="group" aria-label="Response" className="max-h-64 overflow-auto rounded-lg bg-fg/[0.06] p-2 font-mono text-[11px] text-ink-70">
              {result.raw ?? "—"}
            </pre>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-ink-60">What the widget shows</span>
            {!busy && shapeOf(widget) !== shapeOf(tested) && <span className="text-xs text-ink-60">Changed since. Test again to see it.</span>}
            {result.ok && result.view ? (
              <ul className="flex flex-col gap-1 text-sm">
                {"rows" in result.view ? (
                  result.view.rows.map((r, i) => (
                    <li key={i}>
                      <ApiRowLine {...r} />
                    </li>
                  ))
                ) : (
                  <li>
                    <ApiRowLine
                      label={result.view.label || "Value"}
                      value={`${result.view.value}${result.view.unit ? ` ${result.view.unit}` : ""}${result.view.tone !== "ok" ? ` (${result.view.tone})` : ""}`}
                    />
                  </li>
                )}
              </ul>
            ) : (
              <span className="text-xs text-status-down">✗ {result.error}</span>
            )}
            {result.view && <ApiMore view={result.view} />}
            {tested?.display === widget.display &&
              result.lists
                ?.filter((at) => pathAt(widget, at.of) === at.path)
                .map((at) => (
                  <ReachedList
                    key={at.of}
                    at={at}
                    onCount={() => {
                      onCount(at);
                      // The button goes, and the keyboard's next press is Test.
                      testButton.current?.focus();
                    }}
                  />
                ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ReachedList({ at, onCount }: { at: ApiListPath; onCount: () => void }) {
  const id = useId();
  const whole = at.path === "$";
  const inItem = at.count === null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-60">
      <p id={id} className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
        {!whole ? <code>{at.path}</code> : inItem ? "An item" : "The whole response"} is a list
        {!inItem ? `, with ${at.count} in it now` : whole ? "" : " in an item"}. To show how many it has, end the path with{" "}
        <code>.length</code>.
      </p>
      <Button type="button" variant="ghost" size="sm" aria-describedby={id} onClick={onCount}>
        Add .length
      </Button>
    </div>
  );
}
