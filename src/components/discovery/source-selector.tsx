import { Globe2, Link2, Upload, FileJson2, type LucideIcon } from "lucide-react";
import type { SourceType } from "@/lib/discovery-model";

interface SourceSelectorProps {
  selected: SourceType;
  onSelect: (source: SourceType) => void;
  uploadedFileName?: string | null;
}

interface SourceOption {
  value: SourceType;
  icon: LucideIcon;
  title: string;
  badge: string;
  detail: string;
}

export function SourceSelector({ selected, onSelect, uploadedFileName }: SourceSelectorProps) {
  const sources: SourceOption[] = [
    {
      value: "demo-dataset",
      icon: FileJson2,
      title: "Demonstration Dataset",
      badge: "Ready · 5 Posts & 12 Profiles",
      detail:
        "Instant walkthrough with strictly labelled sample school-network data, principal commenters, and relationship trails.",
    },
    {
      value: "uploaded-dataset",
      icon: Upload,
      title: "Uploaded Dataset",
      badge: uploadedFileName ? "File Attached" : "CSV or JSON",
      detail:
        "Import your team's permitted post-and-commenter records. Fully deduplicated with all post links preserved.",
    },
    {
      value: "linkedin-urls",
      icon: Link2,
      title: "Supplied LinkedIn URLs",
      badge: "Reference Only",
      detail:
        "Save URLs for reference. Note: LinkedIn does not allow scraping or unauthorised direct comment retrieval.",
    },
    {
      value: "authorized-provider",
      icon: Globe2,
      title: "Authorised API Provider",
      badge: "Requires Licensed Integration",
      detail: "Connect an official or licensed partner when enterprise credentials are configured.",
    },
  ];

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {sources.map((item) => {
        const isSelected = selected === item.value;
        const Icon = item.icon;
        return (
          <label
            key={item.value}
            className={`flex cursor-pointer gap-3.5 rounded-xl border p-4 transition-all ${
              isSelected
                ? "border-primary bg-primary/5 ring-2 ring-primary/20 shadow-sm"
                : "border-border bg-card hover:border-primary/40 hover:bg-muted/40"
            }`}
          >
            <input
              type="radio"
              name="discovery-source"
              value={item.value}
              checked={isSelected}
              onChange={() => onSelect(item.value)}
              className="sr-only"
            />
            <span
              className={`grid size-10 shrink-0 place-items-center rounded-lg ${
                isSelected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
              }`}
            >
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-sm font-semibold text-foreground">
                  {item.title}
                </span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {item.badge}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
            </div>
          </label>
        );
      })}
    </div>
  );
}
