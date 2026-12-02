import type { NormalisedUrl } from "../domain/value-objects/acquisition";

/**
 * Normalisation utilities for acquisition data.
 *
 * Rules:
 * - Never invent missing fields.
 * - Preserve original source values where useful.
 * - Handle missing profile URLs using permitted stable identifiers where available.
 * - Do not merge profiles solely because names match.
 */

export class NormalisationService {
  /**
   * Normalise a URL. Returns structured info about whether it's LinkedIn,
   * a post URL, or a profile URL. Never throws on invalid input.
   */
  normaliseUrl(value: string | null | undefined): NormalisedUrl {
    if (!value || typeof value !== "string") {
      return {
        url: null,
        isLinkedIn: false,
        isPostUrl: false,
        isProfileUrl: false,
        error: "empty",
      };
    }

    const trimmed = value.trim();
    if (!trimmed) {
      return {
        url: null,
        isLinkedIn: false,
        isPostUrl: false,
        isProfileUrl: false,
        error: "empty",
      };
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return {
        url: null,
        isLinkedIn: false,
        isPostUrl: false,
        isProfileUrl: false,
        error: "invalid",
      };
    }

    if (parsed.protocol !== "https:") {
      return {
        url: null,
        isLinkedIn: false,
        isPostUrl: false,
        isProfileUrl: false,
        error: "not_https",
      };
    }

    const host = parsed.hostname.toLowerCase();
    const isLinkedIn = host === "linkedin.com" || host.endsWith(".linkedin.com");
    if (!isLinkedIn) {
      return {
        url: parsed.toString().replace(/\/$/, ""),
        isLinkedIn: false,
        isPostUrl: false,
        isProfileUrl: false,
        error: null,
      };
    }

    const path = parsed.pathname.replace(/\/$/, "");
    const isProfileUrl = /^\/in\//i.test(path) || /^\/pub\//i.test(path);
    const isPostUrl = path.length > 1 && !isProfileUrl;

    return {
      url: parsed.toString().replace(/\/$/, ""),
      isLinkedIn: true,
      isPostUrl,
      isProfileUrl,
      error: null,
    };
  }

  /**
   * Validate that a value is a LinkedIn post URL suitable for manual intake.
   */
  isLinkedInPostUrl(value: string): boolean {
    const result = this.normaliseUrl(value);
    return Boolean(result.url && result.isLinkedIn && result.isPostUrl && !result.error);
  }

  /**
   * Normalise a name: trim, collapse whitespace, return null if empty.
   */
  normaliseName(value: string | null | undefined): string | null {
    if (!value || typeof value !== "string") return null;
    const trimmed = value.trim().replace(/\s+/g, " ");
    return trimmed.length > 0 ? trimmed : null;
  }

  /**
   * Normalise an ISO timestamp. Returns null if invalid or empty.
   * Accepts ISO 8601 strings; does not invent dates.
   */
  normaliseTimestamp(value: string | null | undefined): string | null {
    if (!value || typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toISOString();
  }

  /**
   * Normalise an organisation name: trim, collapse whitespace.
   */
  normaliseOrganisation(value: string | null | undefined): string | null {
    return this.normaliseName(value);
  }

  /**
   * Normalise a location: trim, collapse whitespace.
   */
  normaliseLocation(value: string | null | undefined): string | null {
    return this.normaliseName(value);
  }

  /**
   * Normalise a headline/current role: trim, collapse whitespace.
   */
  normaliseHeadline(value: string | null | undefined): string | null {
    return this.normaliseName(value);
  }

  /**
   * Normalise a profile identifier (provider-specific ID).
   * Returns null if empty or invalid.
   */
  normaliseProfileId(value: string | null | undefined): string | null {
    if (!value || typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  /**
   * Build a stable identity key from available identifiers.
   * Priority: canonical LinkedIn URL > provider ID > name|organisation provisional.
   * Never invent fields.
   */
  buildIdentityKey(inputs: {
    profileUrl?: string | null | undefined;
    providerProfileId?: string | null | undefined;
    name?: string | null | undefined;
    organisation?: string | null | undefined;
  }): { key: string; kind: "url" | "provider_id" | "provisional"; canonicalUrl: string | null } {
    const urlResult = this.normaliseUrl(inputs.profileUrl);
    if (urlResult.url && urlResult.isProfileUrl) {
      return {
        key: `url:${urlResult.url}`,
        kind: "url",
        canonicalUrl: urlResult.url,
      };
    }

    const providerId = this.normaliseProfileId(inputs.providerProfileId);
    if (providerId) {
      return { key: `provider:${providerId}`, kind: "provider_id", canonicalUrl: null };
    }

    const name = this.normaliseName(inputs.name);
    if (!name) {
      throw new Error("Cannot build identity key: no profile URL, provider ID, or name available.");
    }

    const parts = [name.toLowerCase()];
    const organisation = this.normaliseOrganisation(inputs.organisation);
    if (organisation) parts.push(organisation.toLowerCase());

    return {
      key: `provisional:${parts.join("|")}`,
      kind: "provisional",
      canonicalUrl: null,
    };
  }

  /**
   * Deduplicate an array of commenter results by identity key.
   * Returns unique entries plus a map from original index to deduped index.
   */
  deduplicateCommenters<
    T extends {
      profileUrl?: string | null | undefined;
      providerProfileId?: string | null | undefined;
      name?: string | null | undefined;
      organisation?: string | null | undefined;
      index: number;
    },
  >(results: readonly T[]): { unique: T[]; indexMap: Map<number, number> } {
    const seen = new Map<string, number>();
    const unique: T[] = [];
    const indexMap = new Map<number, number>();

    for (const result of results) {
      let identity: { key: string; kind: string } | null = null;
      try {
        identity = this.buildIdentityKey({
          profileUrl: result.profileUrl,
          providerProfileId: result.providerProfileId,
          name: result.name,
          organisation: result.organisation,
        });
      } catch {
        identity = { key: `index:${result.index}`, kind: "provisional" };
      }

      if (!identity) {
        indexMap.set(result.index, unique.length);
        unique.push(result);
        continue;
      }

      const existing = seen.get(identity.key);
      if (existing !== undefined) {
        indexMap.set(result.index, existing);
        continue;
      }

      seen.set(identity.key, unique.length);
      indexMap.set(result.index, unique.length);
      unique.push(result);
    }

    return { unique, indexMap };
  }
}
