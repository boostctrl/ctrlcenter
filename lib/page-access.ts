// A page that's open to whoever's permission set has it (#1183): the
// calendar and the reading page. A visitor whose set hasn't, while members
// or a group may open it, is sent to sign in and back, as the Media page
// sends them; whoever else gets the "not found" of an address that was
// never there, as their menu doesn't offer it.
import { notFound, redirect } from "next/navigation";
import type { PublicConfig } from "./api-auth";
import type { Permission } from "./permissions";

export function requirePage(pub: Pick<PublicConfig, "access" | "signedInAccess">, permission: Permission, path: string): void {
  if (pub.access.can.has(permission)) return;
  if (pub.access.who === "visitor" && pub.signedInAccess.can.has(permission)) redirect(`/login?next=${encodeURIComponent(path)}`);
  notFound();
}
