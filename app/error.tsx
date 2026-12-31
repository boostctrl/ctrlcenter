"use client";

import { useEffect } from "react";
import Link from "next/link";
import { buttonClasses } from "@/lib/buttons";
import SitePage, { PageHeader } from "@/components/kit/SitePage";

// The error boundary for every page: an unexpected server or render error
// shows this — in the site's own styling, with a retry — rather than Next's
// bare error screen. The detail stays in the server log (and the browser
// console); `digest` is the id Next logs it under, shown so a report can be
// matched to the log line.
//
// A page open since before an update can ask for a part the server no longer
// has (#1468). No retry brings that: the page is loaded again instead.
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  if (error.name === "ChunkLoadError")
    return (
      <SitePage width="text">
        <PageHeader
          title="This page has to be loaded again"
          intro="A part of it couldn't be loaded. CtrlCenter may have been updated since you opened the page."
        />
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => window.location.reload()} className={buttonClasses("primary")}>
            Load it again
          </button>
        </div>
      </SitePage>
    );

  return (
    <SitePage width="text">
      <PageHeader
        title="Something went wrong"
        intro={
          <>
            This page hit an unexpected error. Trying again often helps; if it
            keeps happening, the server log has the details
            {error.digest ? ` (look for ${error.digest})` : ""}.
          </>
        }
      />
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={reset} className={buttonClasses("primary")}>
          Try again
        </button>
        <Link href="/" className={buttonClasses("ghost")}>
          Back to the dashboard
        </Link>
      </div>
    </SitePage>
  );
}
