import { NextResponse } from "next/server";
import { waitWords } from "./wait-words";

// The answer to a guess too many, at a password, a code or a passkey, with how
// long to wait: "Try again later" had people trying every minute (#1402's
// try-out). `what`: what there were too many of; `note`: what else to know
// before the next try.
export function tooMany(seconds: number, { what = "attempts", note, ...body }: { what?: string; note?: string; totpRequired?: true } = {}): NextResponse {
  return NextResponse.json(
    { error: [`Too many ${what}. Try again in ${waitWords(seconds)}.`, note].filter(Boolean).join(" "), ...body },
    { status: 429, headers: { "Retry-After": String(seconds) } }
  );
}
