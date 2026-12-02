import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen, Plus, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/common/page-header";
import { PostTable } from "@/components/tables/post-table";
import { EmptyState } from "@/components/common/empty-state";
import { useDiscoveryStore } from "@/lib/discovery-store";

export const Route = createFileRoute("/posts")({
  component: PostsRoutePage,
});

function PostsRoutePage() {
  const { activeRun, uploadedData } = useDiscoveryStore();
  const data = activeRun ? activeRun.data : uploadedData;

  return (
    <AppShell title="Post Library" eyebrow="Source Discussions">
      <PageHeader
        eyebrow="Discussion Index"
        title="Discovered Post Library"
        description="Searchable archive of all LinkedIn posts surfaced during discovery runs, including full commenter counts and extraction trails."
        action={
          <div className="flex items-center gap-2.5">
            <Button asChild variant="outline" size="sm" className="gap-2 text-xs">
              <Link to="/exports">
                <Download className="size-3.5" />
                <span>Export Posts</span>
              </Link>
            </Button>
            <Button asChild size="sm" className="gap-2 text-xs">
              <Link to="/discovery">
                <Plus className="size-3.5" />
                <span>New Discovery</span>
              </Link>
            </Button>
          </div>
        }
      />

      {data && data.posts.length > 0 ? (
        <PostTable data={data} pageSize={8} />
      ) : (
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          <EmptyState
            icon={BookOpen}
            title="Post library is currently empty"
            detail="Posts appear here when a discovery is run with sample or permitted source data."
            action={
              <Button asChild size="sm">
                <Link to="/discovery">
                  <Plus className="mr-1.5 size-4" />
                  Start Discovery
                </Link>
              </Button>
            }
          />
        </div>
      )}
    </AppShell>
  );
}
