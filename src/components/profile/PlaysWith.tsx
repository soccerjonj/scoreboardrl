import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { buildTarget } from "@/lib/playerMatch";
import { squadRows, squadStats, teammates, type Row } from "@/lib/statsEngine";

type Person = { user_id: string; username: string; rl_account_name: string | null; avatar_url: string | null };
const PEOPLE = "user_id, username, rl_account_name, avatar_url";
const MONTH_MS = 30 * 864e5;

/** Who you team up with most, over every game you've logged. */
export default function PlaysWith({ userId, rows, hidden }: { userId: string; rows: Row[]; hidden: string[] }) {
  const [people, setPeople] = useState<{ friends: Person[]; faces: Person[] } | null>(null);

  useEffect(() => {
    let gone = false;
    (async () => {
      const { data: links } = await supabase.from("friend_requests").select("sender_id, receiver_id").eq("status", "accepted")
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`);
      const ids = (links ?? []).map((r) => (r.sender_id === userId ? r.receiver_id : r.sender_id));
      const played = new Map<string, number>();
      for (const r of rows) for (const p of r.mates) if (p.user_id) played.set(p.user_id, (played.get(p.user_id) ?? 0) + 1);
      const regulars = [...played].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id]) => id);
      const wanted = [...new Set([...ids, ...regulars])];
      const { data } = wanted.length ? await supabase.from("profiles").select(PEOPLE).in("user_id", wanted) : { data: [] };
      const all = (data ?? []) as Person[];
      if (!gone) setPeople({ friends: all.filter((p) => ids.includes(p.user_id)), faces: all });
    })().catch(() => { if (!gone) setPeople({ friends: [], faces: [] }); });
    return () => { gone = true; };
  }, [userId, rows]);

  const top = useMemo(() => {
    if (!people) return [];
    const friends = people.friends.map((f) => ({
      id: f.user_id, label: f.rl_account_name?.trim() || f.username, target: buildTarget(f.user_id, [f.rl_account_name, f.username]),
    }));
    return teammates(rows, friends).filter((t) => !hidden.includes(t.id)).slice(0, 3).map((t) => {
      const member = { key: "them", target: t.target };
      const together = squadRows(rows, [member]);
      const s = squadStats(together, [member]);
      const last = together.at(-1)?.at ?? 0;
      const away = Date.now() - last > MONTH_MS;
      return {
        ...t,
        avatar: people.faces.find((p) => p.user_id === t.target.userId)?.avatar_url ?? null,
        detail: `${s.games} ${s.games === 1 ? "game" : "games"}${away ? ` · last played ${format(last, "MMM")}` : s.games >= 5 ? ` · ${s.roles.them}` : ""}`,
        record: `${s.wins}–${s.games - s.wins}`,
      };
    });
  }, [people, rows, hidden]);

  if (!top.length) return null;
  return (
    <section>
      <div className="mb-2.5 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">Plays with</h2>
        <span className="text-xs text-muted-foreground">All time</span>
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-[10px] border border-border bg-card">
        {top.map((t) => (
          <Link key={t.id} to={t.target.userId ? `/profile/${t.target.userId}` : `/stats?friend=${encodeURIComponent(t.id)}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-secondary">
            <Face name={t.label} url={t.avatar} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{t.label}</span>
              <span className="block text-[13px] text-muted-foreground">{t.detail}</span>
            </span>
            <span className="font-mono text-[17px] font-semibold">{t.record}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export const Face = ({ name, url, className = "h-10 w-10" }: { name: string; url: string | null; className?: string }) =>
  url ? <img src={url} alt="" className={`${className} shrink-0 rounded-full object-cover`} />
    : <span aria-hidden className={`${className} flex shrink-0 items-center justify-center rounded-full bg-border text-sm font-semibold`}>{name.slice(0, 1).toUpperCase()}</span>;
