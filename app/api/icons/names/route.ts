import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { iconNames } from "@/lib/icon-cache";
import { ICON_SETS } from "@/lib/icon-sets";
import also from "@/lib/material-icons/also.json";

// Every name the icon sets have (lib/icon-sets.ts), for the admin's icon
// picker. Admin only, as choosing an icon is. The server has the lists from
// the CDN, once a day at most (lib/icon-cache.ts), and one it can't have is
// left out; with none to give, the picker says so. Material's come with the
// other words they go by, for the search ("washer" is washing-machine).
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const lists = await Promise.all(
    ICON_SETS.map(async ({ id }) => {
      const names = await iconNames(id);
      if (!names) return [];
      const all = [...names.svg, ...names.png].sort();
      // selfh.st's pale and dark files are served where they're needed.
      return [{ id, names: id === "selfhst" ? all.filter((name) => !/-(light|dark)$/.test(name)) : all, ...(id === "mdi" ? { also } : {}) }];
    })
  );
  const sets = lists.flat();
  // Material's names are the app's own, but with the CDN out of reach its
  // icons can't be shown.
  if (!sets.some((set) => set.id !== "mdi")) return NextResponse.json({ error: "Couldn't get the icon list" }, { status: 502 });
  return NextResponse.json({ sets });
}
