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

export const pageSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(1).max(120),
  body: z.string().max(50000),
  showInMenu: z.boolean(),
  menuOrder: z.number().int().min(0).max(10000),
});

export const postSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().max(300),
  body: z.string().max(50000),
  date: z.iso.date(),
  imageId: z.uuid().nullable(),
});

export type Page = z.infer<typeof pageSchema>;
export type Post = z.infer<typeof postSchema>;

export const themePaletteSchema = z.enum(["sage", "clay", "coastal", "midnight"]);
export type ThemePalette = z.infer<typeof themePaletteSchema>;

export const siteThemeSchema = z.object({ palette: themePaletteSchema });
export type SiteTheme = z.infer<typeof siteThemeSchema>;
