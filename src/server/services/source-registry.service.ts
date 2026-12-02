import type { AppConfig } from "../config/env";
import type { DataSource, DataSourceCapabilities, DataSourceStatus } from "../domain/entities";
import type { SourceKind } from "../domain/value-objects/provenance";
import type { Paginated, PaginationParams } from "../domain/value-objects/pagination";
import { paginate } from "../utils/pagination";

export interface SourceQuery extends PaginationParams {
  kind?: SourceKind | undefined;
  status?: DataSourceStatus | undefined;
}

function capabilities(overrides: Partial<DataSourceCapabilities>): DataSourceCapabilities {
  return {
    postSearch: "unsupported",
    commentRetrieval: "unsupported",
    profileEnrichment: "unsupported",
    pagination: "unsupported",
    completenessReporting: "unsupported",
    fileImport: "unsupported",
    manualUrlIntake: "unsupported",
    ...overrides,
  };
}

/**
 * Source status is configuration truth, not a marketing claim.
 * A licensed provider is never reported as `available` until a verification
 * call has succeeded; this foundation makes no provider requests.
 */
export class SourceRegistryService {
  constructor(private readonly config: AppConfig) {}

  list(query: SourceQuery): Paginated<DataSource> {
    const filtered = this.all().filter((source) => {
      if (query.kind && source.kind !== query.kind) return false;
      if (query.status && source.status !== query.status) return false;
      return true;
    });

    return paginate(filtered, { limit: query.limit, offset: query.offset });
  }

  private all(): DataSource[] {
    const licensed = this.config.providers.licensed;
    const licensedConfigured = licensed !== null;

    return [
      {
        id: "demo-dataset",
        kind: "demo",
        displayName: "Demonstration Dataset",
        description:
          "Clearly labelled sample posts and profiles for evaluating the workspace workflow.",
        status: "available",
        capabilities: capabilities({
          completenessReporting: "supported",
        }),
        complianceNote:
          "Contains fictitious [DEMO DATA] records. It must never be presented as live LinkedIn data.",
        verification: {
          configured: true,
          verification: "not_applicable",
          lastVerifiedAt: null,
          providerId: null,
        },
      },
      {
        id: "uploaded-dataset",
        kind: "upload",
        displayName: "Uploaded Dataset (CSV / JSON)",
        description:
          "User-supplied records in the documented schema. Import happens through the application API, not by scraping LinkedIn.",
        status: "available",
        capabilities: capabilities({
          fileImport: "supported",
          completenessReporting: "supported",
        }),
        complianceNote:
          "The operator is responsible for having the right to process uploaded records. Missing fields stay missing.",
        verification: {
          configured: true,
          verification: "not_applicable",
          lastVerifiedAt: null,
          providerId: null,
        },
      },
      {
        id: "linkedin-urls",
        kind: "manual_urls",
        displayName: "User-Supplied LinkedIn Post URLs",
        description: "Accepts specific post URLs for reference and later manual inspection.",
        status: "available",
        capabilities: capabilities({
          manualUrlIntake: "supported",
        }),
        complianceNote:
          "URLs are stored as references only. No post content or comments are retrieved automatically.",
        verification: {
          configured: true,
          verification: "not_applicable",
          lastVerifiedAt: null,
          providerId: null,
        },
      },
      {
        id: "licensed-provider",
        kind: "licensed_provider",
        displayName: "Licensed Data Provider",
        description:
          "Contract-backed post search and comment retrieval. Capabilities depend on the signed provider agreement.",
        status: licensedConfigured ? "configured_unverified" : "not_configured",
        capabilities: capabilities({
          postSearch: licensedConfigured ? "unknown" : "unsupported",
          commentRetrieval: licensedConfigured ? "unknown" : "unsupported",
          profileEnrichment: licensedConfigured ? "unknown" : "unsupported",
          pagination: licensedConfigured ? "unknown" : "unsupported",
        }),
        complianceNote:
          "No provider request is made by this endpoint. A provider must be contractually authorised and verified before it can be used for discovery.",
        verification: {
          configured: licensedConfigured,
          verification: licensedConfigured ? "unverified" : "not_applicable",
          lastVerifiedAt: null,
          providerId: licensed?.providerId ?? null,
        },
      },
    ];
  }
}
