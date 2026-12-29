import { readConfigInternal } from "./config";
import { checkedUrl } from "./urls";

// Each app's address as its check asks it, for the admin's status pages; null
// for anyone else (#1190). Read from the config itself: an app's own address
// to check (#1406) is in no page's reading of it, so an admin's status page
// named where the app opens.
export async function checkAddresses(isAdmin: boolean): Promise<(app: { id: string; url: string }) => string | null> {
  if (!isAdmin) return () => null;
  const apps = new Map((await readConfigInternal()).apps.map((a) => [a.id, a]));
  return (app) => checkedUrl(apps.get(app.id) ?? app);
}
