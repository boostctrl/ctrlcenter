import BoardPage from "@/components/BoardPage";
import { SETUP_DONE_PARAM } from "@/lib/setup";

export const dynamic = "force-dynamic";

// The home page: the first board this visitor can open (#298).
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // ?kiosk (#548): the board on a wall tablet, chrome-free. ?setup=done
  // (#687): where the setup finishes.
  return (
    <BoardPage
      boardId={null}
      edit={params.edit === "1"}
      kiosk={"kiosk" in params}
      setupDone={params[SETUP_DONE_PARAM] === "done"}
    />
  );
}
