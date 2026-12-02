import type { SupabaseGateway } from "../../domain/interfaces/services";
import type {
  DiscoveryRunRepository,
  DiscoveredPostRepository,
  CommenterProfileRepository,
  PostCommenterRelationshipRepository,
  ProfileAnalysisRepository,
  RelevanceScoreRepository,
  DataSourceRepository,
} from "../../domain/interfaces/repositories";
import type { ExportRepository, ExportRecord } from "../../domain/interfaces/repositories";
import { SupabaseDiscoveryRunRepository } from "./discovery-run-repository";
import { SupabaseDiscoveredPostRepository } from "./discovered-post-repository";
import { SupabaseCommenterProfileRepository } from "./commenter-profile-repository";
import { SupabasePostCommenterRelationshipRepository } from "./post-commenter-repository";
import { SupabaseProfileAnalysisRepository } from "./profile-analysis-repository";
import { SupabaseRelevanceScoreRepository } from "./relevance-score-repository";
import { SupabaseExportRepository } from "./export-record-repository";
import { SupabaseDataSourceRepository } from "./data-source-repository";

export interface Repositories {
  discoveryRuns: DiscoveryRunRepository;
  discoveredPosts: DiscoveredPostRepository;
  commenterProfiles: CommenterProfileRepository;
  postCommenterRelationships: PostCommenterRelationshipRepository;
  profileAnalyses: ProfileAnalysisRepository;
  relevanceScores: RelevanceScoreRepository;
  exportRecords: ExportRepository;
  dataSources: DataSourceRepository;
}

export function createRepositories(gateway: SupabaseGateway): Repositories {
  return {
    discoveryRuns: new SupabaseDiscoveryRunRepository(gateway),
    discoveredPosts: new SupabaseDiscoveredPostRepository(gateway),
    commenterProfiles: new SupabaseCommenterProfileRepository(gateway),
    postCommenterRelationships: new SupabasePostCommenterRelationshipRepository(gateway),
    profileAnalyses: new SupabaseProfileAnalysisRepository(gateway),
    relevanceScores: new SupabaseRelevanceScoreRepository(gateway),
    exportRecords: new SupabaseExportRepository(gateway),
    dataSources: new SupabaseDataSourceRepository(gateway),
  };
}

export type { ExportRecord };
