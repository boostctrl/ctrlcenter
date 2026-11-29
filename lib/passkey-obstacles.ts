// Why a passkey can't be made or used at this address (#573), in words the
// person can act on, checked before the browser is asked. Without it each
// of these failed with a message that blamed the browser, or, for a proxy
// that doesn't pass the public address on, only after the device had
// already made a passkey the server then refused.
//
// Pure, so the account page (before anyone presses Add) and the options
// routes (when a browser asks anyway) give the same answer.

export type PasskeyContext = {
  // Whether the page is a secure context: HTTPS, or localhost. Browsers
  // hide WebAuthn from any other page, so it reads as unsupported. The
  // server takes it as given: a request for options came from code that
  // could already see WebAuthn.
  secure: boolean;
  // Whether the browser offers WebAuthn at all.
  supported: boolean;
  // The relying party: the host CtrlCenter believes it is at.
  host: string;
  // The origin the server checks the browser's answer against, and the one
  // the browser is actually at; either unknown is no obstacle.
  expectedOrigin?: string | null;
  origin?: string | null;
};

// An IPv4 or IPv6 address, as a URL's hostname spells it ([::1] in
// brackets). WebAuthn takes a domain name only.
export function isIpAddress(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[") || host.includes(":");
}

// The reason, or null when nothing stands in the way. `doing` is what the
// person is trying: adding a passkey, or signing in with one.
export function passkeyObstacle(c: PasskeyContext, doing: "add" | "use" = "add"): string | null {
  const goal = doing === "add" ? "to add one" : "to sign in with one";
  if (!c.secure) {
    return `Passkeys need HTTPS, and this page came over plain http. Open CtrlCenter over HTTPS, at its domain name, ${goal}.`;
  }
  if (isIpAddress(c.host)) {
    return `Passkeys need a domain name, and this page is at ${c.host}, an IP address. Open CtrlCenter at its domain name ${goal}.`;
  }
  if (c.expectedOrigin && c.origin && c.expectedOrigin !== c.origin) {
    return (
      `This page is at ${c.origin}, but CtrlCenter thinks it is at ${c.expectedOrigin}, so a passkey wouldn't check out. ` +
      "If a reverse proxy is in front of it, have the proxy pass on the X-Forwarded-Proto and X-Forwarded-Host headers."
    );
  }
  if (!c.supported) return doing === "add" ? "This browser can't make passkeys." : "This browser can't use passkeys.";
  return null;
}
