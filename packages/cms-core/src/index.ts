import { z } from "zod";

export const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);

export type Versioned<T> = { value: T; etag: string };
export type Document<T> = { draft: T; published: T | null; publishedAt?: string | undefined };

export interface DocumentStore<T> {
  get(slug: string): Promise<Versioned<Document<T>> | null>;
  list(): Promise<Array<Versioned<Document<T>>>>;
  create(slug: string, value: Document<T>): Promise<Versioned<Document<T>>>;
  replace(slug: string, value: Document<T>, etag: string): Promise<Versioned<Document<T>>>;
  delete(slug: string, etag: string): Promise<void>;
}

export class CmsError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "CmsError";
  }
}

export class ContentService<T extends { slug: string }> {
  constructor(
    private readonly schema: z.ZodType<T>,
    private readonly store: DocumentStore<T>,
  ) {}

  async listPublished(): Promise<T[]> {
    return (await this.store.list())
      .flatMap(({ value }) => value.published ? [value.published] : [])
      .sort((a, b) => a.slug.localeCompare(b.slug));
  }

  async listPublishedNewestFirst(): Promise<T[]> {
    return (await this.store.list())
      .filter(({ value }) => value.published !== null)
      .sort((a, b) => (b.value.publishedAt ?? "").localeCompare(a.value.publishedAt ?? "")
        || a.value.draft.slug.localeCompare(b.value.draft.slug))
      .flatMap(({ value }) => value.published ? [value.published] : []);
  }

  async getPublished(slug: string): Promise<T | null> {
    slugSchema.parse(slug);
    return (await this.store.get(slug))?.value.published ?? null;
  }

  async listDrafts(): Promise<Array<Versioned<Document<T>>>> {
    return this.store.list();
  }

  async create(input: unknown): Promise<Versioned<Document<T>>> {
    const draft = this.schema.parse(input);
    slugSchema.parse(draft.slug);
    return this.store.create(draft.slug, { draft, published: null });
  }

  async save(slug: string, input: unknown, etag: string): Promise<Versioned<Document<T>>> {
    slugSchema.parse(slug);
    const draft = this.schema.parse(input);
    slugSchema.parse(draft.slug);
    if (draft.slug !== slug) throw new CmsError(400, "A content item's slug cannot be changed.");
    const current = await this.requireDocument(slug);
    return this.store.replace(slug, { ...current.value, draft }, etag);
  }

  async setPublished(slug: string, published: boolean, etag: string): Promise<Versioned<Document<T>>> {
    const current = await this.requireDocument(slug);
    return this.store.replace(slug, {
      ...current.value,
      published: published ? current.value.draft : null,
      ...(published && (!current.value.published || !current.value.publishedAt) ? { publishedAt: new Date().toISOString() } : {}),
    }, etag);
  }

  async delete(slug: string, etag: string): Promise<void> {
    slugSchema.parse(slug);
    await this.store.delete(slug, etag);
  }

  private async requireDocument(slug: string): Promise<Versioned<Document<T>>> {
    slugSchema.parse(slug);
    const document = await this.store.get(slug);
    if (!document) throw new CmsError(404, "Content item not found.");
    return document;
  }
}
