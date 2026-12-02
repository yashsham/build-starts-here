import { Check, Loader2 } from "lucide-react";
import type { StageStatus } from "@/lib/discovery-model";

interface WorkflowStageItemProps {
  index: number;
  label: string;
  status?: StageStatus | undefined;
  detail?: string | undefined;
  isLast?: boolean;
}

export function WorkflowStageItem({
  index,
  label,
  status = "pending",
  detail,
  isLast = false,
}: WorkflowStageItemProps) {
  const isCompleted = status === "completed";
  const isRunning = status === "running";
  const isPartial = status === "partial";
  const isBlocked = status === "blocked";
  const isFailed = status === "failed";

  const badgeClass = isCompleted
    ? "border-success bg-success text-success-foreground"
    : isRunning
      ? "border-primary bg-primary text-primary-foreground animate-pulse"
      : isPartial
        ? "border-warning bg-warning/20 text-warning-foreground"
        : isFailed
          ? "border-destructive bg-destructive text-destructive-foreground"
          : isBlocked
            ? "border-border bg-muted/60 text-muted-foreground"
            : "border-border bg-background text-muted-foreground";

  return (
    <div className="relative flex flex-1 gap-3 py-3 md:flex-col md:items-center md:px-2 md:py-2 md:text-center">
      {!isLast ? (
        <span
          className={`absolute bottom-[-8px] left-[15px] top-10 w-0.5 md:bottom-auto md:left-1/2 md:right-[-50%] md:top-[15px] md:h-0.5 md:w-full ${
            isCompleted ? "bg-success/60" : "bg-border"
          }`}
          aria-hidden="true"
        />
      ) : null}

      <span
        className={`relative z-10 grid size-8 shrink-0 place-items-center rounded-full border text-xs font-bold transition-all ${badgeClass}`}
      >
        {isCompleted ? (
          <Check className="size-4" />
        ) : isRunning ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          index + 1
        )}
      </span>

      <div className="min-w-0">
        <p className="text-xs font-semibold text-foreground md:text-sm">{label}</p>
        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
          {detail ?? (isCompleted ? "Complete" : isRunning ? "In progress..." : "Pending")}
        </p>
      </div>
    </div>
  );
}
