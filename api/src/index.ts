import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from "@azure/functions";
import { BlobServiceClient, RestError } from "@azure/storage-blob";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { CmsError, ContentService, slugSchema } from "../../packages/cms-core/src/index";
import { BlobDocumentStore } from "../../packages/cms-azure-storage/src/index";
import {
  catalogImages, catalogItemSchema, pageSchema, postSchema, siteThemeSchema,
  type SiteTheme,
} from "../../packages/catalog-model/src/index";

function connectionString(): string {
  const value = process.env.CMS_STORAGE_CONNECTION_STRING;
  if (!value) throw new Error("CMS_STORAGE_CONNECTION_STRING is not configured.");
  return value;
}

function service() {
  return new ContentService(catalogItemSchema, new BlobDocumentStore(connectionString(), catalogItemSchema));
}

function contentService(kind: string) {
  if (kind === "pages") return new ContentService(pageSchema, new BlobDocumentStore(connectionString(), pageSchema, "pages"));
  if (kind === "posts") return new ContentService(postSchema, new BlobDocumentStore(connectionString(), postSchema, "posts"));
  throw new CmsError(404, "Content type not found.");
}

function mediaContainer() {
  return BlobServiceClient.fromConnectionString(connectionString()).getContainerClient("cms-media");
}

function contentContainer() {
  return BlobServiceClient.fromConnectionString(connectionString()).getContainerClient("cms-content");
}

const defaultTheme = { palette: "sage" as const };

async function readSiteTheme(): Promise<SiteTheme & { etag: string | null }> {
  const container = contentContainer();
  await container.createIfNotExists();
  try {
    const response = await container.getBlockBlobClient("settings/theme.json").download();
    if (!response.readableStreamBody || !response.etag) throw new Error("Theme response was incomplete.");
    const chunks: Buffer[] = [];
    for await (const chunk of response.readableStreamBody) chunks.push(Buffer.from(chunk));
    let value: SiteTheme;
    try {
      value = siteThemeSchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    } catch (error) {
      throw new Error("Invalid stored site theme.", { cause: error });
    }
    return { ...value, etag: response.etag };
  } catch (error) {
    if (error instanceof RestError && error.statusCode === 404) return { ...defaultTheme, etag: null };
    throw error;
  }
}

async function writeSiteTheme(value: unknown, request: HttpRequest) {
  const theme = siteThemeSchema.parse(value);
  const ifMatch = request.headers.get("if-match");
  const ifNoneMatch = request.headers.get("if-none-match");
  const updating = ifMatch !== null && ifMatch !== "*" && ifNoneMatch === null;
  const creating = ifMatch === null && ifNoneMatch === "*";
  if (!updating && !creating) {
    throw new CmsError(400, "A specific If-Match revision or If-None-Match: * is required.");
  }
  const conditions = ifMatch
    ? { ifMatch }
    : { ifNoneMatch: "*" };
  const body = JSON.stringify(theme);
  const container = contentContainer();
  const blob = container.getBlockBlobClient("settings/theme.json");
  try {
    await container.createIfNotExists();
    const response = await blob.upload(body, Buffer.byteLength(body), {
      conditions,
      blobHTTPHeaders: { blobContentType: "application/json" },
    });
    if (!response.etag) throw new Error("Storage did not return a theme revision.");
    return { ...theme, etag: response.etag };
  } catch (error) {
    if (error instanceof RestError && (error.statusCode === 409 || error.statusCode === 412)) {
      throw new CmsError(409, "The site theme changed. Reload before trying again.");
    }
    throw error;
  }
}

function isEditor(request: HttpRequest): boolean {
  const header = request.headers.get("x-ms-client-principal");
  if (!header) return false;
  try {
    const principal: unknown = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    return z.object({ userRoles: z.array(z.string()) }).parse(principal).userRoles.includes("editor");
  } catch {
    return false;
  }
}

function revision(request: HttpRequest): string {
  const value = request.headers.get("if-match");
  if (!value || value === "*") throw new CmsError(400, "A specific If-Match revision is required.");
  return value;
}

type Handler = (request: HttpRequest) => Promise<HttpResponseInit>;

async function jsonBody(request: HttpRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new CmsError(400, "Invalid JSON request body.");
    throw error;
  }
}

