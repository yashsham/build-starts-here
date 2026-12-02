import { ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RelevanceScore } from "@/components/analysis/relevance-score";
import {
  postsForCommenter,
  type DiscoveryCommenter,
  type DiscoveryDataset,
} from "@/lib/discovery-model";

interface ComparisonViewProps {
  candidates: DiscoveryCommenter[];
  data: DiscoveryDataset | null;
  onRemove: (id: string) => void;
  onClose: () => void;
}

export function ComparisonView({ candidates, data, onRemove, onClose }: ComparisonViewProps) {
  if (candidates.length === 0) return null;

  return (
    <div className="mb-6 rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
        <div>
          <h2 className="font-display text-base font-semibold text-foreground">
            Side-by-Side Profile Comparison ({candidates.length})
          </h2>
          <p className="text-xs text-muted-foreground">
            Comparing verified background facts and supplied influence ratings.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          <X className="mr-1.5 size-3.5" />
          Close Comparison
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-xs">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="w-40 pb-3 font-semibold text-muted-foreground">Attribute</th>
              {candidates.map((person) => (
                <th key={person.id} className="pb-3 pr-4 font-bold text-foreground">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">{person.name || "Unnamed"}</span>
                    <button
                      type="button"
                      onClick={() => onRemove(person.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            <tr>
              <td className="py-2.5 font-semibold text-muted-foreground">Relevance Score</td>
              {candidates.map((p) => (
                <td key={p.id} className="py-2.5 pr-4">
                  <RelevanceScore score={p.relevanceScore} size="sm" showLabel />
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 font-semibold text-muted-foreground">Current Role</td>
              {candidates.map((p) => (
                <td key={p.id} className="py-2.5 pr-4 text-foreground">
                  {p.currentRole || "Not available"}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 font-semibold text-muted-foreground">Organisation</td>
              {candidates.map((p) => (
                <td key={p.id} className="py-2.5 pr-4 text-foreground">
                  {p.organization || "Not available"}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 font-semibold text-muted-foreground">Location</td>
              {candidates.map((p) => (
                <td key={p.id} className="py-2.5 pr-4 text-foreground">
                  {p.location || "Not available"}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 font-semibold text-muted-foreground">School Indicators</td>
              {candidates.map((p) => (
                <td key={p.id} className="py-2.5 pr-4">
                  <div className="flex flex-wrap gap-1">
                    {p.indicators.length > 0 ? (
                      p.indicators.map((ind) => (
                        <span
                          key={ind}
                          className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-foreground"
                        >
                          {ind}
                        </span>
                      ))
                    ) : (
                      <span className="text-muted-foreground">None</span>
                    )}
                  </div>
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 font-semibold text-muted-foreground">Evidence Strength</td>
              {candidates.map((p) => (
                <td key={p.id} className="py-2.5 pr-4 text-foreground">
                  {p.confidence || "Not available"}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 font-semibold text-muted-foreground">Assessment</td>
              {candidates.map((p) => (
                <td key={p.id} className="py-2.5 pr-4 text-foreground leading-relaxed">
                  {p.rationale || "No commentary supplied"}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2.5 font-semibold text-muted-foreground">Associated Posts</td>
              {candidates.map((p) => {
                const posts = data ? postsForCommenter(data, p.id) : [];
                return (
                  <td key={p.id} className="py-2.5 pr-4 font-semibold text-foreground">
                    {posts.length} traceable post{posts.length === 1 ? "" : "s"}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="py-2.5 font-semibold text-muted-foreground">Profile URL</td>
              {candidates.map((p) => (
                <td key={p.id} className="py-2.5 pr-4">
                  {p.profileUrl ? (
                    <a
                      href={p.profileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                    >
                      <span>LinkedIn Profile</span>
                      <ExternalLink className="size-3" />
                    </a>
                  ) : (
                    <span className="text-muted-foreground">Not provided</span>
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
