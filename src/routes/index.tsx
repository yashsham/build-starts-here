import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  ArrowRight,
  BookOpen,
  ChevronRight,
  Database,
  Plus,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/common/page-header";
import { MetricCard } from "@/components/common/metric-card";
import { WorkflowStepper } from "@/components/discovery/workflow-stepper";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState } from "@/components/common/empty-state";
import { useDiscoveryStore } from "@/lib/discovery-store";
import { getScoreTier } from "@/components/analysis/relevance-score";

export const Route = createFileRoute("/")({
  component: OverviewPage,
});

function OverviewPage() {
  const { runs, activeRun, uploadedData, setActiveRun } = useDiscoveryStore();
  const navigate = useNavigate();

  const currentData = activeRun ? activeRun.data : uploadedData;

  const totalRuns = runs.length;
  const totalPosts = currentData?.posts.length ?? 0;
  const totalCommenters = currentData?.commenters.length ?? 0;
  const analyzedCount =
    currentData?.commenters.filter(
      (p) => p.relevanceScore !== null || p.indicators.length > 0 || p.rationale !== null,
    ).length ?? 0;
  const highRelevanceCount =
    currentData?.commenters.filter((p) => getScoreTier(p.relevanceScore) === "high").length ?? 0;

  return (
    <AppShell title="Workspace Overview" eyebrow="Intelligence Dashboard">
      <PageHeader
        eyebrow="School Influencer Intelligence"
        title="Overview & Ecosystem Discovery"
        description="Find school-ecosystem professionals across education leadership conversations. Full post-to-person traceability with source-verified evidence."
        action={
          <Button asChild className="gap-2 font-display text-sm font-semibold">
            <Link to="/discovery">
              <Plus className="size-4" />
              <span>Start New Discovery</span>
            </Link>
          </Button>
        }
      />

      {/* Compliance Notice Banner */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 text-xs">
        <div className="flex items-center gap-2 text-foreground">
          <span className="size-2 rounded-full bg-emerald-500" />
          <span>
            Active Ingestion Channel: <strong>Demonstration / User-Supplied Mode</strong>
          </span>
        </div>
        <Link
          to="/sources"
          className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
        >
          <span>Review Data Ingestion Policy</span>
          <ChevronRight className="size-3.5" />
        </Link>
      </div>

      {/* Metrics Row */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          label="Discovery Runs"
          value={totalRuns}
          detail="In this browser session"
          icon={Activity}
          accent="primary"
        />
        <MetricCard
          label="Discovered Posts"
          value={totalPosts}
          detail="Relevant school discussions"
          icon={BookOpen}
          accent="teal"
        />
        <MetricCard
          label="Unique Profiles"
          value={totalCommenters}
          detail="Deduplicated with links"
          icon={Users}
          accent="success"
        />
        <MetricCard
          label="Analysed Profiles"
          value={analyzedCount}
          detail="Role & indicator verified"
          icon={Sparkles}
          accent="warning"
        />
        <MetricCard
          label="High Relevance (75+)"
          value={highRelevanceCount}
          detail="High decision influence"
          icon={Target}
          accent="primary"
        />
      </div>

      {/* Workflow Stepper Panel */}
      <div className="mt-8 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">
              Six-Stage Discovery Pipeline
            </h2>
            <p className="text-xs text-muted-foreground">
              Current execution status for: <strong>{activeRun?.phrase ?? "No active run"}</strong>
            </p>
          </div>
          <Button asChild variant="outline" size="sm" className="text-xs">
            <Link to="/discovery">
              <span>Configure Pipeline</span>
              <ArrowRight className="ml-1 size-3.5" />
            </Link>
          </Button>
        </div>

        <WorkflowStepper run={activeRun} />
      </div>

      {/* Hero Card & Recent Runs Grid */}
      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        {/* Left: Value Proposition Card */}
        <div className="relative overflow-hidden rounded-2xl bg-brand-deep p-6 text-brand-deep-foreground sm:p-7 shadow-sm">
          <div className="relative z-10 space-y-3">
            <span className="rounded-full bg-brand-accent/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-accent">
              EDXSO Intelligence
            </span>
            <h3 className="font-display text-xl font-bold leading-snug">
              Target School Decision-Makers With Verifiable Evidence
            </h3>
            <p className="text-xs leading-relaxed text-brand-deep-muted">
              Connect with former principals, trust CEOs, curriculum chairs, and education
              consultants without blind cold outreach. Every candidate is verified through real
              conversation participation.
            </p>
            <div className="pt-2">
              <Button
                asChild
                className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
              >
                <Link to="/discovery">
                  <span>Explore Demo Query</span>
                  <ChevronRight className="size-4" />
                </Link>
              </Button>
            </div>
          </div>
        </div>

        {/* Right: Recent Discovery Runs Table */}
        <div className="lg:col-span-2 rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">
                Recent Discovery Runs
              </h3>
              <p className="text-xs text-muted-foreground">
                Session history ({runs.length} run{runs.length === 1 ? "" : "s"})
              </p>
            </div>
            <Button asChild variant="ghost" size="sm" className="text-xs">
              <Link to="/history">
                <span>View All History</span>
                <ChevronRight className="size-3.5" />
              </Link>
            </Button>
          </div>

          {runs.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No discovery runs initiated"
              detail="Start your first discovery with the K12 B2B Sales demo or by uploading a dataset."
              action={
                <Button asChild size="sm">
                  <Link to="/discovery">Start Discovery</Link>
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="pb-2.5 font-semibold">Phrase</th>
                    <th className="pb-2.5 font-semibold">Source</th>
                    <th className="pb-2.5 font-semibold text-center">Posts</th>
                    <th className="pb-2.5 font-semibold text-center">Profiles</th>
                    <th className="pb-2.5 font-semibold">Status</th>
                    <th className="pb-2.5 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {runs.slice(0, 5).map((run) => (
                    <tr key={run.id} className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 font-bold text-foreground">{run.phrase}</td>
                      <td className="py-2.5 text-muted-foreground">
                        {run.source === "demo-dataset"
                          ? "Demonstration Data"
                          : run.source === "uploaded-dataset"
                            ? "Uploaded File"
                            : "URLs / Provider"}
                      </td>
                      <td className="py-2.5 text-center font-semibold">{run.postsCount}</td>
                      <td className="py-2.5 text-center font-semibold">{run.commentersCount}</td>
                      <td className="py-2.5">
                        <StatusBadge status={run.status} size="sm" />
                      </td>
                      <td className="py-2.5 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setActiveRun(run.id);
                            void navigate({ to: "/results" });
                          }}
                          className="h-7 text-xs font-semibold text-primary"
                        >
                          View Results
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
