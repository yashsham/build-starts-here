export type SourceType =
  "authorized-provider" | "linkedin-urls" | "uploaded-dataset" | "demo-dataset";

export type StageStatus = "completed" | "partial" | "pending" | "blocked" | "running" | "failed";

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  stage: string;
  message: string;
  level: "info" | "success" | "warning" | "error";
}

export interface DiscoveryPost {
  id: string;
  url: string | null;
  author: string | null;
  publishedAt: string | null;
  snippet: string | null;
  phrase: string | null;
  source: string | null;
}

export interface DiscoveryCommenter {
  id: string;
  name: string | null;
  profileUrl: string | null;
  currentRole: string | null;
  organization: string | null;
  location: string | null;
  indicators: string[];
  relevanceScore: number | null;
  rationale: string | null;
  confidence: string | null;
}

export interface PostCommenterRelationship {
  postId: string;
  commenterId: string;
}

export interface DiscoveryDataset {
  posts: DiscoveryPost[];
  commenters: DiscoveryCommenter[];
  relationships: PostCommenterRelationship[];
}

export interface WorkflowStage {
  id: string;
  label: string;
  status: StageStatus;
  detail: string;
}

export interface DiscoveryRun {
  id: string;
  phrase: string;
  source: SourceType;
  status: "complete" | "partial" | "awaiting-source" | "running" | "failed";
  createdAt: string;
  postsCount: number;
  commentersCount: number;
  relationshipCount: number;
  stages: WorkflowStage[];
  data: DiscoveryDataset | null;
  sourceUrls: string[];
  note: string;
  logs?: ActivityLogEntry[];
}

export const DEFAULT_PHRASE = "K12 B2B Sales";

export const WORKFLOW_STAGES = [
  "Phrase Input",
  "Post Discovery",
  "Commenter Extraction",
  "AI Analysis",
  "Ranking",
  "Results",
] as const;

type DataObject = Record<string, unknown>;

