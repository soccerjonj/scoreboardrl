import { cn } from "@/lib/utils";

/** A row of tabs where one is always picked. */
export function Segments<T extends string>({ label, value, onChange, options }: {
  label: string; value: T; onChange: (v: T) => void; options: Array<{ v: T; label: string }>;
}) {
  return (
    <div className="grid rounded-lg border border-border bg-secondary p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" role="tab" aria-selected={value === o.v} onClick={() => onChange(o.v)}
          className={cn("h-9 rounded-md text-sm font-medium transition-colors", value === o.v ? "border border-border bg-card text-foreground" : "text-muted-foreground hover:text-foreground")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
