import { CheckCircle2, Info, AlertTriangle, XCircle } from "lucide-react";
import type { ActivityLogEntry } from "@/lib/discovery-model";

interface ActivityLogProps {
  logs?: ActivityLogEntry[];
}

export function ActivityLog({ logs = [] }: ActivityLogProps) {
  if (logs.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
        No execution logs recorded yet. Start a discovery to observe real-time pipeline events.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
        <h3 className="font-display text-sm font-semibold text-foreground">
          Pipeline Activity Log
        </h3>
        <span className="text-xs text-muted-foreground">{logs.length} events logged</span>
      </div>
      <div className="space-y-3 font-mono text-xs">
        {logs.map((log) => {
          const Icon =
            log.level === "success"
              ? CheckCircle2
              : log.level === "warning"
                ? AlertTriangle
                : log.level === "error"
                  ? XCircle
                  : Info;

          const color =
            log.level === "success"
              ? "text-success"
              : log.level === "warning"
                ? "text-warning"
                : log.level === "error"
                  ? "text-destructive"
                  : "text-primary";

          return (
            <div key={log.id} className="flex items-start gap-2.5 leading-relaxed">
              <span className="shrink-0 text-muted-foreground">{log.timestamp}</span>
              <Icon className={`mt-0.5 size-3.5 shrink-0 ${color}`} />
              <div className="min-w-0">
                <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground">
                  {log.stage}
                </span>
                <span className="ml-2 text-foreground/90">{log.message}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