function route(handler: Handler, admin = false) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      if (admin && !isEditor(request)) throw new CmsError(403, "Editor access is required.");
      if (admin && request.method !== "GET" && request.headers.get("x-cms-request") !== "1") {
        throw new CmsError(403, "Missing request verification header.");
      }
      const response = await handler(request);
      return { ...response, headers: { "Cache-Control": "no-store", ...response.headers } };
    } catch (error) {
      if (error instanceof CmsError) return { status: error.status, jsonBody: { error: error.message } };
      if (error instanceof z.ZodError) {
        return { status: 400, jsonBody: { error: "Invalid request data." } };
      }
      context.error("CMS request failed:", error);
      return { status: 500, jsonBody: { error: "The request could not be completed." } };
    }
  };
}

app.http("catalog", {
  methods: ["GET"], authLevel: "anonymous", route: "catalog",
  handler: route(async () => ({ jsonBody: await service().listPublishedNewestFirst() })),
});

app.http("catalogItem", {
  methods: ["GET"], authLevel: "anonymous", route: "catalog/{slug}",
  handler: route(async (request) => {
    const item = await service().getPublished(request.params.slug ?? "");
    if (!item) throw new CmsError(404, "Catalog item not found.");
    return { jsonBody: item };
  }),
});

app.http("siteTheme", {
  methods: ["GET"], authLevel: "anonymous", route: "theme",
  handler: route(async () => {
    const { palette } = await readSiteTheme();
    return { jsonBody: { palette } };
  }),
});

app.http("editorTheme", {
  methods: ["GET", "PUT"], authLevel: "anonymous", route: "editor/theme",
  handler: route(async (request) => {
    if (request.method === "GET") return { jsonBody: await readSiteTheme() };
    return { jsonBody: await writeSiteTheme(await jsonBody(request), request) };
  }, true),
});

app.http("adminItems", {
  methods: ["GET", "POST"], authLevel: "anonymous", route: "editor/items",
  handler: route(async (request) => {
    if (request.method === "GET") return { jsonBody: await service().listDrafts() };
    return { status: 201, jsonBody: await service().create(await jsonBody(request)) };
  }, true),
});

app.http("adminItem", {
  methods: ["PUT", "DELETE"], authLevel: "anonymous", route: "editor/items/{slug}",
  handler: route(async (request) => {
    const slug = request.params.slug ?? "";
    if (request.method === "DELETE") {
      await service().delete(slug, revision(request));
      return { jsonBody: { deleted: true } };
    }
    return { jsonBody: await service().save(slug, await jsonBody(request), revision(request)) };
  }, true),
});

app.http("adminPublish", {
  methods: ["POST"], authLevel: "anonymous", route: "editor/items/{slug}/{action}",
  handler: route(async (request) => {
    const action = request.params.action;
    if (action !== "publish" && action !== "unpublish") throw new CmsError(404, "Action not found.");
    return { jsonBody: await service().setPublished(request.params.slug ?? "", action === "publish", revision(request)) };
  }, true),
});

app.http("contentList", {
  methods: ["GET"], authLevel: "anonymous", route: "content/{kind}",
  handler: route(async (request) => ({ jsonBody: await contentService(request.params.kind ?? "").listPublished() })),
});

app.http("contentItem", {
  methods: ["GET"], authLevel: "anonymous", route: "content/{kind}/{slug}",
  handler: route(async (request) => {
    const item = await contentService(request.params.kind ?? "").getPublished(request.params.slug ?? "");
    if (!item) throw new CmsError(404, "Content item not found.");
    return { jsonBody: item };
  }),
});

app.http("editorContent", {
  methods: ["GET", "POST"], authLevel: "anonymous", route: "editor/content/{kind}",
  handler: route(async (request) => {
    const content = contentService(request.params.kind ?? "");
    if (request.method === "GET") return { jsonBody: await content.listDrafts() };
    return { status: 201, jsonBody: await content.create(await jsonBody(request)) };
  }, true),
});

