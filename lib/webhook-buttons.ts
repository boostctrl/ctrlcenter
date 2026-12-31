// Sending one of the admin's outbound buttons (#546): its method to its
// address, with its body, JSON sent as JSON and anything else as text. Ten
// seconds, then it gives up. A redirect is followed on the same host alone, as
// a service's is. The answer is reported by its status alone; what the
// receiver said back stays there.
import { expandEnvRefs, unsetEnvRefs } from "./secrets";
import type { WebhookButton } from "./schema";
import { errorReason } from "./log";
import { ServiceError, serviceFetch } from "./services/http";

export type ButtonResult = { ok: true; status: number } | { ok: false; error: string };

const TIMEOUT_MS = 10_000;

const isTimeout = (e: unknown): boolean => e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
const isJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

export async function runWebhookButton(button: WebhookButton): Promise<ButtonResult> {
  let url: URL;
  // Sent without it, the button said it was done.
  const unset = [...new Set(unsetEnvRefs(button.url))];
  if (unset.length > 0) return { ok: false, error: `${unset.join(" and ")} in its address isn't set: give it to CtrlCenter's container` };
  try {
    // An address given as an environment reference, ${HA_WEBHOOK} (#656),
    // as the API widget and the integrations read one.
    url = new URL(expandEnvRefs(button.url).trim());
  } catch {
    return { ok: false, error: "Its address isn't set, or isn't one" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, error: "Its address must start with http:// or https://" };
  const body = button.method === "GET" || button.body.trim() === "" ? undefined : button.body;
  try {
    const headers = body ? { "Content-Type": isJson(body) ? "application/json" : "text/plain; charset=utf-8" } : undefined;
    const res = await serviceFetch(url.href, { method: button.method, body, headers }, TIMEOUT_MS);
    void res.body?.cancel().catch(() => {});
    return res.ok ? { ok: true, status: res.status } : { ok: false, error: `HTTP ${res.status}` };
  } catch (e) {
    if (e instanceof ServiceError) return { ok: false, error: e.message };
    return { ok: false, error: isTimeout(e) ? "No answer in 10 seconds" : `Couldn't reach it (${errorReason(e)})` };
  }
}
