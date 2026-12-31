import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SeerrChoice as Choice, SeerrChoices, SeerrRequest } from "@/lib/services/seerr";
import { Button, SelectField } from "@/components/admin/ui";
import { BUSY, fetchSeerrChoices, useMonitorIntegration } from "../actions";
import { Dialog } from "../kit/dialog";

// Approving a request to a server and a quality profile of one's choosing
// (#985), as Seerr's own Approve offers them: those of the request's kind,
// with the ones it would have as it stands picked. Read as it opens, and
// again for another server's profiles. A server Seerr can't read is said, and
// another can be picked.

const LOADING = "Loading…";

export default function SeerrChoice({
  request,
  label,
  busy,
  error,
  over,
  onApprove,
  onClose,
}: {
  request: SeerrRequest;
  // The integration's name ("Seerr").
  label: string;
  busy: boolean;
  // Why the last press of Approve didn't.
  error: string | null;
  // What became of the request, once it isn't waiting any more: said here,
  // with nothing left to approve.
  over?: string;
  onApprove: (choice: Choice) => void;
  onClose: () => void;
}) {
  const integration = useMonitorIntegration();
  // The server picked here, and its profile: none until one is.
  const [server, setServer] = useState<number>();
  const [picked, setPicked] = useState<number>();
  const [read, setRead] = useState<{ choices?: SeerrChoices; error?: string }>({});
  // Whether Approve was pressed here: a failure from before is the row's.
  const [pressed, setPressed] = useState(false);
  // The servers stay listed while another's profiles are read.
  const [servers, setServers] = useState<SeerrChoices["servers"]>([]);
  useEffect(() => {
    const going = new AbortController();
    void fetchSeerrChoices(integration, label, request.id, server, going.signal).then((r) => {
      if (going.signal.aborted) return;
      setRead(r);
      if (r.choices) setServers(r.choices.servers);
    });
    return () => going.abort();
  }, [integration, label, request.id, server]);

  const { choices } = read;
  const at = server ?? choices?.server;
  const profile = picked ?? choices?.profile ?? undefined;
  const named = servers.find((s) => s.id === at)?.name ?? "";
  const unread = choices && !choices.profiles?.length;
  const loading = !choices && !read.error;
  const ready = at !== undefined && profile !== undefined && !busy;
  const approve = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || over) return;
    setPressed(true);
    onApprove({ server: at, profile });
  };
  const closes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (over) closes.current?.focus();
  }, [over]);
  const usual = (o: { name: string; usual?: true }) => (o.usual ? `${o.name} (default)` : o.name);

  return (
    <Dialog
      title="Approve, and choose where it goes"
      description={`“${request.title}”, requested by ${request.requester}${request.is4k ? " in 4K" : ""}.`}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form onSubmit={approve} className="space-y-4">
        {!over && (servers.length > 0 || loading) && (
          <SelectField
            label="Server"
            value={at ?? ""}
            disabled={servers.length === 0}
            onChange={(e) => {
              setServer(Number(e.target.value));
              setPicked(undefined);
              setRead({});
              setPressed(false);
            }}
          >
            {servers.length === 0 && <option value="">{LOADING}</option>}
            {servers.map((s) => (
              <option key={s.id} value={s.id}>
                {usual(s)}
              </option>
            ))}
          </SelectField>
        )}
        {!over && (loading || (choices && !unread)) && (
          <SelectField label="Quality profile" value={profile ?? ""} disabled={loading} onChange={(e) => setPicked(Number(e.target.value))}>
            {loading && <option value="">{LOADING}</option>}
            {choices?.profiles?.map((p) => (
              <option key={p.id} value={p.id}>
                {usual(p)}
              </option>
            ))}
          </SelectField>
        )}
        {/* Always here, so a screen reader hears it change. */}
        <p role="alert" className={`text-xs [overflow-wrap:anywhere] empty:hidden ${over ? "text-ink-85" : "text-status-down"}`}>
          {over || (pressed && error) || read.error || (unread && `${label} couldn't read the quality profiles of ${named}. Is it running?`)}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button ref={closes} variant="ghost" type="button" onClick={onClose} disabled={busy}>
            {over ? "Close" : "Cancel"}
          </Button>
          {!over && (
            <Button type="submit" className={BUSY} aria-disabled={!ready || undefined}>
              Approve
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
