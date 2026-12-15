import { ComponentProps, forwardRef, ReactNode, useState } from "react";
import { CircleAlert, Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Links inside signed-out screens: white with a volt underline, 44px tall. */
export const textLink =
  "inline-flex min-h-11 items-center font-medium text-foreground underline decoration-primary underline-offset-4 hover:decoration-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

type FieldProps = ComponentProps<"input"> & {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** Sits inside the right edge of the input. */
  trailing?: ReactNode;
};

export const AuthField = forwardRef<HTMLInputElement, FieldProps>(
  ({ id, label, hint, error, trailing, className, ...props }, ref) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          className={cn("h-12", trailing && "pr-12", error && "border-destructive", className)}
          {...props}
        />
        {trailing}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  ),
);
AuthField.displayName = "AuthField";

export const PasswordField = forwardRef<HTMLInputElement, Omit<FieldProps, "type" | "trailing">>((props, ref) => {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <AuthField
      ref={ref}
      type={shown ? "text" : "password"}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      trailing={
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 w-12 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon className="w-5 h-5" />
        </button>
      }
      {...props}
    />
  );
});
PasswordField.displayName = "PasswordField";

/** A problem with the whole form rather than one field. */
export const FormError = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="flex gap-2.5 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
    <CircleAlert className="w-4 h-4 mt-0.5 shrink-0 text-destructive" aria-hidden />
    <span>{children}</span>
  </p>
);
