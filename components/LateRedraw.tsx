"use client";

import { useRef } from "react";
import { useLateRedraw } from "./useLateRedraw";

// On a card the server draws: "Still waiting for the episodes coming" stayed
// for up to a minute after they'd come (#1248).
export default function LateRedraw({ late, drawnAt }: { late: string; drawnAt: number }) {
  const mark = useRef<HTMLSpanElement>(null);
  useLateRedraw(late, drawnAt, mark);
  return <span ref={mark} hidden />;
}
