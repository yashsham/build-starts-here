import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { GitCompareArrows, Download, Plus, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/common/page-header";
import { CommenterTable } from "@/components/tables/commenter-table";
import { ComparisonView } from "@/components/analysis/comparison-view";
import { EmptyState } from "@/components/common/empty-state";
import { useDiscoveryStore } from "@/lib/discovery-store";

export const Route = createFileRoute("/ranked")({
  component: RankedRoutePage,
});

function RankedRoutePage() {
  const { activeRun, uploadedData } = useDiscoveryStore();
  const data = activeRun ? activeRun.data : uploadedData;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showComparison, setShowComparison] = useState(false);

  function handleToggleSelect(id: string, isChecked: boolean) {
    if (isChecked) {
      // Allow up to 3 for side-by-side comparison
      setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id].slice(-3)));
    } else {
      setSelectedIds((prev) => prev.filter((item) => item !== id));
    }
  }

  const selectedCandidates = (data?.commenters ?? []).filter((p) => selectedIds.includes(p.id));

  return (
    <AppShell title="Ranked Profiles" eyebrow="School Influencer Rankings">
      <PageHeader
        eyebrow="Decision Authority Tiering"
        title="Ranked Influencer Directory"
        description="Profiles ordered by verified decision authority, school-network influence, and relevance to education B2B outreach."
        action={
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              disabled={selectedCandidates.length < 2}
              onClick={() => setShowComparison((prev) => !prev)}
              className="gap-2 text-xs font-semibold"
            >
              <GitCompareArrows className="size-3.5" />
              <span>
                {showComparison
                  ? "Hide Comparison"
                  : `Compare Selected (${selectedCandidates.length})`}
              </span>
            </Button>
            <Button asChild size="sm" variant="outline" className="gap-2 text-xs">
              <Link to="/exports">
                <Download className="size-3.5" />
                <span>Export Selected</span>
              </Link>
            </Button>
          </div>
        }
      />

      {/* Comparison Drawer / Modal View */}
      {showComparison && selectedCandidates.length >= 2 ? (
        <ComparisonView
          candidates={selectedCandidates}
          data={data}
          onRemove={(id) => handleToggleSelect(id, false)}
          onClose={() => setShowComparison(false)}
        />
      ) : null}

      {/* Guidance bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
        <span>
          Tip: Check the boxes next to any 2 or 3 profiles to perform an instant side-by-side
          comparison.
        </span>
        <span className="font-semibold text-foreground">
          {selectedIds.length} profile{selectedIds.length === 1 ? "" : "s"} selected
        </span>
      </div>

      {data ? (
        <CommenterTable
          data={data}
          showRanks
          selectable
          selectedIds={selectedIds}
          onToggleSelect={handleToggleSelect}
        />
      ) : (
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          <EmptyState
            icon={Target}
            title="No ranked profiles available"
            detail="Run a discovery with the labelled demo dataset or import an education dataset to see ranked candidates."
            action={
              <Button asChild size="sm">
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
