/**
 * Relevance validation value objects for the Post Discovery Engine.
 *
 * Implements a two-stage approach:
 *  Stage A - Candidate retrieval via provider phrase-search
 *  Stage B - Relevance validation using keyword/semantic/LLM classification
 *
 * Rules:
 * - Never invent missing fields.
 * - Preserve original source values.
 * - Do not let an AI model invent or modify source content.
 * - Do not introduce unnecessary model calls if cheaper validation suffices.
 */

export type RelevanceStatus =
  "directly_relevant" | "contextually_relevant" | "irrelevant" | "undetermined";

export type RelevanceMethod = "keyword" | "semantic" | "llm" | "none";

export type RelevanceConfidence = "high" | "medium" | "low" | null;

/**
 * Result of relevance validation for a single post.
 */
export interface RelevanceValidation {
  status: RelevanceStatus;
  confidence: RelevanceConfidence;
  evidence: string[];
  method: RelevanceMethod;
  rationale: string;
}

/**
 * Input to relevance validation.
 */
export interface RelevanceValidationInput {
  phrase: string;
  postUrl: string | null;
  authorName: string | null;
  snippet: string | null;
  publishedAt: string | null;
  providerPostId: string | null;
}

/**
 * Result of post metadata validation.
 */
export interface PostMetadataValidation {
  urlValid: boolean;
  urlNormalised: string | null;
  authorPresent: boolean;
  dateValid: boolean;
  dateNormalised: string | null;
  snippetPresent: boolean;
  sourceReferencePresent: boolean;
  warnings: string[];
}

/**
 * Candidate post with relevance validation applied.
 */
export interface ValidatedPostCandidate {
  post: {
    providerPostId: string | null;
    url: string | null;
    authorName: string | null;
    authorProfileUrl: string | null;
    publishedAt: string | null;
    snippet: string | null;
    matchedPhrase: string;
  };
  metadataValidation: PostMetadataValidation;
  relevanceValidation: RelevanceValidation;
  extractionStatus: "pending" | "partial" | "complete" | "failed";
  sourceReference: Record<string, unknown>;
}

/**
 * Output of the five-post selection process.
 */
export interface FivePostSelection {
  posts: ValidatedPostCandidate[];
  targetCount: number;
  actualCount: number;
  completionStatus: "complete" | "partial" | "failed";
  reason: string | null;
  warnings: string[];
}
