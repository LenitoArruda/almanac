import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { maskedWebhookUrl, webhookUrl } from "@/lib/format";

/**
 * Shows the webhook URL masked by default. The token only reaches the DOM after
 * an explicit "Reveal URL"; "Copy URL" always copies the full URL from memory.
 * The token is never logged.
 */
export function WebhookUrl({ token }: { token: string }) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(webhookUrl(token));
      setCopied(true);
      toast.success("Webhook URL copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy the URL. Reveal it and copy it manually.");
    }
  }

  return (
    <div className="space-y-2">
      <code
        aria-label="Webhook URL"
        className="block rounded-md border border-line bg-surface px-3 py-2 font-mono text-sm break-all"
      >
        {revealed ? webhookUrl(token) : maskedWebhookUrl()}
      </code>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => setRevealed((value) => !value)}
        >
          {revealed ? (
            <EyeOff aria-hidden="true" className="size-4" />
          ) : (
            <Eye aria-hidden="true" className="size-4" />
          )}
          {revealed ? "Hide URL" : "Reveal URL"}
        </Button>
        <Button variant="secondary" onClick={() => void copy()}>
          {copied ? (
            <Check aria-hidden="true" className="size-4" />
          ) : (
            <Copy aria-hidden="true" className="size-4" />
          )}
          {copied ? "Copied" : "Copy URL"}
        </Button>
      </div>
    </div>
  );
}
