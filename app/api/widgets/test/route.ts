import { NextRequest, NextResponse } from "next/server";
import { restoreWidgets } from "@/lib/config";
import { z } from "zod";
import { isAdminRequest } from "@/lib/api-auth";
import { requireRecentAuth } from "@/lib/reauth";
import { getSiteConfig } from "@/lib/config";
import { apiListPaths, buildApiView, fetchApiJson } from "@/lib/api-widget";
import { ServiceError } from "@/lib/services/http";
import { isSavedUrl, withoutEnvSecrets } from "@/lib/secrets";
import { SECRET_PLACEHOLDER, widgetInstanceSchema, type InstanceOf } from "@/lib/schema";

// Admin-only "Test" for an API widget (#302): fetch the endpoint with the
// values in the form (before saving) and answer with the raw response
// (clipped) beside the mapped view, so the admin can see what their paths
// pick out, and which of them reach a list (#1518). `${ENV}` references only expand for the widget's own saved
// request — the same URL, method, headers and body (#378); anything typed
// differently gets them as nothing, so a probe can't carry a secret to a new
// host, or into a header the saved request doesn't send.
const RAW_CAP = 4000;
const bodySchema = z.object({ widget: widgetInstanceSchema });

type ApiRequest = Pick<InstanceOf<"api">, "url" | "method" | "headers" | "body">;
function isSavedRequest(w: ApiRequest, saved: ApiRequest): boolean {
  const headers = (r: ApiRequest) => JSON.stringify(r.headers.map((h) => [h.name, h.value]));
  return (
    isSavedUrl(w.url, saved.url) &&
    w.method === saved.method &&
    w.body === saved.body &&
    headers(w) === headers(saved)
  );
}

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.widget.type !== "api") {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const { settings, widgets } = await getSiteConfig();
  const saved = widgets.find((x) => x.id === parsed.data.widget.id);
  // A placeholder in the form stands for the stored header value (#382).
  const w = saved ? restoreWidgets([parsed.data.widget], [saved])[0] : parsed.data.widget;
  if (w.type !== "api") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  // A stored value sent to another address is a stored secret re-pointed,
  // as a save changing the address is (#378): it asks for a recent
  // confirmation first, or a session alone could have it sent where it
  // chose. Typed values, or the saved address, need none.
  const own = saved?.type === "api" && isSavedRequest(w, saved);
  // The saved request (address, method, headers and body) is its own, as
  // the save and the environment's references judge it (#378): a stored
  // value sent in any other is re-pointed, and asks first.
  const storedSent = saved?.type === "api" && JSON.stringify(parsed.data.widget).includes(SECRET_PLACEHOLDER);
  if (storedSent && !own) {
    const recent = await requireRecentAuth(request, "Sending what's saved here to another address");
    if (!recent.ok) return recent.response;
  }
  try {
    const data = await (own ? fetchApiJson(w) : withoutEnvSecrets(() => fetchApiJson(w)));
    const pretty = JSON.stringify(data, null, 2);
    const raw = pretty.length > RAW_CAP ? `${pretty.slice(0, RAW_CAP)}\n…` : pretty;
    const lists = apiListPaths(w, data);
    try {
      return NextResponse.json({ ok: true, raw, lists, view: buildApiView(w, data, { now: Date.now(), timeZone: settings.timezone || "UTC", timeFormat: settings.timeFormat }) });
    } catch (e) {
      return NextResponse.json({ ok: false, raw, lists, error: e instanceof ServiceError ? e.message : "Couldn't map it" });
    }
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof ServiceError ? e.message : "Fetch failed" });
  }
}
