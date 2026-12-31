import type { Viewer } from "./api-auth";
import { readConfigInternal, readConfigOnDisk } from "./config";
import { credentialStatus, type CredentialStatus } from "./config-crypto";
import { collectSecurityFacts, securityChecklist, type ChecklistRow } from "./security-checklist";
import { listSecurityEvents, type SecurityEvent } from "./security-events";
import { getIdleHours, listSessions, sessionAccount, type SessionRecord } from "./sessions";

// What Admin → Security shows, for the page to be drawn with all of it (#1527):
// each card that read its own once it was there pushed those under it down. The
// cards read it again after, from the routes that give the same.
export type SessionLine = Pick<SessionRecord, "id" | "createdAt" | "lastSeenAt" | "ip" | "userAgent" | "account"> & { current: boolean };
export type SessionLines = { idleHours: number; sessions: SessionLine[] };
export type SecurityPageData = {
  checklist: ChecklistRow[];
  sessions: SessionLines;
  credentials: CredentialStatus;
  events: SecurityEvent[];
  // When: "3m ago" is the same in the browser as it was drawn here.
  at: number;
};

// The sessions as the list has them, `own` for one account's alone.
export async function sessionLines({ session, account }: Pick<Viewer, "session" | "account">, own: boolean): Promise<SessionLines> {
  const sessions = (await listSessions()).filter((s) => !own || sessionAccount(s) === account.id);
  return {
    idleHours: await getIdleHours(),
    sessions: sessions.map((s) => ({ id: s.id, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, ip: s.ip, userAgent: s.userAgent, ...(s.account && { account: s.account }), current: s.id === session.id })),
  };
}
export const securityEvents = () => listSecurityEvents(50);

// For an admin alone: the page's gate comes first.
export async function securityPageData(admin: Viewer): Promise<SecurityPageData> {
  const [facts, sessions, credentials, events] = await Promise.all([
    readConfigInternal().then((config) => collectSecurityFacts(config)),
    sessionLines(admin, false),
    readConfigOnDisk().then(credentialStatus),
    securityEvents(),
  ]);
  return { checklist: securityChecklist(facts), sessions, credentials, events, at: Date.now() };
}
