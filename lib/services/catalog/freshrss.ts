// FreshRSS: its Google Reader API, off until an admin of FreshRSS allows API
// access, and signed in to with a user's name and the API password that user
// set. What's unread, how many feeds it follows and when the last article came
// in. The API doesn't say which feeds fail or when they were last fetched, so
// there's no health rule: fetching that stopped shows as a last article that
// gets old.
import { defineLite } from "./schema";

export const freshrss = defineLite({
  id: "freshrss",
  label: "FreshRSS",
  tagline: "News feeds",
  icon: "freshrss",
  group: "Household",
  intro: "How many articles are unread, how many feeds it follows, and how long ago the last article came in. Never what an article or a feed is.",
  placeholder: "http://192.168.1.10:8080",
  credentials: "userPass",
  passwordLabel: "API password",
  signInHint: "Your FreshRSS username, and the API password from its Settings → Profile, which isn't the one you sign in with. Allow API access first, under Administration → Authentication.",
  images: ["freshrss/freshrss", "freshrss"],
  webPorts: [80],
  liveMs: 60_000,
  auth: {
    type: "session",
    login: {
      path: "/api/greader.php/accounts/ClientLogin",
      form: true,
      body: { Email: "{username}", Passwd: "{password}" },
      lines: true,
      token: { path: "$.Auth", header: "Authorization", prefix: "GoogleLogin auth=" },
      off: { status: 503, says: "Its API is off: allow API access in FreshRSS, under Administration → Authentication" },
    },
  },
  requests: {
    unread: { path: "/api/greader.php/reader/api/0/unread-count?output=json" },
    feeds: { path: "/api/greader.php/reader/api/0/subscription/list?output=json", optional: true },
  },
  probe: { from: "unread", expect: "$.unreadcounts" },
  fields: [
    { label: "Unread", from: "unread", path: "$.max", none: "All read" },
    { label: "Feeds", one: "Feed", from: "feeds", path: "$.subscriptions[*]", reduce: "count" },
    // The last count is for them all: read or not, by when it came in rather
    // than the date it was written.
    { label: "Last article", from: "unread", path: "$.unreadcounts[-1].newestItemTimestampUsec", format: "since", missing: "Nothing fetched yet", given: "Feeds" },
  ],
});
