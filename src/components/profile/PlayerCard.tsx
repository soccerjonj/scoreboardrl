import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tierColor, tierTextClass } from "@/lib/rankColors";
import { getRankIcon } from "@/lib/rankIcons";
import { rankName } from "@/lib/rankNames";
import { CARD_BARS, CARD_FULL, STYLE_GAMES, cardStats, type CardRank } from "@/lib/playerCard";
import type { Row } from "@/lib/statsEngine";

type Props = {
  title: string;
  name: string;
  avatarUrl: string | null;
  bio?: string | null;
  car?: string | null;
  rows: Row[];
  rank: (CardRank & { peak: number | null }) | null;
  /** Ranks in the other playlists. */
  otherRanks?: CardRank[];
  /** Your own card is volt; anybody else's is cyan. */
  mine: boolean;
  /** In a picture for other people, so it doesn't say "you". */
  shared?: boolean;
};

const LABEL = { goals: "Goals", assists: "Assists", saves: "Saves", shots: "Shots" };
const SHARE = {
  goals: ["You score", "Scores"],
  assists: ["You make", "Makes"],
  saves: ["You make", "Makes"],
} as const;

/** One season of somebody's games as a card. Sized in pixels so the shared image matches the screen. */
export default function PlayerCard({ title, name, avatarUrl, bio, car, rows, rank, otherRanks = [], mine, shared }: Props) {
  const s = cardStats(rows);
  const accent = mine ? "hsl(var(--primary))" : "hsl(var(--tier-platinum))";
  const accentText = mine ? "text-primary" : "text-tier-platinum";
  const empty = Math.max(0, CARD_FULL - s.games);
  const plural = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "game" : "games"}`;

  return (
    <article
      aria-label={`${name}, ${title}`}
      className="overflow-hidden rounded-2xl border-2 bg-card text-left"
      style={{ borderColor: rank ? tierColor(rank.tier) : undefined }}
    >
      <div className="px-3.5 pb-3.5 pt-3" style={{ background: rank ? tierColor(rank.tier, 0.13) : "hsl(var(--secondary))" }}>
        <Between><span>{title}</span><span>{plural(s.games)}</span></Between>

        <div className="mt-3 flex items-center gap-3.5">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-[76px] w-[76px] shrink-0 rounded-xl object-cover" />
          ) : (
            <span aria-hidden className="flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-xl bg-border text-3xl font-semibold">{name.slice(0, 1).toUpperCase()}</span>
          )}
          <div className="min-w-0 flex-1">
            <h2 className={cn("font-bold leading-[1.1] tracking-tight [overflow-wrap:anywhere]", name.length > 16 ? "text-xl" : name.length > 12 ? "text-2xl" : "text-[28px]")}>{name}</h2>
            <p className="mt-1 text-sm">
              {s.style && <span className={cn("text-[17px] font-semibold", accentText)}>{s.style}</span>}
              {s.style && car && " · "}
              {car && <span>{car} main</span>}
              {!s.style && !car && s.teamGames < STYLE_GAMES && <span className="text-muted-foreground">Playstyle after {STYLE_GAMES} team games</span>}
            </p>
            {bio && <p className="mt-0.5 line-clamp-3 text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">{bio}</p>}
          </div>
        </div>

        {rank && (
          <div className="mt-3.5 flex items-center gap-3">
            <img src={getRankIcon(rank.tier)} alt="" className="-ml-1.5 h-[92px] w-[92px] shrink-0 object-contain" />
            <div className="min-w-0">
              <p className={cn("text-[15px] font-semibold", tierTextClass(rank.tier))}>{rankName(rank.tier, rank.division)}</p>
              {rank.mmr != null && <p className="my-0.5 font-mono text-[46px] font-semibold leading-none tracking-[-0.04em]">{rank.mmr.toLocaleString("en-US")}</p>}
              <p className="text-xs text-muted-foreground">
                {rank.mode}{rank.mmr != null ? " MMR" : ""}{rank.peak ? ` · season peak ${rank.peak.toLocaleString("en-US")}` : ""}
              </p>
            </div>
          </div>
        )}
        {otherRanks.length > 0 && (
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {otherRanks.map((r) => <span key={r.mode}>{r.mode} <span className={tierTextClass(r.tier)}>{rankName(r.tier, r.division)}</span></span>)}
          </p>
        )}
      </div>

      <div className="px-3.5 pt-3">
        <Between>
          <span>{s.games > CARD_BARS ? `Last ${CARD_BARS} games, by score` : "Every game, by score"}</span>
          {s.games > 0 && (
            <span className="flex items-center gap-1.5">
              <Key style={{ background: accent }} />Win
              <Key className="ml-1 border-[1.5px] border-[hsl(var(--subtle-foreground))]" />Loss
              <Key className="ml-1 border-t-4 border-gold" style={{ backgroundColor: accent }} />MVP
            </span>
          )}
        </Between>
        <div
          role="img"
          aria-label={s.games ? `Last ${s.bars.length} games: ${s.bars.filter((b) => b.win).length} wins, ${s.bars.filter((b) => b.mvp).length} MVPs` : "No games yet"}
          className={cn("mt-2 flex h-[66px] items-end", s.bars.length > 30 ? "gap-0.5" : "gap-[3px]")}
        >
          {s.bars.map((b) => (
            <span
              key={b.id}
              className={cn("min-w-0 flex-1 rounded-[2px]", !b.win && "border-[1.5px] border-[hsl(var(--subtle-foreground))]", b.mvp && "border-t-[5px] border-gold")}
              style={{ height: `${b.height * 100}%`, backgroundColor: b.win ? accent : undefined }}
            />
          ))}
          {Array.from({ length: empty }, (_, i) => (
            <span key={i} className="min-w-0 flex-1 rounded-[2px] border-[1.5px] border-dashed border-border" style={{ height: `${[45, 67, 37, 79, 55, 91, 42, 70, 58, 85][(s.games + i) % 10]}%` }} />
          ))}
        </div>
        {empty > 0 && (
          <p className="mt-2 text-[13px] text-muted-foreground">
            {s.games === 0 ? `${mine ? "Your" : "Their"} first ${CARD_FULL} games draw this card.` : `${plural(empty)} to go until this card is complete.`}
          </p>
        )}
      </div>

      {s.versus && (
        <div className="px-3.5 pt-3">
          <Between><span>Per game</span><span>average opponent</span></Between>
          <div className="mt-1">
            {s.versus.map((v) => (
              <div key={v.key} className="grid h-[26px] grid-cols-[52px_30px_1fr_30px] items-center gap-2.5 text-sm">
                <span>{LABEL[v.key]}</span>
                <span className="text-right font-mono font-semibold">{v.mine.toFixed(1)}</span>
                <span className="relative h-2 overflow-hidden rounded-full bg-border">
                  <span className="block h-full" style={{ width: `${v.mine + v.theirs ? (v.mine / (v.mine + v.theirs)) * 100 : 50}%`, background: accent }} />
                  <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-card" />
                </span>
                <span className="text-right font-mono text-muted-foreground">{v.theirs.toFixed(1)}</span>
              </div>
            ))}
          </div>
          {s.share && (
            <p className="mt-1.5 text-[13px] text-muted-foreground">
              {SHARE[s.share.key][mine && !shared ? 0 : 1]} {Math.round(s.share.of * 100)}% of {mine && !shared ? "your" : "their"} team's {s.share.key}.
            </p>
          )}
        </div>
      )}

      {s.games > 0 ? (
        <dl className="mt-3 grid grid-cols-3 divide-x divide-border border-t border-border text-center">
          {[
            { label: "Record", value: `${s.wins}–${s.losses}` },
            { label: "Best score", value: s.best.toLocaleString("en-US") },
            { label: "MVP", value: `${Math.round(s.mvpRate * 100)}%` },
          ].map((f) => (
            <div key={f.label} className="flex flex-col-reverse py-2.5">
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className="font-mono text-[19px] font-semibold leading-snug">{f.value}</dd>
            </div>
          ))}
        </dl>
      ) : <div className="h-3.5" />}
    </article>
  );
}

const Between = ({ children }: { children: ReactNode }) => (
  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">{children}</div>
);

const Key = ({ className, style }: { className?: string; style?: React.CSSProperties }) => (
  <span aria-hidden className={cn("inline-block h-3 w-2 rounded-[2px]", className)} style={style} />
);
