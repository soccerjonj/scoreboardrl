import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { tierTextClass } from "@/lib/rankColors";
import { getRankIcon } from "@/lib/rankIcons";
import { modeName } from "@/lib/gameView";
import { ROUND_SHORT } from "@/hooks/useTournamentSession";
import { rankName, recapDate, signed, type Chapter, type Person, type RecapGame, type SessionRecap } from "@/lib/sessionRecap";

/**
 * The recap itself, shared by the sheet and the image. Every size is in em, so
 * the same layout works at phone size and at 1080px: the parent sets the font
 * size. Yours is volt, your teammates' is white, theirs is an outline.
 */
type Props = {
  recap: SessionRecap;
  /** The image is read at a glance: fewer people and moments, smaller rows on long sessions. */
  card?: boolean;
  onOpenGame?: (id: string) => void;
};

const MAX_CARD_ROWS = 24;

export default function RecapView({ recap: r, card, onOpenGame }: Props) {
  const solo = r.people.length === 1;
  const people = r.people.slice(0, 3); // as many as fit side by side on a phone
  // A column each, so nobody's good games are buried under somebody else's.
  const columns = people
    .map((p) => ({ person: p, moments: r.moments.filter((m) => m.personKey === p.key).slice(0, card && people.length > 2 ? 1 : 2) }))
    .filter((c) => c.moments.length);
  const teams = r.games.some((g) => g.view.teamSize > 1);

  // Only the image is cut short, and it says so.
  const hidden = card ? Math.max(0, r.games.length - MAX_CARD_ROWS) : 0;
  const kept = new Set(r.games.slice(hidden).map((g) => g.id));
  const chapters = r.chapters.map((c) => ({ ...c, games: c.games.filter((g) => kept.has(g.id)) })).filter((c) => c.games.length);
  const most = Math.max(5, ...r.games.map((g) => Math.max(g.goalsFor, g.goalsAgainst)));
  const rows = chapters.reduce((n, c) => n + c.games.length, 0);

  return (
    <div className="leading-tight">
      <p className="text-[0.95em] text-muted-foreground">{recapDate(r)} · {r.games.length} games</p>
      <h3 className="mt-[0.2em] text-balance text-[2.5em] font-bold leading-[1.05] tracking-[-0.03em]">{r.headline}</h3>
      {r.facts.length > 0 && <div className="mt-[0.7em] space-y-[0.25em] text-muted-foreground">{r.facts.map((f) => <p key={f}>{f}</p>)}</div>}

      <div className={cn("flex items-end justify-between gap-[1em]", card ? "mt-[1.2em]" : "mt-[1.5em]")}>
        <div>
          <p className="text-[4.6em] font-bold leading-[0.8] tracking-[-0.05em] tabular-nums">{r.wins}<span className="mx-[0.06em] font-normal text-muted-foreground">–</span>{r.losses}</p>
          <p className="mt-[0.9em] text-[0.85em] text-muted-foreground">Wins and losses</p>
        </div>
        {r.mmr ? (
          <div className="flex items-center gap-[0.7em]">
            <div className="text-right">
              <p className={cn("font-mono text-[2em] font-semibold leading-none", r.mmr.net > 0 ? "text-win" : r.mmr.net < 0 && "text-loss")}>{signed(r.mmr.net)}</p>
              <p className="mt-[0.5em] text-[0.85em] text-muted-foreground">Ranked {modeName(r.mmr.mode)} MMR</p>
              {r.mmr.rank && (
                <p className={cn("mt-[0.25em] text-[0.85em] font-medium", tierTextClass(r.mmr.rank.tier))}>
                  {rankName(r.mmr.rank.tier)}{r.mmr.rank.division && ` Div ${r.mmr.rank.division}`}
                </p>
              )}
            </div>
            {r.mmr.rank && <img src={getRankIcon(r.mmr.rank.tier)} alt="" className="h-[3.6em] w-[3.6em] object-contain" />}
          </div>
        ) : (
          <div className="text-right">
            <p className="font-mono text-[2em] font-semibold leading-none">{r.goalsFor}–{r.goalsAgainst}</p>
            <p className="mt-[0.5em] text-[0.85em] text-muted-foreground">Goals for and against</p>
          </div>
        )}
      </div>

      <section className={cn("bg-secondary", card ? "-mx-[1.9em] mt-[1.2em] px-[1.9em] py-[1em]" : "-mx-[1.15em] mt-[1.7em] px-[1.15em] py-[1.1em]")}>
        <div className="flex flex-wrap items-center gap-x-[1.1em] gap-y-[0.3em] text-[0.85em] text-muted-foreground">
          <span className="font-semibold text-foreground">Every goal</span>
          <Key className="bg-primary">{people[0].name}</Key>
          {teams && <Key className="bg-foreground">{r.people.length === 2 ? r.people[1].name : "Teammates"}</Key>}
          <Key className="border-[0.14em] border-muted-foreground">Opponents</Key>
        </div>
        {hidden > 0 && <p className="mt-[0.9em] text-[0.85em] text-muted-foreground">The last {MAX_CARD_ROWS} of {r.games.length} games</p>}
        {chapters.map((c) => (
          <ChapterBlock key={c.key} chapter={c} most={most} size={!card ? "tap" : rows > 12 ? "dense" : "card"} onOpenGame={onOpenGame} />
        ))}
      </section>

      <section className={card ? "mt-[1.2em]" : "mt-[1.5em]"}>
        <PeopleTable people={people} total={r.games.length} card={card} />
        {people.some((p) => p.contribution) && (
          <p className="mt-[0.8em] text-[0.85em] text-muted-foreground">Contribution: 100 a game is an even share of the team.</p>
        )}
        {r.people.length > people.length && (
          <p className="mt-[0.3em] text-[0.85em] text-muted-foreground">Also with {r.people.slice(people.length).map((p) => `${p.name} (${p.games})`).join(", ")}</p>
        )}
        {r.duoFacts.length > 0 && <div className={cn("mt-[1em] text-[0.95em] text-muted-foreground", card ? "flex justify-between" : "space-y-[0.25em]")}>{r.duoFacts.map((f) => <p key={f}>{f}</p>)}</div>}
      </section>

      {columns.length > 0 && (
        <section
          className={cn("grid gap-x-[1.4em] gap-y-[1.3em] border-t border-border", card ? "mt-[1.1em] pt-[1.1em]" : "mt-[1.5em] pt-[1.3em]")}
          style={{ gridTemplateColumns: `repeat(${solo && card ? 1 : Math.min(columns.length, card ? 3 : 2)}, minmax(0, 1fr))` }}
        >
          {columns.map(({ person, moments }) => (
            <div key={person.key}>
              <h4 className={cn("truncate font-semibold", person.isMe ? "text-primary" : "text-foreground")}>{solo ? "Best games" : person.name}</h4>
              <div className={cn("mt-[0.7em]", solo && card ? "grid grid-cols-2 gap-[1.4em]" : card ? "space-y-[0.8em]" : "space-y-[1em]")}>
                {moments.map((m) => {
                  const body = (
                    <>
                      <span className="block text-balance text-[1.2em] font-semibold leading-[1.15] tracking-[-0.01em]">{m.text}</span>
                      <span className="mt-[0.3em] block text-[0.85em] text-muted-foreground">{m.where}</span>
                      {m.note && <span className="mt-[0.2em] block text-[0.85em] text-gold">{m.note}</span>}
                    </>
                  );
                  return onOpenGame
                    ? <button key={m.gameId} type="button" onClick={() => onOpenGame(m.gameId)} className="block text-left">{body}</button>
                    : <div key={m.gameId}>{body}</div>;
                })}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

const Key = ({ className, children }: { className: string; children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-[0.45em]"><span className={cn("h-[0.85em] w-[0.85em] rounded-[0.18em]", className)} />{children}</span>
);

/** Rows big enough to tap in the app, tighter in the image, tighter still for a long session. */
type Size = "tap" | "card" | "dense";

function ChapterBlock({ chapter: c, most, size, onOpenGame }: { chapter: Chapter; most: number; size: Size; onOpenGame?: (id: string) => void }) {
  const result = c.run ? c.run.label : c.mmr && c.games.length === c.wins + c.losses ? `${c.mmr.from} → ${c.mmr.to}` : `${c.wins}–${c.losses}`;
  return (
    <div className={{ tap: "mt-[1.2em]", card: "mt-[0.9em]", dense: "mt-[0.7em]" }[size]}>
      <div className="flex items-baseline justify-between gap-[1em]">
        <h4 className="font-semibold">{c.title}</h4>
        <span className={cn("text-[0.95em]", c.run?.state === "won" ? "font-semibold text-gold" : "text-muted-foreground", !c.run && "font-mono")}>{result}</span>
      </div>
      <div className="mt-[0.25em]">
        {c.games.map((g) => <GameLine key={g.id} game={g} most={most} size={size} onOpen={onOpenGame && (() => onOpenGame(g.id))} />)}
      </div>
    </div>
  );
}

function GameLine({ game: g, most, size, onOpen }: { game: RecapGame; most: number; size: Size; onOpen?: () => void }) {
  const dense = size === "dense";
  const mine = Math.min(g.me.goals, g.goalsFor);
  // Nearest the score first: yours, then your teammates'.
  const ours = [...Array(g.goalsFor)].map((_, i) => (i < mine ? "bg-primary" : "bg-foreground"));
  const theirs = Array(g.goalsAgainst).fill("border-[0.14em] border-muted-foreground");
  const block = (cls: string, i: number) => (
    <span key={i} className={cn("shrink-0 rounded-[0.2em]", dense ? "h-[0.8em]" : "h-[1.25em]", cls)} style={{ width: `min(1.25em, calc(${100 / most}% - 0.2em))` }} />
  );
  const short = g.round && `${ROUND_SHORT[g.round]}${g.roundLabel?.match(/ \d$/) && !g.round.startsWith("round") ? g.roundLabel.slice(-2) : ""}`;
  const label = `${g.win ? "Win" : "Loss"}${g.scoreKnown ? ` ${g.goalsFor}–${g.goalsAgainst}` : ""}${g.roundLabel ? `, ${g.roundLabel}` : ""}${g.mvp ? ", your MVP" : ""}. Open game`;
  const inner = (
    <>
      <span className={cn("flex items-center justify-center rounded-[0.3em] text-[0.85em] font-bold", dense ? "h-[1.45em]" : "h-[1.75em]", g.win ? "bg-win text-background" : "border-[0.1em] border-loss text-loss")}>{g.win ? "W" : "L"}</span>
      <span className="flex justify-center">{g.mvp && <Star className="h-[1em] w-[1em] fill-gold text-gold" />}</span>
      <span className="flex flex-row-reverse gap-[0.2em]">{g.scoreKnown && ours.map(block)}</span>
      <span className={cn("whitespace-nowrap text-center tabular-nums", g.scoreKnown ? cn("font-mono font-semibold", dense ? "text-[1.1em]" : "text-[1.35em]") : "text-[0.85em] text-muted-foreground")}>{g.scoreKnown ? `${g.goalsFor}–${g.goalsAgainst}` : "No score"}</span>
      <span className="flex gap-[0.2em]">{g.scoreKnown && theirs.map(block)}</span>
      <span className={cn("text-right font-mono text-[0.95em]", g.mmrChange ? (g.mmrChange > 0 ? "text-win" : "text-loss") : "text-muted-foreground")}>
        {short ?? (g.mmrChange != null ? signed(g.mmrChange) : "")}
      </span>
    </>
  );
  const cls = cn("grid w-full grid-cols-[1.5em_1em_1fr_3.6em_1fr_2.6em] items-center gap-[0.45em]", { tap: "py-[0.32em]", card: "py-[0.2em]", dense: "py-[0.1em]" }[size]);
  return onOpen
    ? <button type="button" aria-label={label} onClick={onOpen} className={cn(cls, "min-h-[2.9em] rounded-[0.4em] hover:bg-border/50")}>{inner}</button>
    : <div className={cls}>{inner}</div>;
}

const STATS: Array<{ label: string; total: (p: Person) => number | null; avg: (p: Person) => number | null; digits: number }> = [
  { label: "Score", total: (p) => p.score, avg: (p) => p.score / p.games, digits: 0 },
  { label: "Contribution", total: (p) => p.contribution?.total ?? null, avg: (p) => p.contribution?.perGame ?? null, digits: 0 },
  ...(["goals", "assists", "saves", "shots"] as const).map((k) => ({ label: k[0].toUpperCase() + k.slice(1), total: (p: Person) => p[k], avg: (p: Person) => p[k] / p.games, digits: 1 })),
];

/** A column each, with what everybody added up to and what that is per game. */
function PeopleTable({ people, total, card }: { people: Person[]; total: number; card?: boolean }) {
  const stats = STATS.filter((s) => people.some((p) => s.total(p) != null));
  const columns = { gridTemplateColumns: `${people.length > 2 ? "5.4em" : "6.2em"} repeat(${people.length}, minmax(0, 1fr))` };
  const trio = people.length > 2;
  const cell = cn("grid items-baseline text-right font-mono tabular-nums", trio ? "grid-cols-[1fr_2.3em]" : "grid-cols-[1fr_2.9em]");
  return (
    <div>
      <div className="grid items-end gap-x-[0.5em]" style={columns}>
        <span />
        {people.map((p) => (
          <div key={p.key} className={cn("flex min-w-0 justify-end gap-[0.6em]", people.length > 2 ? "flex-col items-end" : "flex-row-reverse items-center justify-start")}>
            <span className={cn("relative flex h-[2.3em] w-[2.3em] shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold", p.isMe ? "bg-primary text-primary-foreground" : "bg-border text-foreground")}>
              {p.name[0]?.toUpperCase()}
              {p.avatarUrl && <img src={p.avatarUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />}
            </span>
            <div className="min-w-0 max-w-full text-right">
              <p className={cn("truncate font-semibold", p.isMe && "text-primary")}>{p.name}</p>
              {p.games < total
                ? <p className="truncate text-[0.85em] text-muted-foreground">{p.wins}–{p.losses} in {p.games}</p>
                : p.mvps > 0 && <p className="flex items-center justify-end gap-[0.3em] text-[0.85em] text-gold"><Star className="h-[0.9em] w-[0.9em] fill-current" />{p.mvps} MVP{p.mvps > 1 && "s"}</p>}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-[0.7em] grid gap-x-[0.5em] border-b border-border pb-[0.35em] text-muted-foreground" style={columns}>
        <span />
        {people.map((p) => <span key={p.key} className={cell}><span className="font-sans text-[0.85em]">Total</span><span className="font-sans text-[0.85em]">Avg</span></span>)}
      </div>
      {stats.map((s) => (
        <div key={s.label} className={cn("grid items-baseline gap-x-[0.5em] border-b border-border last:border-b-0", card ? "py-[0.25em]" : "py-[0.5em]")} style={columns}>
          <span className={cn("text-muted-foreground", people.length > 2 && "text-[0.85em]")}>{s.label}</span>
          {people.map((p) => {
            const t = s.total(p), a = s.avg(p);
            return (
              <span key={p.key} className={cell}>
                <span className={cn("font-semibold leading-[1.2]", trio ? "text-[1.05em]" : "text-[1.2em]")}>{t == null ? "–" : t.toLocaleString("en-US")}</span>
                <span className={cn("text-muted-foreground", trio ? "text-[0.85em]" : "text-[0.95em]")}>{a == null ? "–" : a.toFixed(s.digits)}</span>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
