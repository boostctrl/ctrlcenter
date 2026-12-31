import { NextResponse } from "next/server";
import { InvalidItemError, ItemChangedError, NotFoundError } from "./config";
import { log, errorReason } from "./log";

export const CHANGED_ELSEWHERE = "This was changed elsewhere since you opened it here";

// Map a thrown error from an admin item mutator to an HTTP response. A genuine
// missing item is the only 404, a change the item can't take a 400 with its
// reason, and one to what was changed elsewhere meanwhile (#1529) a 409 with the
// fields' names and the item as it's stored; every other throw — a full disk, a permissions problem, failed
// validation on save — is logged and reported as a 500, rather than
// mislabelled "Not found" for an item that's plainly still in the list.
export function itemMutationErrorResponse(error: unknown): NextResponse {
  if (error instanceof NotFoundError) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (error instanceof ItemChangedError) {
    return NextResponse.json({ error: CHANGED_ELSEWHERE, changed: error.fields, now: error.now }, { status: 409 });
  }
  if (error instanceof InvalidItemError) return NextResponse.json({ error: error.message }, { status: 400 });
  log.error("admin item write failed", { reason: errorReason(error) });
  return NextResponse.json({ error: "Failed to save" }, { status: 500 });
}
