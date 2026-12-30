"use client";

import { TODO_TITLE } from "@/lib/todo";
import { Hint, TextField } from "../../ui";
import type { InstanceEditorProps } from "./index";

// A to-do list's editor (#1438): its heading. What's on it is the household's,
// written on the card itself.
export default function TodoSettings({ w, onChange }: InstanceEditorProps<"todo">) {
  return (
    <>
      <TextField label="Card title" placeholder={TODO_TITLE} maxLength={60} value={w.title} onChange={(e) => onChange({ title: e.target.value })} />
      <Hint>
        Things are added and ticked off on the card itself. Anyone signed in who can open its board may do so; visitors only read it. A copy of the card starts with an empty
        list.
      </Hint>
    </>
  );
}
