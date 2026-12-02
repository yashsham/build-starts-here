import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/common/page-header";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useDiscoveryStore } from "@/lib/discovery-store";

export const Route = createFileRoute("/settings")({
  component: SettingsRoutePage,
});

function SettingsRoutePage() {
  const { runs, uploadedFileName, clearSession } = useDiscoveryStore();
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [clearedNotice, setClearedNotice] = useState(false);

  function handleClear() {
    clearSession();
    setConfirmModalOpen(false);
    setClearedNotice(true);
    setTimeout(() => setClearedNotice(false), 4000);
  }

  return (
    <AppShell title="Settings & Privacy" eyebrow="Workspace Controls">
      <PageHeader
        eyebrow="Compliance & Preferences"
        title="Settings & Privacy Controls"
        description="Manage in-memory data retention, review compliance policies, and clear local session state."
      />

      <div className="max-w-4xl space-y-6">
        {/* Retention Policy */}
        <div className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">
                Session Storage & Data Retention
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                All discovered posts, commenter profiles, and relationship models are kept strictly
                in this browser tab's active session memory.
              </p>
            </div>
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-600">
              In-Memory Only
            </span>
          </div>

          <div className="mt-4 rounded-lg bg-muted/40 p-4 text-xs leading-relaxed text-muted-foreground space-y-2">
            <p>
              • Closing the browser tab or clicking <strong>Delete Session Data</strong> completely
              removes all records from memory.
            </p>
            <p>
              • No customer data is transmitted to unauthorized analytics brokers or persistent
              third-party databases.
            </p>
          </div>
        </div>

        {/* Source & AI Policy */}
        <div className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-2">
            <ShieldCheck className="size-5 text-primary" />
            <h3 className="font-display text-base font-semibold text-foreground">
              Privacy & Model Separation
            </h3>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            EDXSO maintains a strict division between <strong>source facts</strong> and{" "}
            <strong>AI assessments</strong>. Profile names, current roles, organisations, and
            locations are displayed purely as provided by the data source. Relevance ratings reflect
            decision-authority scoring rather than personal judgments. Missing facts are always
            indicated as "Not available".
          </p>
          <div className="mt-4">
            <Button asChild variant="outline" size="sm" className="text-xs">
              <Link to="/sources">Review Data Sources</Link>
            </Button>
          </div>
        </div>

        {/* Delete Session Data Action */}
        <div className="rounded-xl border border-destructive/20 bg-card p-5 sm:p-6 shadow-sm space-y-3">
          <h3 className="font-display text-base font-semibold text-destructive">
            Clear Workspace Data
          </h3>
          <p className="text-xs text-muted-foreground">
            Current session holds {runs.length} discovery run{runs.length === 1 ? "" : "s"}
            {uploadedFileName ? ` and uploaded dataset "${uploadedFileName}"` : ""}.
          </p>

          <div className="pt-2">
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setConfirmModalOpen(true)}
              disabled={runs.length === 0 && !uploadedFileName}
              className="gap-2 text-xs font-semibold"
            >
              <Trash2 className="size-3.5" />
              <span>Delete All Session Data</span>
            </Button>
          </div>

          {clearedNotice ? (
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 pt-1">
              <Check className="size-4" />
              <span>Session data successfully purged.</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* Confirmation Bottom Sheet */}
      <Sheet open={confirmModalOpen} onOpenChange={setConfirmModalOpen}>
        <SheetContent side="bottom" className="mx-auto w-full max-w-xl rounded-t-xl p-6">
          <SheetHeader className="text-left">
            <SheetTitle className="font-display text-lg text-foreground">
              Delete All Session Data?
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              This action immediately removes all discovery runs, search history, and uploaded
              datasets from this browser tab. This cannot be undone.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-6 flex justify-end gap-2.5">
            <Button variant="outline" size="sm" onClick={() => setConfirmModalOpen(false)}>
              Keep Data
            </Button>
            <Button variant="destructive" size="sm" onClick={handleClear} className="gap-1.5">
              <Trash2 className="size-3.5" />
              <span>Confirm Delete</span>
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </AppShell>
  );
}
