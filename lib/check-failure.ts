// Why a request or a connection got no answer (#666), in words from a fixed
// list: "Unreachable" covered a name the server can't resolve, a refused
// port, a timeout and an untrusted certificate alike, each with its own fix.
//
// The words only ever come from this list, never from an error's own message,
// so nothing internal (an address, a path, a library's wording) reaches a
// status page or an alert. Node puts the reason in an error's `code`; fetch
// (undici) wraps it as the `cause` of a bare "fetch failed".

// What a DNS check that names what to look up (#780) says when the server
// answers without an address for it.
// An outage's, whose check got an HTTP code (#1343). It's for admins, who
// alone are shown codes (#1191): the history's route leaves it out for others.
export const httpReason = (status: number) => `HTTP ${status}`;
export const isHttpReason = (reason: string | undefined) => reason !== undefined && /^HTTP \d+$/.test(reason);

export const DNS_NAME_REASONS = {
  missing: "The name doesn't resolve there",
  refused: "The server refused the lookup",
  noAddress: "The name has no address there",
  invalid: "Not a name to look up",
} as const;

// A check whose own address (#1406), written by hand, isn't one.
export const BAD_CHECK_URL = "Its address to check isn't one";

// fetch refuses the ports browsers keep out of web requests (9, 25, 554, 6000
// and the rest), before it connects (#974). The words stay plain here, because
// a check's reason is shown for an app too, and a camera on 554 cannot change
// its own port: the channel's detail in alerts.ts adds the advice where the
// address is the reader's to change, and the Help points a check at a TCP check.
export const PORT_REFUSED = "Port not allowed for web requests";

// What fetch turns down before it sends anything, with no code, by how each of
// its messages starts or ends: they go on with what they were given.
const UNSENDABLE: [RegExp, string][] = [
  [/^Request cannot be constructed from a URL that includes credentials/, "A name and password can't be part of the address"],
  [/ is an invalid header (?:name|value)\.?$/, "A key or a header has a character that can't be sent"],
];
export const unsendable = (e: unknown): string | null => (e instanceof TypeError ? (UNSENDABLE.find(([says]) => says.test(e.message))?.[1] ?? null) : null);

// Why a ping failed (#781), beside "Name not found" and "No reply in Ns":
// there's no ping to run, or the container may not ping (#875 gives each
// its next step).
export const PING_REASONS = {
  missing: "No ping command here",
  notAllowed: "Ping isn't allowed here",
} as const;

// Why a push check is down (#873): its job hasn't called since CtrlCenter
// started (or ever), its last call is older than its interval and a minute,
// or it called to say it had failed (#775).
export const PUSH_REASONS = {
  none: "No ping yet",
  late: "Ping overdue",
  failed: "Its job said it failed",
} as const;

// Why a keyword or JSON check is down although it got the code it expected
// (#1071): what it read wasn't what it looks for. Only these say so beside
// an HTTP code, so the admin's words put them before it. The keyword and
// the query themselves stay out, as every reason's words do.
export const CONTENT_REASONS = {
  keyword: "Keyword not found",
  jsonNoMatch: "The JSON query didn't match",
  notJson: "The answer isn't JSON",
  badQuery: "The JSON query isn't valid",
  tooLarge: "The page is too large to search",
} as const;

// A name that didn't resolve, or a DNS server that didn't answer: the app's
// page then points to the documentation on split-horizon DNS.
export const DNS_REASONS: ReadonlySet<string> = new Set(["Name not found", "DNS server didn't answer"]);

const BY_CODE: Record<string, string> = {
  ENOTFOUND: "Name not found",
  EAI_NONAME: "Name not found",
  EAI_NODATA: "Name not found",
  EAI_AGAIN: "DNS server didn't answer",
  // c-ares, for a DNS check's own query (dns.Resolver).
  ETIMEOUT: "DNS server didn't answer",
  ESERVFAIL: "DNS server couldn't look it up",
  ECONNREFUSED: "Connection refused",
  ECONNRESET: "Connection dropped",
  EPIPE: "Connection dropped",
  UND_ERR_SOCKET: "Connection dropped",
  ETIMEDOUT: "Timed out connecting",
  UND_ERR_CONNECT_TIMEOUT: "Timed out connecting",
  UND_ERR_HEADERS_TIMEOUT: "Timed out waiting for an answer",
  UND_ERR_BODY_TIMEOUT: "Timed out waiting for an answer",
  EHOSTUNREACH: "Host unreachable",
  EHOSTDOWN: "Host unreachable",
  ENETUNREACH: "Network unreachable",
  DEPTH_ZERO_SELF_SIGNED_CERT: "Certificate not trusted",
  SELF_SIGNED_CERT_IN_CHAIN: "Certificate not trusted",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Certificate not trusted",
  UNABLE_TO_GET_ISSUER_CERT: "Certificate not trusted",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "Certificate not trusted",
  CERT_UNTRUSTED: "Certificate not trusted",
  CERT_HAS_EXPIRED: "Certificate expired",
  CERT_NOT_YET_VALID: "Certificate not valid yet",
  ERR_TLS_CERT_ALTNAME_INVALID: "Certificate is for another name",
  EPROTO: "TLS handshake failed",
};

type Link = { name?: string; code?: unknown; message?: unknown };

// The error and the causes it wraps, outermost first, a few deep.
function chain(e: unknown): Link[] {
  const out: Link[] = [];
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur && typeof cur === "object"; i++) {
    out.push(cur as Link);
    cur = (cur as { cause?: unknown }).cause;
  }
  return out;
}

// The reason, or null when the error is none of these. `timeoutMs` is the
// check's budget, so a timeout says how long it waited.
export function failureReason(e: unknown, timeoutMs?: number): string | null {
  const unsent = unsendable(e);
  if (unsent) return unsent;
  for (const link of chain(e)) {
    if (link.name === "AbortError" || link.name === "TimeoutError") {
      return timeoutMs ? `Timed out after ${Math.round(timeoutMs / 1000)}s` : "Timed out";
    }
    const code = typeof link.code === "string" ? link.code : "";
    if (BY_CODE[code]) return BY_CODE[code];
    // fetch refuses the ports browsers do (an RTSP camera's 554, say) before
    // connecting, with no code: only this exact message says so.
    if (link.message === "bad port") return PORT_REFUSED;
    if (code.startsWith("ERR_SSL_") || code.startsWith("ERR_TLS_")) return "TLS handshake failed";
  }
  return null;
}

// Whether a text is one of the reasons above (#916): an integration that
// can't be reached says why with them, as an app's check does.
const REASONS = new Set([...Object.values(BY_CODE), ...UNSENDABLE.map(([, reason]) => reason), "Timed out", PORT_REFUSED, "TLS handshake failed"]);
export function isFailureReason(text: string): boolean {
  return REASONS.has(text) || /^Timed out after \d+s$/.test(text);
}

// A reason inside a sentence: "Name not found" → "name not found", while
// "TLS handshake failed" and "DNS server didn't answer" keep their capitals.
export const reasonInSentence = (reason: string): string =>
  /^[A-Z][a-z]/.test(reason) ? reason.charAt(0).toLowerCase() + reason.slice(1) : reason;