app.http("editorContentItem", {
  methods: ["PUT", "DELETE"], authLevel: "anonymous", route: "editor/content/{kind}/{slug}",
  handler: route(async (request) => {
    const content = contentService(request.params.kind ?? "");
    const slug = request.params.slug ?? "";
    if (request.method === "DELETE") {
      await content.delete(slug, revision(request));
      return { jsonBody: { deleted: true } };
    }
    return { jsonBody: await content.save(slug, await jsonBody(request), revision(request)) };
  }, true),
});

app.http("editorContentPublish", {
  methods: ["POST"], authLevel: "anonymous", route: "editor/content/{kind}/{slug}/{action}",
  handler: route(async (request) => {
    const action = request.params.action;
    if (action !== "publish" && action !== "unpublish") throw new CmsError(404, "Action not found.");
    return {
      jsonBody: await contentService(request.params.kind ?? "").setPublished(
        request.params.slug ?? "", action === "publish", revision(request),
      ),
    };
  }, true),
});

function imageType(bytes: Buffer): string | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

app.http("uploadImage", {
  methods: ["GET", "POST"], authLevel: "anonymous", route: "editor/images",
  handler: route(async (request) => {
    if (request.method === "GET") {
      const container = mediaContainer();
      await container.createIfNotExists();
      const ids: string[] = [];
      for await (const blob of container.listBlobsFlat()) {
        if (z.uuid().safeParse(blob.name).success) ids.push(blob.name);
      }
      return { jsonBody: ids };
    }
    const declaredLength = Number(request.headers.get("content-length"));
    if (declaredLength > 10 * 1024 * 1024) throw new CmsError(413, "Images must be at most 10 MB.");
    const bytes = Buffer.from(await request.arrayBuffer());
    if (bytes.length > 10 * 1024 * 1024) throw new CmsError(413, "Images must be at most 10 MB.");
    const type = imageType(bytes);
    if (!type) throw new CmsError(400, "Upload a PNG, JPEG, or WebP image.");
    const id = randomUUID();
    const container = mediaContainer();
    await container.createIfNotExists();
    await container.getBlockBlobClient(id).uploadData(bytes, {
      conditions: { ifNoneMatch: "*" }, blobHTTPHeaders: { blobContentType: type },
    });
    return { status: 201, jsonBody: { id } };
  }, true),
});

async function image(id: string): Promise<HttpResponseInit> {
  z.uuid().parse(id);
  try {
    const blob = mediaContainer().getBlockBlobClient(id);
    const response = await blob.download();
    if (!response.readableStreamBody || !response.contentType) throw new Error("Image response was incomplete.");
    const chunks: Buffer[] = [];
    for await (const chunk of response.readableStreamBody) chunks.push(Buffer.from(chunk));
    return { body: Buffer.concat(chunks), headers: { "Content-Type": response.contentType, "X-Content-Type-Options": "nosniff" } };
  } catch (error) {
    if (error instanceof RestError && error.statusCode === 404) throw new CmsError(404, "Image not found.");
    throw error;
  }
}

app.http("adminImage", {
  methods: ["GET"], authLevel: "anonymous", route: "editor/images/{id}",
  handler: route(async (request) => image(request.params.id ?? ""), true),
});

app.http("publicMedia", {
  methods: ["GET"], authLevel: "anonymous", route: "media/{id}",
  handler: route(async (request) => {
    const id = z.uuid().parse(request.params.id);
    const [pages, posts, items] = await Promise.all([
      contentService("pages").listPublished(),
      contentService("posts").listPublished(),
      service().listPublished(),
    ]);
    const reference = new RegExp(`/api/media/${id}(?![a-zA-Z0-9-])`, "i");
    const referenced = pages.some((page) => "body" in page && reference.test(page.body))
      || posts.some((post) => "body" in post && (reference.test(post.body) || ("imageId" in post && post.imageId === id)))
      || items.some((item) => catalogImages(item).includes(id) || reference.test(item.description));
    if (!referenced) throw new CmsError(404, "Image not found.");
    return image(id);
  }),
});

app.http("publicImage", {
  methods: ["GET"], authLevel: "anonymous", route: "catalog/{slug}/image",
  handler: route(async (request) => {
    const slug = slugSchema.parse(request.params.slug);
    const item = await service().getPublished(slug);
    if (!item?.imageId) throw new CmsError(404, "Image not found.");
    return image(item.imageId);
  }),
});
