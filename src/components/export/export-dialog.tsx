import { useMemo, useState } from "react";
import { Download, FileJson, FileSpreadsheet, Check, Link2, FileText, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { discoveryService } from "@/lib/discovery-api";
import type { DiscoveryDataset } from "@/lib/discovery-model";

interface ExportDialogProps {
  data: DiscoveryDataset | null;
  phrase?: string | undefined;
  selectedCommenterIds?: string[] | undefined;
}

export function ExportDialog({
  data,
  phrase = "results",
  selectedCommenterIds = [],
}: ExportDialogProps) {
  const [includePosts, setIncludePosts] = useState(true);
  const [includeCommenters, setIncludeCommenters] = useState(true);
  const [includeLinks, setIncludeLinks] = useState(true);
  const [onlySelected, setOnlySelected] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState("");

  const exportDataset = useMemo(() => {
    if (!data) return null;

    let commenters = data.commenters;
    if (onlySelected && selectedCommenterIds.length > 0) {
      commenters = commenters.filter((p) => selectedCommenterIds.includes(p.id));
    }
    const allowedCommenterIds = new Set(commenters.map((p) => p.id));

    let relationships = data.relationships;
    if (onlySelected && selectedCommenterIds.length > 0) {
      relationships = relationships.filter((r) => allowedCommenterIds.has(r.commenterId));
    }
    if (!includeLinks) {
      relationships = [];
    }

    const linkedPostIds = new Set(relationships.map((r) => r.postId));
    const posts = data.posts.filter((post) => includePosts || linkedPostIds.has(post.id));

    return {
      posts: includePosts ? posts : [],
      commenters: includeCommenters ? commenters : [],
      relationships,
    };
  }, [data, onlySelected, selectedCommenterIds, includePosts, includeCommenters, includeLinks]);

  function triggerDownload(format: "csv" | "json") {
    if (!exportDataset) return;
    const cleanPhrase = phrase
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const fileName = `edxso-${cleanPhrase || "discovery"}.${format}`;

    const content =
      format === "json"
        ? discoveryService.exportJson(exportDataset)
        : discoveryService.exportCsv(exportDataset);

    const mimeType =
      format === "json" ? "application/json;charset=utf-8" : "text/csv;charset=utf-8";

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);

    setDownloadNotice(
      `Downloaded ${fileName} (${exportDataset.posts.length} posts, ${exportDataset.commenters.length} profiles, ${exportDataset.relationships.length} relationship links).`,
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
        No active discovery records available to export. Run a discovery or load a dataset first.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
      <div className="mb-4">
        <h3 className="font-display text-base font-semibold text-foreground">
          Traceable Data Export
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Download clean CSV or structured JSON maintaining bidirectional relationships.
        </p>
      </div>

      <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4 text-xs">
        <label className="flex items-center gap-2.5 cursor-pointer">
          <Checkbox checked={includePosts} onCheckedChange={(c) => setIncludePosts(c === true)} />
          <FileText className="size-3.5 text-primary" />
          <span>Include Discovered Posts ({data.posts.length})</span>
        </label>

        <label className="flex items-center gap-2.5 cursor-pointer">
          <Checkbox
            checked={includeCommenters}
            onCheckedChange={(c) => setIncludeCommenters(c === true)}
          />
          <Users className="size-3.5 text-primary" />
          <span>Include Deduplicated Profiles ({data.commenters.length})</span>
        </label>

        <label className="flex items-center gap-2.5 cursor-pointer">
          <Checkbox checked={includeLinks} onCheckedChange={(c) => setIncludeLinks(c === true)} />
          <Link2 className="size-3.5 text-primary" />
          <span>Include Post-Commenter Relationship Links ({data.relationships.length})</span>
        </label>

        {selectedCommenterIds.length > 0 ? (
          <label className="flex items-center gap-2.5 pt-2 border-t border-border cursor-pointer font-semibold text-primary">
            <Checkbox checked={onlySelected} onCheckedChange={(c) => setOnlySelected(c === true)} />
            <span>Export only selected {selectedCommenterIds.length} profiles</span>
          </label>
        ) : null}
      </div>

      {downloadNotice ? (
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-success/10 p-2.5 text-xs text-success">
          <Check className="size-4 shrink-0" />
          <span>{downloadNotice}</span>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2.5">
        <Button onClick={() => triggerDownload("csv")} className="gap-2 text-xs font-semibold">
          <FileSpreadsheet className="size-4" />
          <span>Download CSV Format</span>
        </Button>
        <Button
          variant="outline"
          onClick={() => triggerDownload("json")}
          className="gap-2 text-xs font-semibold"
        >
          <FileJson className="size-4" />
          <span>Download JSON Format</span>
        </Button>
      </div>
    </div>
  );
}
