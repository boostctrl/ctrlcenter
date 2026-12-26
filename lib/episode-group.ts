// "S02E03–E05", or "S01E10–S02E01" across seasons: the first and the last
// of a show's episodes on a day, by their numbers. A line can end after a
// dash, so what follows stays with it (#1246).
export function episodeGroupDetail(items: readonly { season?: number; episode?: number }[]): string {
  const count = `${items.length} episodes`;
  const numbered = items.filter((i) => i.season !== undefined && i.episode !== undefined);
  if (numbered.length !== items.length || numbered.length < 2) return count;
  numbered.sort((a, b) => a.season! - b.season! || a.episode! - b.episode!);
  const pad = (n: number) => String(n).padStart(2, "0");
  const [first, last] = [numbered[0], numbered[numbered.length - 1]];
  const from = `S${pad(first.season!)}E${pad(first.episode!)}`;
  const to = last.season === first.season ? `E${pad(last.episode!)}` : `S${pad(last.season!)}E${pad(last.episode!)}`;
  return `${count} · ${from}–\u2060${to}`;
}
