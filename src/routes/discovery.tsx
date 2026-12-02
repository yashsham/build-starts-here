import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight, RotateCcw, ShieldCheck, Sparkles, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/common/page-header";
import { DiscoveryForm } from "@/components/discovery/discovery-form";
import { WorkflowStepper } from "@/components/discovery/workflow-stepper";
import { ActivityLog } from "@/components/discovery/activity-log";
import { useDiscoveryStore } from "@/lib/discovery-store";
import type { SourceType } from "@/lib/discovery-model";

export const Route = createFileRoute("/discovery")({
  component: DiscoveryRoutePage,
});

function DiscoveryRoutePage() {
  const { startRun, importFile, uploadedFileName, uploadedData, activeRun } = useDiscoveryStore();
  const navigate = useNavigate();

  const [executing, setExecuting] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);

  async function handleStartDiscovery(input: {
    phrase: string;
    source: SourceType;
    sourceUrls: string[];
  }) {
    setExecuting(true);
    setProgressPercent(15);

    // Simulate progressive execution across the 6 pipeline stages
    await new Promise((resolve) => setTimeout(resolve, 400));
    setProgressPercent(40);

    await new Promise((resolve) => setTimeout(resolve, 500));
    setProgressPercent(70);

    const run = startRun(input);

    await new Promise((resolve) => setTimeout(resolve, 300));
    setProgressPercent(100);
    setExecuting(false);

    // Navigate to results
    void navigate({ to: "/results" });
  }

  return (
    <AppShell title="New Discovery" eyebrow="Create Search">
      <PageHeader
        eyebrow="Pipeline Orchestrator"
        title="Start LinkedIn Ecosystem Discovery"
        description="Enter your target education phrase, choose a permitted ingestion channel, and run the 6-stage extraction and analysis pipeline."
      />

      <div className="grid gap-8 lg:grid-cols-3">
        {/* Left: Input Form / Execution Progress */}
        <div className="lg:col-span-2 space-y-6">
          {executing ? (
            <div className="rounded-xl border border-primary/20 bg-card p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="size-5 animate-spin text-primary" />
                  <h3 className="font-display text-base font-semibold text-foreground">
                    Executing 6-Stage Discovery Pipeline...
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-primary">{progressPercent}%</span>
              </div>

              {/* Progress Bar */}
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all duration-300 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              <p className="text-xs text-muted-foreground">
                Analyzing post relationships, extracting commenters, deduplicating candidate
                profiles, and computing school-network influence scores...
              </p>
            </div>
          ) : (
            <DiscoveryForm
              onStart={handleStartDiscovery}
              onImportFile={importFile}
              uploadedFileName={uploadedFileName}
              uploadedData={uploadedData}
              isBusy={executing}
            />
          )}

          {/* Stepper view */}
          {activeRun ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-foreground">
                  Active Execution Stepper
                </h3>
                <span className="text-xs text-muted-foreground">
                  Current Run: {activeRun.phrase}
                </span>
              </div>
              <WorkflowStepper run={activeRun} />
            </div>
          ) : null}

          {/* Activity Log */}
          {activeRun?.logs ? <ActivityLog logs={activeRun.logs} /> : null}
        </div>

        {/* Right Sidebar: Policy & Boundaries */}
        <div className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2 text-foreground font-semibold">
              <ShieldCheck className="size-5 text-emerald-500" />
              <h3 className="font-display text-sm">Strict Access Boundaries</h3>
            </div>
            <ul className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
              <li className="flex items-start gap-2">
                <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" />
                <span>
                  <strong>No Web Scraping:</strong> We do not circumvent LinkedIn robots.txt,
                  session tokens, or CAPTCHA.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" />
                <span>
                  <strong>Full Relationship Traceability:</strong> Every commenter remains mapped to
                  the exact post where they engaged.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" />
                <span>
                  <strong>No Inferred Facts:</strong> Any missing role, organisation, or location is
                  displayed as &ldquo;Not available&rdquo;.
                </span>
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-primary/20 bg-primary/5 p-5 shadow-sm space-y-3">
            <h4 className="font-display text-sm font-semibold text-foreground">
              Try the Demo Dataset
            </h4>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Select <strong>Demonstration Dataset</strong> to immediately test with 5 posts and 12
              school leaders with pre-computed decision authority ratings.
            </p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
