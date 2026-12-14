import { cn } from "@/lib/utils";

const Block = ({ className }: { className?: string }) => (
  <div className={cn("rounded-xl bg-card border border-border animate-pulse", className)} />
);

/** Neutral placeholder shown while a page chunk or its first data loads. */
const PageSkeleton = () => (
  <div className="space-y-4" aria-busy="true" aria-label="Loading">
    <Block className="h-28" />
    <div className="grid grid-cols-3 gap-3">
      <Block className="h-20" />
      <Block className="h-20" />
      <Block className="h-20" />
    </div>
    <Block className="h-16" />
    <Block className="h-16" />
    <Block className="h-16" />
  </div>
);

export default PageSkeleton;
