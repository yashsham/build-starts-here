import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/common/page-header";
import { ExportDialog } from "@/components/export/export-dialog";
import { useDiscoveryStore } from "@/lib/discovery-store";

export const Route = createFileRoute("/exports")({
  component: ExportsRoutePage,
});

function ExportsRoutePage() {
  const { activeRun, uploadedData } = useDiscoveryStore();
  const data = activeRun ? activeRun.data : uploadedData;

  return (
    <AppShell title="Export Centre" eyebrow="Data Portability">
      <PageHeader
        eyebrow="Traceable Downloads"
        title="Export Centre"
        description="Download your discovered school-ecosystem dataset in standardized CSV or JSON while keeping complete post-to-profile relationship integrity."
        action={
          <Button asChild size="sm" variant="outline" className="gap-2 text-xs">
            <Link to="/discovery">
              <Plus className="size-3.5" />
              <span>New Discovery</span>
            </Link>
          </Button>
        }
      />

      <div className="max-w-2xl">
        <ExportDialog data={data} phrase={activeRun?.phrase} />
      </div>
    </AppShell>
  );
}
