import { z } from "zod";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

export const importDatasetSchema = z.object({
  datasetId: z.string().min(1).max(128),
  source: z.enum(["uploaded-dataset", "demo-dataset"]),
  fileName: z.string().min(1).max(255),
  fileSize: z
    .number()
    .int()
    .min(1)
    .max(
      MAX_FILE_SIZE_BYTES,
      `File size must not exceed ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB`,
    ),
});

export type ImportDatasetInput = z.infer<typeof importDatasetSchema>;

export const importSourceSchema = z.object({
  sourceId: z.string().min(1).max(128),
});

export type ImportSourceInput = z.infer<typeof importSourceSchema>;
