interface ContributionMeterProps {
  score: number;       // 1–100, represents % share of team contribution
  teamSize?: number;   // helps set colour thresholds (default 2)
  size?: "sm" | "md";
}

// Bar and number share one scale: 0–200 normalized, where 100 (the centre
// tick) is an exactly average share of the team's output.
const ContributionMeter = ({ score, teamSize = 2, size = "md" }: ContributionMeterProps) => {
  if (!score || score < 1 || teamSize <= 1) return null;

  const normalized = Math.round(score * teamSize);
  const fill = Math.min(normalized, 200) / 2;

  const color =
    normalized >= 120
      ? "bg-win"
      : normalized >= 90
      ? "bg-foreground"
      : "bg-loss";

  const barW = size === "sm" ? "w-16" : "w-24";
  const barH = size === "sm" ? "h-1.5" : "h-2";

  return (
    <div className="flex items-center gap-2" title={`Contribution ${normalized} (100 = equal share of team output)`}>
      <div className={`relative ${barW} ${barH} rounded-full bg-muted overflow-hidden`}>
        <div className={`h-full rounded-full ${color}`} style={{ width: `${fill}%` }} />
        <div className="absolute inset-y-0 left-1/2 w-px bg-background" aria-hidden />
      </div>
      <span className="text-xs font-mono tabular-nums text-muted-foreground">{normalized}</span>
    </div>
  );
};

export { ContributionMeter };
export { ContributionMeter as CarryMeter };
export default ContributionMeter;
