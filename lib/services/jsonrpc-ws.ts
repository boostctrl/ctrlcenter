// A JSON-RPC 2.0 session over a WebSocket, for a service whose API is one
// (TrueNAS, #230). Node's own WebSocket client (Node 22 and later), so no
// dependency: open, call any number of methods (in parallel, matched by id),
// close. Server-side only, like every service client.
//
// Bounded as a service request is (lib/services/http.ts): one deadline for
// the whole session, from the handshake to the last answer, and a cap on any
// one message, which the client enforces as the message arrives (#624). A
// WebSocket handshake follows no redirect, so the credentials
// sent once it is open go nowhere but the saved address. Failures are
// ServiceErrors worded for the admin, with no URL in them.

import { SERVICE_MAX_BYTES, SERVICE_TIMEOUT_MS, ServiceError } from "./http";
import { CONNECTION_CLOSED, CONNECTION_LOST, NOT_JSON, SESSION_CLOSED, TIMED_OUT } from "../service-errors";

// JSON-RPC's own error codes: for a method the server doesn't have, and for
// one asked with something it doesn't take.
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;

// An error the server answered with: its code and message, and the method
// that was called.
export class RpcError extends ServiceError {
  constructor(
    message: string,
    readonly code: number | null,
    readonly method: string
  ) {
    super(message);
  }
}

// The session couldn't be opened at all: nothing answered as a WebSocket at
// the address (a service too old to have the endpoint, a proxy that doesn't
// pass the upgrade or turns the client away), as against one that answered
// and then failed. `reason` is the client's own account, for the log only:
// it can name the address.
export class RpcUnavailable extends ServiceError {
  constructor(
    message: string,
    readonly reason = ""
  ) {
    super(message);
  }
}

// What a failed handshake says of itself: the underlying error's cause (a
// refused connection, a certificate it won't trust) over the client's
// generic "non-101 status code".
function failure(ev: Event): string {
  const e = (ev as ErrorEvent).error as { message?: unknown; cause?: { message?: unknown } } | undefined;
  const cause = typeof e?.cause?.message === "string" ? e.cause.message : "";
  const own = typeof e?.message === "string" ? e.message : typeof (ev as ErrorEvent).message === "string" ? (ev as ErrorEvent).message : "";
  return (cause || own || "no reason given").slice(0, 200);
}

export type RpcSession = {
  call<T>(method: string, params?: unknown[]): Promise<T>;
  close(): void;
};

type Pending = { method: string; resolve: (v: unknown) => void; reject: (e: Error) => void };

type Reply = {
  id?: unknown;
  result?: unknown;
  error?: { code?: unknown; message?: unknown; data?: { reason?: unknown } | null } | null;
};

// The words for an error the server sent, without its traceback.
function errorText(e: NonNullable<Reply["error"]>): string {
  const reason = typeof e.data?.reason === "string" ? e.data.reason : "";
  const message = typeof e.message === "string" ? e.message : "";
  return (reason || message || "The service refused the call").split("\n")[0].slice(0, 200);
}

// A dispatcher that makes Node's WebSocket refuse a message past `maxBytes`
// while it is still arriving (#624). Without one the client takes up to
// 128 MiB a message, inflated from a frame a thousandth the size when the
// server has it compressed, and compression can't be declined from here: the
// size check in the message handler below would come after the memory was
// spent. Node keeps its Agent class to itself, so this builds another of
// whatever the global dispatcher is, and uses it only once it reports the
// limit back. Null when it can't be had (a runtime that names things
// differently); the handler's own check then stands alone, as it did.
//
// Node sets the global dispatcher only once something has touched `fetch`
// or `WebSocket`, so it's touched first: a process whose first reading is
// a TrueNAS one would otherwise find none and go without the limit (#661).
// Only one that was made is kept; a miss is looked for again next time.
type Limited = { webSocketOptions?: { maxPayloadSize?: number } };
const limited = new Map<number, object>();
export function payloadLimit(maxBytes: number): object | null {
  const known = limited.get(maxBytes);
  if (known) return known;
  if (typeof WebSocket !== "function") return null;
  try {
    const global = (globalThis as Record<symbol, unknown>)[Symbol.for("undici.globalDispatcher.1")] as
      | { constructor: new (o: unknown) => Limited }
      | undefined;
    const made = global ? new global.constructor({ webSocket: { maxPayloadSize: maxBytes } }) : null;
    if (made?.webSocketOptions?.maxPayloadSize !== maxBytes) return null;
    limited.set(maxBytes, made);
    return made;
  } catch {
    // No such class, or it takes other options.
    return null;
  }
}

