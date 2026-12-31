// What a disk's line is called in the Monitor's recorded history
// (lib/monitor-history.ts): a digest of the id its NAS gives it, so what's
// recorded holds numbers and no name, and stays the same disk's when a restart
// gives it another device letter. Its page, which has the disk, finds the line
// by it. Nothing imported: the sample history is made with it too.
export function diskMetric(id: string): string {
  // FNV-1a, 32 bits: two of 64 disks share one less than once in a million homes.
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return `disk-${(h >>> 0).toString(16).padStart(8, "0")}`;
}
