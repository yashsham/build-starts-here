import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Clock3, Plus, ChevronRight, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState } from "@/components/common/empty-state";
import { useDiscoveryStore } from "@/lib/discovery-store";

export const Route = createFileRoute("/history")({
  component: HistoryRoutePage,
});

function HistoryRoutePage() {
  const { runs, setActiveRun } = useDiscoveryStore();
  const navigate = useNavigate();

  return (
    <AppShell title="Search History" eyebrow="Session Activity">
      <PageHeader
        eyebrow="Session Logs"
        title="Discovery Search History"
        description="Chronological log of searches executed in this browser session. Select any search to load its full posts, commenters, and rankings."
        action={
          <Button asChild size="sm" className="gap-2 text-xs font-semibold">
            <Link to="/discovery">
              <Plus className="size-3.5" />
              <span>New Discovery</span>
            </Link>
          </Button>
        }
      />

      <div className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
        {runs.length === 0 ? (
          <EmptyState
            icon={Clock3}
            title="No search history recorded"
            detail="Searches initiated in this session will appear here with post and commenter tallies."
            action={
              <Button asChild size="sm">
                <Link to="/discovery">
                  <Plus className="mr-1.5 size-4" />
                  Start Discovery
                </Link>
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th className="pb-3 font-semibold">Target Phrase</th>
                  <th className="pb-3 font-semibold">Initiated</th>
                  <th className="pb-3 font-semibold">Ingestion Source</th>
                  <th className="pb-3 font-semibold text-center">Posts</th>
                  <th className="pb-3 font-semibold text-center">Profiles</th>
                  <th className="pb-3 font-semibold text-center">Post Links</th>
                  <th className="pb-3 font-semibold">Execution Status</th>
                  <th className="pb-3 font-semibold text-right">Results</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {runs.map((run) => (
                  <tr key={run.id} className="hover:bg-muted/40 transition-colors">
                    <td className="py-3 font-bold text-foreground sm:text-sm">{run.phrase}</td>
                    <td className="py-3 text-muted-foreground">
                      {new Date(run.createdAt).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="py-3 text-muted-foreground">
                      {run.source === "demo-dataset"
                        ? "Demo Dataset"
                        : run.source === "uploaded-dataset"
                          ? "Uploaded Dataset"
                          : "URLs / Provider"}
                    </td>
                    <td className="py-3 text-center font-semibold text-foreground">
                      {run.postsCount}
                    </td>
                    <td className="py-3 text-center font-semibold text-foreground">
                      {run.commentersCount}
                    </td>
                    <td className="py-3 text-center font-semibold text-foreground">
                      {run.relationshipCount}
                    </td>
                    <td className="py-3">
                      <StatusBadge status={run.status} size="sm" />
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setActiveRun(run.id);
                          void navigate({ to: "/results" });
                        }}
                        className="h-8 gap-1.5 text-xs font-semibold text-primary"
                      >
                        <Play className="size-3" />
                        <span>Inspect</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
