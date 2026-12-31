import { useId, type ReactNode } from "react";
import { rowId, type AccountRow } from "@/lib/account-page";

// One setting on My account (#638): its name and a line on what it does
// beside the control, or above it (`stacked`) for one that needs the width.
// Rows are ruled off from each other, as in the mockup. Without a label it
// only rules off a control that names itself. `at`: what a search that's about
// it lands on it by.
export function Row({
  label,
  hint,
  stacked = false,
  at,
  children,
}: {
  label?: string;
  hint?: ReactNode;
  stacked?: boolean;
  at?: AccountRow;
  children?: ReactNode;
}) {
  const id = useId();
  const rule = "border-t border-fg/10 py-5 first:border-t-0 first:pt-0";
  const landing = at ? { id: rowId(at), tabIndex: -1 } : {};
  if (!label)
    return (
      <div {...landing} className={rule}>
        {children}
      </div>
    );
  return (
    <div
      {...landing}
      role="group"
      aria-labelledby={id}
      className={`flex gap-x-6 gap-y-3 ${rule} ${stacked ? "flex-col" : "flex-wrap items-center justify-between"}`}
    >
      {/* The basis is a width beside the control; stacked, it would be a
          height. */}
      <div className={`min-w-0 space-y-1 ${stacked ? "" : "flex-[1_1_14rem]"}`}>
        <p id={id} className="text-sm font-semibold text-ink-90">
          {label}
        </p>
        {hint && <p className="text-[0.8125rem] leading-relaxed [overflow-wrap:anywhere] text-ink-60">{hint}</p>}
      </div>
      {children && <div className="min-w-0 max-w-full">{children}</div>}
    </div>
  );
}
