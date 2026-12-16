import { CalendarClock } from "lucide-react";
import { format } from "date-fns";
import { useSeasons } from "@/lib/seasons";

const DAY_MS = 86_400_000;
const SHOW_DAYS = 14;

/**
 * How long the season has left, once it's close enough to play towards.
 */
export default function SeasonCountdownCard() {
  const { current: season } = useSeasons();
  if (!season?.endsAt) return null;

  const endsAt = new Date(season.endsAt);
  const msLeft = endsAt.getTime() - Date.now();
  if (msLeft <= 0 || msLeft > SHOW_DAYS * DAY_MS) return null;

  const daysLeft = Math.floor(msLeft / DAY_MS);
  const hoursLeft = Math.floor(msLeft / 3_600_000);

  const remaining =
    daysLeft >= 2 ? `${daysLeft} days`
    : daysLeft === 1 ? "1 day"
    : hoursLeft >= 1 ? `${hoursLeft} hour${hoursLeft === 1 ? "" : "s"}`
    : "less than an hour";


  return (
    <div className="flex items-center gap-3 rounded-xl border border-gold/40 bg-card px-4 py-2.5">
      <CalendarClock aria-hidden className="h-4 w-4 shrink-0 text-gold" />
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-tight">
          {season.name} ends in {remaining}
        </p>
        <p className="text-xs text-muted-foreground">
          {format(endsAt, "MMM d")} · a new season starts right after
        </p>
      </div>
    </div>
  );
}
