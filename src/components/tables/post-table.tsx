import { useMemo, useState } from "react";
import { ExternalLink, Users, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FilterToolbar } from "@/components/tables/filter-toolbar";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState } from "@/components/common/empty-state";
import {
  relationshipsForPost,
  type DiscoveryDataset,
  type DiscoveryPost,
} from "@/lib/discovery-model";

interface PostTableProps {
  data: DiscoveryDataset;
  pageSize?: number;
}

export function PostTable({ data, pageSize = 5 }: PostTableProps) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const result = data.posts.filter(
      (p) =>
        !q ||
        [p.snippet, p.author, p.phrase, p.url, p.source].some((field) =>
          field?.toLowerCase().includes(q),
        ),
    );

    return result.sort((a, b) => {
      if (sort === "oldest") return (a.publishedAt ?? "").localeCompare(b.publishedAt ?? "");
      if (sort === "author") return (a.author ?? "").localeCompare(b.author ?? "");
      return (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");
    });
  }, [data.posts, search, sort]);

  const totalPages = Math.max(1, Math.ceil(filteredPosts.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedPosts = filteredPosts.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="rounded-xl border border-border bg-card shadow-sm">
      <div className="flex flex-col justify-between gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-base font-semibold text-foreground">
            Discovered LinkedIn Posts
          </h2>
          <p className="text-xs text-muted-foreground">
            Showing {filteredPosts.length} of {data.posts.length} source posts
          </p>
        </div>

        <FilterToolbar
          searchQuery={search}
          onSearchChange={(q) => {
            setSearch(q);
            setPage(1);
          }}
          searchPlaceholder="Search snippet, author, topic..."
          sortBy={sort}
          onSortChange={setSort}
          sortOptions={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
            { value: "author", label: "Author A–Z" },
          ]}
        />
      </div>

      {filteredPosts.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No posts found"
          detail="Try adjusting your search terms or verify that your dataset includes post records."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-[280px]">Post & Topic</TableHead>
              <TableHead className="min-w-[140px]">Author & Date</TableHead>
              <TableHead className="w-28 text-center">Commenters</TableHead>
              <TableHead className="min-w-[140px]">Source Channel</TableHead>
              <TableHead className="w-32">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginatedPosts.map((post) => {
              const commenters = relationshipsForPost(data, post.id);
              return (
                <TableRow key={post.id}>
                  <TableCell className="max-w-[420px] whitespace-normal">
                    <p className="line-clamp-2 text-xs font-medium leading-relaxed text-foreground sm:text-sm">
                      {post.snippet || "No snippet available"}
                    </p>
                    {post.url ? (
                      <a
                        href={post.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                      >
                        <span className="truncate max-w-[320px]">{post.url}</span>
                        <ExternalLink className="size-3 shrink-0" />
                      </a>
                    ) : (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        No URL provided
                      </span>
                    )}
                  </TableCell>

                  <TableCell>
                    <p className="text-xs font-semibold text-foreground sm:text-sm">
                      {post.author || "Not available"}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {post.publishedAt
                        ? new Date(post.publishedAt).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })
                        : "Not available"}
                    </p>
                  </TableCell>

                  <TableCell className="text-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/80 px-2.5 py-1 text-xs font-semibold text-foreground">
                      <Users className="size-3 text-muted-foreground" />
                      <span>{commenters.length}</span>
                    </span>
                  </TableCell>

                  <TableCell className="text-xs text-muted-foreground">
                    {post.source || "User dataset"}
                  </TableCell>

                  <TableCell>
                    <StatusBadge
                      status={commenters.length > 0 ? "completed" : "partial"}
                      label={commenters.length > 0 ? "Commenters Linked" : "No Commenters"}
                      size="sm"
                    />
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
  );
}
