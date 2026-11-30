import { useMemo, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  ArrowDown,
  ArrowUpDown,
  Bell,
  BookOpen,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Database,
  Download,
  ExternalLink,
  FileJson2,
  FileText,
  GitCompareArrows,
  Globe2,
  Info,
  Layers3,
  Link2,
  ListFilter,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Upload,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";

import logoAsset from "@/assets/edxso-logo.png.asset.json";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useDiscoveryStore } from "@/lib/discovery-store";
import { discoveryService } from "@/lib/discovery-api";
import {
  DEFAULT_PHRASE,
  WORKFLOW_STAGES,
  isLinkedInUrl,
  postsForCommenter,
  relationshipsForPost,
  type DiscoveryCommenter,
  type DiscoveryDataset,
  type DiscoveryPost,
  type DiscoveryRun,
  type SourceType,
  type StageStatus,
} from "@/lib/discovery-model";

type WorkspacePage =
  | "overview"
  | "discovery"
  | "results"
  | "ranked"
  | "posts"
  | "history"
  | "sources"
  | "exports"
  | "settings";

const PAGE_DETAILS: Record<WorkspacePage, { title: string; eyebrow: string }> = {
  overview: { title: "Overview", eyebrow: "Workspace" },
  discovery: { title: "New discovery", eyebrow: "Create a search" },
  results: { title: "Discovery results", eyebrow: "Current run" },
  ranked: { title: "Ranked profiles", eyebrow: "School ecosystem" },
  posts: { title: "Post library", eyebrow: "Source material" },
  history: { title: "Search history", eyebrow: "Session activity" },
  sources: { title: "Data sources", eyebrow: "Authorised access" },
  exports: { title: "Export centre", eyebrow: "Take your data with you" },
  settings: { title: "Settings & privacy", eyebrow: "Workspace controls" },
};

const NAV_ITEMS: { title: string; to: string; icon: LucideIcon; group: "Workspace" | "Data" | "Account" }[] = [
  { title: "Overview", to: "/", icon: Activity, group: "Workspace" },
  { title: "New discovery", to: "/discovery", icon: Plus, group: "Workspace" },
  { title: "Discovery results", to: "/results", icon: Layers3, group: "Workspace" },
  { title: "Ranked profiles", to: "/ranked", icon: Target, group: "Workspace" },
  { title: "Post library", to: "/posts", icon: BookOpen, group: "Data" },
  { title: "Search history", to: "/history", icon: Clock3, group: "Data" },
  { title: "Data sources", to: "/sources", icon: Database, group: "Data" },
  { title: "Export centre", to: "/exports", icon: Download, group: "Data" },
  { title: "Settings", to: "/settings", icon: Settings2, group: "Account" },
];

const INDICATOR_FILTERS = [
  "Consultant",
  "Former principal",
  "Director",
  "Owner",
  "Trustee",
  "Education entrepreneur",
  "School-network professional",
  "Multi-school professional",
  "School decision-maker relationships",
];

type ScoreBand = "high" | "medium" | "low" | "unavailable";

function scoreBand(score: number | null): ScoreBand {
  if (score === null) return "unavailable";
  if (score >= 75) return "high";
  if (score >= 50) return "medium";
  return "low";
}

function currentDataset(run: DiscoveryRun | null, uploadedData: DiscoveryDataset | null) {
  return run ? run.data : uploadedData;
}

