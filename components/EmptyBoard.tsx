import Link from "next/link";
import { accountHref } from "@/lib/account-page";
import { MY_BOARD_ID } from "@/lib/my-board-ids";
import type { ForOthers } from "@/lib/visibility";
import { wallWords } from "@/lib/wall-words";
import { buttonClasses } from "@/lib/buttons";
import { EmptyState } from "./kit/states";
import { useViewingAs } from "./SiteHref";

const LINK = "underline underline-offset-2 hover:text-ink-80";

// A line that's all a kiosk's screen has: in the middle, to be read from
// across a room (#1343: it was a small one in a corner). Wide enough for two
// sentences to be two lines.
export const ON_WALL = "m-auto max-w-[56rem] text-center text-[clamp(1.5rem,3.5vmin,2.25rem)] leading-normal text-balance text-ink-70";

// Sign in, coming back to this board. Not under View as a visitor (#1206):
// the admin is signed in, and it led out of there.
export function SignInHere({ here }: { here: string }) {
  if (useViewingAs() !== null) return null;
  return (
    <Link href={`/login?next=${encodeURIComponent(here)}`} className={buttonClasses("primary", "sm")}>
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
  blankCards = 0,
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
  // How many cards are on it all the same, with nothing in them to show.
  blankCards?: number;
  // An admin's way into the editor.
  onCustomize?: () => void;
}) {
  const board = name || "this board";
  if (kiosk || forOthers === "kiosk")
    return (
      <p data-empty-board className={ON_WALL}>
        {wallWords(board, forOthers)}
      </p>
    );
  if (forOthers === "signIn")
    return (
      <EmptyState
        data-empty-board
        title={`None of the cards on ${board} are shown to visitors`}
        action={<SignInHere here={here} />}
      >
        Sign in to see them.
      </EmptyState>
    );
  if (forOthers === "others") return <EmptyState data-empty-board title={`None of the cards on ${board} are shown to you`} />;
  // One with cards isn't one with nothing on it: a note that's still blank
  // is there, under Your dashboard and in the editor.
  const title =
    blankCards === 0 ? `Nothing on ${board} yet` : blankCards === 1 ? `The card on ${board} has nothing in it right now` : `The cards on ${board} have nothing in them right now`;
  // Their own (#643), which a new one left them to work out.
  if (id === MY_BOARD_ID)
    return (
      <EmptyState data-empty-board title={title}>
        <p>
          To pin an app here, press Customize on a board that has it, then its star. Add other cards under{" "}
          <Link href={accountHref({}, "dashboard")} className={LINK}>
            Your dashboard
          </Link>{" "}
          on My account.
        </p>
      </EmptyState>
    );
  return (
    <EmptyState
      data-empty-board
      title={title}
      action={
        onCustomize && (
          <button type="button" onClick={onCustomize} className={buttonClasses("primary", "sm")}>
            Customize for everyone
          </button>
        )
      }
    >
      {onlyAdmins && "Only admins see it until it has something to show."}
    </EmptyState>
  );
}
