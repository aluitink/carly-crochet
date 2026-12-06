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
      await cmsClient.drafts();
      await cmsClient.create(item);
      await cmsClient.save(item, '"revision"');
      await cmsClient.publish(item.slug, '"revision"', true);
      await cmsClient.publish(item.slug, '"revision"', false);
      await cmsClient.upload(new File(["image"], "image.png"));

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
      expect(staticWebAppConfig.routes).toContainEqual({ route: "/api/editor/*", allowedRoles: ["editor"] });
    } finally {
      fetchMock.mockRestore();
    }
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
    await service.setPublished("image-item", false, published.etag);
    expect((await invoke("publicImage", { method: "GET", params: { slug: "image-item" } })).status).toBe(404);
  });
});