// Open a session at `url` (ws: or wss:). Resolves once the socket is open;
// rejects with RpcUnavailable when it never opens, or a ServiceError when the
// deadline passes first.
export function openRpc(
  url: string,
  o: { timeoutMs?: number; maxBytes?: number } = {}
): Promise<RpcSession> {
  const timeoutMs = o.timeoutMs ?? SERVICE_TIMEOUT_MS;
  const maxBytes = o.maxBytes ?? SERVICE_MAX_BYTES;
  return new Promise((resolveOpen, rejectOpen) => {
    let ws: WebSocket;
    // Whether the client itself stops a message past `maxBytes`, which it
    // reports as it does a dropped connection.
    let capped = false;
    try {
      const dispatcher = payloadLimit(maxBytes);
      capped = dispatcher !== null;
      // The options argument is Node's own; the DOM's types know only protocols.
      ws = dispatcher ? new WebSocket(url, { dispatcher } as unknown as string[]) : new WebSocket(url);
    } catch {
      rejectOpen(new RpcUnavailable("Set a valid http(s) URL"));
      return;
    }
    const pending = new Map<number, Pending>();
    let nextId = 1;
    let opened = false;
    let ended: Error | null = null;

    // Everything still waiting fails with `e`, and the socket goes.
    const end = (e: Error) => {
      if (ended) return;
      ended = e;
      clearTimeout(deadline);
      for (const p of pending.values()) p.reject(e);
      pending.clear();
      if (!opened) rejectOpen(e);
      try {
        ws.close();
      } catch {
        // Already closing.
      }
    };
    const deadline = setTimeout(() => end(new ServiceError(TIMED_OUT)), timeoutMs);
    deadline.unref?.();

    ws.addEventListener("open", () => {
      opened = true;
      resolveOpen({
        call<T>(method: string, params: unknown[] = []): Promise<T> {
          if (ended) return Promise.reject(ended);
          const id = nextId++;
          return new Promise<T>((resolve, reject) => {
            pending.set(id, { method, resolve: resolve as (v: unknown) => void, reject });
            ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
          });
        },
        close: () => end(new ServiceError(SESSION_CLOSED)),
      });
    });
    ws.addEventListener("message", (ev: MessageEvent) => {
      const data = typeof ev.data === "string" ? ev.data : "";
      // In bytes, as the cap is, not UTF-16 units (#661).
      if (Buffer.byteLength(data) > maxBytes) return end(new ServiceError("Response too large"));
      let reply: Reply;
      try {
        reply = JSON.parse(data) as Reply;
      } catch {
        return end(new ServiceError(NOT_JSON));
      }
      // A notification (no id) is an event this client didn't subscribe to.
      if (typeof reply.id !== "number") return;
      const p = pending.get(reply.id);
      if (!p) return;
      pending.delete(reply.id);
      if (reply.error) {
        const code = typeof reply.error.code === "number" ? reply.error.code : null;
        p.reject(new RpcError(errorText(reply.error), code, p.method));
      } else {
        p.resolve(reply.result);
      }
    });
    ws.addEventListener("error", (ev: Event) => {
      // The client reports a message past its limit as it does a dropped
      // connection, with no reason given, so with a limit in force the
      // words cover both.
      const lost = capped ? `${CONNECTION_LOST}, or the response was too large` : CONNECTION_LOST;
      end(opened ? new ServiceError(lost) : new RpcUnavailable("No WebSocket API at this address", failure(ev)));
    });
    ws.addEventListener("close", () => {
      end(opened ? new ServiceError(CONNECTION_CLOSED) : new RpcUnavailable("No WebSocket API at this address"));
    });
  });
}
