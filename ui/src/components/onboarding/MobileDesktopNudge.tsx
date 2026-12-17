import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Check, Copy, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { captureOnboardingMobileHandoffAction } from "@/lib/analytics/onboarding-analytics";
import { copyTextToClipboard } from "@/lib/clipboard";

const DESKTOP_WIDTH = "(min-width: 40rem)";

function subscribeToViewport(notify: () => void) {
  const query = window.matchMedia?.(DESKTOP_WIDTH);
  query?.addEventListener("change", notify);
  return () => query?.removeEventListener("change", notify);
}

export function useMobileOnboardingViewport() {
  return useSyncExternalStore(
    subscribeToViewport,
    () => window.matchMedia?.(DESKTOP_WIDTH).matches === false,
    () => false,
  );
}

export function MobileDesktopNudge({
  destination,
  companyId,
  onDismiss,
}: {
  destination: string;
  companyId?: string | null;
  onDismiss: () => void;
}) {
  const headingId = useId();
  const handoffId = useId();
  const linkId = useId();
  const linkRef = useRef<HTMLInputElement>(null);
  const handoffRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");

  useEffect(() => {
    captureOnboardingMobileHandoffAction({ action: "shown", companyId });
  }, [companyId]);

  useEffect(() => {
    if (expanded) handoffRef.current?.scrollIntoView({ block: "nearest" });
  }, [expanded]);

  async function copyLink() {
    try {
      await copyTextToClipboard(destination);
      setCopyState("copied");
      captureOnboardingMobileHandoffAction({ action: "copy_link", companyId });
    } catch {
      setCopyState("manual");
      captureOnboardingMobileHandoffAction({ action: "copy_link_manual", companyId });
      linkRef.current?.focus();
      linkRef.current?.select();
    }
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3 text-left sm:hidden">
      <div className="flex items-start gap-3">
        <Monitor className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={headingId} className="text-sm font-medium text-foreground">在桌面端设置更方便</h2>
          <p className="text-sm text-muted-foreground">尤其是在需要登录或粘贴密钥时。</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="outline"
          className="h-(--sz-44px) px-2"
          aria-controls={handoffId}
          aria-expanded={expanded}
          onClick={() => {
            const next = !expanded;
            setExpanded(next);
            if (next) captureOnboardingMobileHandoffAction({ action: "expanded", companyId });
          }}
        >
          在桌面端继续
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-(--sz-44px) px-2"
          onClick={() => {
            captureOnboardingMobileHandoffAction({ action: "dismissed", companyId });
            onDismiss();
          }}
        >
          留在这里继续
        </Button>
      </div>
      <div id={handoffId} ref={handoffRef} hidden={!expanded}>
        {expanded && (
          <div className="flex flex-col gap-2 border-t pt-3">
            <label htmlFor={linkId} className="text-sm text-muted-foreground">在你的电脑上打开此链接，并使用同一账户登录。你可能需要重新选择设置选项。</label>
            <Input id={linkId} ref={linkRef} readOnly value={destination} aria-label="桌面端设置链接" className="text-base" onFocus={(event) => event.currentTarget.select()} />
            <Button type="button" variant="outline" className="h-(--sz-44px) self-start" onClick={() => void copyLink()}>
              {copyState === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copyState === "copied" ? "链接已复制" : "复制设置链接"}
            </Button>
            <span role="status" className="sr-only">{copyState === "copied" ? "桌面端设置链接已复制。" : ""}</span>
            {copyState === "manual" && <p role="status" className="text-sm text-muted-foreground">无法自动复制。请手动复制已选中的链接。</p>}
          </div>
        )}
      </div>
    </section>
  );
}
