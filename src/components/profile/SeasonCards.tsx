import { cn } from "@/lib/utils";
import { tierColor } from "@/lib/rankColors";
import { getRankIcon } from "@/lib/rankIcons";
import type { CardRank, SeasonCard } from "@/lib/playerCard";

type Props = { cards: Array<SeasonCard & { rank: CardRank | null }>; active: number; onPick: (number: number) => void };

/** Small versions of every season's card. Tapping one puts it on top. */
export default function SeasonCards({ cards, active, onPick }: Props) {
  if (cards.length < 2) return null;
  return (
    <section>
      <h2 className="mb-2.5 text-base font-semibold">Season cards</h2>
      <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
        {cards.map((c) => {
          const wins = c.rows.filter((r) => r.win).length;
          const record = `${wins}–${c.rows.length - wins}`;
          const big = c.rank?.mmr?.toLocaleString("en-US");
          return (
            <button
              key={c.number}
              type="button"
              aria-pressed={c.number === active}
              onClick={() => { onPick(c.number); window.scrollTo({ top: 0, behavior: "smooth" }); }}
              className={cn(
                "flex h-40 w-[118px] shrink-0 flex-col items-center rounded-xl border-2 p-2.5 text-xs text-muted-foreground transition-opacity active:scale-[0.97]",
                c.number !== active && "opacity-60 hover:opacity-100"
              )}
              style={{ borderColor: c.rank ? tierColor(c.rank.tier) : undefined, background: c.rank ? tierColor(c.rank.tier, 0.12) : "hsl(var(--card))" }}
            >
              <span>{c.title}</span>
              {c.rank
                ? <img src={getRankIcon(c.rank.tier)} alt="" className="my-1.5 h-[58px] w-[58px] object-contain" />
                : <span aria-hidden className="my-3 h-[46px] w-[46px] rounded-full border-[1.5px] border-dashed border-[hsl(var(--subtle-foreground))]" />}
              <span className="font-mono text-[21px] font-semibold leading-tight text-foreground">{big ?? record}</span>
              <span className="font-mono">{big ? record : `${c.rows.length} ${c.rows.length === 1 ? "game" : "games"}`}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
