"use client";

import { useEffect, useState } from "react";
import { withHttpScheme } from "@/lib/urls";
import { useOrigin } from "../CopyUrlField";
import { TextField } from "../ui";
import { asksWhereItOpens, isEnvReference, nameIn, openHint, type OpensAt } from "./integrationDraft";

// How long an address is left alone before it's taken as typed whole.
const TYPED_MS = 700;

// *Address to open*: in the settings of an integration already here, and asked
// of a new one whose address the browser may not reach (#1474). By a pause in
// typing that address and not by leaving its field, as pressing Add leaves it:
// the button would move from under the pointer.
export default function OpensAtField({
  meta,
  isNew,
  address,
  value,
  at,
  apps,
  onChange,
}: {
  meta: { label: string; noWebUi?: boolean };
  isNew: boolean;
  // The integration's own, as it's typed.
  address: string;
  value: string;
  // Where it opens while this is empty.
  at: OpensAt;
  apps: readonly { url: string }[];
  onChange: (openUrl: string) => void;
}) {
  const [typed, setTyped] = useState(address);
  useEffect(() => {
    const timer = window.setTimeout(() => setTyped(address), TYPED_MS);
    return () => window.clearTimeout(timer);
  }, [address]);
  // The browser reaches the host it's on, and its apps are where it goes.
  const reached = [useOrigin(), ...apps.map((a) => a.url)].map(nameIn);
  if (isNew && !value && !asksWhereItOpens(at, reached, typed !== address)) return null;
  return (
    <TextField
      label="Address to open"
      inputMode="url"
      autoCapitalize="off"
      autoComplete="off"
      spellCheck={false}
      placeholder="https://"
      hint={openHint(meta, at, reached)}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => !isEnvReference(e.target.value) && onChange(withHttpScheme(e.target.value))}
    />
  );
}
