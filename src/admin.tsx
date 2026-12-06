import { useEffect, useState, type FormEvent } from "react";
import Markdown from "react-markdown";
import { catalogItemSchema, type CatalogItem } from "../packages/catalog-model/src/index";
import type { Document, Versioned } from "../packages/cms-core/src/index";
import { cmsClient } from "../packages/cms-client/src/index";
import { ContentEditor } from "./content-editor";
import { MediaPicker } from "./media-picker";

type Saved = Versioned<Document<CatalogItem>>;
const emptyItem: CatalogItem = { slug: "", title: "", summary: "", description: "", imageId: null };

export function Admin() {
  const [section, setSection] = useState<"items" | "pages" | "posts">("items");
  return <div className="shell">
    <header className="topbar"><a className="brand" href="/">FIELD <span>&</span> FORM</a><nav><a href="/">View site</a> <a href="/.auth/logout">Sign out</a></nav></header>
    <main className="admin">
      <p className="eyebrow">Content management</p><h1>Editor</h1>
      <nav className="actions editor-tabs" aria-label="Content type">
        {(["items", "pages", "posts"] as const).map((name) =>
          <button type="button" key={name} aria-pressed={section === name} onClick={() => setSection(name)}>
            {name === "items" ? "Catalog" : name === "pages" ? "Pages" : "Blog posts"}
          </button>)}
      </nav>
      <div hidden={section !== "items"}><CatalogEditor /></div>
      <div hidden={section !== "pages"}><ContentEditor kind="pages" /></div>
      <div hidden={section !== "posts"}><ContentEditor kind="posts" /></div>
    </main>
  </div>;
}

function CatalogEditor() {
  const [items, setItems] = useState<Saved[]>([]);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [item, setItem] = useState<CatalogItem>(emptyItem);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setItems(await cmsClient.drafts());
  }
  useEffect(() => { load().catch((err: Error) => setError(err.message)); }, []);

  function select(entry: Saved | null) {
    const changed = saved
      ? JSON.stringify(item) !== JSON.stringify(saved.value.draft)
      : JSON.stringify(item) !== JSON.stringify(emptyItem);
    if (changed && !window.confirm("Discard unsaved changes?")) return;
    setSaved(entry);
    setItem(entry ? { ...entry.value.draft } : { ...emptyItem });
    setError("");
    setMessage("");
  }

  function update(patch: Partial<CatalogItem>) { setItem((current) => ({ ...current, ...patch })); }
  const dirty = saved ? JSON.stringify(item) !== JSON.stringify(saved.value.draft) : true;

  async function save(event: FormEvent) {
    event.preventDefault();
    setError(""); setMessage("");
    const parsed = catalogItemSchema.safeParse(item);
    if (!parsed.success) {
      setError(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
      return;
    }
    setBusy(true);
    try {
      const result = saved ? await cmsClient.save(parsed.data, saved.etag) : await cmsClient.create(parsed.data);
      setSaved(result);
      setItem(result.value.draft);
      await load();
      setMessage("Draft saved.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save draft."); }
    finally { setBusy(false); }
  }

  async function publish(publishItem: boolean) {
    if (!saved) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await cmsClient.publish(saved.value.draft.slug, saved.etag, publishItem);
      setSaved(result);
      await load();
      setMessage(publishItem ? "Published." : "Unpublished.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not update publication."); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!saved || !window.confirm("Permanently delete this item and its published version? Images will be retained.")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await cmsClient.deleteItem(saved.value.draft.slug, saved.etag);
      setSaved(null);
      setItem({ ...emptyItem });
      await load();
      setMessage("Item deleted.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not delete item."); }
    finally { setBusy(false); }
  }

  return <>
      <h2>Catalog editor</h2>
      <div className="admin-layout">
        <aside><button type="button" onClick={() => select(null)} disabled={busy}>+ New item</button>
          <ul className="item-list">{items.map((entry) => <li key={entry.value.draft.slug}>
            <button type="button" className="item-link" onClick={() => select(entry)} disabled={busy}>
              {entry.value.draft.title} <small>{entry.value.published ? "Published" : "Draft"}</small>
            </button></li>)}</ul>
        </aside>
        <div>
          {error && <p role="alert" className="notice error">{error}</p>}
          {message && <p role="status" className="notice">{message}</p>}
          <form onSubmit={save} className="editor">
            <label>Slug <small>Lowercase letters, numbers, and hyphens; cannot be changed later.</small>
              <input value={item.slug} onChange={(e) => update({ slug: e.target.value })} disabled={!!saved || busy} required /></label>
            <label>Title<input value={item.title} onChange={(e) => update({ title: e.target.value })} disabled={busy} required /></label>
            <label>Summary<textarea rows={2} value={item.summary} onChange={(e) => update({ summary: e.target.value })} disabled={busy} /></label>
            <label>Description <small>Markdown is supported.</small>
              <textarea rows={9} value={item.description} onChange={(e) => update({ description: e.target.value })} disabled={busy} /></label>
            <MediaPicker disabled={busy} onBusyChange={setBusy} onSelect={(id) => update({ imageId: id })} />
            {item.imageId && <div><img className="preview-image" src={`/api/editor/images/${encodeURIComponent(item.imageId)}`} alt="Selected catalog image" />
              <button type="button" className="text-button" disabled={busy} onClick={() => update({ imageId: null })}>Remove image</button></div>}
            <div className="actions"><button type="submit" disabled={busy}>Save draft</button>
              <button type="button" disabled={busy || !saved || dirty} onClick={() => void publish(true)}>Publish saved draft</button>
              <button type="button" disabled={busy || !saved?.value.published || dirty} onClick={() => void publish(false)}>Unpublish</button>
              <button type="button" disabled={busy || !saved} onClick={() => void remove()}>Delete</button></div>
          </form>
          <section className="preview"><h2>Draft preview</h2><h3>{item.title || "Untitled item"}</h3><p>{item.summary}</p><div className="markdown"><Markdown>{item.description}</Markdown></div></section>
        </div>
      </div>
  </>;
}
