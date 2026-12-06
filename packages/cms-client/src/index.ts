import type { Document, Versioned } from "../../cms-core/src/index";
import type { CatalogItem, Page, Post, SiteTheme } from "../../catalog-model/src/index";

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

type ContentTypes = { pages: Page; posts: Post };
type Kind = keyof ContentTypes;
type SavedContent<K extends Kind> = Versioned<Document<ContentTypes[K]>>;
type SavedTheme = SiteTheme & { etag: string | null };
const editorItemsUrl = "/api/editor/items";

export const cmsClient = {
  catalog: () => request<CatalogItem[]>("/api/catalog"),
  catalogItem: (slug: string) => request<CatalogItem>(`/api/catalog/${encodeURIComponent(slug)}`),
  checkEditorAccess: () => fetch(editorItemsUrl, { credentials: "same-origin" }),
  drafts: () => request<SavedItem[]>(editorItemsUrl),
  create: (item: CatalogItem) => request<SavedItem>(editorItemsUrl, {
    method: "POST", headers: writeHeaders, body: JSON.stringify(item),
  }),
  save: (item: CatalogItem, etag: string) => request<SavedItem>(`/api/editor/items/${encodeURIComponent(item.slug)}`, {
    method: "PUT", headers: { ...writeHeaders, "If-Match": etag }, body: JSON.stringify(item),
  }),
  publish: (slug: string, etag: string, publish: boolean) => request<SavedItem>(
    `/api/editor/items/${encodeURIComponent(slug)}/${publish ? "publish" : "unpublish"}`,
    { method: "POST", headers: { ...writeHeaders, "If-Match": etag } },
  ),
  deleteItem: (slug: string, etag: string) => request<{ deleted: boolean }>(
    `/api/editor/items/${encodeURIComponent(slug)}`,
    { method: "DELETE", headers: { ...writeHeaders, "If-Match": etag } },
  ),
  content: <K extends Kind>(kind: K) => request<ContentTypes[K][]>(`/api/content/${kind}`),
  contentItem: <K extends Kind>(kind: K, slug: string) =>
    request<ContentTypes[K]>(`/api/content/${kind}/${encodeURIComponent(slug)}`),
  theme: () => request<SiteTheme>("/api/theme"),
  editorTheme: () => request<SavedTheme>("/api/editor/theme"),
  saveTheme: (theme: SiteTheme, etag: string | null) => request<SavedTheme>("/api/editor/theme", {
    method: "PUT",
    headers: etag
      ? { ...writeHeaders, "If-Match": etag }
      : { ...writeHeaders, "If-None-Match": "*" },
    body: JSON.stringify(theme),
  }),
  contentDrafts: <K extends Kind>(kind: K) => request<SavedContent<K>[]>(`/api/editor/content/${kind}`),
  createContent: <K extends Kind>(kind: K, item: ContentTypes[K]) =>
    request<SavedContent<K>>(`/api/editor/content/${kind}`, {
      method: "POST", headers: writeHeaders, body: JSON.stringify(item),
    }),
  saveContent: <K extends Kind>(kind: K, item: ContentTypes[K], etag: string) =>
    request<SavedContent<K>>(`/api/editor/content/${kind}/${encodeURIComponent(item.slug)}`, {
      method: "PUT", headers: { ...writeHeaders, "If-Match": etag }, body: JSON.stringify(item),
    }),
  publishContent: <K extends Kind>(kind: K, slug: string, etag: string, publish: boolean) =>
    request<SavedContent<K>>(`/api/editor/content/${kind}/${encodeURIComponent(slug)}/${publish ? "publish" : "unpublish"}`, {
      method: "POST", headers: { ...writeHeaders, "If-Match": etag },
    }),
  deleteContent: (kind: Kind, slug: string, etag: string) => request<{ deleted: boolean }>(
    `/api/editor/content/${kind}/${encodeURIComponent(slug)}`,
    { method: "DELETE", headers: { ...writeHeaders, "If-Match": etag } },
  ),
  images: () => request<string[]>("/api/editor/images"),
  upload: (file: File) => request<{ id: string }>("/api/editor/images", {
    method: "POST", headers: { "X-CMS-Request": "1", "Content-Type": file.type || "application/octet-stream" }, body: file,
  }),
};
