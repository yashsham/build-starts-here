import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { StatusBadge } from "@/components/common/status-badge";

interface DataSourceCardProps {
  title: string;
  description: string;
  status: "complete" | "partial" | "awaiting-source" | "blocked";
  statusLabel: string;
  capabilities: string[];
  complianceNote: string;
  icon: LucideIcon;
  action?: ReactNode;
}

export function DataSourceCard({
  title,
  description,
  status,
  statusLabel,
  capabilities,
  complianceNote,
  icon: Icon,
  action,
}: DataSourceCardProps) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-5" />
          </span>
          <div>
            <h3 className="font-display text-base font-semibold text-foreground">{title}</h3>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
        </div>
        <StatusBadge status={status} label={statusLabel} size="sm" />
      </div>

      <div className="space-y-1.5 border-t border-border pt-3">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
          Supported Capabilities
        </p>
        <div className="flex flex-wrap gap-1.5">
          {capabilities.map((cap) => (
            <span
              key={cap}
              className="rounded-md bg-muted px-2 py-0.5 text-xs text-foreground/80 font-medium"
            >
              {cap}
            </span>
          ))}
        </div>
      </div>

      <div className="rounded-lg bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
        <strong className="text-foreground">Policy boundary: </strong>
        {complianceNote}
      </div>

      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
