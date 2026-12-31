// How long a refusal lasts, in words: "1 minute", "12 minutes", "2 hours".
// Rounded up, so that trying again when it says so works.
export function waitWords(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const [n, unit] = minutes < 90 ? [minutes, "minute"] : [Math.ceil(minutes / 60), "hour"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
