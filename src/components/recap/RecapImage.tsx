import { forwardRef } from "react";
import Logo from "@/components/ui/Logo";
import { RECAP_SITE, type SessionRecap } from "@/lib/sessionRecap";
import RecapView from "./RecapView";

/**
 * What gets shared: 1080px wide and as tall as the session needs. It sits in a
 * zero-size clipping box because html-to-image draws a blank picture of anything
 * that's positioned off-screen.
 */
const RecapImage = forwardRef<HTMLDivElement, { recap: SessionRecap }>(({ recap }, ref) => (
  <div aria-hidden className="pointer-events-none fixed left-0 top-0 h-0 w-0 overflow-hidden opacity-0">
    <div ref={ref} className="bg-background px-[1.9em] pb-[1.2em] pt-[1.5em] font-sans text-foreground" style={{ width: 1080, fontSize: 28 }}>
      <RecapView recap={recap} card />
      <div className="mt-[1.2em] flex items-center justify-between border-t border-border pt-[1em]">
        <Logo className="gap-[0.2em] text-[1.1em] [&>span]:rounded-[0.2em] [&>span]:px-[0.3em] [&>span]:py-[0.2em] [&>span]:text-[0.75em]" />
        <span className="text-[0.95em] text-muted-foreground">{RECAP_SITE}</span>
      </div>
    </div>
  </div>
));
RecapImage.displayName = "RecapImage";
export default RecapImage;
