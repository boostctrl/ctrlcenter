import Link from "next/link";
import type { ReactNode } from "react";
import { accountHref } from "@/lib/account-page";
import { MY_BOARD_ID } from "@/lib/my-board-ids";
import type { ForOthers } from "@/lib/visibility";
import { useViewingAs } from "./SiteHref";

const LINK = "underline underline-offset-2 hover:text-ink-80";

// A line that's all a kiosk's screen has: in the middle, to be read from
// across a room (#1343: it was a small one in a corner).
export const ON_WALL = "m-auto max-w-[36rem] text-center text-[clamp(1.5rem,3.5vmin,2.25rem)] leading-normal text-balance text-ink-70";

// Sign in, coming back to this board. Under View as a visitor (#1206) it's
// only the word: the admin is signed in, and it led out of there.
export function SignInHere({ here, className }: { here: string; className: string }) {
  if (useViewingAs() !== null) return <>Sign in</>;
  return (
    <Link href={`/login?next=${encodeURIComponent(here)}`} className={className}>
      Sign in
    </Link>
  );
}

// A board with nothing on it was a blank page, with no title and no word, for
// anyone, the admin under View as among them (#958). It says so, by name, and
// offers the admin the editor.
export default function EmptyBoard({
  id,
  name,
  forOthers = null,
  here,
  kiosk = false,
  onlyAdmins = false,
  onCustomize,
}: {
  id: string;
  name: string;
  // Whether its cards are all for someone else, and whose they are.
  forOthers?: ForOthers;
  // This board's address, where Sign in comes back to.
  here: string;
  kiosk?: boolean;
  // Nobody else sees it until it has a card (#1343).
  onlyAdmins?: boolean;
  // An admin's way into the editor.
  onCustomize?: () => void;
}) {
  const board = name || "this board";
  return (
    <p data-empty-board className={kiosk ? ON_WALL : "max-w-prose text-pretty text-ink-60"}>
      {words()}
    </p>
  );

  function words(): ReactNode {
    if (forOthers === "signIn")
      return (
        <>
          None of the cards on {board} are shown to visitors. <SignInHere here={here} className={LINK} /> to see its cards.
        </>
      );
    if (forOthers === "kiosk")
      return (
        <>
          None of the cards on {board} are shown to visitors, so a wall screen shows none of them. An admin can choose who sees
          each card, and what everyone sees on it under Permissions: everyone includes a wall screen.
        </>
      );
    if (forOthers === "others") return <>None of the cards on {board} are shown to you.</>;
    if (kiosk) return <>Nothing on {board} yet. Cards an admin puts on it show up here by themselves.</>;
    // Their own (#643), which a new one left them to work out.
    if (id === MY_BOARD_ID)
      return (
        <>
          Nothing on {board} yet. To pin an app here, press Customize on a board that has it, then its star. Add other cards under{" "}
          <Link href={accountHref({}, "dashboard")} className={LINK}>
            Your dashboard
          </Link>{" "}
          on My account.
        </>
      );
    return (
      <>
        Nothing on {board} yet{onlyAdmins && ", so only admins see it"}.
        {onCustomize && (
          <>
            {" "}
            <button type="button" onClick={onCustomize} className={LINK}>
              Customize for everyone
            </button>{" "}
            to put cards on it.
          </>
        )}
      </>
    );
  }
}
