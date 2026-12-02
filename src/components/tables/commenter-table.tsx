import { useMemo, useState } from "react";
import { ExternalLink, Link2, Users, ChevronLeft, ChevronRight, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FilterToolbar } from "@/components/tables/filter-toolbar";
import { RelevanceScore, getScoreTier } from "@/components/analysis/relevance-score";
import { ProfileDrawer } from "@/components/analysis/profile-drawer";
import { EmptyState } from "@/components/common/empty-state";
import {
  postsForCommenter,
  type DiscoveryCommenter,
  type DiscoveryDataset,
} from "@/lib/discovery-model";

interface CommenterTableProps {
  data: DiscoveryDataset;
  showRanks?: boolean;
  selectable?: boolean;
  selectedIds?: string[];
  onToggleSelect?: (id: string, selected: boolean) => void;
  pageSize?: number;
}

export function CommenterTable({
  data,
  showRanks = true,
  selectable = false,
  selectedIds = [],
  onToggleSelect,
  pageSize = 8,
}: CommenterTableProps) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [relevance, setRelevance] = useState("all");
  const [sort, setSort] = useState("score");
  const [page, setPage] = useState(1);
  const [inspectPerson, setInspectPerson] = useState<DiscoveryCommenter | null>(null);

  const filteredCommenters = useMemo(() => {
    const q = search.trim().toLowerCase();
    const result = data.commenters.filter((person) => {
      const matchesSearch =
        !q ||
        [
          person.name,
          person.currentRole,
          person.organization,
          person.location,
          person.rationale,
          ...person.indicators,
        ].some((f) => f?.toLowerCase().includes(q));

      const matchesCategory =
        category === "all" ||
        person.indicators.some((ind) => ind.toLowerCase().includes(category.toLowerCase()));

      const matchesTier = relevance === "all" || getScoreTier(person.relevanceScore) === relevance;

      return matchesSearch && matchesCategory && matchesTier;
    });

    return result.sort((a, b) => {
      if (sort === "name") return (a.name ?? "").localeCompare(b.name ?? "");
      if (sort === "organization")
        return (a.organization ?? "").localeCompare(b.organization ?? "");
      return (b.relevanceScore ?? -1) - (a.relevanceScore ?? -1);
    });
  }, [data.commenters, search, category, relevance, sort]);

  const totalPages = Math.max(1, Math.ceil(filteredCommenters.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedCommenters = filteredCommenters.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  return (
    <>
      <div className="rounded-xl border border-border bg-card shadow-sm">
        <div className="flex flex-col justify-between gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">
              {showRanks ? "Ranked Influencers & Decision-Makers" : "Extracted Commenter Directory"}
            </h2>
            <p className="text-xs text-muted-foreground">
              Showing {filteredCommenters.length} of {data.commenters.length} unique profiles
            </p>
          </div>

          <FilterToolbar
            searchQuery={search}
            onSearchChange={(q) => {
              setSearch(q);
              setPage(1);
            }}
            searchPlaceholder="Search name, role, school..."
            categoryFilter={category}
            onCategoryChange={(cat) => {
              setCategory(cat);
              setPage(1);
            }}
            relevanceFilter={relevance}
            onRelevanceChange={(rel) => {
              setRelevance(rel);
              setPage(1);
            }}
            sortBy={sort}
            onSortChange={setSort}
            sortOptions={[
              { value: "score", label: "Highest relevance" },
              { value: "name", label: "Name A–Z" },
              { value: "organization", label: "Organisation A–Z" },
            ]}
          />
        </div>

        {filteredCommenters.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No profiles match your filters"
            detail="Try clearing search query, category, or relevance score filters."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {selectable ? <TableHead className="w-10">Select</TableHead> : null}
                {showRanks ? <TableHead className="w-12 text-center">Rank</TableHead> : null}
                <TableHead className="min-w-[200px]">Profile</TableHead>
                <TableHead className="min-w-[150px]">Current Role</TableHead>
                <TableHead className="min-w-[150px]">Organisation</TableHead>
                <TableHead className="min-w-[110px]">Location</TableHead>
                <TableHead className="min-w-[180px]">School Indicators</TableHead>
                <TableHead className="w-24 text-center">Posts</TableHead>
                <TableHead className="w-24 text-center">Score</TableHead>
                <TableHead className="w-20 text-right">Evidence</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedCommenters.map((person, index) => {
                const rankNumber = (currentPage - 1) * pageSize + index + 1;
                const relatedPosts = postsForCommenter(data, person.id);
                const isChecked = selectedIds.includes(person.id);

                return (
                  <TableRow key={person.id}>
                    {selectable ? (
                      <TableCell>
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={(checked) =>
                            onToggleSelect?.(person.id, checked === true)
                          }
                          aria-label={`Select ${person.name}`}
                        />
                      </TableCell>
                    ) : null}

                    {showRanks ? (
                      <TableCell className="text-center font-mono text-xs font-semibold text-muted-foreground">
                        #{rankNumber}
                      </TableCell>
                    ) : null}

                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                          {person.name
                            ? person.name
                                .replace(/\[.*?\]/, "")
                                .trim()
                                .slice(0, 2)
                                .toUpperCase()
                            : "NA"}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-foreground sm:text-sm">
                            {person.name || "Not available"}
                          </p>
                          {person.profileUrl ? (
                            <a
                              href={person.profileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                            >
                              <span className="truncate max-w-[140px]">LinkedIn</span>
                              <ExternalLink className="size-2.5" />
                            </a>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">No link</span>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="text-xs text-foreground font-medium">
                      {person.currentRole || "Not available"}
                    </TableCell>

                    <TableCell className="text-xs text-muted-foreground">
                      {person.organization || "Not available"}
                    </TableCell>

                    <TableCell className="text-xs text-muted-foreground">
                      {person.location || "Not available"}
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {person.indicators.length > 0 ? (
                          person.indicators.slice(0, 2).map((ind) => (
                            <span
                              key={ind}
                              className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground"
                            >
                              {ind}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-muted-foreground">None</span>
                        )}
                        {person.indicators.length > 2 ? (
                          <span className="rounded bg-muted/60 px-1 py-0.5 text-[10px] text-muted-foreground">
                            +{person.indicators.length - 2}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>

                    <TableCell className="text-center">
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Link2 className="size-3" />
                        <span>{relatedPosts.length}</span>
                      </span>
                    </TableCell>

                    <TableCell className="text-center">
                      <RelevanceScore score={person.relevanceScore} size="sm" />
                    </TableCell>

                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setInspectPerson(person)}
                        className="h-8 gap-1 px-2 text-xs"
                      >
                        <Eye className="size-3.5" />
                        <span>Inspect</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {totalPages > 1 ? (
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <span>
              Page {currentPage} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="size-3.5" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <ProfileDrawer person={inspectPerson} data={data} onClose={() => setInspectPerson(null)} />
    </>
  );
}
