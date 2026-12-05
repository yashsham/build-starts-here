/**
 * Cosine Similarity Utility — Prompt 10.
 *
 * Computes cosine similarity between embedding vectors with validation
 * for zero vectors, NaN, infinite values, and dimension mismatches.
 *
 * sim(A,B) = (A · B) / (||A|| * ||B||)
 */

import type { EmbeddingResult } from "../domain/value-objects/semantic";

/**
 * Computes cosine similarity between two vectors.
 * Returns null if either vector is a zero vector, contains NaN/Infinity,
 * or dimensions don't match.
 */
export function cosineSimilarity(
  a: number[],
  b: number[],
): { similarity: number | null; error: string | null } {
  if (a.length !== b.length) {
    return {
      similarity: null,
      error: `Dimension mismatch: vector A has ${a.length} dimensions, vector B has ${b.length} dimensions.`,
    };
  }

  if (a.length === 0) {
    return { similarity: null, error: "Empty vectors are not supported." };
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i += 1) {
    const va = a[i];
    const vb = b[i];

    if (va === undefined || vb === undefined) {
      return {
        similarity: null,
        error: `Vector element undefined at index ${i}.`,
      };
    }

    if (!Number.isFinite(va) || !Number.isFinite(vb)) {
      return {
        similarity: null,
        error: `Vector contains non-finite value at index ${i}.`,
      };
    }

    dotProduct += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  const magnitudeA = Math.sqrt(normA);
  const magnitudeB = Math.sqrt(normB);

  if (magnitudeA === 0 || magnitudeB === 0) {
    return { similarity: null, error: "Zero vector detected; similarity undefined." };
  }

  const similarity = dotProduct / (magnitudeA * magnitudeB);

  // Clamp to [-1, 1] to handle floating point errors
  const clamped = Math.max(-1, Math.min(1, similarity));

  return { similarity: clamped, error: null };
}

/**
 * Computes cosine similarities between one query vector and multiple target vectors.
 * Returns results in the same order as targets, with null for invalid comparisons.
 */
export function cosineSimilarityBatch(
  query: number[],
  targets: Array<{ id: string; vector: number[] }>,
): Array<{ id: string; similarity: number | null; error: string | null }> {
  return targets.map((target) => {
    const { similarity, error } = cosineSimilarity(query, target.vector);
    return { id: target.id, similarity, error };
  });
}

/**
 * Normalises a vector to unit length. Returns null for zero vectors.
 */
export function normaliseVector(vector: number[]): number[] | null {
  let norm = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const v = vector[i];
    if (v === undefined) {
      return null;
    }
    if (!Number.isFinite(v)) return null;
    norm += v * v;
  }
  const magnitude = Math.sqrt(norm);
  if (magnitude === 0) return null;
  return vector.map((v) => v / magnitude);
}

/**
 * Validates that an embedding result contains valid numeric values.
 */
export function validateEmbedding(
  vector: number[],
  expectedDimensions: number,
): {
  valid: boolean;
  error: string | null;
} {
  if (vector.length !== expectedDimensions) {
    return {
      valid: false,
      error: `Dimension mismatch: expected ${expectedDimensions}, got ${vector.length}.`,
    };
  }
  for (let i = 0; i < vector.length; i += 1) {
    if (!Number.isFinite(vector[i])) {
      return {
        valid: false,
        error: `Non-finite value at index ${i}.`,
      };
    }
  }
  return { valid: true, error: null };
}