function formatDate(value: string | null): string {
  if (!value) return "Not available";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function display(value: string | null | undefined): string {
  return value?.trim() || "Not available";
}

function linkedInAnchor(url: string | null, label: string) {
  if (!url || !isLinkedInUrl(url, url.includes("/in/") || url.includes("/pub/") ? "profile" : "post")) {
    return <span className="text-muted-foreground">Not available</span>;
  }
  return (
    <a className="inline-flex max-w-full items-center gap-1.5 truncate text-brand hover:underline" href={url} target="_blank" rel="noreferrer">
      <span className="truncate">{label}</span>
      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
    </a>
  );
}

function StatusPill({ status, label }: { status: StageStatus | DiscoveryRun["status"]; label?: string }) {
  const text = label ?? (status === "complete" ? "Complete" : status === "partial" ? "Partial" : status === "awaiting-source" ? "Awaiting source" : status === "completed" ? "Complete" : status === "blocked" ? "Blocked" : "Pending");
  const style = status === "complete" || status === "completed"
    ? "border-success/20 bg-success/10 text-success"
    : status === "partial"
      ? "border-warning/25 bg-warning/10 text-warning-foreground"
      : status === "blocked" || status === "awaiting-source"
        ? "border-border bg-muted text-muted-foreground"
        : "border-border bg-background text-muted-foreground";
  return <span className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${style}`}><span className="size-1.5 rounded-full bg-current" />{text}</span>;
}

function EmptyState({
  icon: Icon,
  title,
  detail,
  action,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center px-6 py-10 text-center">
      <div className="mb-4 grid size-12 place-items-center rounded-full bg-brand/10 text-brand"><Icon className="size-5" aria-hidden="true" /></div>
      <h3 className="font-display text-lg font-semibold text-foreground">{title}</h3>
      <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">{detail}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

function Panel({ title, description, action, children }: { title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div>
          <h2 className="font-display text-base font-semibold text-foreground">{title}</h2>
          {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function MetricTile({ label, value, detail, icon: Icon, accent = "brand" }: { label: string; value: number | string; detail: string; icon: LucideIcon; accent?: "brand" | "success" | "warning" | "teal" }) {
  const iconClass = accent === "success" ? "bg-success/10 text-success" : accent === "warning" ? "bg-warning/10 text-warning-foreground" : accent === "teal" ? "bg-teal/10 text-teal" : "bg-brand/10 text-brand";
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-4 shadow-soft sm:px-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <p className="mt-2 font-display text-3xl font-semibold text-foreground">{value}</p>
        </div>
        <span className={`grid size-10 shrink-0 place-items-center rounded-md ${iconClass}`}><Icon className="size-5" aria-hidden="true" /></span>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function StatusDot({ active }: { active: boolean }) {
  return <span className={`inline-block size-2 rounded-full ${active ? "bg-success" : "bg-warning"}`} />;
}

function WorkspaceNav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const groups = ["Workspace", "Data", "Account"] as const;
  return (
    <nav aria-label="Main navigation" className="flex flex-col gap-5 px-3 py-5">
      {groups.map((group) => (
        <div key={group}>
          {!collapsed ? <p className="mb-2 px-3 text-[11px] font-semibold uppercase text-muted-foreground">{group}</p> : null}
          <div className="space-y-1">
            {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
              const active = pathname === item.to;
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={onNavigate}
                  title={collapsed ? item.title : undefined}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${active ? "bg-brand/10 text-brand" : "text-muted-foreground hover:bg-muted hover:text-foreground"} ${collapsed ? "justify-center px-2" : ""}`}
                >
                  <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                  {!collapsed ? <span className="truncate">{item.title}</span> : <span className="sr-only">{item.title}</span>}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function BrandLockup({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className={`flex items-center gap-3 ${collapsed ? "justify-center" : ""}`}>
      <img src={logoAsset.url} alt="EDXSO" className="h-auto w-[86px] shrink-0" />
      {!collapsed ? <div className="min-w-0 border-l border-border pl-3"><p className="font-display text-sm font-semibold text-foreground">School intelligence</p><p className="mt-0.5 text-[11px] text-muted-foreground">Education Excellence Solutions</p></div> : null}
    </div>
  );
}

export function AppWorkspace({ page }: { page: WorkspacePage }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const store = useDiscoveryStore();
  const details = PAGE_DETAILS[page];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className={`fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-border bg-card transition-[width] duration-200 lg:flex ${collapsed ? "w-[76px]" : "w-[272px]"}`}>
        <div className={`flex h-[76px] items-center border-b border-border px-4 ${collapsed ? "justify-center" : "px-5"}`}><BrandLockup collapsed={collapsed} /></div>
        <div className="min-h-0 flex-1 overflow-y-auto"><WorkspaceNav collapsed={collapsed} /></div>
        <div className={`border-t border-border p-4 ${collapsed ? "px-3" : ""}`}>
          <div className={`flex items-center gap-2 rounded-md bg-muted/70 px-3 py-2.5 ${collapsed ? "justify-center px-1" : ""}`}>
            <StatusDot active={false} />
            {!collapsed ? <div className="min-w-0"><p className="text-xs font-semibold text-foreground">Source access</p><p className="text-[11px] text-muted-foreground">No provider connected</p></div> : <span className="sr-only">No provider connected</span>}
          </div>
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[min(84vw,320px)] p-0">
          <SheetHeader className="sr-only"><SheetTitle>EDXSO workspace navigation</SheetTitle><SheetDescription>Choose a workspace page.</SheetDescription></SheetHeader>
          <div className="flex h-20 items-center border-b border-border px-5"><BrandLockup /></div>
          <div className="max-h-[calc(100vh-9rem)] overflow-y-auto"><WorkspaceNav onNavigate={() => setMobileOpen(false)} /></div>
        </SheetContent>
      </Sheet>

      <div className={`min-h-screen min-w-0 transition-[margin] duration-200 ${collapsed ? "lg:ml-[76px]" : "lg:ml-[272px]"}`}>
        <header className="sticky top-0 z-30 flex h-[68px] items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button className="lg:hidden" variant="ghost" size="icon" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu /></Button>
            <Button className="hidden lg:inline-flex" variant="ghost" size="icon" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setCollapsed((value) => !value)}>{collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}</Button>
            <div className="min-w-0">
              <p className="truncate text-xs text-muted-foreground"><span className="hidden sm:inline">EDXSO / </span>{details.eyebrow}</p>
              <p className="truncate text-sm font-semibold text-foreground">{details.title}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <Link to="/sources" className="hidden items-center gap-2 rounded-md border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted sm:flex"><StatusDot active={false} />Provider not connected</Link>
            <Link to="/settings" aria-label="Session and privacy settings" title="Session and privacy settings" className="grid size-9 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><Bell className="size-[18px]" /></Link>
            <div className="hidden items-center gap-2 border-l border-border pl-3 sm:flex"><span className="grid size-8 place-items-center rounded-full bg-brand/10 text-brand"><ShieldCheck className="size-4" /></span><span className="text-xs font-medium text-foreground">Local session</span></div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1580px] px-4 py-6 sm:px-6 sm:py-8 lg:px-9">
          {page === "overview" ? <OverviewPage /> : null}
          {page === "discovery" ? <DiscoveryPage /> : null}
          {page === "results" ? <ResultsPage /> : null}
          {page === "ranked" ? <RankedPage /> : null}
          {page === "posts" ? <PostsPage /> : null}
          {page === "history" ? <HistoryPage /> : null}
          {page === "sources" ? <SourcesPage /> : null}
          {page === "exports" ? <ExportsPage /> : null}
          {page === "settings" ? <SettingsPage /> : null}
          <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-5 text-xs text-muted-foreground">
            <span>EDXSO · School Influencer Intelligence</span>
            <Link to="/settings" className="inline-flex items-center gap-1.5 hover:text-foreground"><CircleHelp className="size-3.5" />Privacy & session data</Link>
          </footer>
        </main>
      </div>
    </div>
  );
}

