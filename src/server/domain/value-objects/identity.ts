/**
 * Profile identity resolution.
 *
 * The canonical LinkedIn profile URL is the strongest available browser-safe
 * identity. When it is missing, a provider identifier is used. As a last
 * resort, a clearly-labelled provisional key is produced from name and
 * organisation. Provisional identities must never cause destructive merges.
 */
export type ProfileIdentityKind = "canonical_url" | "provider_id" | "provisional";

export interface ProfileIdentity {
  key: string;
  kind: ProfileIdentityKind;
  canonicalUrl: string | null;
  providerId: string | null;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Returns a stable identity URL, not necessarily the display URL.
 * Query strings, fragments, trailing slashes, casing and the `www.` prefix are
 * removed so the same profile cannot be counted twice.
 *
 * Time: O(length of URL). Space: O(length of canonical URL).
 */
export function canonicalizeProfileUrl(value: string | null | undefined): string | null {
  if (!value) return null;

  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;

    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const isLinkedIn = host === "linkedin.com" || host.endsWith(".linkedin.com");
    if (!isLinkedIn) return null;

    const path = url.pathname.replace(/\/+$/, "").toLowerCase();
    if (!/^\/(in|pub)\//.test(path)) return null;

    return `https://www.linkedin.com${path}`;
  } catch {
    return null;
  }
}

/**
 * Resolve a profile identity without ever deleting or rewriting a
 * post-commenter relationship. Relationship persistence is a separate entity
 * and must be idempotent on (postId, commenterId).
 *
 * Time: O(length of the longest input string). Space: O(identity key length).
 */
export function resolveProfileIdentity(input: {
  profileUrl?: string | null;
  providerProfileId?: string | null;
  name?: string | null;
  organization?: string | null;
}): ProfileIdentity | null {
  const canonicalUrl = canonicalizeProfileUrl(input.profileUrl);
  if (canonicalUrl) {
    return {
      key: `url:${canonicalUrl}`,
      kind: "canonical_url",
      canonicalUrl,
      providerId: null,
    };
  }

  const providerId = input.providerProfileId?.trim();
  if (providerId) {
    return {
      key: `provider:${providerId}`,
      kind: "provider_id",
      canonicalUrl: null,
      providerId,
    };
  }

  const name = input.name?.trim();
  if (!name) return null;

  const organization = input.organization?.trim();
  const provisionalParts = [normalizeText(name)];
  if (organization) provisionalParts.push(normalizeText(organization));

  return {
    key: `provisional:${provisionalParts.join("|")}`,
    kind: "provisional",
    canonicalUrl: null,
    providerId: null,
  };
}
