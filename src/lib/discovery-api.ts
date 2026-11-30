import {
  DEFAULT_PHRASE,
  WORKFLOW_STAGES,
  type DiscoveryDataset,
  type DiscoveryRun,
  type SourceType,
  type StageStatus,
  type WorkflowStage,
} from "@/lib/discovery-model";

export interface CreateDiscoveryInput {
  phrase: string;
  source: SourceType;
  sourceUrls: string[];
  dataset: DiscoveryDataset | null;
  now?: string;
}

export interface DiscoveryService {
  createRun(input: CreateDiscoveryInput): DiscoveryRun;
  getRun(runId: string, runs: DiscoveryRun[]): DiscoveryRun | null;
  getHistory(runs: DiscoveryRun[]): DiscoveryRun[];
  exportJson(data: DiscoveryDataset): string;
  exportCsv(data: DiscoveryDataset): string;
}

function stage(
  id: string,
  label: string,
  status: StageStatus,
  detail: string,
): WorkflowStage {
  return { id, label, status, detail };
}

function createStages(source: SourceType, data: DiscoveryDataset | null): WorkflowStage[] {
  const posts = data?.posts.length ?? 0;
  const commenters = data?.commenters.length ?? 0;
  const relationships = data?.relationships.length ?? 0;
  const analyzed = data?.commenters.filter(
    (person) => person.relevanceScore !== null || person.rationale !== null || person.indicators.length > 0,
  ).length ?? 0;
  const ranked = data?.commenters.filter((person) => person.relevanceScore !== null).length ?? 0;
  const waitingForSource = source !== "uploaded-dataset";

  return [
    stage("phrase", WORKFLOW_STAGES[0], "completed", "Phrase saved"),
    stage(
      "posts",
      WORKFLOW_STAGES[1],
      waitingForSource ? "blocked" : posts > 0 ? "completed" : "pending",
      waitingForSource
        ? "No authorised retrieval provider is configured"
        : `${posts} supplied post${posts === 1 ? "" : "s"}`,
    ),
    stage(
      "commenters",
      WORKFLOW_STAGES[2],
      waitingForSource ? "blocked" : relationships > 0 ? "completed" : posts > 0 ? "partial" : "pending",
      waitingForSource
        ? "Waiting for permitted source data"
        : `${commenters} profiles · ${relationships} post links`,
    ),
    stage(
      "analysis",
      WORKFLOW_STAGES[3],
      waitingForSource
        ? "blocked"
        : commenters > 0 && analyzed === commenters
          ? "completed"
          : analyzed > 0
            ? "partial"
            : "pending",
      waitingForSource
        ? "No analysis has been run"
        : `${analyzed} of ${commenters} profiles include supplied analysis fields`,
    ),
    stage(
      "ranking",
      WORKFLOW_STAGES[4],
      waitingForSource
        ? "blocked"
        : commenters > 0 && ranked === commenters
          ? "completed"
          : ranked > 0
            ? "partial"
            : "pending",
      waitingForSource
        ? "No profile scores are available"
        : `${ranked} of ${commenters} profiles include a supplied score`,
    ),
    stage(
      "results",
      WORKFLOW_STAGES[5],
      waitingForSource ? "pending" : posts > 0 || commenters > 0 ? "completed" : "pending",
      waitingForSource
        ? "Results appear after an authorised source is connected"
        : `${posts} posts · ${commenters} unique profile records`,
    ),
  ];
}

function csvCell(value: string | number | null): string {
  const text = value === null ? "" : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

export const discoveryService: DiscoveryService = {
  createRun(input) {
    const phrase = input.phrase.trim() || DEFAULT_PHRASE;
    const dataset = input.source === "uploaded-dataset" ? input.dataset : null;
    const stages = createStages(input.source, dataset);
    const postsCount = dataset?.posts.length ?? 0;
    const commentersCount = dataset?.commenters.length ?? 0;
    const relationshipCount = dataset?.relationships.length ?? 0;
    const hasData = postsCount > 0 || commentersCount > 0;
    const awaitingSource = input.source !== "uploaded-dataset";
    const status = awaitingSource ? "awaiting-source" : hasData ? "partial" : "awaiting-source";
    const sourceMessages: Record<SourceType, string> = {
      "authorized-provider": "No authorised provider is configured. No LinkedIn search or comment retrieval was attempted.",
      "linkedin-urls": "URLs were saved for reference only. LinkedIn content and commenters were not retrieved.",
      "uploaded-dataset": hasData
        ? "Results are limited to records in the user-supplied file. Missing facts remain unavailable."
        : "The supplied file contained no usable post or profile records.",
      "demo-dataset": "No verified test dataset is installed. No posts or profiles were generated.",
    };
    return {
      id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      phrase,
      source: input.source,
      status,
      createdAt: input.now ?? new Date().toISOString(),
      postsCount,
      commentersCount,
      relationshipCount,
      stages,
      data: dataset,
      sourceUrls: [...input.sourceUrls],
      note: sourceMessages[input.source],
    };
  },
  getRun(runId, runs) {
    return runs.find((run) => run.id === runId) ?? null;
  },
  getHistory(runs) {
    return [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  exportJson(data) {
    return JSON.stringify(
      {
        posts: data.posts,
        commenters: data.commenters,
        relationships: data.relationships,
      },
      null,
      2,
    );
  },
  exportCsv(data) {
    const header = [
      "recordType",
      "postId",
      "postUrl",
      "postAuthor",
      "postDate",
      "postSnippet",
      "commenterId",
      "commenterName",
      "profileUrl",
      "currentRole",
      "organization",
      "location",
      "indicators",
      "relevanceScore",
      "rationale",
      "confidence",
    ];
    const rows = [header.map(csvCell).join(",")];
    const posts = new Map(data.posts.map((post) => [post.id, post]));
    const commenters = new Map(data.commenters.map((person) => [person.id, person]));
    const linkedPosts = new Set<string>();

    for (const relationship of data.relationships) {
      const post = posts.get(relationship.postId);
      const person = commenters.get(relationship.commenterId);
      if (!post || !person) continue;
      linkedPosts.add(post.id);
      rows.push(
        [
          "relationship",
          post.id,
          post.url,
          post.author,
          post.publishedAt,
          post.snippet,
          person.id,
          person.name,
          person.profileUrl,
          person.currentRole,
          person.organization,
          person.location,
          person.indicators.join("; "),
          person.relevanceScore,
          person.rationale,
          person.confidence,
        ]
          .map(csvCell)
          .join(","),
      );
    }

    for (const post of data.posts) {
      if (linkedPosts.has(post.id)) continue;
      rows.push(
        ["post", post.id, post.url, post.author, post.publishedAt, post.snippet, null, null, null, null, null, null, null, null, null, null]
          .map(csvCell)
          .join(","),
      );
    }

    for (const person of data.commenters) {
      if (data.relationships.some((relationship) => relationship.commenterId === person.id)) continue;
      rows.push(
        ["commenter", null, null, null, null, null, person.id, person.name, person.profileUrl, person.currentRole, person.organization, person.location, person.indicators.join("; "), person.relevanceScore, person.rationale, person.confidence]
          .map(csvCell)
          .join(","),
      );
    }
    return rows.join("\r\n");
  },
};