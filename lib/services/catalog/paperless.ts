// Paperless-ngx: its REST API with a user's token. Its documents, how many are
// still in the inbox (none said without an inbox tag), when the newest came,
// and the imports that failed and haven't been dismissed: a scan it couldn't
// read says so nowhere but on its own page. Each counts what that user can see.
// Of its tasks those that take a document in, and not the ones it does for
// itself, such as training its classifier: nothing's lost when one of those
// fails, and it does it again. Asked for failures alone, as a page of the
// newest 100 can be all successes; a version before 3 spells that otherwise and
// refuses it, which reads as not checked. Its version is in its page's own settings, which a user made for
// the API alone may not see.
import { defineLite } from "./schema";

export const paperless = defineLite({
  id: "paperless",
  label: "Paperless-ngx",
  tagline: "Documents",
  icon: "paperless-ngx",
  group: "Household",
  intro: "How many documents it holds, how many wait in the inbox, how long ago the last one was added, and the imports that failed. Never what a document is about.",
  placeholder: "http://192.168.1.10:8000",
  credentials: "apiKey",
  keyLabel: "API token",
  keyHint: "Paperless-ngx → your name → My Profile → API Auth Token. It counts the documents that user can see. A user of its own needs to view documents and tasks.",
  images: ["paperless-ngx/paperless-ngx", "paperless-ngx"],
  webPorts: [8000],
  liveMs: 60_000,
  auth: { type: "header", name: "Authorization", prefix: "Token " },
  requests: {
    statistics: { path: "/api/statistics/" },
    newest: { path: "/api/documents/?page_size=1&ordering=-added&fields=id,added", optional: true },
    failed: { path: "/api/tasks/?acknowledged=false&status=failure&task_type=consume_file&page_size=100", optional: true },
    settings: { path: "/api/ui_settings/", optional: true },
  },
  probe: { from: "statistics", expect: "$.documents_total", version: "$.settings.version", versionFrom: "settings" },
  fields: [
    { label: "Documents", one: "Document", from: "statistics", path: "$.documents_total", none: "No documents yet" },
    { label: "In the inbox", from: "statistics", path: "$.documents_inbox", missing: "No tag marks its inbox" },
    { label: "Last added", from: "newest", path: "$.results[0].added", format: "since", missing: "Nothing added yet" },
  ],
  health: [
    {
      from: "failed",
      path: "$.results[*]",
      reduce: "count",
      where: '.task_type == "consume_file"',
      names: "{input_data.filename}",
      known: "{task_id}",
      own: true,
      test: "> 0",
      says: "{n} {import has|imports have} failed",
      warn: true,
    },
  ],
});
