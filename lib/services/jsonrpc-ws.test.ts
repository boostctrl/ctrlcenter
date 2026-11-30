import { afterEach, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { acceptWebSocket } from "../../scripts/fake-services.mjs";
import { METHOD_NOT_FOUND, RpcError, RpcUnavailable, openRpc } from "./jsonrpc-ws";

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
    await expect(rpc.call("big")).rejects.toThrow("Response too large");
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
