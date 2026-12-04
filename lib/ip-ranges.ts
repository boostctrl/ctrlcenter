// Addresses and CIDR ranges as the settings and the environment take them,
// matched with Node's BlockList: the reverse proxy's addresses that
// forward-auth headers are believed from (#504), and the proxies a client's
// address is stepped past (TRUSTED_PROXIES, #675).
import { BlockList, isIP } from "node:net";

type Entry = { address: string; prefix: number | null; type: "ipv4" | "ipv6" };

// An address or a CIDR range; null when it's neither.
function entryOf(entry: string): Entry | null {
  const [address, bits] = entry.trim().split("/");
  const v = isIP(address);
  if (!v) return null;
  const type = v === 4 ? "ipv4" : "ipv6";
  if (bits === undefined) return { address, prefix: null, type };
  const prefix = Number(bits);
  const max = v === 4 ? 32 : 128;
  return /^\d+$/.test(bits) && prefix >= 0 && prefix <= max ? { address, prefix, type } : null;
}

// The entries that aren't an address or a range, for a setting to refuse.
export function badRangeEntries(entries: readonly string[]): string[] {
  return entries.filter((e) => e.trim() !== "" && !entryOf(e));
}

// Whether an address is in one of the entries (those that aren't an address
// or a range are left out). An IPv4 address in its IPv6-mapped form
// (::ffff:10.0.0.2, as a dual-stack socket reports it) matches as IPv4.
export function rangeMatcher(entries: readonly string[]): (ip: string | null | undefined) => boolean {
  const list = new BlockList();
  let any = false;
  for (const e of entries) {
    const entry = entryOf(e);
    if (!entry) continue;
    any = true;
    if (entry.prefix === null) list.addAddress(entry.address, entry.type);
    else list.addSubnet(entry.address, entry.prefix, entry.type);
  }
  return (ip) => {
    if (!any || !ip) return false;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip.trim());
    const address = mapped ? mapped[1] : ip.trim();
    const v = isIP(address);
    return v !== 0 && list.check(address, v === 4 ? "ipv4" : "ipv6");
  };
}
