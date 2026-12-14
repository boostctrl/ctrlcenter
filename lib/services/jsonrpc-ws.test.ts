import { afterEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { acceptWebSocket } from "../../scripts/fake-services.mjs";
import { METHOD_NOT_FOUND, RpcError, RpcUnavailable, openRpc, payloadLimit } from "./jsonrpc-ws";

// The JSON-RPC session over a WebSocket (#230), against a small server whose
// answers each test chooses.
type Ws = { send: (text: string) => void; close: () => void };
let server: http.Server | null = null;

async function serve(onText: (msg: { id: number; method: string; params: unknown[] }, ws: Ws) => void, path = "/api/current") {
  server = http.createServer((_, res) => res.writeHead(404).end());
  server.on("upgrade", (req: http.IncomingMessage, socket: Duplex) => {
    if (req.url !== path) return socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
    acceptWebSocket(req, socket, (text: string, ws: Ws) => onText(JSON.parse(text), ws));
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", () => r()));
  return `ws://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;
}
const answer = (ws: Ws, id: number, result: unknown) => ws.send(JSON.stringify({ jsonrpc: "2.0", id, result }));

// Node's global dispatcher, which it sets only once something has touched
// `fetch` or `WebSocket` (#661). `untouched` runs `fn` as a process where it
// isn't set yet: touching `WebSocket` sets it, as in Node.
const DISPATCHER = Symbol.for("undici.globalDispatcher.1");
// Whether this Node's client takes a limit of its own: 24.17 (undici 7.28)
// and later do, and package.json asks for one of them (#1070); 24.15 and
// 24.16 don't, and there the handler's check stands alone (#906).
const CLIENT_LIMIT = (() => {
  void WebSocket;
  const g = (globalThis as unknown as Record<PropertyKey, { constructor: new (o: unknown) => { webSocketOptions?: { maxPayloadSize?: number } } }>)[DISPATCHER];
  try {
    return new g.constructor({ webSocket: { maxPayloadSize: 1 } }).webSocketOptions?.maxPayloadSize === 1;
  } catch {
    return false;
  }
})();
async function untouched<T>(fn: () => Promise<T>): Promise<T> {
  const g = globalThis as unknown as Record<PropertyKey, unknown>;
  const real = g[DISPATCHER];
  const own = Object.getOwnPropertyDescriptor(globalThis, "WebSocket")!;
  const ws = own.value ?? own.get!.call(globalThis);
  g[DISPATCHER] = undefined;
  Object.defineProperty(globalThis, "WebSocket", {
    configurable: true,
    get() {
      g[DISPATCHER] = real;
      return ws;
    },
  });
  try {
    return await fn();
  } finally {
    Object.defineProperty(globalThis, "WebSocket", own);
    g[DISPATCHER] = real;
  }
}
// `noLimit` runs `fn` where the dispatcher's class doesn't take the
// client's limit (a runtime that names things differently): sockets open,
// with only the handler's own check.
async function noLimit<T>(fn: () => Promise<T>): Promise<T> {
  void WebSocket;
  const real = (globalThis as unknown as Record<PropertyKey, object>)[DISPATCHER];
  Object.defineProperty(real, "constructor", { configurable: true, value: class {} });
  try {
    return await fn();
  } finally {
    delete (real as { constructor?: unknown }).constructor;
  }
}

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
});

describe("openRpc", () => {
  it("calls methods in parallel and matches each answer to its call", async () => {
    const url = await serve((msg, ws) => {
      // The second answer arrives first.
      const reply = () => answer(ws, msg.id, { method: msg.method, params: msg.params });
      if (msg.method === "slow") setTimeout(reply, 50);
      else reply();
    });
    const rpc = await openRpc(url);
    const [slow, fast] = await Promise.all([rpc.call("slow", [1]), rpc.call("fast", [[], { limit: 2 }])]);
    expect(slow).toEqual({ method: "slow", params: [1] });
    expect(fast).toEqual({ method: "fast", params: [[], { limit: 2 }] });
    rpc.close();
  });

  it("turns an error answer into an RpcError with its code, minus any traceback", async () => {
    const url = await serve((msg, ws) =>
      ws.send(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: METHOD_NOT_FOUND, message: "Method not found", data: { reason: "[ENOMETHOD] no such method\nTraceback ..." } },
        })
      )
    );
    const rpc = await openRpc(url);
    const e = await rpc.call("disk.temperatures").catch((err: unknown) => err);
    expect(e).toBeInstanceOf(RpcError);
    expect(e).toMatchObject({ code: METHOD_NOT_FOUND, method: "disk.temperatures", message: "[ENOMETHOD] no such method" });
    rpc.close();
  });

  it("says when nothing answers as a WebSocket at the address", async () => {
    const url = await serve(() => undefined, "/api/current");
    const missing = url.replace("/api/current", "/api/elsewhere");
    await expect(openRpc(missing)).rejects.toBeInstanceOf(RpcUnavailable);
    // Nothing listening at all.
    await expect(openRpc("ws://127.0.0.1:9/api/current")).rejects.toBeInstanceOf(RpcUnavailable);
  });

  it("gives the whole session one deadline", async () => {
    const url = await serve(() => undefined);
    const rpc = await openRpc(url, { timeoutMs: 150 });
    await expect(rpc.call("never.answers")).rejects.toThrow("Timed out");
    // Spent: a later call fails at once.
    await expect(rpc.call("another")).rejects.toThrow("Timed out");
  });

  it("refuses a message past the cap", async () => {
    const url = await serve((msg, ws) => answer(ws, msg.id, "x".repeat(5000)));
    const rpc = await openRpc(url, { maxBytes: 1000 });
    await expect(rpc.call("big")).rejects.toThrow(/too large/);
  });

  // #624: a server that has the client accept compression can send a small
  // frame that inflates to far more than the cap. The client must stop
  // inflating at the cap, not hand the whole message over to be measured.
  it.runIf(CLIENT_LIMIT)("stops a compressed message at the cap, before it is inflated whole", async () => {
    const inflated = 64 * 1024 * 1024;
    let sent = 0;
    let peer: Duplex | null = null;
    server = http.createServer((_, res) => res.writeHead(404).end());
    server.on("upgrade", (req: http.IncomingMessage, socket: Duplex) => {
      peer = socket;
      socket.on("error", () => undefined);
      const accept = crypto.createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Extensions: permessage-deflate\r\n\r\n`
      );
      // One compressed text frame (FIN, RSV1), as permessage-deflate has it:
      // a sync-flushed raw deflate stream without its last four bytes.
      socket.once("data", () => {
        const body = zlib.deflateRawSync(Buffer.alloc(inflated, 0x20), { level: 9, finishFlush: zlib.constants.Z_SYNC_FLUSH }).subarray(0, -4);
        const head = Buffer.alloc(10);
        head[0] = 0x80 | 0x40 | 0x1;
        head[1] = 127;
        head.writeBigUInt64BE(BigInt(body.length), 2);
        sent = body.length;
        socket.write(Buffer.concat([head, body]));
      });
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", () => r()));
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/api/current`;

    const rpc = await openRpc(url);
    const e = await rpc.call("big").catch((err: unknown) => err);
    (peer as Duplex | null)?.destroy();
    // Refused by the client itself: the message handler's own check would
    // have said "Response too large" after taking all 64 MB.
    expect(e).toMatchObject({ message: "Connection lost, or the response was too large" });
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(1024 * 1024);
  });

  it.runIf(CLIENT_LIMIT)("has the client's own limit in a process nothing has opened a socket or fetched in yet (#661)", async () => {
    vi.resetModules();
    const fresh = await import("./jsonrpc-ws");
    const made = await untouched(async () => fresh.payloadLimit(1234));
    expect(made).toMatchObject({ webSocketOptions: { maxPayloadSize: 1234 } });
  });

  it.runIf(CLIENT_LIMIT)("looks for the limit again after it couldn't be had (#661)", async () => {
    expect(await noLimit(async () => payloadLimit(4321))).toBeNull();
    expect(payloadLimit(4321)).toMatchObject({ webSocketOptions: { maxPayloadSize: 4321 } });
  });

  it.skipIf(CLIENT_LIMIT)("does without the client's limit where this Node has none (#906)", () => {
    expect(payloadLimit(1234)).toBeNull();
  });

  // Without the client's limit, the handler's check stands alone.
  it("measures a message in bytes, not characters (#661)", async () => {
    const url = await serve((msg, ws) => answer(ws, msg.id, "é".repeat(600)));
    await noLimit(async () => {
      const rpc = await openRpc(url, { maxBytes: 1001 });
      await expect(rpc.call("accented")).rejects.toThrow("Response too large");
    });
  });

  it("says a dropped connection may be a large answer only when the client's limit is in force (#661)", async () => {
    let peer: Duplex | null = null;
    server = http.createServer((_, res) => res.writeHead(404).end());
    server.on("upgrade", (req: http.IncomingMessage, socket: Duplex) => {
      acceptWebSocket(req, socket, () => socket.destroy());
      peer = socket;
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", () => r()));
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/api/current`;
    const said = await noLimit(async () => {
      const rpc = await openRpc(url, { maxBytes: 1002 });
      return rpc.call("anything").catch((e: Error) => e.message);
    });
    expect(peer).not.toBeNull();
    expect(said).toMatch(/^Connection (closed|lost)$/);
  });

  it("fails what is waiting when the server hangs up", async () => {
    const url = await serve((_msg, ws) => ws.close());
    const rpc = await openRpc(url);
    await expect(rpc.call("anything")).rejects.toThrow(/^Connection (closed|lost)$/);
  });

  it("ignores a notification, and an answer to nothing it asked", async () => {
    const url = await serve((msg, ws) => {
      ws.send(JSON.stringify({ jsonrpc: "2.0", method: "collection_update", params: {} }));
      answer(ws, 999, "stray");
      answer(ws, msg.id, "mine");
    });
    const rpc = await openRpc(url);
    expect(await rpc.call("x")).toBe("mine");
    rpc.close();
  });
});
