import type { LucideIcon } from "lucide-react";

interface MetricCardProps {
  label: string;
  value: number | string;
  detail: string;
  icon: LucideIcon;
  accent?: "primary" | "success" | "warning" | "teal" | "default";
}

export function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  accent = "primary",
}: MetricCardProps) {
  const iconColor =
    accent === "success"
      ? "bg-success/10 text-success"
      : accent === "warning"
        ? "bg-warning/15 text-warning-foreground"
        : accent === "teal"
          ? "bg-teal/10 text-teal"
          : "bg-primary/10 text-primary";

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm transition-all hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {label}
          </p>
          <p className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground">
            {value}
          </p>
        </div>
        <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${iconColor}`}>
          <Icon className="size-5" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 truncate text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}
