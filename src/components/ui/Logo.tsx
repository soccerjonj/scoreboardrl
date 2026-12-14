import { cn } from "@/lib/utils";

interface LogoProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

const Logo = ({ size = "md", className }: LogoProps) => {
  const textSize = size === "lg" ? "text-3xl" : size === "md" ? "text-lg" : "text-base";
  const badgeSize = size === "lg" ? "text-sm px-1.5 py-0.5" : "text-2xs px-1 py-0.5";

  return (
    <span className={cn("font-semibold tracking-tight inline-flex items-center gap-1.5 text-foreground", textSize, className)}>
      Scoreboard
      <span className={cn("font-bold rounded-[4px] bg-primary text-primary-foreground leading-none inline-flex items-center", badgeSize)}>
        RL
      </span>
    </span>
  );
};

export default Logo;
