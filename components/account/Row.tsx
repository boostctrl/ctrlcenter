import { useId, type ReactNode } from "react";

// One setting on My account (#638): its name and a line on what it does
// beside the control, or above it (`stacked`) for one that needs the width.
// Rows are ruled off from each other, as in the mockup. Without a label it
// rules off a control that names itself, with the hint above it if given.
export function Row({
  label,
  hint,
  stacked = false,
  children,
}: {
  label?: string;
  hint?: ReactNode;
  stacked?: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  const rule = "border-t border-fg/10 py-5 first:border-t-0 first:pt-0";
  if (!label)
    return (
      <div className={rule}>
        {hint && <p className="pb-3 text-[0.8125rem] leading-relaxed text-ink-60">{hint}</p>}
        {children}
      </div>
    );
  return (
    <div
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
        {hint && <p className="text-[0.8125rem] leading-relaxed text-ink-60">{hint}</p>}
      </div>
      {children && <div className="min-w-0 max-w-full">{children}</div>}
    </div>
  );
}
