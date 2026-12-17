import { AgentAvatar } from "@/components/AgentAvatar";
import { useState, type ReactElement } from "react";
import type { Agent } from "@paperclipai/shared";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { FlyoutAppearanceProvider, FlyoutHeader, FlyoutOptions } from "./ui/flyout";
import { Check, User } from "lucide-react";
import { cn } from "../lib/utils";

const managerNameCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

export function reportsToPickerRows(agents: Agent[], excludeAgentIds: string[] = []): Agent[] {
  const exclude = new Set(excludeAgentIds);
  return agents
    .filter((a) => a.status !== "terminated" && !exclude.has(a.id))
    .sort((left, right) => managerNameCollator.compare(left.name, right.name));
}

export function ReportsToPicker({
  agents,
  value,
  onChange,
  disabled = false,
  excludeAgentIds = [],
  disabledEmptyLabel = "汇报对象：无（CEO）",
  chooseLabel = "汇报对象…",
  trigger,
  disabledAgentIds = [],
}: {
  agents: Agent[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
  excludeAgentIds?: string[];
  disabledEmptyLabel?: string;
  chooseLabel?: string;
  trigger?: ReactElement;
  disabledAgentIds?: string[];
}) {
  const [open, setOpen] = useState(false);
  const rows = reportsToPickerRows(agents, excludeAgentIds);
  const disabledIds = new Set(disabledAgentIds);
  const current = value ? agents.find((a) => a.id === value) : null;
  const terminatedManager = current?.status === "terminated";
  const unknownManager = Boolean(value && !current);

  return (
    <FlyoutAppearanceProvider><Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {trigger ?? <button
          type="button"
          className={cn(
            "inline-flex max-w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-md border border-border px-2 py-1 text-xs hover:bg-accent/50 transition-colors",
            terminatedManager && "border-amber-600/45 bg-amber-500/5",
            disabled && "opacity-60 cursor-not-allowed",
          )}
          disabled={disabled}
        >
          {unknownManager ? (
            <>
              <User className="h-3 w-3 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate text-muted-foreground">未知负责人（ID 已失效）</span>
            </>
          ) : current ? (
            <>
              <AgentAvatar agent={current} size={16} className="h-3 w-3 shrink-0 text-muted-foreground"/>
              <span
                className={cn(
                  "min-w-0 truncate",
                  terminatedManager && "text-amber-900 dark:text-amber-200",
                )}
              >
                {`汇报给 ${current.name}${terminatedManager ? "（已终止）" : ""}`}
              </span>
            </>
          ) : (
            <>
              <User className="h-3 w-3 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">
                {disabled ? disabledEmptyLabel : chooseLabel}
              </span>
            </>
          )}
        </button>}
      </PopoverTrigger>
      <PopoverContent className="w-64" align="start" aria-label="选择负责人">
        <FlyoutHeader>汇报对象</FlyoutHeader>
        <FlyoutOptions className="max-h-80 overflow-y-auto">
        <button
          type="button"
          aria-pressed={value === null}
          className={cn(
            "flex items-center gap-2 w-full px-2 py-1.5 text-xs rounded hover:bg-accent/50",
            value === null && "bg-accent",
          )}
          onClick={() => {
            onChange(null);
            setOpen(false);
          }}
        >
          <User className="size-5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 text-left">无负责人</span>
          {value === null && <Check className="size-4 shrink-0" aria-hidden />}
        </button>
        {terminatedManager && (
          <div className="flex min-w-0 items-center gap-2 overflow-hidden px-2 py-1.5 text-xs text-muted-foreground border-b border-border mb-0.5">
            <AgentAvatar agent={current} size={16} className="shrink-0 h-3 w-3"/>
            <span className="min-w-0 truncate">
              当前：{current.name}（已终止）
            </span>
          </div>
        )}
        {unknownManager && (
          <div className="px-2 py-1.5 text-xs text-muted-foreground border-b border-border mb-0.5">
            已保存的负责人不在此组织中。请选择新的负责人或清除。
          </div>
        )}
        {rows.map((a) => (
          <button
            type="button"
            key={a.id}
            aria-pressed={a.id === value}
            disabled={disabledIds.has(a.id)}
            title={disabledIds.has(a.id) ? "会形成循环汇报" : undefined}
            className={cn(
              "flex items-center gap-2 w-full min-w-0 px-2 py-1.5 text-xs rounded hover:bg-accent/50 overflow-hidden disabled:opacity-50 disabled:cursor-not-allowed",
              a.id === value && "bg-accent",
            )}
            onClick={() => {
              onChange(a.id);
              setOpen(false);
            }}
          >
            <AgentAvatar agent={a} size={24} className="size-6 shrink-0"/>
            <span className="min-w-0 flex-1 truncate text-left">{a.name}</span>
            {a.id === value && <Check className="size-4 shrink-0" aria-hidden />}
          </button>
        ))}
        </FlyoutOptions>
      </PopoverContent>
    </Popover></FlyoutAppearanceProvider>
  );
}
