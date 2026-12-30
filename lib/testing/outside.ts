import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import net, { type AddressInfo } from "node:net";

// An internet of the test's own, for what fetches the addresses outside text
// names (lib/outside-fetch.ts). `hosts` says where each name is and what
// answers there. One server on this machine stands for all of them: a request
// is passed to it once the address it would have connected to has come from
// the lookup it was given, as a socket's does, or is written in the URL.
// `asked` is every request a host was sent, and `connected` every address one
// went to.
type Host = { at: string | string[]; answer?: (req: http.IncomingMessage, res: http.ServerResponse) => void };

export async function outsideWorld(hosts: Record<string, Host>) {
  const asked: { host: string; path: string; headers: http.IncomingHttpHeaders }[] = [];
  const connected: string[] = [];
  const server = http.createServer((req, res) => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    asked.push({ host, path: req.url ?? "/", headers: req.headers });
    const answer = hosts[host]?.answer;
    if (answer) answer(req, res);
    else res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  const real = { lookup: dns.lookup, get: http.get, gets: https.get };
  // A name with several addresses in `at` as a list has them all at once.
  dns.lookup = ((host: string, options: dns.LookupOptions, callback: (e: Error | null, a?: unknown, family?: number) => void) => {
    const at = [hosts[host]?.at ?? []].flat();
    if (at.length === 0) return process.nextTick(() => callback(new Error(`no such name: ${host}`)));
    const all = at.map((address) => ({ address, family: net.isIP(address) }));
    process.nextTick(() => (options.all ? callback(null, all) : callback(null, all[0].address, all[0].family)));
  }) as typeof dns.lookup;
  const get = (url: URL, options: https.RequestOptions, callback: (res: http.IncomingMessage) => void) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    return real.get({
      host: "a.test",
      port,
      path: `${url.pathname}${url.search}`,
      headers: { ...(options.headers as http.OutgoingHttpHeaders), host: url.host },
      agent: options.agent,
      lookup: (_name, asking, done) => {
        const go = (err: Error | null, address: string | dns.LookupAddress[]) => {
          if (err) return done(err as NodeJS.ErrnoException, "", 4);
          connected.push(Array.isArray(address) ? address[0].address : address);
          if (asking.all) (done as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, [{ address: "127.0.0.1", family: 4 }]);
          else done(null, "127.0.0.1", 4);
        };
        if (net.isIP(host)) go(null, host);
        else (options.lookup ?? dns.lookup)(host, asking as never, go as never);
      },
    }, callback);
  };
  http.get = get as unknown as typeof http.get;
  https.get = get as unknown as typeof https.get;
  syncBuiltinESMExports();

  return {
    asked,
    connected,
    async close() {
      dns.lookup = real.lookup;
      http.get = real.get;
      https.get = real.gets;
      syncBuiltinESMExports();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
