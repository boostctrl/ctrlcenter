"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

// Whether the home page is in layout-edit mode, and whether the visitor may
// enter it at all. `isAdmin` is decided server-side (app/page.tsx via
// isAdminSession) and only unlocks the editor UI — every save still goes
// through the session-gated settings API. The default value keeps consumers
// (the site bar renders on every page) working where no provider exists.
//
// `done` ends the editor as its Done does (#1389), for the menu's Customize
// and its Just for me, which close it from outside the board: the board's
// editor puts its own in with `setDone`, which saves what's left first and
// may stay open to ask. It says whether the editor closed. `keep`: for Just
// for me, which keeps the editor's Undo and Revert to come back to.
//
// `leaveFor` goes to another page (#1392), for what the router is sent to
// from outside the board, a result of the site's search: the editor's own,
// put in with `setLeaveFor`, asks first while a change couldn't be saved.
type LeaveFor = (go: () => void) => void;
const EditModeContext = createContext<{
  isAdmin: boolean;
  editing: boolean;
  setEditing: (editing: boolean) => void;
  done: (keep?: boolean) => boolean;
  setDone: (done: ((keep?: boolean) => boolean) | null) => void;
  leaveFor: LeaveFor;
  setLeaveFor: (leaveFor: LeaveFor | null) => void;
}>({ isAdmin: false, editing: false, setEditing: () => {}, done: () => false, setDone: () => {}, leaveFor: (go) => go(), setLeaveFor: () => {} });

export function useEditMode() {
  return useContext(EditModeContext);
}

export function EditModeProvider({
  isAdmin,
  initialEditing = false,
  children,
}: {
  isAdmin: boolean;
  initialEditing?: boolean;
  children: ReactNode;
}) {
  // initialEditing comes from the /?edit=1 deep link (Admin → Boards & widgets);
  // it's honored only for admins, so the link renders a plain page otherwise.
  const [editing, setEditing] = useState(isAdmin && initialEditing);
  const doneRef = useRef<((keep?: boolean) => boolean) | null>(null);
  const done = useCallback((keep?: boolean) => {
    if (doneRef.current) return doneRef.current(keep);
    setEditing(false);
    return true;
  }, []);
  const setDone = useCallback((fn: ((keep?: boolean) => boolean) | null) => {
    doneRef.current = fn;
  }, []);
  const leaveRef = useRef<LeaveFor | null>(null);
  const leaveFor = useCallback((go: () => void) => (leaveRef.current ? leaveRef.current(go) : go()), []);
  const setLeaveFor = useCallback((fn: LeaveFor | null) => {
    leaveRef.current = fn;
  }, []);
  return (
    <EditModeContext.Provider
      value={{ isAdmin, editing: isAdmin && editing, setEditing, done, setDone, leaveFor, setLeaveFor }}
    >
      {children}
    </EditModeContext.Provider>
  );
}
