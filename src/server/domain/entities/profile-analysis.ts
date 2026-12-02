export type AnalysisStatus = "pending" | "completed" | "failed" | "skipped";
export type AnalysisConfidence = "low" | "medium" | "high";

export interface AnalysisEvidence {
  field: string;
  quote: string;
  sourceUrl: string | null;
}

/**
 * The model's assessment. This is deliberately separate from CommenterProfile:
 * an analysis can be re-run, versioned or deleted without touching source facts.
 * The model must not invent professional facts; it may only classify supplied
 * text and cite evidence.
 */
export interface ProfileAssessment {
  schoolEcosystemRelevant: boolean;
  decisionAuthority: number;
  schoolEcosystemRelevance: number;
  confidence: AnalysisConfidence;
  indicators: string[];
  rationale: string;
  evidence: AnalysisEvidence[];
}

export interface AnalysisModel {
  provider: string;
  modelId: string;
  promptVersion: string;
}

export interface ProfileAnalysis {
  id: string;
  runId: string;
  commenterId: string;
  status: AnalysisStatus;
  model: AnalysisModel | null;
  inputHash: string;
  assessment: ProfileAssessment | null;
  error: { code: string; message: string } | null;
  createdAt: string;
  completedAt: string | null;
}
