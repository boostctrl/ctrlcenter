// A key or a password kept in an environment variable (#300) that CtrlCenter
// wasn't given is an empty one, and each service answers that in its own way:
// it's refused, or asks for a key in a field that has something in it (#1506).
// What's said instead is which variable it is. To admins alone, as every
// service's own words for a failure are: the name says something of the server.
import { notOfSignIn } from "../service-errors";
import { ServiceError } from "./http";

const listed = (names: readonly string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// The service's error, or, where that may be of its sign-in, that a variable
// of it isn't set. One that isn't needed (a service that lets anyone read it)
// is never said, as nothing fails.
export function unsetSaid(unset: readonly string[] | undefined, error: string): string {
  if (!unset || unset.length === 0 || notOfSignIn(error)) return error;
  const [is, it] = unset.length === 1 ? ["The variable", "it"] : ["The variables", "them"];
  return `${is} ${listed(unset)} ${unset.length === 1 ? "isn't" : "aren't"} set: give ${it} to CtrlCenter's container, as its sign-in is read from ${it}`;
}

// The same of an address that isn't saved, where no variable is read, set or
// not (withoutEnvSecrets): typing one mustn't be a way to have it sent there.
export const unreadSaid = (named: readonly string[], error: string): string =>
  named.length === 0 || notOfSignIn(error) ? error : `A variable is read only for a saved address: save this one, then test it again to check ${listed(named)}`;

// A service's reading, with that said of one that fails.
export async function namingUnset<T>({ unset }: { unset?: readonly string[] }, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (!(e instanceof ServiceError)) throw e;
    const said = unsetSaid(unset, e.message);
    throw said === e.message ? e : new ServiceError(said);
  }
}
