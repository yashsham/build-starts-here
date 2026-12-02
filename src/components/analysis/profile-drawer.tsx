import { ExternalLink, Link2, User } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { EvidencePanel } from "@/components/analysis/evidence-panel";
import { AssociatedPosts } from "@/components/analysis/associated-posts";
import {
  postsForCommenter,
  type DiscoveryCommenter,
  type DiscoveryDataset,
} from "@/lib/discovery-model";

interface ProfileDrawerProps {
  person: DiscoveryCommenter | null;
  data: DiscoveryDataset | null;
  onClose: () => void;
}

export function ProfileDrawer({ person, data, onClose }: ProfileDrawerProps) {
  const relatedPosts = person && data ? postsForCommenter(data, person.id) : [];

  return (
    <Sheet open={person !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-[min(94vw,560px)] overflow-y-auto sm:max-w-[560px] p-6"
      >
        {person ? (
          <>
            <SheetHeader className="text-left border-b border-border pb-4">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                  Profile Traceability
                </span>
                {person.confidence ? (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                    {person.confidence}
                  </span>
                ) : null}
              </div>

              <SheetTitle className="mt-2 font-display text-xl font-bold text-foreground">
                {person.name || "Unnamed Profile"}
              </SheetTitle>

              <SheetDescription className="mt-1 flex items-center gap-1.5 text-xs">
                {person.profileUrl ? (
                  <a
                    href={person.profileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                  >
                    <span>View LinkedIn Profile</span>
                    <ExternalLink className="size-3" />
                  </a>
                ) : (
                  <span className="text-muted-foreground">Profile URL not supplied</span>
                )}
              </SheetDescription>
            </SheetHeader>

            <div className="mt-6 space-y-6">
              {/* Evidence Panel */}
              <section>
                <EvidencePanel person={person} />
              </section>

              {/* Exact Traceable Posts */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Link2 className="size-4 text-primary" />
                    <h3 className="font-display text-sm font-semibold text-foreground">
                      Exact Associated Posts
                    </h3>
                  </div>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-foreground">
                    {relatedPosts.length} post{relatedPosts.length === 1 ? "" : "s"}
                  </span>
                </div>
                <AssociatedPosts posts={relatedPosts} />
              </section>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
