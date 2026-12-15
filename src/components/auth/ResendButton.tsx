import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { describeAuthError } from "@/lib/authErrors";

/** Supabase refuses a second email to the same address within a minute. */
const WAIT_SECONDS = 60;

/** Send the email again. Mount it when the first one goes out. */
const ResendButton = ({ onResend }: { onResend: () => Promise<void> }) => {
  const [wait, setWait] = useState(WAIT_SECONDS);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const resend = async () => {
    setBusy(true);
    setResult(null);
    try {
      await onResend();
      setResult("Sent again. It can take a minute to arrive.");
      setWait(WAIT_SECONDS);
    } catch (err) {
      setResult(describeAuthError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" size="lg" className="w-full" disabled={busy || wait > 0} onClick={resend}>
        {busy ? "Sending…" : wait > 0 ? <span>Resend email in <span className="tabular-nums">{wait}s</span></span> : "Resend email"}
      </Button>
      <p role="status" className="text-sm text-muted-foreground text-center empty:hidden">{result}</p>
    </div>
  );
};

export default ResendButton;