function asObject(value: unknown): DataObject | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as DataObject;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      const entry = text(item);
      return entry ? [entry] : [];
    });
  }
  if (typeof value === "string") {
    return value
      .split(/[;|]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function score(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : null;
}

function normalizeUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function isLinkedInUrl(value: string, kind: "post" | "profile" = "post"): boolean {
  try {
    const url = new URL(value.trim());
    const hostname = url.hostname.toLowerCase();
    const isLinkedInHost = hostname === "linkedin.com" || hostname.endsWith(".linkedin.com");
    if (url.protocol !== "https:" || !isLinkedInHost) return false;
    return kind === "profile" ? /\/(in|pub)\//i.test(url.pathname) : url.pathname.length > 1;
  } catch {
    return false;
  }
}

function textFrom(object: DataObject, ...keys: string[]): string | null {
  for (const key of keys) {
    const result = text(object[key]);
    if (result) return result;
  }
  return null;
}

function mergeCommenter(
  existing: DiscoveryCommenter,
  incoming: DiscoveryCommenter,
): DiscoveryCommenter {
  return {
    ...existing,
    name: existing.name ?? incoming.name,
    profileUrl: existing.profileUrl ?? incoming.profileUrl,
    currentRole: existing.currentRole ?? incoming.currentRole,
    organization: existing.organization ?? incoming.organization,
    location: existing.location ?? incoming.location,
    indicators: [...new Set([...existing.indicators, ...incoming.indicators])],
    relevanceScore: existing.relevanceScore ?? incoming.relevanceScore,
    rationale: existing.rationale ?? incoming.rationale,
    confidence: existing.confidence ?? incoming.confidence,
  };
}

export function normalizeDataset(value: unknown): DiscoveryDataset {
  const root = asObject(value);
  if (!root) throw new Error("The file must contain a JSON object or relationship rows.");

  const rawPosts = Array.isArray(root["posts"]) ? root["posts"] : [];
  const posts: DiscoveryPost[] = [];
  const postIdMap = new Map<string, string>();
  const postIdentityMap = new Map<string, string>();

  rawPosts.forEach((value, index) => {
    const raw = asObject(value);
    if (!raw) return;
    const rawId = textFrom(raw, "id", "postId") ?? `post-${index + 1}`;
    const urlValue = textFrom(raw, "url", "postUrl");
    const url = normalizeUrl(urlValue);
    const identity = url ?? rawId;
    const existingId = postIdentityMap.get(identity);
    const id = existingId ?? rawId;
    postIdMap.set(rawId, id);
    if (!existingId) {
      postIdentityMap.set(identity, id);
      posts.push({
        id,
        url,
        author: textFrom(raw, "author", "postAuthor"),
        publishedAt: textFrom(raw, "publishedAt", "date", "postDate"),
        snippet: textFrom(raw, "snippet", "postSnippet"),
        phrase: textFrom(raw, "phrase", "searchPhrase"),
        source: textFrom(raw, "source", "sourceLabel") ?? "Uploaded dataset",
      });
    }
  });

  const rawCommenters = Array.isArray(root["commenters"]) ? root["commenters"] : [];
  const commenters: DiscoveryCommenter[] = [];
  const commenterIdMap = new Map<string, string>();
  const commenterIdentityMap = new Map<string, string>();

  rawCommenters.forEach((value, index) => {
    const raw = asObject(value);
    if (!raw) return;
    const rawId = textFrom(raw, "id", "commenterId") ?? `commenter-${index + 1}`;
    const profileUrl = normalizeUrl(textFrom(raw, "profileUrl", "linkedinUrl"));
    const identity = profileUrl ?? rawId;
    const existingId = commenterIdentityMap.get(identity);
    const id = existingId ?? rawId;
    commenterIdMap.set(rawId, id);
    const commenter: DiscoveryCommenter = {
      id,
      name: textFrom(raw, "name", "commenterName"),
      profileUrl,
      currentRole: textFrom(raw, "currentRole", "role"),
      organization: textFrom(raw, "organization", "organisation", "company"),
      location: textFrom(raw, "location"),
      indicators: stringArray(raw["indicators"]),
      relevanceScore: score(raw["relevanceScore"] ?? raw["score"]),
      rationale: textFrom(raw, "rationale", "explanation"),
      confidence: textFrom(raw, "confidence", "evidenceStrength"),
    };
    if (existingId) {
      const position = commenters.findIndex((entry) => entry.id === existingId);
      const existing = commenters[position];
      if (existing && position >= 0) commenters[position] = mergeCommenter(existing, commenter);
    } else {
      commenterIdentityMap.set(identity, id);
      commenters.push(commenter);
    }
  });

  const relationshipKeys = new Set<string>();
  const relationships: PostCommenterRelationship[] = [];
  const addRelationship = (rawPostId: string | null, rawCommenterId: string | null) => {
    if (!rawPostId || !rawCommenterId) return;
    const postId =
      postIdMap.get(rawPostId) ?? (posts.some((post) => post.id === rawPostId) ? rawPostId : null);
    const commenterId =
      commenterIdMap.get(rawCommenterId) ??
      (commenters.some((commenter) => commenter.id === rawCommenterId) ? rawCommenterId : null);
    if (!postId || !commenterId) return;
    const key = `${postId}\u0000${commenterId}`;
    if (relationshipKeys.has(key)) return;
    relationshipKeys.add(key);
    relationships.push({ postId, commenterId });
  };

  rawCommenters.forEach((value) => {
    const raw = asObject(value);
    if (!raw) return;
    const rawCommenterId = textFrom(raw, "id", "commenterId");
    const postIds = Array.isArray(raw["postIds"]) ? raw["postIds"] : [];
    for (const postId of postIds) {
      addRelationship(text(postId), rawCommenterId);
    }
  });

  const rawRelationships = Array.isArray(root["relationships"]) ? root["relationships"] : [];
  for (const value of rawRelationships) {
    const raw = asObject(value);
    if (!raw) continue;
    addRelationship(
      textFrom(raw, "postId", "post_id"),
      textFrom(raw, "commenterId", "commenter_id", "profileId"),
    );
  }

  return { posts, commenters, relationships };
}

function parseCsv(textValue: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < textValue.length; index += 1) {
    const character = textValue[index];
    if (character === '"') {
      if (quoted && textValue[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && textValue[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((entry) => entry.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  row.push(cell);
  if (row.some((entry) => entry.trim() !== "")) rows.push(row);
  if (quoted) throw new Error("The CSV contains an unfinished quoted field.");
  return rows;
}

function normalizedHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function csvToDataset(value: string): DiscoveryDataset {
  const [headers, ...rows] = parseCsv(value);
  if (!headers) throw new Error("The CSV file is empty.");
  const columns = new Map(headers.map((header, index) => [normalizedHeader(header), index]));
  const field = (row: string[], ...names: string[]) => {
    for (const name of names) {
      const index = columns.get(name);
      if (index !== undefined) {
        const result = row[index]?.trim();
        if (result) return result;
      }
    }
    return "";
  };

  const posts: DataObject[] = [];
  const commenters: DataObject[] = [];
  const relationships: DataObject[] = [];
  const postIds = new Map<string, string>();

  rows.forEach((row, index) => {
    const postUrl = field(row, "posturl", "url");
    const suppliedPostId = field(row, "postid");
    if (!postUrl && !suppliedPostId) return;
    const postKey = postUrl || suppliedPostId;
    const postId = postIds.get(postKey) ?? (suppliedPostId || `post-${postIds.size + 1}`);
    if (!postIds.has(postKey)) {
      postIds.set(postKey, postId);
      posts.push({
        id: postId,
        url: postUrl,
        author: field(row, "postauthor", "author"),
        publishedAt: field(row, "postdate", "publishedat", "date"),
        snippet: field(row, "postsnippet", "snippet"),
        phrase: field(row, "phrase", "searchphrase"),
        source: field(row, "source", "sourcelabel") || "Uploaded dataset",
      });
    }

    const profileUrl = field(row, "profileurl", "linkedinurl");
    const commenterName = field(row, "commentername", "name");
    const suppliedCommenterId = field(row, "commenterid");
    if (!profileUrl && !commenterName && !suppliedCommenterId) return;
    const commenterId = suppliedCommenterId || profileUrl || `csv-row-${index + 2}`;
    commenters.push({
      id: commenterId,
      name: commenterName,
      profileUrl,
      currentRole: field(row, "currentrole", "role"),
      organization: field(row, "organization", "organisation", "company"),
      location: field(row, "location"),
      indicators: field(row, "indicators"),
      relevanceScore: field(row, "relevancescore", "score"),
      rationale: field(row, "rationale", "explanation"),
      confidence: field(row, "confidence", "evidencestrength"),
      postIds: [postId],
    });
    relationships.push({ postId, commenterId });
  });

  return normalizeDataset({ posts, commenters, relationships });
}

export function parseDatasetFile(fileName: string, contents: string): DiscoveryDataset {
  if (fileName.toLowerCase().endsWith(".csv")) return csvToDataset(contents);
  if (!fileName.toLowerCase().endsWith(".json")) {
    throw new Error("Choose a .csv or .json file.");
  }
  try {
    return normalizeDataset(JSON.parse(contents) as unknown);
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error("The JSON file could not be read.");
    throw error;
  }
}

export function relationshipsForPost(
  dataset: DiscoveryDataset,
  postId: string,
): DiscoveryCommenter[] {
  const commenterIds = new Set(
    dataset.relationships
      .filter((entry) => entry.postId === postId)
      .map((entry) => entry.commenterId),
  );
  return dataset.commenters.filter((commenter) => commenterIds.has(commenter.id));
}

export function postsForCommenter(dataset: DiscoveryDataset, commenterId: string): DiscoveryPost[] {
  const postIds = new Set(
    dataset.relationships
      .filter((entry) => entry.commenterId === commenterId)
      .map((entry) => entry.postId),
  );
  return dataset.posts.filter((post) => postIds.has(post.id));
}
