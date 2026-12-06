import type { Document, Versioned } from "../../cms-core/src/index";
import type { CatalogItem } from "../../catalog-model/src/index";

type SavedItem = Versioned<Document<CatalogItem>>;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: "same-origin" });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

const writeHeaders = { "Content-Type": "application/json", "X-CMS-Request": "1" };

export const cmsClient = {
  catalog: () => request<CatalogItem[]>("/api/catalog"),
  drafts: () => request<SavedItem[]>("/api/editor/items"),
  create: (item: CatalogItem) => request<SavedItem>("/api/editor/items", {
    method: "POST", headers: writeHeaders, body: JSON.stringify(item),
  }),
  save: (item: CatalogItem, etag: string) => request<SavedItem>(`/api/editor/items/${encodeURIComponent(item.slug)}`, {
    method: "PUT", headers: { ...writeHeaders, "If-Match": etag }, body: JSON.stringify(item),
  }),
  publish: (slug: string, etag: string, publish: boolean) => request<SavedItem>(
    `/api/editor/items/${encodeURIComponent(slug)}/${publish ? "publish" : "unpublish"}`,
    { method: "POST", headers: { ...writeHeaders, "If-Match": etag } },
  ),
  upload: (file: File) => request<{ id: string }>("/api/editor/images", {
    method: "POST", headers: { "X-CMS-Request": "1", "Content-Type": file.type || "application/octet-stream" }, body: file,
  }),
};
