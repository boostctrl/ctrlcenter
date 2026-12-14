import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { viewerOf } from "@/lib/api-auth";
import { PrefsTooLargeError, PrefsUnreadableError, patchAccountPrefsFrom, readStoredPrefs, replaceAccountPrefs } from "@/lib/account-prefs";
import { ACCOUNT_PREF_KEYS } from "@/lib/account-prefs-keys";

// The signed-in account's own preferences (#637): the look, favorites and
// locale its browsers keep, so they follow it to every device. Each
// account's alone; never for an API token, which reads the status and
// Monitor APIs and nothing personal.
export const dynamic = "force-dynamic";

// No cap on one value here: what's too much, one value or all of them, is
// answered 413 with how much it came to, so the page can say so and keep
// sending the rest (#1023). A 400 read as a failure to try again forever.
const value = z.string();
// Only the known keys, each optional (zod 4's record over an enum would
// want every one).
const keyed = <T extends z.ZodType>(v: T) => z.partialRecord(z.enum(ACCOUNT_PREF_KEYS), v);
// PUT: everything, replacing what was kept. PATCH: some keys, null to
// remove one, and for each, if the browser says, what it was changed from
// (#1024) and the account's time for it then (#1055): one the account has
// changed since isn't made, and comes back in `conflicts`, but for one to
// favorites or the dashboard, merged with the newer one and in `merged`
// (#1056), and in `replaced` where the merge kept the account's start board
// or My board over one chosen with it. Each answer says when the account's
// keys last changed (`changed`), for the account alone, as its values are.
const replaceSchema = z.object({ values: keyed(value) });
const patchSchema = z.object({
  values: keyed(value.nullable()),
  base: keyed(value.nullable()).optional(),
  at: keyed(z.number().int().min(0)).optional(),
});

// The account a request is from: a signed-in session's, never a token's.
const accountOf = (viewer: Awaited<ReturnType<typeof viewerOf>>) => (viewer && !viewer.token ? viewer.account.id : null);

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
// The file is there but couldn't be read (#654): nothing is written over it,
// and the browser tries again later.
const unreadable = () =>
  NextResponse.json({ error: "Your account's preferences couldn't be read just now; nothing was changed." }, { status: 503 });

export async function GET(request: NextRequest) {
  const id = accountOf(await viewerOf(request));
  if (!id) return unauthorized();
  try {
    const stored = await readStoredPrefs(id);
    return NextResponse.json({ values: stored?.values ?? null, changed: stored?.changed ?? {} }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof PrefsUnreadableError) return unreadable();
    throw e;
  }
}

async function write(request: NextRequest, id: string, replace: boolean) {
  const parsed = (replace ? replaceSchema : patchSchema).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Not a set of preferences" }, { status: 400 });
  try {
    if (replace) {
      const { values, changed } = await replaceAccountPrefs(id, parsed.data.values as Record<string, string>);
      return NextResponse.json({ ok: true, size: JSON.stringify(values).length, changed });
    }
    const base = "base" in parsed.data ? (parsed.data.base ?? {}) : {};
    const at = "at" in parsed.data ? (parsed.data.at ?? {}) : {};
    const { values, changed, conflicts, merged, replaced } = await patchAccountPrefsFrom(
      id,
      parsed.data.values,
      base as Record<string, string | null>,
      at as Record<string, number>
    );
    return NextResponse.json({ ok: true, size: JSON.stringify(values).length, conflicts, merged, replaced, changed });
  } catch (e) {
    if (e instanceof PrefsTooLargeError) return NextResponse.json({ error: e.message }, { status: 413 });
    if (e instanceof PrefsUnreadableError) return unreadable();
    throw e;
  }
}

export async function PUT(request: NextRequest) {
  const id = accountOf(await viewerOf(request));
  if (!id) return unauthorized();
  return write(request, id, true);
}

export async function PATCH(request: NextRequest) {
  const id = accountOf(await viewerOf(request));
  if (!id) return unauthorized();
  return write(request, id, false);
}
