"use client";

import { useState } from "react";
import type { NpmDetail as NpmDetailData } from "@/lib/services/npm";
import { useNow } from "@/components/useNow";
import { EmptyRow, GlyphBubble, List, MoreButton, Pill, Row, Section, Stat, StatGrid, useMounted } from "../kit";
import type { Tone } from "../kit/tone";

// Nginx Proxy Manager's page (#653), on the page kit (#508): its proxy
// hosts, each with its domains and where it forwards, and its certificates
// by when they end.

const DAY = 86_400_000;
const EXPIRING_DAYS = 14;
// How many proxy hosts show before "Show all".
const HOSTS_SHOWN = 12;

// Whole days, as the tile counts them: 9.4 days left is 9.
function ends(at: number | null, now: number | null): { text: string; tone: Tone } {
  if (at === null) return { text: "No date", tone: "muted" };
  if (now === null) return { text: new Date(at).toISOString().slice(0, 10), tone: "muted" };
  if (at <= now) {
    const ago = Math.floor((now - at) / DAY);
    return { text: ago === 0 ? "Expired today" : `Expired ${ago}d ago`, tone: "down" };
  }
  const days = Math.floor((at - now) / DAY);
  return { text: days === 0 ? "Ends today" : `Ends in ${days}d`, tone: at - now <= EXPIRING_DAYS * DAY ? "warn" : "muted" };
}

export default function NpmDetail({ data }: { data: NpmDetailData }) {
  const mounted = useMounted();
  const clock = useNow(60_000);
  const now = mounted ? clock : null;
  const [allHosts, setAllHosts] = useState(false);
  const next = data.soonest && now !== null ? Math.max(0, Math.floor((data.soonest.expiresAt - now) / DAY)) : null;

  return (
    <div className="flex flex-col gap-6">
      <StatGrid>
        <Stat
          label="Proxy hosts"
          value={data.enabled}
          hint={data.enabled < data.hosts ? `${data.hosts - data.enabled} turned off` : "All turned on"}
        />
        <Stat
          label="Offline"
          value={data.offline}
          tone={data.offline > 0 ? "down" : undefined}
          hint={data.offline > 0 ? "nginx refused their configuration" : "Every host is serving"}
        />
        <Stat
          label="Certificates"
          value={data.certificates}
          tone={data.expired > 0 ? "down" : data.expiring > 0 ? "warn" : undefined}
          hint={data.expired > 0 ? `${data.expired} expired` : data.expiring > 0 ? `${data.expiring} ending within ${EXPIRING_DAYS} days` : "None ending soon"}
        />
        <Stat
          label="Next to end"
          value={next === null ? "—" : next}
          unit={next === null ? undefined : next === 1 ? "day" : "days"}
          hint={data.soonest?.name ?? (data.version ? `Nginx Proxy Manager ${data.version}` : "No certificates")}
        />
      </StatGrid>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section title="Proxy hosts" count={data.proxyHosts.length} flush>
          {data.proxyHosts.length > 0 ? (
            <List>
              {(allHosts ? data.proxyHosts : data.proxyHosts.slice(0, HOSTS_SHOWN)).map((h) => {
                const [first, ...more] = h.domains;
                // A wildcard is no address to open.
                const open = h.domains.find((d) => !d.includes("*"));
                return (
                  <Row
                    key={h.id}
                    leading={<GlyphBubble name="globe" tone={!h.enabled ? "muted" : h.online === false ? "down" : "up"} />}
                    href={h.enabled && open ? `${h.https ? "https" : "http"}://${open}` : undefined}
                    primary={more.length > 0 ? `${first} +${more.length}` : first}
                    title={h.domains.join(", ")}
                    secondary={[`to ${h.forwardScheme}://${h.forwardHost}:${h.forwardPort}`, h.restricted ? "access list" : ""].filter(Boolean).join(" · ")}
                    trailing={
                      <>
                        {!h.enabled ? <Pill>Off</Pill> : h.online === false ? <Pill tone="down">Offline</Pill> : null}
                        <Pill tone={h.https ? "up" : "muted"}>{h.https ? "HTTPS" : "HTTP"}</Pill>
                      </>
                    }
                  />
                );
              })}
            </List>
          ) : (
            <EmptyRow>No proxy hosts yet.</EmptyRow>
          )}
          {data.proxyHosts.length > HOSTS_SHOWN && (
            <MoreButton expanded={allHosts} total={data.proxyHosts.length} onToggle={() => setAllHosts((v) => !v)} />
          )}
        </Section>

        <Section title="Certificates" count={data.certificateList.length} flush>
          {data.certificateList.length > 0 ? (
            <List>
              {data.certificateList.map((c) => {
                const e = ends(c.expiresAt, now);
                return (
                  <Row
                    key={c.id}
                    leading={<GlyphBubble name={e.tone === "down" ? "alert" : "check"} tone={e.tone === "muted" ? "up" : e.tone} />}
                    primary={c.name}
                    title={c.domains.join(", ")}
                    secondary={c.provider === "letsencrypt" ? "Let's Encrypt" : c.provider === "other" ? "Uploaded" : c.provider}
                    trailing={<Pill tone={e.tone}>{e.text}</Pill>}
                  />
                );
              })}
            </List>
          ) : (
            <EmptyRow>No certificates.</EmptyRow>
          )}
        </Section>
      </div>
    </div>
  );
}
