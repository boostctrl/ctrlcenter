import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BoardPage from "@/components/BoardPage";
import { requireAdminPage } from "@/lib/api-auth";
import { viewAsHref } from "@/lib/what-they-see";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ account: string; board?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { account } = await params;
  return { title: `Viewing as ${account}` };
}

// View as (#786): a member's home board, or another of theirs at
// /admin/view-as/<account>/<board>, as they see it, for the admin alone and
// read-only. Under /admin, so the proxy keeps everyone else out; the page
// checks again, and BoardPage reads the config as them only for an admin.
export default async function ViewAs({ params }: Props) {
  const { account, board = [] } = await params;
  await requireAdminPage(viewAsHref(account, board[0]));
  if (board.length > 1) notFound();
  return <BoardPage boardId={board[0] ?? null} edit={false} viewAs={account} />;
}
