import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { MCP_INTERNAL_ERROR, MCP_PARSE_ERROR, handleMcpMessage } from "@/lib/mcp";
import { log, errorReason } from "@/lib/log";

// The read-only MCP endpoint (#547), the Model Context Protocol's Streamable
// HTTP transport: one JSON-RPC message a POST, answered as JSON. Off until
// an admin turns it on (Admin → API tokens), and then only for a personal
// API token, which it reads as: a browser's session isn't one. Nothing is
// streamed and no session is kept, so a GET (the server's own stream) and a
// DELETE (ending a session) have nothing to do.
const MAX_BYTES = 256 * 1024;
const NOT_ALLOWED = { status: 405, headers: { Allow: "POST" } };

export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  if (!config.settings.mcp.enabled) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.token) {
    return NextResponse.json(
      { error: "A personal API token is needed: Authorization: Bearer cct_…" },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="CtrlCenter MCP"' } }
    );
  }
  // A page elsewhere has no business here, whatever it holds (the protocol
  // asks a server to refuse a foreign Origin, against DNS rebinding).
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.nextUrl.host) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const text = await request.text();
  if (text.length > MAX_BYTES) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return NextResponse.json(MCP_PARSE_ERROR, { status: 400 });
  }
  try {
    const reply = await handleMcpMessage(message, { config, viewer, now: Date.now() });
    // A notification is taken without an answer.
    if (reply === null) return new NextResponse(null, { status: 202 });
    return NextResponse.json(reply, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    log.warn("mcp request failed", { reason: errorReason(e) });
    const id = (message as { id?: unknown })?.id;
    return NextResponse.json(MCP_INTERNAL_ERROR(typeof id === "string" || typeof id === "number" ? id : null), { status: 500 });
  }
}

export function GET() {
  return NextResponse.json({ error: "This MCP server answers POSTs only; it streams nothing." }, NOT_ALLOWED);
}

export function DELETE() {
  return NextResponse.json({ error: "No session to end." }, NOT_ALLOWED);
}
