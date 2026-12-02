/**
 * Structured output validation schema for Prompt 09 — AI Profile Analysis Engine.
 *
 * Validates LLM responses against the required JSON output contract using Zod.
 * This is an output contract, not an instruction to invent missing evidence.
 */

import { z } from "zod";

/** Individual indicator classification schema. */
export const IndicatorClassificationSchema = z.object({
  category: z.string(),
  detected: z.boolean(),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string()),
});

/** Structured analysis output schema. */
export const StructuredAnalysisOutputSchema = z.object({
  profileId: z.string().min(1),
  professionalSummary: z.string().min(1),
  indicators: z.array(IndicatorClassificationSchema),
  multiSchoolExperience: IndicatorClassificationSchema,
  decisionMakerRelationship: IndicatorClassificationSchema,
  relevanceCategory: z.enum(["high", "medium", "low", "unknown"]),
  explanation: z.string().min(1),
  limitations: z.array(z.string()),
});

export type ValidatedStructuredOutput = z.infer<typeof StructuredAnalysisOutputSchema>;

/**
 * Validates and parses an LLM response text into the structured output schema.
 * Throws a ValidationError if the response does not conform to the schema.
 */
export function validateStructuredOutput(text: string): ValidatedStructuredOutput {
  // Try to extract JSON from the response (handle cases where LLM wraps JSON in markdown)
  const jsonText = extractJson(text);

  const parsed = StructuredAnalysisOutputSchema.safeParse(JSON.parse(jsonText));
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join(".") : "root",
      message: issue.message,
    }));
    throw new Error(
      `Structured output validation failed: ${details.map((d) => `${d.path}: ${d.message}`).join("; ")}`,
    );
  }

  return parsed.data;
}

/**
 * Extracts JSON from text that may contain markdown code fences or other
 * surrounding content.
 */
function extractJson(text: string): string {
  const trimmed = text.trim();

  // Try to find JSON within markdown code fences
  const codeFenceMatch = trimmed.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
  if (codeFenceMatch && codeFenceMatch[1]) {
    return codeFenceMatch[1].trim();
  }

  // Try to find JSON object boundaries
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }

  return trimmed;
}

/**
 * School ecosystem indicator categories used for validation.
 */
export const SCHOOL_ECOSYSTEM_INDICATORS: ReadonlyArray<string> = [
  "education_consultant",
  "former_principal",
  "school_director",
  "school_owner",
  "trustee",
  "education_entrepreneur",
  "school_network_professional",
  "multi_school_experience",
  "school_decision_maker_relationships",
];
