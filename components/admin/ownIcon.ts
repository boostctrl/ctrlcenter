// The icon the sets have for a thing's name (#1400), for one added by hand.

// Asked once a name for as long as the page is open: the icon field and Add
// both want it. One that couldn't be asked is asked again.
const asked = new Map<string, Promise<string>>();

// "" for a name with none, or when the server couldn't be asked.
export function ownIcon(name: string): Promise<string> {
  const named = name.trim().slice(0, 200);
  if (named.length < 2) return Promise.resolve("");
  const before = asked.get(named);
  if (before) return before;
  const asking = ask(named).catch(() => {
    asked.delete(named);
    return "";
  });
  asked.set(named, asking);
  return asking;
}

async function ask(name: string): Promise<string> {
  const res = await fetch("/api/setup/icons", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ names: [name] }),
  });
  if (!res.ok) throw new Error(String(res.status));
  const icon = ((await res.json()) as { icons?: unknown[] } | null)?.icons?.[0];
  return typeof icon === "string" ? icon : "";
}

// How long Add waits for one: without a connection the server is a while
// finding that out, and a letter will do.
const ADD_WAIT_MS = 3000;

// A new app's or bookmark's draft as it's added: with its own icon, by the name
// it has now, unless one was chosen, a letter among them (#1370).
export async function withOwnIcon<D extends { name: string; icon: string; iconChosen: boolean }>(d: D): Promise<D> {
  if (d.iconChosen) return d;
  const late = new Promise<string>((resolve) => setTimeout(() => resolve(""), ADD_WAIT_MS));
  return { ...d, icon: await Promise.race([ownIcon(d.name), late]) };
}
