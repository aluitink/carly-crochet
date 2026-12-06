import { z } from "zod";
import { slugSchema } from "../../cms-core/src/index";

export const catalogItemSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().max(300),
  description: z.string().max(20000),
  imageId: z.uuid().nullable(),
});

export type CatalogItem = z.infer<typeof catalogItemSchema>;
