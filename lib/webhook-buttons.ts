// Sending one of the admin's outbound buttons (#546): its method to its
// address, with its body, JSON sent as JSON and anything else as text. Ten
// seconds, then it gives up. The answer is reported by its status alone;
// what the receiver said back stays there.
import { expandEnvRefs, unsetEnvRefs } from "./secrets";
import type { WebhookButton } from "./schema";
import { errorReason } from "./log";

export type ButtonResult = { ok: true; status: number } | { ok: false; error: string };

const TIMEOUT_MS = 10_000;

const isJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

export async function runWebhookButton(button: WebhookButton, fetchImpl: typeof fetch = fetch): Promise<ButtonResult> {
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
    const res = await fetchImpl(url, {
      method: button.method,
      body,
      headers: body ? { "Content-Type": isJson(body) ? "application/json" : "text/plain; charset=utf-8" } : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "follow",
    });
    void res.body?.cancel().catch(() => {});
    return res.ok ? { ok: true, status: res.status } : { ok: false, error: `HTTP ${res.status}` };
  } catch (e) {
    const name = (e as Error)?.name;
    return { ok: false, error: name === "TimeoutError" ? "No answer in 10 seconds" : `Couldn't reach it (${errorReason(e)})` };
  }
}
