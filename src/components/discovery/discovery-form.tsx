import { useState, type ChangeEvent, type FormEvent } from "react";
import { Download, Sparkles, Upload, Check, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SourceSelector } from "@/components/discovery/source-selector";
import {
  DEFAULT_PHRASE,
  isLinkedInUrl,
  type DiscoveryDataset,
  type SourceType,
} from "@/lib/discovery-model";

interface DiscoveryFormProps {
  onStart: (data: { phrase: string; source: SourceType; sourceUrls: string[] }) => void;
  onImportFile: (name: string, contents: string) => DiscoveryDataset;
  uploadedFileName: string | null;
  uploadedData: DiscoveryDataset | null;
  isBusy?: boolean;
}

export function DiscoveryForm({
  onStart,
  onImportFile,
  uploadedFileName,
  uploadedData,
  isBusy = false,
}: DiscoveryFormProps) {
  const [phrase, setPhrase] = useState(DEFAULT_PHRASE);
  const [source, setSource] = useState<SourceType>("demo-dataset");
  const [urlText, setUrlText] = useState("");
  const [error, setError] = useState("");
  const [uploadNotice, setUploadNotice] = useState("");

  const examplePhrases = [
    "K12 B2B Sales",
    "School Leadership",
    "Curriculum Adoption",
    "Multi-Academy Trusts",
    "EdTech Procurement",
  ];

  const urlLines = urlText
    .split(/\r?\n/)
    .map((val) => val.trim())
    .filter(Boolean);

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const text = await file.text();
      const dataset = onImportFile(file.name, text);
      setUploadNotice(
        `Loaded "${file.name}" with ${dataset.posts.length} posts, ${dataset.commenters.length} profile records, and ${dataset.relationships.length} links.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to read dataset file.");
    }
    event.target.value = "";
  }

  function downloadCsvTemplate() {
    const template =
      "recordType,postId,postUrl,postAuthor,postDate,postSnippet,commenterId,commenterName,profileUrl,currentRole,organization,location,indicators,relevanceScore,rationale,confidence\r\n" +
      "post,p-1,https://www.linkedin.com/posts/example-1,Dr. Jane Doe,2026-11-20,District curriculum review,,,,,,,,,,,\r\n" +
      "relationship,p-1,,,,,,c-1,Marcus Vance,https://www.linkedin.com/in/marcus-vance,Executive Principal,Oak Academy Trust,London,Former principal; Multi-school professional,88,Extensive multi-school decision-making influence.,High\r\n";
    const blob = new Blob([template], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "edxso-dataset-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");

    if (!phrase.trim()) {
      setError("Please enter a search phrase.");
      return;
    }

    if (source === "linkedin-urls") {
      if (urlLines.length === 0) {
        setError("Add at least one LinkedIn post URL to track.");
        return;
      }
      const invalid = urlLines.find((u) => !isLinkedInUrl(u));
      if (invalid) {
        setError("Please enter valid HTTPS LinkedIn URLs (one per line).");
        return;
      }
    }

    if (source === "uploaded-dataset" && !uploadedData) {
      setError("Please choose a CSV or JSON dataset file before starting.");
      return;
    }

    onStart({
      phrase: phrase.trim(),
      source,
      sourceUrls: source === "linkedin-urls" ? urlLines : [],
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* 1. Phrase Input */}
      <div className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
        <label
          htmlFor="discovery-phrase"
          className="font-display text-base font-semibold text-foreground"
        >
          1. Target Topic or Search Phrase
        </label>
        <p className="mt-1 text-xs text-muted-foreground">
          Enter the niche your education B2B outreach team wants to explore.
        </p>

        <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <Input
            id="discovery-phrase"
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            placeholder="e.g. K12 B2B Sales"
            maxLength={120}
            className="flex-1 text-sm font-medium"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPhrase(DEFAULT_PHRASE)}
          >
            Reset to Default
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">Examples:</span>
          {examplePhrases.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setPhrase(chip)}
              className="rounded-full border border-border bg-muted/60 px-2.5 py-1 text-xs text-foreground transition-colors hover:border-primary/50 hover:bg-primary/5"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Source Selector */}
      <div className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
        <div className="mb-4">
          <h2 className="font-display text-base font-semibold text-foreground">
            2. Choose Data Ingestion Channel
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Strictly compliant: no automated scraping or credentials required.
          </p>
        </div>

        <SourceSelector
          selected={source}
          onSelect={setSource}
          uploadedFileName={uploadedFileName}
        />

        {/* Dynamic sub-panels */}
        {source === "linkedin-urls" ? (
          <div className="mt-4 rounded-lg border border-border bg-muted/20 p-4 space-y-2">
            <label htmlFor="post-urls" className="text-xs font-semibold text-foreground">
              LinkedIn Post URLs (Reference Tracking Only)
            </label>
            <Textarea
              id="post-urls"
              value={urlText}
              onChange={(e) => setUrlText(e.target.value)}
              placeholder="https://www.linkedin.com/posts/..."
              className="min-h-24 font-mono text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              {urlLines.length} link{urlLines.length === 1 ? "" : "s"} entered. Links are stored for
              reference; direct LinkedIn post content is not scraped.
            </p>
          </div>
        ) : null}

        {source === "uploaded-dataset" ? (
          <div className="mt-4 rounded-lg border border-border bg-muted/20 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary/90">
                <Upload className="size-4" />
                <span>Upload CSV or JSON</span>
                <input
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  onChange={handleFileUpload}
                  className="sr-only"
                />
              </label>
              <Button type="button" variant="outline" size="sm" onClick={downloadCsvTemplate}>
                <Download className="mr-1.5 size-3.5" />
                Download Template CSV
              </Button>
            </div>
            {uploadNotice ? (
              <div className="flex items-center gap-2 rounded-lg bg-success/10 p-2.5 text-xs text-success">
                <Check className="size-4 shrink-0" />
                <span>{uploadNotice}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
        <Button type="submit" size="lg" disabled={isBusy} className="gap-2 font-display text-sm">
          <Sparkles className="size-4" />
          <span>Launch 6-Stage Discovery</span>
        </Button>
        <span className="text-xs text-muted-foreground">
          Strict source traceability · Missing facts displayed as "Not available"
        </span>
      </div>
    </form>
  );
}
