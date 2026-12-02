import { createFileRoute, Link } from "@tanstack/react-router";
import { Database, FileJson2, Globe2, Link2, ShieldAlert, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/common/page-header";
import { DataSourceCard } from "@/components/sources/data-source-card";
import { useDiscoveryStore } from "@/lib/discovery-store";

export const Route = createFileRoute("/sources")({
  component: SourcesRoutePage,
});

function SourcesRoutePage() {
  const { uploadedFileName, uploadedData } = useDiscoveryStore();

  return (
    <AppShell title="Data Sources" eyebrow="Ingestion Governance">
      <PageHeader
        eyebrow="Integration & Compliance"
        title="Authorised Data Sources"
        description="Review supported data ingestion channels and real connection statuses. No provider is shown as connected unless a verified integration exists."
      />

      <div className="mb-6 flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning-foreground">
        <ShieldAlert className="size-5 shrink-0 text-warning-foreground mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-foreground">Compliance Policy Statement</p>
          <p className="leading-relaxed">
            EDXSO strictly adheres to platform terms of service and data protection regulations.
            LinkedIn prohibits automated web scraping and credential interception. We only process
            data through verified enterprise partners, user-uploaded datasets, or labelled demo
            sets.
          </p>
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {/* 1. Authorised Provider */}
        <DataSourceCard
          title="Authorised API Provider"
          description="Official or licensed third-party data partner"
          status="awaiting-source"
          statusLabel="Not Configured"
          capabilities={["Live Post Search", "Authorised Comment Retrieval", "Real-Time Webhooks"]}
          complianceNote="Enterprise credentials must be supplied via server-side configuration. No direct scraping is performed."
          icon={Globe2}
          action={
            <Button variant="outline" size="sm" className="w-full text-xs" disabled>
              Configure API Keys (Enterprise Only)
            </Button>
          }
        />

        {/* 2. User-Supplied URLs */}
        <DataSourceCard
          title="User-Supplied LinkedIn URLs"
          description="Specific post URLs entered by your team"
          status="partial"
          statusLabel="Reference Only"
          capabilities={["URL Normalization", "Link Traceability", "Reference Archiving"]}
          complianceNote="Entering URLs records them as outbound links for team inspection. It does not extract comments automatically."
          icon={Link2}
          action={
            <Button asChild variant="outline" size="sm" className="w-full text-xs">
              <Link to="/discovery">Add Tracking URLs</Link>
            </Button>
          }
        />

        {/* 3. Uploaded Dataset */}
        <DataSourceCard
          title="Uploaded Dataset (CSV / JSON)"
          description="Permitted outreach lists supplied in standard schema"
          status={uploadedFileName ? "complete" : "awaiting-source"}
          statusLabel={uploadedFileName ? "File Active" : "No File Loaded"}
          capabilities={[
            "Commenter Deduplication",
            "Post-Link Preservation",
            "Indicator Mapping",
            "Score Normalization",
          ]}
          complianceNote="Uploads are processed purely within your current browser tab memory. No files are stored permanently on unencrypted disks."
          icon={Upload}
          action={
            <Button asChild variant="outline" size="sm" className="w-full text-xs">
              <Link to="/discovery">
                {uploadedFileName ? "Replace Current Dataset" : "Upload Dataset File"}
              </Link>
            </Button>
          }
        />

        {/* 4. Demonstration Dataset */}
        <DataSourceCard
          title="Demonstration Dataset"
          description="Pre-compiled sample for K12 B2B Sales evaluation"
          status="complete"
          statusLabel="Available & Verified"
          capabilities={[
            "5 Relevant Posts",
            "12 Target Profiles",
            "22 Post-to-Person Links",
            "Decision Ratings",
          ]}
          complianceNote="Contains fictitious, clearly labelled [DEMO DATA] profiles designed to showcase the full 6-stage intelligence workflow."
          icon={FileJson2}
          action={
            <Button asChild size="sm" className="w-full text-xs font-semibold">
              <Link to="/discovery">Run Demo Discovery</Link>
            </Button>
          }
        />
      </div>
    </AppShell>
  );
}
