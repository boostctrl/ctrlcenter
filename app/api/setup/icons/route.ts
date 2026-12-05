import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/api-auth";
import { iconSetIndex } from "@/lib/discovery-server";
import { guessIcon } from "@/lib/discovery";

// An icon for each of setup's pasted apps (#685), by its name, from the icon
// set's names and aliases, as an import and discovery match theirs. "" for
// a name the set doesn't know, and for every name while the set can't be
// read (offline). Admin only, as adding apps is.
export const dynamic = "force-dynamic";

const bodySchema = z.object({ names: z.array(z.string().max(200)).max(200) });

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Not a list of names" }, { status: 400 });
  const index = await iconSetIndex().catch(() => null);
  return NextResponse.json({ icons: parsed.data.names.map((n) => guessIcon([n], index)) });
}
