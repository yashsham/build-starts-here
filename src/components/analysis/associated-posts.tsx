import { ExternalLink, Calendar, MessageSquare } from "lucide-react";
import type { DiscoveryPost } from "@/lib/discovery-model";

interface AssociatedPostsProps {
  posts: DiscoveryPost[];
}

export function AssociatedPosts({ posts }: AssociatedPostsProps) {
  if (posts.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-muted/20 p-4 text-center text-xs text-muted-foreground">
        No linked source posts found for this profile.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {posts.map((post) => (
        <div
          key={post.id}
          className="rounded-lg border border-border bg-card p-3.5 shadow-sm transition-colors hover:border-primary/40"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">{post.author || "LinkedIn Post"}</span>
            <div className="flex items-center gap-1.5">
              <Calendar className="size-3" />
              <span>
                {post.publishedAt
                  ? new Date(post.publishedAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })
                  : "Date unavailable"}
              </span>
            </div>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-foreground/90">
            {post.snippet || "No snippet text recorded"}
          </p>

          {post.url ? (
            <a
              href={post.url}
              target="_blank"
              rel="noreferrer"
              className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
            >
              <span>Inspect Source Post</span>
              <ExternalLink className="size-3" />
            </a>
          ) : null}
        </div>
      ))}
    </div>
  );
}
