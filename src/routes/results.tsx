import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, FileText, Layers3, Plus, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/common/page-header";
import { WorkflowStepper } from "@/components/discovery/workflow-stepper";
import { PostTable } from "@/components/tables/post-table";
import { CommenterTable } from "@/components/tables/commenter-table";
import { EmptyState } from "@/components/common/empty-state";
import { useDiscoveryStore } from "@/lib/discovery-store";

export const Route = createFileRoute("/results")({
  component: ResultsRoutePage,
});

function ResultsRoutePage() {
  const { activeRun, uploadedData } = useDiscoveryStore();
  const [activeTab, setActiveTab] = useState<"commenters" | "posts">("commenters");

  const data = activeRun ? activeRun.data : uploadedData;

  return (
    <AppShell title="Discovery Results" eyebrow="Active Run Explorer">
      <PageHeader
        eyebrow="Pipeline Output"
        title={activeRun ? `Results for "${activeRun.phrase}"` : "Discovery Results"}
        description="Inspect discovered posts, extracted school-ecosystem profiles, indicators, and exact post-to-person relationship links."
        action={
          <div className="flex flex-wrap items-center gap-2.5">
            <Button asChild variant="outline" size="sm" className="gap-2 text-xs">
              <Link to="/exports">
                <Download className="size-3.5" />
                <span>Export Data</span>
              </Link>
            </Button>
            <Button asChild size="sm" className="gap-2 text-xs">
              <Link to="/discovery">
                <Plus className="size-3.5" />
                <span>New Discovery</span>
              </Link>
            </Button>
          </div>
        }
      />

      {/* Stepper Rail */}
      <div className="mb-6">
        <WorkflowStepper run={activeRun} />
      </div>

      {data ? (
        <div className="space-y-5">
          {/* Tabs bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
              <button
                type="button"
                onClick={() => setActiveTab("commenters")}
                className={`flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  activeTab === "commenters"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Users className="size-3.5" />
                <span>Extracted Commenters</span>
                <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary font-bold">
                  {data.commenters.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("posts")}
                className={`flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  activeTab === "posts"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <FileText className="size-3.5" />
                <span>Discovered Posts</span>
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground font-bold">
                  {data.posts.length}
                </span>
              </button>
            </div>

            <p className="text-xs text-muted-foreground">
              {data.relationships.length} traceable post-to-commenter relationships preserved
            </p>
          </div>

          {/* Active Tab View */}
          {activeTab === "commenters" ? (
            <CommenterTable data={data} showRanks />
          ) : (
            <PostTable data={data} />
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          <EmptyState
            icon={Layers3}
            title="No discovery data available"
            detail="Start a new discovery with our labelled demo dataset or upload a permitted CSV/JSON dataset."
            action={
              <Button asChild>
                <Link to="/discovery">
                  <Plus className="mr-1.5 size-4" />
                  Launch Discovery
                </Link>
              </Button>
            }
          />
        </div>
      )}
    </AppShell>
  );
}
