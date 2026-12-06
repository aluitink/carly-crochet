import { BlobServiceClient, RestError } from "@azure/storage-blob";
import { z } from "zod";
import { CmsError, type Document, type DocumentStore, type Versioned } from "../../cms-core/src/index";

function isStatus(error: unknown, status: number): boolean {
  return error instanceof RestError && error.statusCode === status;
}

export class BlobDocumentStore<T> implements DocumentStore<T> {
  private readonly container;
  private readonly documentSchema: z.ZodType<Document<T>>;

  constructor(connectionString: string, schema: z.ZodType<T>, private readonly prefix = "items") {
    this.container = BlobServiceClient.fromConnectionString(connectionString).getContainerClient("cms-content");
    this.documentSchema = z.object({ draft: schema, published: schema.nullable(), publishedAt: z.iso.datetime().optional() });
  }

  private blob(slug: string) {
    return this.container.getBlockBlobClient(`${this.prefix}/${slug}.json`);
  }

  async get(slug: string): Promise<Versioned<Document<T>> | null> {
    try {
      await this.container.createIfNotExists();
      const response = await this.blob(slug).download();
      if (!response.readableStreamBody || !response.etag) throw new Error("Blob response was incomplete.");
      const chunks: Buffer[] = [];
      for await (const chunk of response.readableStreamBody) chunks.push(Buffer.from(chunk));
      let value: Document<T>;
      try {
        value = this.documentSchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        throw new Error(`Invalid stored document: ${slug}`, { cause: error });
      }
      return { value, etag: response.etag };
    } catch (error) {
      if (isStatus(error, 404)) return null;
      throw error;
    }
  }

  async list(): Promise<Array<Versioned<Document<T>>>> {
    await this.container.createIfNotExists();
    const documents: Array<Versioned<Document<T>>> = [];
    const prefix = `${this.prefix}/`;
    for await (const blob of this.container.listBlobsFlat({ prefix })) {
      if (!blob.name.endsWith(".json")) continue;
      const document = await this.get(blob.name.slice(prefix.length, -5));
      if (document) documents.push(document);
    }
    return documents;
  }

  async create(slug: string, value: Document<T>): Promise<Versioned<Document<T>>> {
    return this.write(slug, value, { ifNoneMatch: "*" });
  }

  async replace(slug: string, value: Document<T>, etag: string): Promise<Versioned<Document<T>>> {
    if (!etag || etag === "*") throw new CmsError(400, "A specific revision is required.");
    return this.write(slug, value, { ifMatch: etag });
  }

  async delete(slug: string, etag: string): Promise<void> {
    if (!etag || etag === "*") throw new CmsError(400, "A specific revision is required.");
    try {
      await this.blob(slug).delete({ conditions: { ifMatch: etag } });
    } catch (error) {
      if (isStatus(error, 404)) throw new CmsError(404, "Content item not found.");
      if (isStatus(error, 409) || isStatus(error, 412)) {
        throw new CmsError(409, "This item changed. Reload before trying again.");
      }
      throw error;
    }
  }

  private async write(slug: string, value: Document<T>, conditions: { ifMatch?: string; ifNoneMatch?: string }): Promise<Versioned<Document<T>>> {
    const body = JSON.stringify(this.documentSchema.parse(value));
    try {
      await this.container.createIfNotExists();
      const response = await this.blob(slug).upload(body, Buffer.byteLength(body), {
        conditions,
        blobHTTPHeaders: { blobContentType: "application/json" },
      });
      if (!response.etag) throw new Error("Storage did not return a revision.");
      return { value, etag: response.etag };
    } catch (error) {
      if (isStatus(error, 409) || isStatus(error, 412)) {
        throw new CmsError(409, "This item changed or already exists. Reload before trying again.");
      }
      throw error;
    }
  }
}
