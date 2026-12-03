// MAC and broadcast addresses for Wake-on-LAN (#546). Pure, for the schema,
// the editor and the sender alike.

// A MAC address as stored: six lowercase hex pairs joined by colons. Typed
// with colons, dashes, dots or nothing between, in any case, it's that; any
// other text is returned trimmed, for the check to refuse.
export function normalizeMac(input: string): string {
  const hex = input.trim().replace(/[:.\-\s]/g, "");
  return /^[0-9a-f]{12}$/i.test(hex) ? hex.toLowerCase().match(/../g)!.join(":") : input.trim();
}

export const MAC_PATTERN = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/;
export const isMac = (v: string): boolean => MAC_PATTERN.test(v);

// An IPv4 address, each part 0-255: where the magic packet is sent.
export function isIpv4(v: string): boolean {
  const parts = v.trim().split(".");
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

// Where a packet goes when the app names nowhere: the local network's
// broadcast, as most hosts are set up.
export const DEFAULT_WAKE_ADDRESS = "255.255.255.255";
