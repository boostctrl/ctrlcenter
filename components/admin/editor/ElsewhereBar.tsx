import type { Ref } from "react";
import { buttonClasses } from "@/lib/buttons";
import Icon from "@/components/Icon";
import type { Elsewhere } from "./useItemEditor";

const Value = ({ of, says, icon, name }: { of: string; says: string; icon: boolean; name: string }) => (
  <dd className="flex min-w-0 items-baseline gap-1.5 [overflow-wrap:anywhere]">
    <span className="shrink-0 text-ink-60">{of}</span>
    <span className="min-w-0 whitespace-pre-line">
      {icon && says !== "" && (
        <span className="mr-1.5 inline-flex align-middle">
          <Icon icon={says} name={name} size={18} />
        </span>
      )}
      {icon ? iconSays(says) : says}
    </span>
  </dd>
);

// An uploaded picture's address says nothing to anyone.
const iconSays = (icon: string) => (icon === "" ? "A letter" : icon.startsWith("/") || icon.startsWith("data:") ? "Your own picture" : icon);

// What the editor asks in its footer's place when its item isn't as it has it
// any more (#1529): both values of each field that was changed here and
// elsewhere, in the layout editor's words (#1314), or that the item was
// deleted.
// Neither answer is the coloured one: each lets go of what somebody typed.
export default function ElsewhereBar({ ref, title, elsewhere, error, saving, className }: { ref: Ref<HTMLDivElement>; title: string; elsewhere: Elsewhere; error: string | null; saving: boolean; className: string }) {
  const name = elsewhere.name ?? title;
  return (
    <div ref={ref} role="group" aria-label={elsewhere.gone ? "Deleted elsewhere" : "Changed elsewhere"} data-changed-elsewhere className={`flex flex-col gap-3 ${className}`}>
      <div role="alert" className="flex min-w-0 flex-col gap-2 text-sm text-ink-90">
        <p>
          <strong className="font-semibold">{name}</strong>{" "}
          {elsewhere.gone
            ? `was deleted elsewhere meanwhile, so your change isn't saved.${elsewhere.note ? ` ${elsewhere.note}` : ""}${error ? ` Couldn't add it: ${error}` : ""}`
            : `was changed elsewhere meanwhile, and both changes can't be kept. Yours isn't saved yet.${elsewhere.rest ? " Whichever you choose, the rest of what you changed is kept." : ""}`}
        </p>
        {!elsewhere.gone && (
          <dl className="flex flex-col gap-2">
            {elsewhere.fields.map((f) => (
              <div key={f.id} className="grid gap-x-4 gap-y-0.5 @[520px]:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,1fr)]">
                <dt className="font-medium">{f.label}</dt>
                <Value of="Newer:" says={f.newer} icon={f.icon} name={name} />
                <Value of="Yours:" says={f.mine} icon={f.icon} name={name} />
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 @[520px]:justify-end">
        {elsewhere.gone ? (
          <>
            <button type="button" onClick={() => !saving && elsewhere.again()} aria-disabled={saving || undefined} className={`${buttonClasses("primary", "sm")} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}>
              Add it again
            </button>
            <button type="button" onClick={elsewhere.leave} className={buttonClasses("ghost", "sm")}>
              Leave it deleted
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => elsewhere.choose("newer")} className={buttonClasses("ghost", "sm")}>
              Show the newer one
            </button>
            <button type="button" onClick={() => elsewhere.choose("mine")} title="Save it as you have it here, over the other change" className={buttonClasses("ghost", "sm")}>
              Keep mine
            </button>
          </>
        )}
      </div>
    </div>
  );
}
