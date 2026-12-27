import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { viewerOf, type Viewer } from "@/lib/api-auth";
import {
  MAX_FOLLOWED,
  NO_EMAIL,
  readMemberNotifications,
  unreadCount,
  updateMemberNotifications,
  type MemberNotifications,
} from "@/lib/member-notifications";
import { feedFor } from "@/lib/member-alerts";
import { confirmMemberEmail, emailView, memberContext, startMemberEmail } from "@/lib/member-email";

// The signed-in account's own notifications (#635): its feed and how many
// are unread, for the bell; and the apps it follows and whether it wants
// maintenance and announcements, for its account page. Only while an admin
// has turned members' notifications on; a session's alone, never a token's.
export const dynamic = "force-dynamic";

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const patchSchema = z.object({
  apps: z.array(z.string().max(200)).max(MAX_FOLLOWED).optional(),
  announcements: z.boolean().optional(),
  // Email (#635): an address to send a code to, or null to stop and forget
  // it; the code; on or off once it's confirmed.
  email: z.object({ address: z.string().max(254) }).nullable().optional(),
  code: z.string().regex(/^\s*\d{6}\s*$/).optional(),
  emailOn: z.boolean().optional(),
  quiet: z.object({ enabled: z.boolean(), start: clock, end: clock }).optional(),
  // Opened the feed: everything in it is read.
  read: z.literal(true).optional(),
  // Emptied it.
  clear: z.literal(true).optional(),
});

const off = () => NextResponse.json({ error: "Notifications are off on this site" }, { status: 404 });

// The apps it may follow are the ones it can see.
type Context = { ok: false; error: NextResponse } | { ok: true; account: string; isAdmin: boolean; visible: Set<string>; emailOffered: boolean };

async function context(viewer: Viewer | null): Promise<Context> {
  if (!viewer || viewer.token) return { ok: false, error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const { enabled, visible, emailOffered } = await memberContext(viewer);
  if (!enabled) return { ok: false, error: off() };
  return { ok: true, account: viewer.account.id, isAdmin: viewer.isAdmin, visible, emailOffered };
}

// What the browser is given: the feed, and the followed apps it can still
// see (one made private since isn't named back to it).
// The email's code is never sent back, only whether one is waiting.
function view(n: MemberNotifications, { isAdmin, visible, emailOffered }: { isAdmin: boolean; visible: Set<string>; emailOffered: boolean }) {
  return {
    unread: unreadCount(n),
    readAt: n.readAt,
    feed: feedFor(n.feed, isAdmin),
    apps: n.apps.filter((a) => visible.has(a)),
    announcements: n.announcements,
    emailOffered,
    email: emailView(n.email),
    quiet: n.quiet,
  };
}

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function GET(request: NextRequest): Promise<NextResponse> {
  const c = await context(await viewerOf(request));
  if (!c.ok) return c.error;
  const n = await readMemberNotifications(c.account);
  return NextResponse.json(view(n, c), { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const c = await context(await viewerOf(request));
  if (!c.ok) return c.error;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Not a change to your notifications" }, { status: 400 });
  const { apps, announcements, read, clear, email, code, emailOn, quiet } = parsed.data;
  const { visible } = c;
  const now = Date.now();
  // The email's steps go one at a time, each saying what went wrong.
  if (email) {
    const step = await startMemberEmail(c.account, email.address, now);
    return step.ok ? NextResponse.json(view(step.n, c)) : refuse(step.status, step.error);
  }
  if (code !== undefined) {
    const step = await confirmMemberEmail(c.account, code, now);
    return step.ok ? NextResponse.json(view(step.n, c)) : refuse(step.status, step.error);
  }
  if (emailOn !== undefined && !(await readMemberNotifications(c.account)).email.confirmed) {
    return refuse(400, "Confirm your address first.");
  }
  const n = await updateMemberNotifications(c.account, (cur) => ({
    ...cur,
    // Only apps this account can see; the ones it can't are kept as they
    // were, so an app hidden for a while comes back followed.
    ...(apps ? { apps: [...new Set([...apps.filter((a) => visible.has(a)), ...cur.apps.filter((a) => !visible.has(a))])] } : {}),
    ...(announcements !== undefined ? { announcements } : {}),
    ...(read || clear ? { readAt: now } : {}),
    ...(clear ? { feed: [] } : {}),
    ...(email === null
      ? { email: { ...NO_EMAIL, codeAt: cur.email.codeAt, day: cur.email.day, sent: cur.email.sent } }
      : emailOn !== undefined
        ? { email: { ...cur.email, on: emailOn } }
        : {}),
    ...(quiet ? { quiet } : {}),
  }));
  return NextResponse.json(view(n, c));
}
