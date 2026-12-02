import type { StageStatus } from "@/lib/discovery-model";

interface StatusBadgeProps {
  status: StageStatus | "complete" | "awaiting-source";
  label?: string;
  size?: "sm" | "md";
}

export function StatusBadge({ status, label, size = "md" }: StatusBadgeProps) {
  const text =
    label ??
    (status === "complete" || status === "completed"
      ? "Complete"
      : status === "running"
        ? "Running"
        : status === "partial"
          ? "Partial"
          : status === "blocked" || status === "awaiting-source"
            ? "Awaiting source"
            : status === "failed"
              ? "Failed"
              : "Pending");

  const style =
    status === "complete" || status === "completed"
      ? "border-success/30 bg-success/10 text-success"
      : status === "running"
        ? "border-primary/30 bg-primary/10 text-primary animate-pulse"
        : status === "partial"
          ? "border-warning/30 bg-warning/15 text-warning-foreground"
          : status === "failed"
            ? "border-destructive/30 bg-destructive/10 text-destructive"
            : "border-border bg-muted/60 text-muted-foreground";

  const sizeClass = size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs";

  return (
    <span
      className={`inline-flex w-fit items-center gap-1.5 rounded-full border font-medium ${sizeClass} ${style}`}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {text}
    </span>
  );
}
