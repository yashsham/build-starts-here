import { z } from "zod";

const linkedInPostUrlSchema = z
  .string()
  .url("postUrls must contain absolute URLs")
  .refine((value) => {
    try {
      const url = new URL(value);
      const host = url.hostname.toLowerCase();
      const isLinkedIn = host === "linkedin.com" || host.endsWith(".linkedin.com");
      return url.protocol === "https:" && isLinkedIn && url.pathname.length > 1;
    } catch {
      return false;
    }
  }, "postUrls must contain HTTPS LinkedIn post URLs");

export const createDiscoverySchema = z
  .object({
    phrase: z.string().trim().min(2).max(120),
    source: z.enum(["authorized-provider", "linkedin-urls", "uploaded-dataset", "demo-dataset"]),
    postUrls: z.array(linkedInPostUrlSchema).min(1).max(50).optional(),
    datasetId: z.string().min(1).max(128).optional(),
    requestedPostLimit: z.number().int().min(1).max(5).default(5),
  })
  .superRefine((value, context) => {
    if (value.source === "linkedin-urls" && !value.postUrls?.length) {
      context.addIssue({
        code: "custom",
        path: ["postUrls"],
        message: "At least one LinkedIn post URL is required for this source.",
      });
    }

    if (value.source !== "linkedin-urls" && value.postUrls?.length) {
      context.addIssue({
        code: "custom",
        path: ["postUrls"],
        message: "postUrls are only accepted when source is linkedin-urls.",
      });
    }

    if (value.source === "uploaded-dataset" && !value.datasetId) {
      context.addIssue({
        code: "custom",
        path: ["datasetId"],
        message: "datasetId is required when source is uploaded-dataset.",
      });
    }
  });

export type CreateDiscoveryInput = z.infer<typeof createDiscoverySchema>;
