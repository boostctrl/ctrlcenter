import BoardPage from "@/components/BoardPage";

export const dynamic = "force-dynamic";

// The home page: the first board this visitor can open (#298).
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // ?kiosk (#548): the board on a wall tablet, chrome-free.
  // ?setup=done (#687): where setup ends, with a word on where the rest is.
  return <BoardPage boardId={null} edit={params.edit === "1"} customize={params.customize === "1"} kiosk={"kiosk" in params} setupDone={params.setup === "done"} />;
}
