import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { HttpFunctionOptions, HttpResponseInit } from "@azure/functions";

const registered = vi.hoisted(() => new Map<string, HttpFunctionOptions>());
vi.mock("@azure/functions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@azure/functions")>();
  return {
    ...actual,
    app: { ...actual.app, http: (name: string, options: HttpFunctionOptions) => registered.set(name, options) },
  };
});

import { HttpRequest, InvocationContext } from "@azure/functions";
import "../api/src/index";
import { catalogItemSchema } from "../packages/catalog-model/src/index";
import { ContentService } from "../packages/cms-core/src/index";
import { BlobDocumentStore } from "../packages/cms-azure-storage/src/index";
import { cmsClient } from "../packages/cms-client/src/index";
import staticWebAppConfig from "../public/staticwebapp.config.json";

let processHandle: ChildProcess | undefined;
let directory = "";
let connection = "";
const editor = Buffer.from(JSON.stringify({ userRoles: ["authenticated", "editor"] })).toString("base64");
const item = { slug: "vase", title: "Vase", summary: "A small vase", description: "A **vase**.", imageId: null };

async function availablePort(): Promise<number> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not allocate an emulator port.");
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

beforeAll(async () => {
  const port = await availablePort();
  const key = randomBytes(32).toString("base64");
  directory = await mkdtemp(join(tmpdir(), "catalog-cms-test-"));
  connection = `DefaultEndpointsProtocol=http;AccountName=cmsintegration;AccountKey=${key};BlobEndpoint=http://127.0.0.1:${port}/cmsintegration;`;
  process.env.CMS_STORAGE_CONNECTION_STRING = connection;
  processHandle = spawn(process.execPath, [
    "node_modules/azurite/dist/src/blob/main.js", "--silent", "--disableTelemetry", "--skipApiVersionCheck",
    "--blobHost", "127.0.0.1", "--blobPort", String(port), "--location", directory,
  ], { env: { ...process.env, AZURITE_ACCOUNTS: `cmsintegration:${key}` }, stdio: "ignore" });

  for (let attempt = 0; attempt < 600; attempt++) {
    if (processHandle.exitCode !== null) throw new Error("Azurite exited before it became ready.");
    try {
      await fetch(`http://127.0.0.1:${port}/`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("Azurite did not become ready.");
}, 70000);

afterAll(async () => {
  if (processHandle && processHandle.exitCode === null) {
    const exited = once(processHandle, "exit");
    processHandle.kill();
    await exited;
  }
  if (directory) await rm(directory, { recursive: true, force: true });
  delete process.env.CMS_STORAGE_CONNECTION_STRING;
});

async function invoke(name: string, init: ConstructorParameters<typeof HttpRequest>[0]): Promise<HttpResponseInit> {
  const handler = registered.get(name)?.handler;
  if (!handler) throw new Error(`Missing handler ${name}`);
  return await handler(new HttpRequest({ url: "http://localhost/api/test", ...init }), new InvocationContext()) as HttpResponseInit;
}

describe("catalog with Azure Blob Storage", () => {
  it("routes editor requests to registered functions behind the editor role", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}"));
    try {
      await cmsClient.checkEditorAccess();
      await cmsClient.drafts();
      await cmsClient.create(item);
      await cmsClient.save(item, '"revision"');
      await cmsClient.publish(item.slug, '"revision"', true);
      await cmsClient.publish(item.slug, '"revision"', false);
      await cmsClient.upload(new File(["image"], "image.png"));
      await cmsClient.images();
      await cmsClient.deleteItem(item.slug, '"revision"');
      const page = { slug: "about", title: "About", body: "", showInMenu: true, menuOrder: 1 };
      await cmsClient.contentDrafts("pages");
      await cmsClient.createContent("pages", page);
      await cmsClient.saveContent("pages", page, '"revision"');
      await cmsClient.publishContent("pages", page.slug, '"revision"', true);
      await cmsClient.deleteContent("pages", page.slug, '"revision"');
      await cmsClient.editorTheme();
      await cmsClient.saveTheme({ palette: "clay" }, '"revision"');
      await cmsClient.saveTheme({ palette: "sage" }, null);

      for (const [url, init] of fetchMock.mock.calls) {
        expect(typeof url).toBe("string");
        const path = String(url);
        expect(path.startsWith("/api/editor/")).toBe(true);
        const method = init?.method ?? "GET";
        const matches = [...registered.values()].some(({ route, methods }) => {
          if (!route || !methods) return false;
          const pattern = new RegExp(`^/api/${route.replace(/\{[^}]+\}/g, "[^/]+")}$`);
          return pattern.test(path) && methods.some((candidate) => candidate === method);
        });
        expect(matches).toBe(true);
      }

      expect(registered.get("adminImage")?.route).toBe("editor/images/{id}");
      expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/editor/items");
      expect(fetchMock.mock.calls[0]?.[1]?.method ?? "GET").toBe("GET");
      expect(registered.get("editorTheme")?.route).toBe("editor/theme");
      expect(staticWebAppConfig.routes).toContainEqual({ route: "/api/editor/*", allowedRoles: ["editor"] });
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("stores site palettes for editors and serves the active palette publicly", async () => {
    const headers = { "x-ms-client-principal": editor, "x-cms-request": "1" };
    expect((await invoke("editorTheme", { method: "GET" })).status).toBe(403);
    expect((await invoke("siteTheme", { method: "GET" })).jsonBody).toEqual({ palette: "sage" });

    const current = await invoke("editorTheme", { method: "GET", headers });
    expect(current.jsonBody).toEqual({ palette: "sage", etag: null });
    const created = await invoke("editorTheme", {
      method: "PUT", headers: { ...headers, "if-none-match": "*" },
      body: { string: JSON.stringify({ palette: "coastal" }) },
    });
    expect(created.status ?? 200).toBe(200);
    const etag = (created.jsonBody as { etag: string }).etag;
    expect(etag).toBeTruthy();
    expect((await invoke("siteTheme", { method: "GET" })).jsonBody).toEqual({ palette: "coastal" });

    const stale = await invoke("editorTheme", {
      method: "PUT", headers: { ...headers, "if-match": '"stale"' },
      body: { string: JSON.stringify({ palette: "clay" }) },
    });
    expect(stale.status).toBe(409);
    const invalid = await invoke("editorTheme", {
      method: "PUT", headers: { ...headers, "if-match": etag },
      body: { string: JSON.stringify({ palette: "unknown" }) },
    });
    expect(invalid.status).toBe(400);
  });

  it("keeps drafts private, publishes snapshots, and rejects stale writes", async () => {
    const service = new ContentService(catalogItemSchema, new BlobDocumentStore(connection, catalogItemSchema));
    const created = await service.create(item);
    expect(await service.listPublished()).toEqual([]);
    await expect(service.create(item)).rejects.toMatchObject({ status: 409 });

    const published = await service.setPublished("vase", true, created.etag);
    const updated = await service.save("vase", { ...item, title: "New title" }, published.etag);
    expect((await service.getPublished("vase"))?.title).toBe("Vase");
    await expect(service.save("vase", item, published.etag)).rejects.toMatchObject({ status: 409 });
    await expect(service.save("vase", { ...item, slug: "other" }, updated.etag)).rejects.toMatchObject({ status: 400 });

    const republished = await service.setPublished("vase", true, updated.etag);
    expect((await service.listPublished())[0]?.title).toBe("New title");
    await service.setPublished("vase", false, republished.etag);
    expect(await service.getPublished("vase")).toBeNull();
  });

  it("orders published items by publication date and preserves dates across edits", async () => {
    const store = new BlobDocumentStore(connection, catalogItemSchema, "ordering");
    const service = new ContentService(catalogItemSchema, store);
    const older = { ...item, slug: "older" };
    const newer = { ...item, slug: "newer" };
    const legacy = { ...item, slug: "legacy" };
    await store.create(older.slug, { draft: older, published: older, publishedAt: "2020-01-01T00:00:00.000Z" });
    const current = await store.create(newer.slug, { draft: newer, published: newer, publishedAt: "2021-01-01T00:00:00.000Z" });
    await store.create(legacy.slug, { draft: legacy, published: legacy });
    await service.create({ ...item, slug: "draft" });
    expect((await service.listPublishedNewestFirst()).map((entry) => entry.slug)).toEqual(["newer", "older", "legacy"]);

    const saved = await service.save(newer.slug, { ...newer, title: "Updated" }, current.etag);
    const republished = await service.setPublished(newer.slug, true, saved.etag);
    expect(republished.value.publishedAt).toBe("2021-01-01T00:00:00.000Z");
    const unpublished = await service.setPublished(newer.slug, false, republished.etag);
    expect((await service.listPublishedNewestFirst()).map((entry) => entry.slug)).toEqual(["older", "legacy"]);
    const publishedAgain = await service.setPublished(newer.slug, true, unpublished.etag);
    expect(publishedAgain.value.publishedAt! > "2021-01-01T00:00:00.000Z").toBe(true);

    const legacyRevision = await store.get(legacy.slug);
    const updatedLegacy = await service.setPublished(legacy.slug, true, legacyRevision!.etag);
    expect(updatedLegacy.value.publishedAt).toBeTruthy();
  });

  it("enforces editor access and request verification", async () => {
    expect((await invoke("adminItems", { method: "GET" })).status).toBe(403);
    expect((await invoke("adminItems", { method: "GET", headers: { "x-ms-client-principal": "invalid" } })).status).toBe(403);
    expect((await invoke("adminItems", { method: "POST", headers: { "x-ms-client-principal": editor } })).status).toBe(403);
    expect((await invoke("adminItem", {
      method: "PUT", params: { slug: "vase" },
      headers: { "x-ms-client-principal": editor, "x-cms-request": "1" },
      body: { string: JSON.stringify(item) },
    })).status).toBe(400);
  });

  it("supports the draft and publication workflow through the API", async () => {
    const headers = { "x-ms-client-principal": editor, "x-cms-request": "1" };
    const draft = { ...item, slug: "api-item" };
    const created = await invoke("adminItems", { method: "POST", headers, body: { string: JSON.stringify(draft) } });
    expect(created.status).toBe(201);
    const { etag } = created.jsonBody as { etag: string };
    const drafts = await invoke("adminItems", { method: "GET", headers });
    expect(drafts.status ?? 200).toBe(200);
    expect(drafts.jsonBody).toContainEqual(created.jsonBody);
    const before = await invoke("catalog", { method: "GET" });
    expect(before.jsonBody).not.toContainEqual(draft);
    const published = await invoke("adminPublish", {
      method: "POST", headers: { ...headers, "if-match": etag },
      params: { slug: "api-item", action: "publish" },
    });
    expect(published.status ?? 200).toBe(200);
    const after = await invoke("catalog", { method: "GET" });
    expect(after.jsonBody).toContainEqual(draft);
    const stale = await invoke("adminItem", {
      method: "PUT", headers: { ...headers, "if-match": etag },
      params: { slug: "api-item" }, body: { string: JSON.stringify(draft) },
    });
    expect(stale.status).toBe(409);
  });

  it("only returns the published snapshot for an individual catalog item", async () => {
    const service = new ContentService(catalogItemSchema, new BlobDocumentStore(connection, catalogItemSchema));
    const draft = { ...item, slug: "detail-item" };
    const created = await service.create(draft);
    expect((await invoke("catalogItem", { method: "GET", params: { slug: draft.slug } })).status).toBe(404);
    const published = await service.setPublished(draft.slug, true, created.etag);
    const updated = await service.save(draft.slug, { ...draft, title: "Private update" }, published.etag);
    expect((await invoke("catalogItem", { method: "GET", params: { slug: draft.slug } })).jsonBody).toEqual(draft);
    await service.setPublished(draft.slug, false, updated.etag);
    expect((await invoke("catalogItem", { method: "GET", params: { slug: draft.slug } })).status).toBe(404);
    expect((await invoke("catalogItem", { method: "GET", params: { slug: "missing" } })).status).toBe(404);
  });

  it("serves images publicly only when referenced by published content", async () => {
    const headers = { "x-ms-client-principal": editor, "x-cms-request": "1" };
    const invalid = await invoke("uploadImage", { method: "POST", headers, body: { string: "not an image" } });
    expect(invalid.status).toBe(400);
    const tooLarge = await invoke("uploadImage", {
      method: "POST", headers, body: { bytes: Buffer.alloc(10 * 1024 * 1024 + 1) },
    });
    expect(tooLarge.status).toBe(413);
    const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
    const uploaded = await invoke("uploadImage", { method: "POST", headers, body: { bytes } });
    expect(uploaded.status).toBe(201);
    const { id } = uploaded.jsonBody as { id: string };
    const service = new ContentService(catalogItemSchema, new BlobDocumentStore(connection, catalogItemSchema));
    const created = await service.create({ ...item, slug: "image-item", imageId: id });
    expect((await invoke("publicImage", { method: "GET", params: { slug: "image-item" } })).status).toBe(404);
    expect((await invoke("adminImage", { method: "GET", params: { id } })).status).toBe(403);
    expect((await invoke("adminImage", { method: "GET", params: { id }, headers })).body).toEqual(bytes);
    const published = await service.setPublished("image-item", true, created.etag);
    expect((await invoke("publicImage", { method: "GET", params: { slug: "image-item" } })).body).toEqual(bytes);
    expect((await invoke("publicMedia", { method: "GET", params: { id } })).body).toEqual(bytes);
    await service.setPublished("image-item", false, published.etag);
    expect((await invoke("publicImage", { method: "GET", params: { slug: "image-item" } })).status).toBe(404);
    expect((await invoke("publicMedia", { method: "GET", params: { id } })).status).toBe(404);
  });

  it("publishes gallery images and switches the storefront image only on republish", async () => {
    const headers = { "x-ms-client-principal": editor, "x-cms-request": "1" };
    const firstBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
    const secondBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 2]);
    const first = (await invoke("uploadImage", { method: "POST", headers, body: { bytes: firstBytes } })).jsonBody as { id: string };
    const second = (await invoke("uploadImage", { method: "POST", headers, body: { bytes: secondBytes } })).jsonBody as { id: string };
    const draft = { ...item, slug: "gallery-item", imageId: first.id, imageIds: [first.id, second.id] };
    const service = new ContentService(catalogItemSchema, new BlobDocumentStore(connection, catalogItemSchema));

    expect(catalogItemSchema.safeParse({ ...draft, imageIds: [first.id, first.id] }).success).toBe(false);
    expect(catalogItemSchema.safeParse({ ...draft, imageId: null }).success).toBe(false);
    expect(catalogItemSchema.safeParse({ ...draft, imageIds: [] }).success).toBe(false);
    expect(catalogItemSchema.safeParse({ ...draft, imageIds: [second.id] }).success).toBe(false);
    const created = await service.create(draft);
    expect((await invoke("publicMedia", { method: "GET", params: { id: second.id } })).status).toBe(404);
    const published = await service.setPublished(draft.slug, true, created.etag);
    expect((await invoke("catalogItem", { method: "GET", params: { slug: draft.slug } })).jsonBody).toEqual(draft);
    expect((await invoke("publicMedia", { method: "GET", params: { id: second.id } })).body).toEqual(secondBytes);
    expect((await invoke("publicImage", { method: "GET", params: { slug: draft.slug } })).body).toEqual(firstBytes);

    const updated = await service.save(draft.slug, { ...draft, imageId: second.id, imageIds: [second.id] }, published.etag);
    expect((await invoke("publicImage", { method: "GET", params: { slug: draft.slug } })).body).toEqual(firstBytes);
    const republished = await service.setPublished(draft.slug, true, updated.etag);
    expect((await invoke("publicImage", { method: "GET", params: { slug: draft.slug } })).body).toEqual(secondBytes);
    expect((await invoke("publicMedia", { method: "GET", params: { id: first.id } })).status).toBe(404);
    await service.setPublished(draft.slug, false, republished.etag);
    expect((await invoke("publicMedia", { method: "GET", params: { id: second.id } })).status).toBe(404);
  });

  it("publishes pages and posts with shared media, preserving snapshots and permissions", async () => {
    const headers = { "x-ms-client-principal": editor, "x-cms-request": "1" };
    const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
    const uploaded = await invoke("uploadImage", { method: "POST", headers, body: { bytes } });
    const { id } = uploaded.jsonBody as { id: string };
    const page = { slug: "about", title: "About", body: `![Picture](/api/media/${id})`, showInMenu: true, menuOrder: 4 };
    const post = { slug: "news", title: "News", summary: "News summary", body: "Post body", date: "2026-12-06", imageId: id };
    expect((await invoke("uploadImage", { method: "GET" })).status).toBe(403);
    expect((await invoke("uploadImage", { method: "GET", headers })).jsonBody).toContain(id);
    expect((await invoke("editorContent", { method: "GET", params: { kind: "pages" } })).status).toBe(403);
    expect((await invoke("editorContent", {
      method: "POST", params: { kind: "pages" }, headers: { "x-ms-client-principal": editor },
      body: { string: JSON.stringify(page) },
    })).status).toBe(403);

    const created = await invoke("editorContent", {
      method: "POST", params: { kind: "pages" }, headers, body: { string: JSON.stringify(page) },
    });
    expect(created.status).toBe(201);
    const createdEtag = (created.jsonBody as { etag: string }).etag;
    expect((await invoke("contentItem", { method: "GET", params: { kind: "pages", slug: page.slug } })).status).toBe(404);
    expect((await invoke("publicMedia", { method: "GET", params: { id } })).status).toBe(404);
    const published = await invoke("editorContentPublish", {
      method: "POST", params: { kind: "pages", slug: page.slug, action: "publish" },
      headers: { ...headers, "if-match": createdEtag },
    });
    const publishedEtag = (published.jsonBody as { etag: string }).etag;
    expect((await invoke("publicMedia", { method: "GET", params: { id } })).body).toEqual(bytes);
    const updated = await invoke("editorContentItem", {
      method: "PUT", params: { kind: "pages", slug: page.slug }, headers: { ...headers, "if-match": publishedEtag },
      body: { string: JSON.stringify({ ...page, title: "New title", showInMenu: false }) },
    });
    const updatedEtag = (updated.jsonBody as { etag: string }).etag;
    expect((await invoke("contentList", { method: "GET", params: { kind: "pages" } })).jsonBody).toContainEqual(page);
    expect((await invoke("editorContentItem", {
      method: "DELETE", params: { kind: "pages", slug: page.slug }, headers: { ...headers, "if-match": publishedEtag },
    })).status).toBe(409);
    const republished = await invoke("editorContentPublish", {
      method: "POST", params: { kind: "pages", slug: page.slug, action: "publish" },
      headers: { ...headers, "if-match": updatedEtag },
    });
    expect((await invoke("contentList", { method: "GET", params: { kind: "pages" } })).jsonBody)
      .toContainEqual({ ...page, title: "New title", showInMenu: false });

    const postCreated = await invoke("editorContent", {
      method: "POST", params: { kind: "posts" }, headers, body: { string: JSON.stringify(post) },
    });
    const postEtag = (postCreated.jsonBody as { etag: string }).etag;
    const postPublished = await invoke("editorContentPublish", {
      method: "POST", params: { kind: "posts", slug: post.slug, action: "publish" },
      headers: { ...headers, "if-match": postEtag },
    });
    expect((await invoke("contentItem", { method: "GET", params: { kind: "posts", slug: post.slug } })).jsonBody).toEqual(post);
    const unpublished = await invoke("editorContentPublish", {
      method: "POST", params: { kind: "pages", slug: page.slug, action: "unpublish" },
      headers: { ...headers, "if-match": (republished.jsonBody as { etag: string }).etag },
    });
    expect((await invoke("contentItem", { method: "GET", params: { kind: "pages", slug: page.slug } })).status).toBe(404);
    expect((await invoke("publicMedia", { method: "GET", params: { id } })).body).toEqual(bytes);
    expect((await invoke("editorContentItem", {
      method: "DELETE", params: { kind: "posts", slug: post.slug },
      headers: { ...headers, "if-match": (postPublished.jsonBody as { etag: string }).etag },
    })).jsonBody).toEqual({ deleted: true });
    expect((await invoke("publicMedia", { method: "GET", params: { id } })).status).toBe(404);
    expect((await invoke("adminImage", { method: "GET", params: { id }, headers })).body).toEqual(bytes);
    expect((await invoke("editorContentItem", {
      method: "DELETE", params: { kind: "pages", slug: page.slug },
      headers: { ...headers, "if-match": (unpublished.jsonBody as { etag: string }).etag },
    })).jsonBody).toEqual({ deleted: true });
  });

  it("only exposes post Markdown images from the published snapshot", async () => {
    const headers = { "x-ms-client-principal": editor, "x-cms-request": "1" };
    const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 2]);
    const { id } = (await invoke("uploadImage", { method: "POST", headers, body: { bytes } })).jsonBody as { id: string };
    const post = { slug: "markdown-image", title: "Markdown image", summary: "", body: `![Photo](/api/media/${id})`, date: "2026-12-06", imageId: null };
    const created = await invoke("editorContent", {
      method: "POST", headers, params: { kind: "posts" }, body: { string: JSON.stringify(post) },
    });
    expect((await invoke("publicMedia", { method: "GET", params: { id } })).status).toBe(404);
    const published = await invoke("editorContentPublish", {
      method: "POST", headers: { ...headers, "if-match": (created.jsonBody as { etag: string }).etag },
      params: { kind: "posts", slug: post.slug, action: "publish" },
    });
    const updated = await invoke("editorContentItem", {
      method: "PUT", headers: { ...headers, "if-match": (published.jsonBody as { etag: string }).etag },
      params: { kind: "posts", slug: post.slug }, body: { string: JSON.stringify({ ...post, body: "No image" }) },
    });
    expect((await invoke("publicMedia", { method: "GET", params: { id } })).body).toEqual(bytes);
    await invoke("editorContentPublish", {
      method: "POST", headers: { ...headers, "if-match": (updated.jsonBody as { etag: string }).etag },
      params: { kind: "posts", slug: post.slug, action: "publish" },
    });
    expect((await invoke("publicMedia", { method: "GET", params: { id } })).status).toBe(404);
  });

  it("deletes catalog content only with the current revision", async () => {
    const headers = { "x-ms-client-principal": editor, "x-cms-request": "1" };
    const draft = { ...item, slug: "delete-item" };
    const created = await invoke("adminItems", { method: "POST", headers, body: { string: JSON.stringify(draft) } });
    const createdEtag = (created.jsonBody as { etag: string }).etag;
    const published = await invoke("adminPublish", {
      method: "POST", params: { slug: draft.slug, action: "publish" }, headers: { ...headers, "if-match": createdEtag },
    });
    expect((await invoke("adminItem", {
      method: "DELETE", params: { slug: draft.slug }, headers: { ...headers, "if-match": createdEtag },
    })).status).toBe(409);
    expect((await invoke("adminItem", {
      method: "DELETE", params: { slug: draft.slug },
      headers: { ...headers, "if-match": (published.jsonBody as { etag: string }).etag },
    })).jsonBody).toEqual({ deleted: true });
    expect((await invoke("catalog", { method: "GET" })).jsonBody).not.toContainEqual(draft);
  });
});
