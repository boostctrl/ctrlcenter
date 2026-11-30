"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import BoardsManager from "../boards/BoardsManager";

// The boards, and the widgets on each (#588): one board at a time, every
// widget a row that opens the shared in-place editor. The status in the
// heading is the boards' own autosave (which widgets show, how wide, in what
// order, and each board's settings); a widget's settings save from its
// editor, one widget at a time.
export default function BoardsPage({ edit, board }: { edit?: string; board?: string }) {
  const { draft } = useAdmin();
  return (
    <AdminPageFrame page="boards" save={draft}>
      <BoardsManager initialEdit={edit} initialBoard={board} />
    </AdminPageFrame>
  );
}
