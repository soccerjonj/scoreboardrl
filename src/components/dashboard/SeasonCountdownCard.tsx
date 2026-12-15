import { CalendarClock } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { useSeasons } from "@/lib/seasons";

const DAY_MS = 86_400_000;

/**
 * Compact strip showing how long the current competitive season has left.
 * Renders nothing until an end date is set or once the season has elapsed.
 */
export default function SeasonCountdownCard() {
  const { current: season } = useSeasons();
  if (!season?.endsAt) return null;

  const endsAt = new Date(season.endsAt);
  const msLeft = endsAt.getTime() - Date.now();
  if (msLeft <= 0) return null;

  const daysLeft = Math.floor(msLeft / DAY_MS);
  const hoursLeft = Math.floor(msLeft / 3_600_000);

  const remaining =
    daysLeft >= 2 ? `${daysLeft} days`
    : daysLeft === 1 ? "1 day"
    : hoursLeft >= 1 ? `${hoursLeft} hour${hoursLeft === 1 ? "" : "s"}`
    : "less than an hour";

  const urgent = msLeft <= 14 * DAY_MS;

  return (
    <div
      className={cn(
        "flex items-center gap-2.5 rounded-xl border px-4 py-2.5",
        urgent ? "border-gold/30 bg-gold/8" : "border-border bg-card"
      )}
    >
      <CalendarClock className={cn("w-4 h-4 shrink-0", urgent ? "text-gold" : "text-muted-foreground")} />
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