function PageIntro({ page, description, action }: { page: WorkspacePage; description: string; action?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-3xl">
        <p className="mb-2 text-xs font-semibold uppercase text-brand">{PAGE_DETAILS[page].eyebrow}</p>
        <h1 className="font-display text-3xl font-semibold text-foreground">{PAGE_DETAILS[page].title}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

function OverviewPage() {
  const { runs, activeRun, uploadedData } = useDiscoveryStore();
  const data = currentDataset(activeRun, uploadedData);
  const highScoreCount = data?.commenters.filter((person) => scoreBand(person.relevanceScore) === "high").length ?? 0;
  const analyzedCount = data?.commenters.filter((person) => person.relevanceScore !== null || person.rationale !== null || person.indicators.length > 0).length ?? 0;

  return (
    <>
      <PageIntro
        page="overview"
        description="Find school-ecosystem professionals in conversations you are authorised to use. Results stay traceable to their source posts."
        action={<Button asChild><Link to="/discovery"><Plus />Start discovery</Link></Button>}
      />
      <div className="mb-7 flex flex-wrap items-center justify-between gap-3 border-y border-border py-3">
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><StatusDot active={false} /><span>No live LinkedIn provider is connected</span></div>
        <Link to="/sources" className="text-sm font-medium text-brand hover:underline">Review data sources <ChevronRight className="ml-1 inline size-4" /></Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MetricTile label="Discovery runs" value={runs.length} detail="In this browser session" icon={Activity} />
        <MetricTile label="Posts" value={data?.posts.length ?? 0} detail="From supplied data" icon={FileText} accent="teal" />
        <MetricTile label="Unique profiles" value={data?.commenters.length ?? 0} detail="Deduplicated by profile link or supplied ID" icon={UsersRound} accent="success" />
        <MetricTile label="Profiles with analysis" value={analyzedCount} detail="Only source-provided fields" icon={Sparkles} accent="warning" />
        <MetricTile label="High relevance" value={highScoreCount} detail="Supplied scores of 75 or higher" icon={Target} />
      </div>

      <div className="mt-7 grid gap-6 xl:grid-cols-[1.4fr_0.8fr]">
        <Panel title="Six-stage workflow" description="Progress reflects records actually present in a run.">
          <WorkflowRail run={activeRun} />
        </Panel>
        <section className="relative overflow-hidden rounded-lg bg-brand-deep px-6 py-6 text-brand-deep-foreground sm:px-7">
          <div className="relative z-10 max-w-md">
            <p className="text-xs font-semibold uppercase text-brand-accent">EDXSO intelligence</p>
            <h2 className="mt-3 font-display text-2xl font-semibold">Better conversations start with the right context.</h2>
            <p className="mt-3 text-sm leading-6 text-brand-deep-muted">Bring a permitted dataset, preserve the post-to-person trail, and review only the facts your source provides.</p>
            <Button asChild variant="hero" className="mt-5"><Link to="/discovery">Create a discovery <ChevronRight /></Link></Button>
          </div>
          <div className="pointer-events-none absolute -right-8 -top-8 grid size-56 place-items-center rounded-full border border-brand-ring"><div className="grid size-40 place-items-center rounded-full border border-brand-ring"><div className="grid size-24 place-items-center rounded-full border border-brand-ring"><Target className="size-8 text-brand-accent" /></div></div></div>
        </section>
      </div>

      <div className="mt-7">
        <Panel title="Recent discovery history" description="Runs from this session only." action={<Button asChild variant="ghost" size="sm"><Link to="/history">View history <ChevronRight /></Link></Button>}>
          {runs.length === 0 ? (
            <EmptyState icon={Activity} title="No discovery runs yet" detail="Start with a phrase and an authorised source. Nothing is retrieved until permitted data is supplied." action={<Button asChild variant="outline"><Link to="/discovery"><Plus />New discovery</Link></Button>} />
          ) : (
            <RunTable runs={discoveryService.getHistory(runs).slice(0, 5)} />
          )}
        </Panel>
      </div>
    </>
  );
}

function WorkflowRail({ run }: { run: DiscoveryRun | null }) {
  return (
    <div className="grid gap-0 px-4 py-4 md:grid-cols-6">
      {WORKFLOW_STAGES.map((label, index) => {
        const detail = run?.stages[index];
        const complete = detail?.status === "completed";
        const partial = detail?.status === "partial";
        return (
          <div key={label} className="relative flex gap-3 py-3 md:flex-col md:items-center md:px-2 md:py-2 md:text-center">
            {index < WORKFLOW_STAGES.length - 1 ? <span className="absolute bottom-[-8px] left-[15px] top-10 w-px bg-border md:bottom-auto md:left-1/2 md:right-[-50%] md:top-[15px] md:h-px md:w-full" /> : null}
            <span className={`relative z-10 grid size-8 shrink-0 place-items-center rounded-full border text-xs font-semibold ${complete ? "border-success bg-success text-success-foreground" : partial ? "border-warning bg-warning/15 text-warning-foreground" : "border-border bg-background text-muted-foreground"}`}>{complete ? <Check className="size-4" /> : index + 1}</span>
            <div className="min-w-0"><p className="text-sm font-medium text-foreground">{label}</p><p className="mt-1 text-xs text-muted-foreground">{detail?.detail ?? "Waiting for a run"}</p></div>
          </div>
        );
      })}
    </div>
  );
}

function RunTable({ runs }: { runs: DiscoveryRun[] }) {
  const { setActiveRun } = useDiscoveryStore();
  const navigate = useNavigate();
  return (
    <Table>
      <TableHeader><TableRow><TableHead>Phrase</TableHead><TableHead>Created</TableHead><TableHead>Source</TableHead><TableHead>Posts</TableHead><TableHead>Profiles</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">View results</span></TableHead></TableRow></TableHeader>
      <TableBody>
        {runs.map((run) => (
          <TableRow key={run.id}>
            <TableCell className="min-w-36 font-medium text-foreground">{run.phrase}</TableCell>
            <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(run.createdAt)}</TableCell>
            <TableCell className="text-muted-foreground">{sourceName(run.source)}</TableCell>
            <TableCell>{run.postsCount}</TableCell><TableCell>{run.commentersCount}</TableCell>
            <TableCell><StatusPill status={run.status} /></TableCell>
            <TableCell><Button variant="ghost" size="sm" onClick={() => { setActiveRun(run.id); void navigate({ to: "/results" }); }}>View <ChevronRight /></Button></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function sourceName(source: SourceType): string {
  if (source === "authorized-provider") return "Authorised provider";
  if (source === "linkedin-urls") return "Supplied URLs";
  if (source === "uploaded-dataset") return "Uploaded dataset";
  return "Demo dataset";
}

function DiscoveryPage() {
  const { uploadedData, uploadedFileName, importFile, startRun } = useDiscoveryStore();
  const navigate = useNavigate();
  const [phrase, setPhrase] = useState(DEFAULT_PHRASE);
  const [source, setSource] = useState<SourceType>("uploaded-dataset");
  const [urlText, setUrlText] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const urlLines = useMemo(() => urlText.split(/\r?\n/).map((value) => value.trim()).filter(Boolean), [urlText]);

  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    setNotice("");
    try {
      const contents = await file.text();
      const dataset = importFile(file.name, contents);
      setNotice(`${file.name} · ${dataset.posts.length} posts · ${dataset.commenters.length} profile records · ${dataset.relationships.length} post links`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This file could not be read.");
    }
    event.target.value = "";
  }

  function downloadTemplate() {
    const template = "recordType,postId,postUrl,postAuthor,postDate,postSnippet,commenterId,commenterName,profileUrl,currentRole,organization,location,indicators,relevanceScore,rationale,confidence\r\n";
    downloadFile(template, "edxso-dataset-template.csv", "text/csv;charset=utf-8");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!phrase.trim()) {
      setError("Enter a phrase to start a discovery.");
      return;
    }
    if (source === "linkedin-urls") {
      if (urlLines.length === 0) {
        setError("Add at least one LinkedIn post URL.");
        return;
      }
      const invalid = urlLines.find((url) => !isLinkedInUrl(url));
      if (invalid) {
        setError("Use secure LinkedIn post URLs, one per line.");
        return;
      }
    }
    setBusy(true);
    const run = startRun({ phrase, source, sourceUrls: source === "linkedin-urls" ? urlLines : [] });
    setNotice(run.note);
    void navigate({ to: "/results" });
    setBusy(false);
  }

  return (
    <>
      <PageIntro page="discovery" description="Start with a search phrase. Choose how permitted source records will enter this workspace." />
      <form onSubmit={submit} className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
        <div className="space-y-6">
          <Panel title="Search phrase" description="Use the subject your outreach team wants to explore.">
            <div className="space-y-4 p-5 sm:p-6">
              <label htmlFor="discovery-phrase" className="text-sm font-medium text-foreground">Phrase</label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Input id="discovery-phrase" value={phrase} onChange={(event) => setPhrase(event.target.value)} placeholder="e.g. K12 B2B Sales" maxLength={120} />
                <Button type="button" variant="outline" onClick={() => setPhrase(DEFAULT_PHRASE)}>Use example phrase</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {["K12 B2B Sales", "School leadership", "Education entrepreneurship"].map((example) => <Button key={example} type="button" variant="secondary" size="sm" onClick={() => setPhrase(example)}>{example}</Button>)}
              </div>
            </div>
          </Panel>

          <Panel title="Data source" description="LinkedIn phrase search and comment retrieval are not available through a public API.">
            <div className="grid gap-px bg-border sm:grid-cols-2">
              <SourceChoice value="authorized-provider" selected={source} onSelect={setSource} icon={Globe2} title="Authorised provider" status="Not connected" detail="Use only after an approved provider is configured." />
              <SourceChoice value="linkedin-urls" selected={source} onSelect={setSource} icon={Link2} title="LinkedIn post URLs" status="Reference only" detail="URLs do not retrieve post contents or comments." />
              <SourceChoice value="uploaded-dataset" selected={source} onSelect={setSource} icon={Upload} title="Uploaded dataset" status={uploadedFileName ? "File loaded" : "CSV or JSON"} detail="Import permitted records with their post links." />
              <SourceChoice value="demo-dataset" selected={source} onSelect={setSource} icon={FileJson2} title="Demo dataset" status="No sample installed" detail="No example people or posts are generated." />
            </div>
            {source === "linkedin-urls" ? (
              <div className="space-y-2 border-t border-border p-5 sm:p-6">
                <label htmlFor="post-urls" className="text-sm font-medium text-foreground">Post URLs</label>
                <Textarea id="post-urls" className="min-h-28" placeholder="https://www.linkedin.com/posts/..." value={urlText} onChange={(event) => setUrlText(event.target.value)} />
                <p className="text-xs text-muted-foreground">{urlLines.length} URL{urlLines.length === 1 ? "" : "s"} entered. This app will save these links only; it will not open or scrape them.</p>
              </div>
            ) : null}
            {source === "uploaded-dataset" ? (
              <div className="flex flex-col gap-4 border-t border-border p-5 sm:p-6">
                <div className="flex flex-wrap items-center gap-3">
                  <Button asChild variant="outline"><label className="cursor-pointer"><Upload />Choose CSV or JSON<input className="sr-only" type="file" accept=".csv,.json,text/csv,application/json" onChange={(event) => void handleUpload(event)} /></label></Button>
                  <Button type="button" variant="ghost" onClick={downloadTemplate}><Download />Download blank CSV template</Button>
                </div>
                <p className="text-xs leading-5 text-muted-foreground">Uploads are read in this browser session only. Include a post URL and commenter profile link or supplied commenter ID to preserve relationships.</p>
                {uploadedFileName ? <div className="flex items-start gap-2 rounded-md border border-success/20 bg-success/10 p-3 text-sm text-success"><Check className="mt-0.5 size-4 shrink-0" /><span className="break-all">{notice || `${uploadedFileName} · ${uploadedData?.posts.length ?? 0} posts · ${uploadedData?.commenters.length ?? 0} profiles`}</span></div> : null}
              </div>
            ) : null}
          </Panel>
          {error ? <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap items-center gap-3"><Button type="submit" size="lg" disabled={busy}><Sparkles />Start discovery</Button><span className="text-xs text-muted-foreground">No source data is invented or retrieved without permission.</span></div>
        </div>

        <aside className="space-y-5">
          <section className="rounded-lg border border-border bg-card p-5 sm:p-6">
            <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-success" /><h2 className="font-display text-base font-semibold">Access boundaries</h2></div>
            <ul className="mt-4 space-y-3 text-sm leading-6 text-muted-foreground">
              <li className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-success" />Only authorised providers or user-supplied data.</li>
              <li className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-success" />URLs are not treated as retrieved content.</li>
              <li className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-success" />Unavailable profile facts stay unavailable.</li>
            </ul>
          </section>
          <section className="rounded-lg border border-brand/20 bg-brand/5 p-5 sm:p-6">
            <div className="flex gap-3"><Info className="mt-0.5 size-5 shrink-0 text-brand" /><div><h2 className="text-sm font-semibold text-foreground">Analysis and ranking</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">This workspace displays analysis and scores supplied with your file. It does not claim an AI model has analysed profiles until an analysis service is connected.</p></div></div>
          </section>
          <div className="rounded-lg border border-border bg-card p-5"><p className="text-xs font-semibold uppercase text-muted-foreground">Selected source</p><p className="mt-2 font-display text-lg font-semibold">{sourceName(source)}</p><p className="mt-1 text-sm text-muted-foreground">{source === "uploaded-dataset" ? uploadedFileName ?? "No file loaded" : source === "linkedin-urls" ? `${urlLines.length} link${urlLines.length === 1 ? "" : "s"} for reference` : source === "authorized-provider" ? "Connection required" : "No verified sample data"}</p></div>
        </aside>
      </form>
    </>
  );
}

function SourceChoice({ value, selected, onSelect, icon: Icon, title, status, detail }: { value: SourceType; selected: SourceType; onSelect: (value: SourceType) => void; icon: LucideIcon; title: string; status: string; detail: string }) {
  const active = selected === value;
  return (
    <label className={`flex min-h-[122px] cursor-pointer gap-3 bg-card p-4 transition-colors sm:p-5 ${active ? "ring-2 ring-inset ring-brand" : "hover:bg-muted/50"}`}>
      <input className="sr-only" type="radio" name="source" value={value} checked={active} onChange={() => onSelect(value)} />
      <span className={`grid size-10 shrink-0 place-items-center rounded-md ${active ? "bg-brand text-primary-foreground" : "bg-muted text-muted-foreground"}`}><Icon className="size-5" /></span>
      <span className="min-w-0"><span className="flex flex-wrap items-center gap-2 font-semibold text-foreground">{title}<span className="text-[11px] font-medium text-muted-foreground">{status}</span></span><span className="mt-1 block text-xs leading-5 text-muted-foreground">{detail}</span></span>
    </label>
  );
}

function ResultsPage() {
  const { activeRun, uploadedData } = useDiscoveryStore();
  const data = currentDataset(activeRun, uploadedData);
  const [tab, setTab] = useState<"posts" | "profiles">("posts");
  return (
    <>
      <PageIntro page="results" description="Review the source records, workflow status, and exact post-to-profile links from the selected run." action={<Button asChild variant="outline"><Link to="/exports"><Download />Export data</Link></Button>} />
      {activeRun ? <RunSummary run={activeRun} /> : null}
      {data ? (
        <div className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-md border border-border bg-card p-1" role="tablist" aria-label="Discovery result types">
              <Button role="tab" aria-selected={tab === "posts"} variant={tab === "posts" ? "default" : "ghost"} size="sm" onClick={() => setTab("posts")}>Posts <span className="ml-1 opacity-70">{data.posts.length}</span></Button>
              <Button role="tab" aria-selected={tab === "profiles"} variant={tab === "profiles" ? "default" : "ghost"} size="sm" onClick={() => setTab("profiles")}>Commenters <span className="ml-1 opacity-70">{data.commenters.length}</span></Button>
            </div>
            <p className="text-xs text-muted-foreground">Source facts only · {data.relationships.length} post-to-profile links</p>
          </div>
          {tab === "posts" ? <PostCollection data={data} /> : <ProfileDirectory data={data} showScores />}
        </div>
      ) : (
        <section className="mt-6 rounded-lg border border-border bg-card"><EmptyState icon={Layers3} title={activeRun ? "No source records in this run" : "No discovery results yet"} detail={activeRun?.note ?? "Start a discovery with an uploaded dataset or review the supported sources."} action={<Button asChild variant="outline"><Link to="/discovery"><Plus />New discovery</Link></Button>} /></section>
      )}
    </>
  );
}

function RunSummary({ run }: { run: DiscoveryRun }) {
  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4 sm:px-6">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-3"><h2 className="font-display text-lg font-semibold">{run.phrase}</h2><StatusPill status={run.status} /></div><p className="mt-1 text-sm text-muted-foreground">{sourceName(run.source)} · started {formatDate(run.createdAt)}</p></div>
        <div className="flex gap-5 text-sm"><div><p className="text-xs text-muted-foreground">Posts</p><p className="mt-1 font-semibold">{run.postsCount}</p></div><div><p className="text-xs text-muted-foreground">Profiles</p><p className="mt-1 font-semibold">{run.commentersCount}</p></div><div><p className="text-xs text-muted-foreground">Post links</p><p className="mt-1 font-semibold">{run.relationshipCount}</p></div></div>
      </div>
      <div className="border-t border-border bg-muted/30 px-5 py-3 sm:px-6"><p className="flex items-start gap-2 text-sm text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0 text-brand" />{run.note}</p></div>
      <WorkflowRail run={run} />
    </section>
  );
}

function PostCollection({ data }: { data: DiscoveryDataset }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const result = data.posts.filter((post) => !needle || [post.snippet, post.author, post.phrase, post.url].some((value) => value?.toLowerCase().includes(needle)));
    return result.sort((a, b) => {
      if (sort === "oldest") return (a.publishedAt ?? "").localeCompare(b.publishedAt ?? "");
      if (sort === "newest") return (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");
      return (a.author ?? "").localeCompare(b.author ?? "");
    });
  }, [data.posts, query, sort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <Panel title="Discovered posts" description={`${filtered.length} of ${data.posts.length} supplied posts`} action={<div className="flex flex-wrap items-center gap-2"><Select value={sort} onValueChange={(value) => setSort(value)}><SelectTrigger className="w-[145px]" aria-label="Sort posts"><ArrowUpDown className="mr-2 size-4" /><SelectValue /></SelectTrigger><SelectContent><SelectItem value="newest">Newest first</SelectItem><SelectItem value="oldest">Oldest first</SelectItem><SelectItem value="author">Author A–Z</SelectItem></SelectContent></Select><SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} label="Search posts" />
    </div>}>
      {data.posts.length === 0 ? <EmptyState icon={FileText} title="No posts in this dataset" detail="Posts appear when a permitted source file includes post records." /> : filtered.length === 0 ? <EmptyState icon={Search} title="No matching posts" detail="Try another search phrase." /> : (
        <Table>
          <TableHeader><TableRow><TableHead className="min-w-[310px]">Post</TableHead><TableHead>Author / date</TableHead><TableHead>Commenters</TableHead><TableHead>Source</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>{visible.map((post) => <PostRow key={post.id} post={post} data={data} />)}</TableBody>
        </Table>
      )}
      {filtered.length > pageSize ? <Pagination page={safePage} pageCount={pageCount} onChange={setPage} /> : null}
    </Panel>
  );
}

function PostRow({ post, data }: { post: DiscoveryPost; data: DiscoveryDataset }) {
  const commenters = relationshipsForPost(data, post.id);
  return (
    <TableRow>
      <TableCell className="max-w-[420px] whitespace-normal"><div className="space-y-1.5"><p className="line-clamp-2 font-medium text-foreground">{display(post.snippet)}</p><div className="text-xs">{linkedInAnchor(post.url, post.url ?? "LinkedIn post")}</div></div></TableCell>
      <TableCell className="min-w-[150px]"><p className="text-sm font-medium text-foreground">{display(post.author)}</p><p className="mt-1 text-xs text-muted-foreground">{formatDate(post.publishedAt)}</p></TableCell>
      <TableCell><span className="inline-flex items-center gap-1.5 text-sm"><UsersRound className="size-4 text-muted-foreground" />{commenters.length}</span></TableCell>
      <TableCell className="text-sm text-muted-foreground">{display(post.source)}</TableCell>
      <TableCell><StatusPill status={commenters.length > 0 ? "completed" : "partial"} label={commenters.length > 0 ? "Linked" : "No links supplied"} /></TableCell>
    </TableRow>
  );
}

function ProfileDirectory({ data, showScores = false, selectable = false, selectedIds = [], onToggle }: { data: DiscoveryDataset; showScores?: boolean; selectable?: boolean; selectedIds?: string[]; onToggle?: (id: string, checked: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [relevance, setRelevance] = useState("all");
  const [sort, setSort] = useState("score");
  const [page, setPage] = useState(1);
  const [profile, setProfile] = useState<DiscoveryCommenter | null>(null);
  const pageSize = 8;
  const sorted = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const result = data.commenters.filter((person) => {
      const matchesText = !needle || [person.name, person.currentRole, person.organization, person.location, person.profileUrl, person.rationale, ...person.indicators].some((value) => value?.toLowerCase().includes(needle));
      const matchesCategory = category === "all" || person.indicators.some((indicator) => indicator.toLowerCase().includes(category.toLowerCase()));
      const matchesRelevance = relevance === "all" || scoreBand(person.relevanceScore) === relevance;
      return matchesText && matchesCategory && matchesRelevance;
    });
    return result.sort((a, b) => {
      if (sort === "name") return (a.name ?? "").localeCompare(b.name ?? "");
      if (sort === "organization") return (a.organization ?? "").localeCompare(b.organization ?? "");
      return (b.relevanceScore ?? -1) - (a.relevanceScore ?? -1);
    });
  }, [data.commenters, query, category, relevance, sort]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visible = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <>
      <Panel title="Commenter directory" description={`${sorted.length} of ${data.commenters.length} supplied profile records`} action={<div className="flex flex-wrap items-center gap-2"><SearchField value={query} onChange={(value) => { setQuery(value); setPage(1); }} label="Search profiles" /><Select value={category} onValueChange={(value) => { setCategory(value); setPage(1); }}><SelectTrigger className="w-[180px]" aria-label="Filter by professional category"><ListFilter className="mr-2 size-4" /><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All categories</SelectItem>{INDICATOR_FILTERS.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select><Select value={relevance} onValueChange={(value) => { setRelevance(value); setPage(1); }}><SelectTrigger className="w-[150px]" aria-label="Filter by relevance"><Target className="mr-2 size-4" /><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All scores</SelectItem><SelectItem value="high">High · 75+</SelectItem><SelectItem value="medium">Medium · 50–74</SelectItem><SelectItem value="low">Low · under 50</SelectItem><SelectItem value="unavailable">Unavailable</SelectItem></SelectContent></Select><Select value={sort} onValueChange={setSort}><SelectTrigger className="w-[145px]" aria-label="Sort profiles"><ArrowUpDown className="mr-2 size-4" /><SelectValue /></SelectTrigger><SelectContent><SelectItem value="score">Score, high to low</SelectItem><SelectItem value="name">Name A–Z</SelectItem><SelectItem value="organization">Organisation A–Z</SelectItem></SelectContent></Select></div>}>
        {data.commenters.length === 0 ? <EmptyState icon={UsersRound} title="No commenter records" detail="Profiles appear when a permitted source file includes commenter information." /> : sorted.length === 0 ? <EmptyState icon={Search} title="No matching profiles" detail="Change the search or filters to see more records." /> : (
          <Table>
            <TableHeader><TableRow>{selectable ? <TableHead><span className="sr-only">Select</span></TableHead> : null}{showScores ? <TableHead>Rank</TableHead> : null}<TableHead className="min-w-[220px]">Profile</TableHead><TableHead className="min-w-[150px]">Current role</TableHead><TableHead className="min-w-[150px]">Organisation</TableHead><TableHead>Location</TableHead><TableHead>Indicators</TableHead><TableHead>Posts</TableHead>{showScores ? <TableHead>Score</TableHead> : null}<TableHead><span className="sr-only">Details</span></TableHead></TableRow></TableHeader>
            <TableBody>{visible.map((person, index) => {
              const related = postsForCommenter(data, person.id);
              return <TableRow key={person.id}>
                {selectable ? <TableCell><Checkbox aria-label={`Select ${display(person.name)}`} checked={selectedIds.includes(person.id)} onCheckedChange={(checked) => onToggle?.(person.id, checked === true)} /></TableCell> : null}
                {showScores ? <TableCell className="text-muted-foreground">{(safePage - 1) * pageSize + index + 1}</TableCell> : null}
                <TableCell><div className="flex min-w-0 items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand/10 text-xs font-semibold text-brand">{initials(person.name)}</span><div className="min-w-0"><p className="truncate font-medium text-foreground">{display(person.name)}</p><p className="max-w-[200px] truncate text-xs">{linkedInAnchor(person.profileUrl, person.profileUrl ?? "Profile link")}</p></div></div></TableCell>
                <TableCell className="text-sm">{display(person.currentRole)}</TableCell><TableCell className="text-sm">{display(person.organization)}</TableCell><TableCell className="text-sm">{display(person.location)}</TableCell>
                <TableCell className="max-w-[190px] whitespace-normal">{person.indicators.length ? <div className="flex flex-wrap gap-1.5">{person.indicators.slice(0, 2).map((indicator) => <span key={indicator} className="rounded bg-brand/8 px-2 py-1 text-[11px] text-brand">{indicator}</span>)}{person.indicators.length > 2 ? <span className="text-xs text-muted-foreground">+{person.indicators.length - 2}</span> : null}</div> : <span className="text-xs text-muted-foreground">Not available</span>}</TableCell>
                <TableCell><span className="inline-flex items-center gap-1.5 text-sm"><Link2 className="size-3.5 text-muted-foreground" />{related.length}</span></TableCell>
                {showScores ? <TableCell><ScoreValue score={person.relevanceScore} /></TableCell> : null}
                <TableCell><Button variant="outline" size="sm" onClick={() => setProfile(person)}>View</Button></TableCell>
              </TableRow>;
            })}</TableBody>
          </Table>
        )}
        {sorted.length > pageSize ? <Pagination page={safePage} pageCount={pageCount} onChange={setPage} /> : null}
      </Panel>
      <ProfileDrawer person={profile} data={data} onClose={() => setProfile(null)} />
    </>
  );
}

function ScoreValue({ score }: { score: number | null }) {
  if (score === null) return <span className="text-xs text-muted-foreground">Not available</span>;
  const band = scoreBand(score);
  const style = band === "high" ? "text-success" : band === "medium" ? "text-warning-foreground" : "text-muted-foreground";
  return <span className={`inline-flex items-center gap-2 font-semibold ${style}`}><span className="grid size-8 place-items-center rounded-full border border-current text-xs">{score}</span><span className="sr-only">{band} relevance</span></span>;
}

function ProfileDrawer({ person, data, onClose }: { person: DiscoveryCommenter | null; data: DiscoveryDataset; onClose: () => void }) {
  const relatedPosts = person ? postsForCommenter(data, person.id) : [];
  return (
    <Sheet open={person !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="w-[min(92vw,540px)] overflow-y-auto sm:max-w-[540px]">
        {person ? <>
          <SheetHeader className="pr-8 text-left"><p className="text-xs font-semibold uppercase text-brand">Profile evidence</p><SheetTitle className="font-display text-xl">{display(person.name)}</SheetTitle><SheetDescription>{linkedInAnchor(person.profileUrl, person.profileUrl ?? "Profile URL")}</SheetDescription></SheetHeader>
          <div className="mt-6 space-y-6">
            <div className="grid gap-3 sm:grid-cols-2">{[["Current role", person.currentRole], ["Organisation", person.organization], ["Location", person.location], ["Evidence strength", person.confidence]].map(([label, value]) => <div key={label} className="border-b border-border pb-3"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-1 text-sm text-foreground">{display(value)}</p></div>)}</div>
            <section><div className="flex items-center gap-2"><BriefcaseBusiness className="size-4 text-brand" /><h3 className="text-sm font-semibold">School ecosystem indicators</h3></div>{person.indicators.length ? <div className="mt-3 flex flex-wrap gap-2">{person.indicators.map((indicator) => <span key={indicator} className="rounded-md border border-brand/20 bg-brand/5 px-2.5 py-1.5 text-xs text-brand">{indicator}</span>)}</div> : <p className="mt-3 text-sm text-muted-foreground">Not available</p>}</section>
            <section className="rounded-md border border-border bg-muted/30 p-4"><div className="flex items-center gap-2"><Sparkles className="size-4 text-brand" /><h3 className="text-sm font-semibold">Source-provided assessment</h3></div><div className="mt-4 flex items-center justify-between gap-3"><span className="text-sm text-muted-foreground">Relevance score</span><ScoreValue score={person.relevanceScore} /></div><p className="mt-3 text-sm leading-6 text-foreground">{display(person.rationale)}</p><p className="mt-3 text-xs leading-5 text-muted-foreground">This assessment is displayed as supplied. No model-generated interpretation is claimed.</p></section>
            <section><div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-semibold">Associated posts</h3><p className="mt-1 text-xs text-muted-foreground">Every supplied post linked to this profile.</p></div><span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">{relatedPosts.length}</span></div>{relatedPosts.length ? <div className="mt-3 divide-y divide-border border-y border-border">{relatedPosts.map((post) => <div key={post.id} className="py-3"><p className="line-clamp-2 text-sm text-foreground">{display(post.snippet)}</p><div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground"><span>{formatDate(post.publishedAt)}</span>{linkedInAnchor(post.url, "Open source post")}</div></div>)}</div> : <p className="mt-3 text-sm text-muted-foreground">No post relationship was supplied.</p>}</section>
          </div>
        </> : null}
      </SheetContent>
    </Sheet>
  );
}

function RankedPage() {
  const { activeRun, uploadedData } = useDiscoveryStore();
  const data = currentDataset(activeRun, uploadedData);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const toggle = (id: string, checked: boolean) => setSelectedIds((ids) => checked ? [...new Set([...ids, id])].slice(0, 3) : ids.filter((entry) => entry !== id));
  const selected = data?.commenters.filter((person) => selectedIds.includes(person.id)) ?? [];
  return (
    <>
      <PageIntro page="ranked" description="Profiles are ordered by scores already present in the supplied dataset. No missing score is inferred." action={<Button variant="outline" disabled={selected.length < 2} onClick={() => setCompare((value) => !value)}><GitCompareArrows />{compare ? "Close comparison" : `Compare ${selected.length || "profiles"}`}</Button>} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-brand/20 bg-brand/5 px-4 py-3"><p className="flex items-center gap-2 text-sm text-muted-foreground"><Info className="size-4 text-brand" />High 75+ · Medium 50–74 · Low under 50 · Unavailable is not ranked</p><span className="text-xs text-muted-foreground">Select up to 3 profiles to compare</span></div>
      {compare && selected.length >= 2 ? <ComparisonView people={selected} data={data} /> : null}
      {data ? <ProfileDirectory key={activeRun?.id ?? "upload"} data={data} showScores selectable selectedIds={selectedIds} onToggle={toggle} /> : <section className="rounded-lg border border-border bg-card"><EmptyState icon={Target} title="No ranked profiles" detail="Upload source records with a score and evidence before reviewing rankings." action={<Button asChild variant="outline"><Link to="/discovery"><Plus />New discovery</Link></Button>} /></section>}
    </>
  );
}

function ComparisonView({ people, data }: { people: DiscoveryCommenter[]; data: DiscoveryDataset | null }) {
  const rows: { label: string; value: (person: DiscoveryCommenter) => ReactNode }[] = [
    { label: "Current role", value: (person) => display(person.currentRole) },
    { label: "Organisation", value: (person) => display(person.organization) },
    { label: "Location", value: (person) => display(person.location) },
    { label: "School indicators", value: (person) => person.indicators.length ? person.indicators.join(", ") : "Not available" },
    { label: "Relevance score", value: (person) => person.relevanceScore === null ? "Not available" : `${person.relevanceScore} / 100` },
    { label: "Evidence strength", value: (person) => display(person.confidence) },
    { label: "Assessment", value: (person) => display(person.rationale) },
    { label: "Associated posts", value: (person) => data ? String(postsForCommenter(data, person.id).length) : "Not available" },
  ];
  return (
    <section className="mb-6 overflow-hidden rounded-lg border border-border bg-card">
      <div className="border-b border-border px-5 py-4"><h2 className="font-display text-base font-semibold">Profile comparison</h2><p className="mt-1 text-sm text-muted-foreground">Compare only supplied source facts and assessments.</p></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm"><thead><tr className="border-b border-border"><th className="w-40 px-4 py-3 text-left text-xs font-medium text-muted-foreground">Attribute</th>{people.map((person) => <th key={person.id} className="min-w-52 px-4 py-3 text-left font-semibold">{display(person.name)}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.label} className="border-b border-border last:border-0"><th className="px-4 py-3 text-left align-top text-xs font-medium text-muted-foreground">{row.label}</th>{people.map((person) => <td key={person.id} className="px-4 py-3 align-top leading-6">{row.value(person)}</td>)}</tr>)}</tbody></table></div>
    </section>
  );
}

function PostsPage() {
  const { activeRun, uploadedData } = useDiscoveryStore();
  const data = currentDataset(activeRun, uploadedData);
  return <><PageIntro page="posts" description="Browse source posts and inspect how many commenter relationships were supplied for each one." action={<Button asChild variant="outline"><Link to="/discovery"><Plus />New discovery</Link></Button>} />{data ? <PostCollection data={data} /> : <section className="rounded-lg border border-border bg-card"><EmptyState icon={BookOpen} title="Your post library is empty" detail="Posts from a permitted uploaded dataset will appear here." action={<Button asChild variant="outline"><Link to="/discovery"><Upload />Add source data</Link></Button>} /></section>}</>;
}

function HistoryPage() {
  const { runs } = useDiscoveryStore();
  return <><PageIntro page="history" description="Discovery history is kept in this tab's memory and cleared when you delete session data or refresh." action={<Button asChild><Link to="/discovery"><Plus />New discovery</Link></Button>} /><Panel title="Discovery runs" description={`${runs.length} run${runs.length === 1 ? "" : "s"} in this session`}>{runs.length ? <RunTable runs={discoveryService.getHistory(runs)} /> : <EmptyState icon={Clock3} title="No previous searches" detail="Searches appear here after you start a discovery." action={<Button asChild variant="outline"><Link to="/discovery"><Plus />Start discovery</Link></Button>} />}</Panel></>;
}

function SourcesPage() {
  const { uploadedData, uploadedFileName } = useDiscoveryStore();
  const sources: { title: string; description: string; state: string; detail: string; icon: LucideIcon; action: ReactNode }[] = [
    { title: "Authorised provider", description: "Official or licensed access for post search and comment retrieval.", state: "Not connected", detail: "No provider configuration is present. LinkedIn access has not been attempted.", icon: Globe2, action: <Button asChild variant="outline" size="sm"><Link to="/discovery">Review source options <ChevronRight /></Link></Button> },
    { title: "User-supplied LinkedIn URLs", description: "References to posts supplied by your team.", state: "Reference only", detail: "A URL alone does not provide post content or commenter records.", icon: Link2, action: <Button asChild variant="outline" size="sm"><Link to="/discovery">Add post URLs <ChevronRight /></Link></Button> },
    { title: "Uploaded dataset", description: "CSV relationship rows or JSON records supplied by your team.", state: uploadedFileName ? "Loaded in session" : "No file loaded", detail: uploadedFileName ? `${uploadedFileName} · ${uploadedData?.posts.length ?? 0} posts · ${uploadedData?.commenters.length ?? 0} profiles` : "No uploaded records are stored in this session.", icon: Upload, action: <Button asChild variant="outline" size="sm"><Link to="/discovery">Upload a dataset <ChevronRight /></Link></Button> },
    { title: "Demo dataset", description: "A clearly labelled test set, if provided by the project owner.", state: "Not installed", detail: "No sample people or posts are included in this workspace.", icon: FileJson2, action: <Button asChild variant="ghost" size="sm"><Link to="/settings">Privacy details <ChevronRight /></Link></Button> },
  ];
  return <><PageIntro page="sources" description="Review source capabilities and their current status. No provider is shown as connected unless a real connection exists." /><div className="divide-y divide-border border-y border-border">{sources.map((source) => <section key={source.title} className="grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"><div className="flex gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-md bg-brand/10 text-brand"><source.icon className="size-5" /></span><div><div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-base font-semibold">{source.title}</h2><StatusPill status={source.state === "Loaded in session" ? "completed" : "blocked"} label={source.state} /></div><p className="mt-1 text-sm text-muted-foreground">{source.description}</p><p className="mt-2 text-xs text-muted-foreground">{source.detail}</p></div></div><div className="sm:justify-self-end">{source.action}</div></section>)}</div><div className="mt-6 rounded-lg border border-warning/25 bg-warning/10 p-4"><p className="flex items-start gap-2 text-sm leading-6 text-warning-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0" />Use only permitted data. Do not bypass authentication, access controls, or platform limits.</p></div></>;
}

function ExportsPage() {
  const { activeRun, uploadedData } = useDiscoveryStore();
  const data = currentDataset(activeRun, uploadedData);
  const [includePosts, setIncludePosts] = useState(true);
  const [includeProfiles, setIncludeProfiles] = useState(true);
  const [includeRelationships, setIncludeRelationships] = useState(true);
  const [exportMessage, setExportMessage] = useState("");
  const exportData = useMemo(() => {
    if (!data) return null;
    const relationships = includeRelationships ? data.relationships : [];
    const postIds = new Set(relationships.map((entry) => entry.postId));
    const commenterIds = new Set(relationships.map((entry) => entry.commenterId));
    const posts = data.posts.filter((post) => includePosts || postIds.has(post.id));
    const commenters = data.commenters.filter((person) => includeProfiles || commenterIds.has(person.id));
    return {
      posts,
      commenters,
      relationships: relationships.filter((entry) => posts.some((post) => post.id === entry.postId) && commenters.some((person) => person.id === entry.commenterId)),
    };
  }, [data, includePosts, includeProfiles, includeRelationships]);

  function exportFile(format: "csv" | "json") {
    if (!exportData) return;
    const contents = format === "json" ? discoveryService.exportJson(exportData) : discoveryService.exportCsv(exportData);
    const extension = format;
    const phrase = (activeRun?.phrase ?? DEFAULT_PHRASE).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    downloadFile(contents, `edxso-discovery-${phrase || "results"}.${extension}`, format === "json" ? "application/json;charset=utf-8" : "text/csv;charset=utf-8");
    setExportMessage(`${format.toUpperCase()} export downloaded · ${exportData.posts.length} posts · ${exportData.commenters.length} profiles · ${exportData.relationships.length} post links`);
  }

  return (
    <>
      <PageIntro page="exports" description="Export supplied records in CSV or JSON while keeping post-to-profile traceability intact." />
      {data && exportData ? <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel title="Choose export contents" description="Linked records are included whenever their relationship is selected.">
          <div className="divide-y divide-border px-5 sm:px-6">
            <ExportToggle checked={includePosts} onChange={setIncludePosts} title="Posts" detail={`${data.posts.length} source post records`} icon={FileText} />
            <ExportToggle checked={includeProfiles} onChange={setIncludeProfiles} title="Profiles" detail={`${data.commenters.length} supplied commenter records`} icon={UsersRound} />
            <ExportToggle checked={includeRelationships} onChange={setIncludeRelationships} title="Post-to-profile links" detail={`${data.relationships.length} traceable relationships`} icon={Link2} />
          </div>
          <div className="border-t border-border bg-muted/30 px-5 py-4 sm:px-6"><p className="text-xs leading-5 text-muted-foreground">The JSON export uses separate posts, commenters, and relationships arrays. The CSV export writes one row per relationship and retains standalone records.</p></div>
        </Panel>
        <section className="rounded-lg border border-border bg-card p-5 sm:p-6"><p className="text-xs font-semibold uppercase text-muted-foreground">Export preview</p><h2 className="mt-2 font-display text-xl font-semibold">{exportData.posts.length + exportData.commenters.length} records</h2><div className="mt-4 space-y-2 text-sm"><p className="flex justify-between gap-3"><span className="text-muted-foreground">Posts</span><span className="font-medium">{exportData.posts.length}</span></p><p className="flex justify-between gap-3"><span className="text-muted-foreground">Profiles</span><span className="font-medium">{exportData.commenters.length}</span></p><p className="flex justify-between gap-3"><span className="text-muted-foreground">Relationships</span><span className="font-medium">{exportData.relationships.length}</span></p></div><div className="mt-6 grid gap-2 sm:grid-cols-2 xl:grid-cols-1"><Button onClick={() => exportFile("csv")}><Download />Download CSV</Button><Button variant="outline" onClick={() => exportFile("json")}><FileJson2 />Download JSON</Button></div>{exportMessage ? <p role="status" className="mt-4 rounded-md bg-success/10 px-3 py-2 text-xs leading-5 text-success">{exportMessage}</p> : null}</section>
      </div> : <section className="rounded-lg border border-border bg-card"><EmptyState icon={Download} title="Nothing to export yet" detail="Start a discovery with a user-supplied dataset to create traceable results." action={<Button asChild variant="outline"><Link to="/discovery"><Plus />New discovery</Link></Button>} /></section>}
    </>
  );
}

function ExportToggle({ checked, onChange, title, detail, icon: Icon }: { checked: boolean; onChange: (value: boolean) => void; title: string; detail: string; icon: LucideIcon }) {
  return <label className="flex cursor-pointer items-center gap-3 py-4"><Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} /><span className="grid size-9 place-items-center rounded-md bg-muted text-muted-foreground"><Icon className="size-4" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{title}</span><span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span></span></label>;
}

function SettingsPage() {
  const { clearSession, runs, uploadedFileName } = useDiscoveryStore();
  const [confirmClear, setConfirmClear] = useState(false);
  const [cleared, setCleared] = useState(false);
  return (
    <>
      <PageIntro page="settings" description="Control the data held by this workspace and review how imported personal information is handled." />
      <div className="max-w-4xl divide-y divide-border border-y border-border">
        <section className="grid gap-4 py-5 sm:grid-cols-[220px_minmax(0,1fr)]"><div><h2 className="font-display text-base font-semibold">Data retention</h2><p className="mt-1 text-xs text-muted-foreground">Current workspace behavior</p></div><div><p className="text-sm font-medium">Browser session only</p><p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">Imported records and run history stay in memory while this tab is open. Refreshing the page clears them; no account or database is connected.</p></div></section>
        <section className="grid gap-4 py-5 sm:grid-cols-[220px_minmax(0,1fr)]"><div><h2 className="font-display text-base font-semibold">Privacy and source use</h2><p className="mt-1 text-xs text-muted-foreground">Personal data controls</p></div><div><p className="text-sm leading-6 text-muted-foreground">Use only data you are permitted to process. Keep only the professional context needed for outreach, and follow applicable consent and retention requirements. Missing profile facts are shown as unavailable.</p><Button asChild variant="outline" size="sm" className="mt-3"><Link to="/sources"><ShieldCheck />Review source status</Link></Button></div></section>
        <section className="grid gap-4 py-5 sm:grid-cols-[220px_minmax(0,1fr)]"><div><h2 className="font-display text-base font-semibold">Analysis settings</h2><p className="mt-1 text-xs text-muted-foreground">Model connection</p></div><div><div className="flex items-center gap-2"><StatusPill status="blocked" label="Not configured" /></div><p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">Analysis fields and relevance scores are displayed only when supplied in an uploaded dataset. This workspace does not call an AI model.</p></div></section>
        <section className="grid gap-4 py-5 sm:grid-cols-[220px_minmax(0,1fr)]"><div><h2 className="font-display text-base font-semibold">Delete session data</h2><p className="mt-1 text-xs text-muted-foreground">Clear imported records and history</p></div><div><p className="text-sm text-muted-foreground">{runs.length} discovery runs{uploadedFileName ? ` · ${uploadedFileName}` : ""}</p><Button variant="destructive" className="mt-3" onClick={() => setConfirmClear(true)} disabled={runs.length === 0 && !uploadedFileName}><Trash2 />Delete session data</Button>{cleared ? <p role="status" className="mt-2 text-sm text-success">Session data cleared.</p> : null}</div></section>
      </div>
      <ConfirmClear open={confirmClear} onOpenChange={setConfirmClear} onConfirm={() => { clearSession(); setConfirmClear(false); setCleared(true); }} />
    </>
  );
}

function ConfirmClear({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto w-full max-w-xl rounded-t-lg">
        <SheetHeader className="text-left"><SheetTitle>Delete session data?</SheetTitle><SheetDescription>This removes imported records and run history from this open workspace. It cannot be undone.</SheetDescription></SheetHeader>
        <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => onOpenChange(false)}>Keep data</Button><Button variant="destructive" onClick={onConfirm}><Trash2 />Delete all session data</Button></div>
      </SheetContent>
    </Sheet>
  );
}

function SearchField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return <div className="relative w-full sm:w-[210px]"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" aria-label={label} placeholder="Search" value={value} onChange={(event) => onChange(event.target.value)} /></div>;
}

function Pagination({ page, pageCount, onChange }: { page: number; pageCount: number; onChange: (page: number) => void }) {
  return <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3"><p className="text-xs text-muted-foreground">Page {page} of {pageCount}</p><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page <= 1} aria-label="Previous page" onClick={() => onChange(Math.max(1, page - 1))}><ChevronLeft />Previous</Button><Button variant="outline" size="sm" disabled={page >= pageCount} aria-label="Next page" onClick={() => onChange(Math.min(pageCount, page + 1))}>Next<ChevronRight /></Button></div></div>;
}

function initials(name: string | null): string {
  if (!name) return "NA";
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
}

function downloadFile(contents: string, filename: string, type: string) {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}