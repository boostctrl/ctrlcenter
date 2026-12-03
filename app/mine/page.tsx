import type { Metadata } from "next";
import BoardPage from "@/components/BoardPage";
import { MY_BOARD_NAME } from "@/lib/my-board";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: MY_BOARD_NAME };

// A member's My board (#643): their favorites and the site's widgets they
// chose, which nobody else sees. A 404 for anyone without one.
export default function Mine() {
  return <BoardPage boardId={null} edit={false} mine />;
}
