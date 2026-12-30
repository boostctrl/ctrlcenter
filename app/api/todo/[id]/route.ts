import { NextRequest, NextResponse } from "next/server";
import { readPublicConfig, viewerOf } from "@/lib/api-auth";
import { activeTodos } from "@/lib/nav";
import { TodoFullError, TodoUnreadableError, changeTodoList, todoChangeSchema } from "@/lib/todo-lists";
import { MAX_TODO_ITEMS } from "@/lib/todo";

// One change to a to-do list card's list (#1438): an item added, ticked or
// not, or removed, or the ticked ones cleared. For someone signed in who can
// see the card, on a board they can open; a card that isn't theirs answers as
// one that isn't there. Never for an API token, which reads and nothing more.
// Answers with the list as it is then, whoever else changed it meanwhile.
//
// There's no reading it here: a board has it as it's drawn.
export const dynamic = "force-dynamic";

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await viewerOf(request);
  if (!viewer || viewer.token) return refuse(401, "Unauthorized");
  const { id } = await params;
  const { config } = await readPublicConfig(request);
  if (!activeTodos(config, viewer).some((w) => w.id === id)) return refuse(404, "That list isn't there any more");
  const change = todoChangeSchema.safeParse(await request.json().catch(() => null));
  if (!change.success) return refuse(400, "Not a change to a list");
  try {
    return NextResponse.json({ list: await changeTodoList(id, change.data) });
  } catch (e) {
    if (e instanceof TodoFullError) return refuse(409, `A list holds ${MAX_TODO_ITEMS} things at most. Clear what's ticked, or remove something first.`);
    if (e instanceof TodoUnreadableError) return refuse(503, "The list can't be read just now, so nothing was changed");
    throw e;
  }
}
