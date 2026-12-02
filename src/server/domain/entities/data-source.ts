import type { SourceKind } from "../value-objects/provenance";

export type DataSourceStatus =
  "available" | "not_configured" | "configured_unverified" | "unavailable";

export type CapabilityState = "supported" | "unsupported" | "unknown";

export interface DataSourceCapabilities {
  postSearch: CapabilityState;
  commentRetrieval: CapabilityState;
  profileEnrichment: CapabilityState;
  pagination: CapabilityState;
  completenessReporting: CapabilityState;
  fileImport: CapabilityState;
  manualUrlIntake: CapabilityState;
}

export interface DataSourceVerification {
  configured: boolean;
  verification: "verified" | "unverified" | "not_applicable";
  lastVerifiedAt: string | null;
  providerId: string | null;
}

/**
 * A source descriptor is configuration/status only. It never contains secrets
 * and must never report `available` for a provider that has not been verified.
 */
export interface DataSource {
  id: string;
  kind: SourceKind;
  displayName: string;
  description: string;
  status: DataSourceStatus;
  capabilities: DataSourceCapabilities;
  complianceNote: string;
  verification: DataSourceVerification;
}
