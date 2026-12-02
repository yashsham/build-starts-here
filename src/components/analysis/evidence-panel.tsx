import { ShieldCheck, Sparkles, Building2, MapPin, Briefcase } from "lucide-react";
import { RelevanceScore } from "@/components/analysis/relevance-score";
import type { DiscoveryCommenter } from "@/lib/discovery-model";

interface EvidencePanelProps {
  person: DiscoveryCommenter;
}

export function EvidencePanel({ person }: EvidencePanelProps) {
  return (
    <div className="space-y-4">
      {/* 1. Source Facts Box */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="mb-3 flex items-center gap-2 border-b border-border pb-2.5">
          <ShieldCheck className="size-4 text-emerald-500" />
          <h3 className="font-display text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Verified Source Facts
          </h3>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 text-xs">
          <div className="flex items-start gap-2">
            <Briefcase className="size-3.5 shrink-0 text-muted-foreground mt-0.5" />
            <div>
              <p className="font-semibold text-foreground">Current Role</p>
              <p className="text-muted-foreground">{person.currentRole || "Not available"}</p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Building2 className="size-3.5 shrink-0 text-muted-foreground mt-0.5" />
            <div>
              <p className="font-semibold text-foreground">Organisation</p>
              <p className="text-muted-foreground">{person.organization || "Not available"}</p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <MapPin className="size-3.5 shrink-0 text-muted-foreground mt-0.5" />
            <div>
              <p className="font-semibold text-foreground">Location</p>
              <p className="text-muted-foreground">{person.location || "Not available"}</p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Sparkles className="size-3.5 shrink-0 text-primary mt-0.5" />
            <div>
              <p className="font-semibold text-foreground">Evidence Strength</p>
              <p className="text-muted-foreground">{person.confidence || "Not available"}</p>
            </div>
          </div>
        </div>
      </div>

      {/* 2. School Ecosystem Indicators */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
        <h4 className="font-display text-xs font-bold uppercase tracking-wider text-muted-foreground">
          School Ecosystem Indicators
        </h4>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {person.indicators.length > 0 ? (
            person.indicators.map((ind) => (
              <span
                key={ind}
                className="rounded-md border border-primary/20 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary"
              >
                {ind}
              </span>
            ))
          ) : (
            <span className="text-xs text-muted-foreground">
              No school-ecosystem indicators provided
            </span>
          )}
        </div>
      </div>

      {/* 3. AI Assessment & Relevance */}
      <div className="rounded-xl border border-border bg-muted/30 p-4 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <h4 className="font-display text-xs font-bold uppercase tracking-wider text-foreground">
              Influence Assessment
            </h4>
          </div>
          <RelevanceScore score={person.relevanceScore} size="md" showLabel />
        </div>

        <p className="mt-3 text-xs leading-relaxed text-foreground/90">
          {person.rationale || "No assessment commentary was supplied for this profile."}
        </p>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Separation notice: Assessments are displayed as supplied in the dataset without modifying
          verified facts.
        </p>
      </div>
    </div>
  );
}
