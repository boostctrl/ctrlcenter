"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { saveSettingsPatch } from "./settingsApi";

// Setup skipped whole, and at which step, until the admin goes back to it or
// says Got it (#1400): pressed by mistake on a new home, only config.yaml
// brought it back.
const SKIPPED_KEY = "ctrlcenter:setup-skipped";
// The steps as they're kept, which are the ones read back.
const STEPS = ["0", "1", "2", "3", "4"];

export function noteSkipped(step: number) {
  try {
    window.localStorage.setItem(SKIPPED_KEY, STEPS[step] ?? STEPS[0]);
  } catch {
    // Blocked storage: the Overview doesn't offer it.
  }
}

function forget() {
  try {
    window.localStorage.removeItem(SKIPPED_KEY);
  } catch {
    // As above.
  }
}

// On the Overview, in the browser that skipped it.
export default function SetupSkipped() {
  const router = useRouter();
  const [step, setStep] = useState<number | null>(null);
  const [going, setGoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    try {
      const kept = window.localStorage.getItem(SKIPPED_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of browser storage after mount
      if (kept !== null) setStep(Math.max(0, STEPS.indexOf(kept)));
    } catch {
      // As above.
    }
  }, []);
  if (step === null) return null;
  async function goBack() {
    setGoing(true);
    setError(null);
    try {
      // With its step, it's due whatever has been added since (lib/setup.ts).
      await saveSettingsPatch({ setupComplete: false, setupStep: step! }, { fallback: "Couldn't go back to setup" });
      forget();
      router.push("/admin/setup");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't go back to setup");
      setGoing(false);
    }
  }
  return (
    <div role="region" aria-label="Setup skipped" data-setup-skipped className="glass-card flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
      <div className="min-w-0 flex-[1_1_20rem]">
        <p className="text-sm font-semibold text-ink-90">You skipped setup.</p>
        <p className="mt-0.5 text-sm text-ink-60">
          Everything in it is in these pages too. To be taken through it instead, go back to it.
        </p>
        {error && (
          <p role="alert" className="mt-1 text-sm text-status-down">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClasses("ghost")} disabled={going} onClick={() => void goBack()}>
          Go back to setup
        </button>
        <button
          type="button"
          className={buttonClasses("primary")}
          onClick={() => {
            forget();
            setStep(null);
          }}
        >
          Got it
        </button>
      </div>
    </div>
  );
}
