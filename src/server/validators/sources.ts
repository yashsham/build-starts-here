import { z } from "zod";

import { paginationQuerySchema } from "./common";

export const sourcesQuerySchema = paginationQuerySchema.extend({
  kind: z.enum(["demo", "upload", "manual_urls", "licensed_provider"]).optional(),
  status: z
    .enum(["available", "not_configured", "configured_unverified", "unavailable"])
    .optional(),
});

export type SourcesQuery = z.infer<typeof sourcesQuerySchema>;
