// UniFi's devices allowed offline (#723): gear that comes and goes, like
// Wi-Fi cameras that aren't fixed, turned the integration's ring red when
// nothing was wrong. The integration says how many may be offline; past
// that, every offline device is trouble again. Shared by the server and the
// tiles, so it imports nothing.

// The most an integration may allow.
export const MAX_OFFLINE_ALLOWED = 100;

// Whether more devices are offline than the integration allows.
export function devicesDown(devices: { disconnected: number; allowed?: number }): boolean {
  return devices.disconnected > (devices.allowed ?? 0);
}
