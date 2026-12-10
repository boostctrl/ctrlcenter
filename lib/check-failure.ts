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
export const DNS_NAME_REASONS = {
  missing: "The name doesn't resolve there",
  refused: "The server refused the lookup",
  noAddress: "The name has no address there",
  invalid: "Not a name to look up",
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
  for (const link of chain(e)) {
    if (link.name === "AbortError" || link.name === "TimeoutError") {
      return timeoutMs ? `Timed out after ${Math.round(timeoutMs / 1000)}s` : "Timed out";
    }
    const code = typeof link.code === "string" ? link.code : "";
    if (BY_CODE[code]) return BY_CODE[code];
    // fetch refuses the ports browsers do (an RTSP camera's 554, say) before
    // connecting, with no code: only this exact message says so.
    if (link.message === "bad port") return "Port not allowed for HTTP";
    if (code.startsWith("ERR_SSL_") || code.startsWith("ERR_TLS_")) return "TLS handshake failed";
  }
  return null;
}

// A reason inside a sentence: "Name not found" → "name not found", while
// "TLS handshake failed" and "DNS server didn't answer" keep their capitals.
export const reasonInSentence = (reason: string): string =>
  /^[A-Z][a-z]/.test(reason) ? reason.charAt(0).toLowerCase() + reason.slice(1) : reason;
