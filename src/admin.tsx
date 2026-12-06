import { useEffect, useRef, useState, type FormEvent } from "react";
import Markdown from "react-markdown";
import {
  catalogImages, catalogItemSchema, type CatalogItem, type ThemePalette,
} from "../packages/catalog-model/src/index";
import type { Document, Versioned } from "../packages/cms-core/src/index";
import { cmsClient } from "../packages/cms-client/src/index";
import { ContentEditor } from "./content-editor";
import { MediaPicker } from "./media-picker";
import { slugFromTitle } from "./editor-slug";

type Saved = Versioned<Document<CatalogItem>>;
const emptyItem: CatalogItem = { slug: "", title: "", summary: "", description: "", imageId: null, imageIds: [] };

export function Admin() {
  const [authChecked, setAuthChecked] = useState(false);
  const [section, setSection] = useState<"items" | "pages" | "posts" | "appearance">("items");

  useEffect(() => {
    cmsClient.checkEditorAccess()
      .then((res) => {
        if (res.status === 401) {
          const redirect = encodeURIComponent(location.pathname + location.search);
          window.location.href = `/.auth/login/github?redirect=${redirect}`;
        } else {
          setAuthChecked(true);
        }
      })
      .catch(() => setAuthChecked(true));
  }, []);

  if (!authChecked) return <div className="shell"><p>Loading…</p></div>;
  return <div className="shell">
    <header className="topbar admin-topbar"><a className="brand" href="/" aria-label="Carly's Hand Crafted Crochet home">
      <span className="brand-mark" aria-hidden="true">CHCC</span>
      <span className="brand-name">CARLY'S<small>HAND CRAFTED CROCHET</small></span>
    </a><nav aria-label="Admin navigation"><a href="/">View site</a><a href="/.auth/logout">Sign out</a></nav></header>
    <main className="admin">
      <p className="eyebrow">Content management</p><h1>Editor</h1>
      <nav className="actions editor-tabs" aria-label="Content type">
        {(["items", "pages", "posts", "appearance"] as const).map((name) =>
          <button type="button" key={name} aria-pressed={section === name} onClick={() => setSection(name)}>
            {name === "items" ? "Catalog" : name === "pages" ? "Pages" : name === "posts" ? "Blog posts" : "Appearance"}
          </button>)}
      </nav>
      <div hidden={section !== "items"}><CatalogEditor /></div>
      <div hidden={section !== "pages"}><ContentEditor kind="pages" /></div>
      <div hidden={section !== "posts"}><ContentEditor kind="posts" /></div>
      <div hidden={section !== "appearance"}><ThemeEditor /></div>
    </main>
  </div>;
}

const palettes: Array<{ value: ThemePalette; label: string; description: string }> = [
  { value: "sage", label: "Sage", description: "Soft green and warm neutrals" },
  { value: "clay", label: "Clay", description: "Warm terracotta and sand" },
  { value: "coastal", label: "Coastal", description: "Ocean blue and cool neutrals" },
  { value: "midnight", label: "Midnight", description: "Deep charcoal with bright accents" },
];

function ThemeEditor() {
  const [palette, setPalette] = useState<ThemePalette>("sage");
  const [saved, setSaved] = useState<{ palette: ThemePalette; etag: string | null }>({ palette: "sage", etag: null });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    cmsClient.editorTheme()
      .then((theme) => {
        setSaved(theme);
        setPalette(theme.palette);
        try { localStorage.setItem("chcc-theme", theme.palette); } catch {}
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = palette;
    try { localStorage.setItem("chcc-theme", palette); } catch {}
  }, [palette]);

  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const theme = await cmsClient.saveTheme({ palette }, saved.etag);
      setSaved(theme);
      setMessage("Theme saved and applied to the storefront.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the theme.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="theme-editor">
    <h2>Appearance</h2>
    <p>Choose a color palette for the storefront. Your selection applies across the site when saved.</p>
    {error && <p role="alert" className="notice error">{error}</p>}
    {message && <p role="status" className="notice">{message}</p>}
    <div className="theme-options" role="group" aria-label="Color palette">
      {palettes.map((option) => <button key={option.value} type="button" className="theme-option"
        data-palette={option.value} aria-pressed={palette === option.value} disabled={loading || busy}
        onClick={() => { setPalette(option.value); setMessage(""); }}>
        <span className="theme-swatches" aria-hidden="true"><i /><i /><i /></span>
        <span><strong>{option.label}</strong><small>{option.description}</small></span>
      </button>)}
    </div>
    <div className="actions"><button type="button" disabled={loading || busy || palette === saved.palette} onClick={() => void save()}>
      {busy ? "Saving…" : "Save palette"}
    </button></div>
  </section>;
}

function CatalogEditor() {
  const [items, setItems] = useState<Saved[]>([]);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [item, setItem] = useState<CatalogItem>(emptyItem);
  const [slugEdited, setSlugEdited] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const listButtonRef = useRef<HTMLButtonElement>(null);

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
    setSlugEdited(false);
    setError("");
    setMessage("");
    setListOpen(false);
    if (entry && window.matchMedia("(max-width: 700px)").matches) listButtonRef.current?.focus();
  }

  function update(patch: Partial<CatalogItem>) { setItem((current) => ({ ...current, ...patch })); }
  const dirty = saved ? JSON.stringify(item) !== JSON.stringify(saved.value.draft) : true;

  async function save(event: FormEvent) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const publishAfterSave = submitter instanceof HTMLButtonElement && submitter.value === "publish";
    setError(""); setMessage("");
    const parsed = catalogItemSchema.safeParse(item);
    if (!parsed.success) {
      setError(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
      return;
    }
    setBusy(true);
    let draftSaved = false;
    let published = false;
    try {
      let result = saved && !dirty && publishAfterSave ? saved
        : saved ? await cmsClient.save(parsed.data, saved.etag) : await cmsClient.create(parsed.data);
      setSaved(result);
      setItem(result.value.draft);
      draftSaved = true;
      if (publishAfterSave) {
        result = await cmsClient.publish(result.value.draft.slug, result.etag, true);
        setSaved(result);
        published = true;
      }
      await load();
      setMessage(publishAfterSave ? "Published." : "Draft saved.");
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Request failed.";
      setError(published ? `Published, but the list could not be refreshed: ${detail}`
        : draftSaved && publishAfterSave ? `Draft saved, but publishing failed: ${detail}` : detail);
    }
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
      setSlugEdited(false);
      await load();
      setMessage("Item deleted.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not delete item."); }
    finally { setBusy(false); }
  }

  return <>
      <h2>Catalog editor</h2>
      <div className="admin-layout">
        <aside><button type="button" onClick={() => select(null)} disabled={busy}>+ New item</button>
          {items.length > 0 && <button ref={listButtonRef} type="button" className="item-list-toggle" aria-expanded={listOpen}
            aria-controls="catalog-item-list" onClick={() => setListOpen((open) => !open)}>
            {listOpen ? "Hide saved items" : `Show saved items (${items.length})`}
          </button>}
          <ul id="catalog-item-list" className={`item-list${listOpen ? "" : " item-list-collapsed"}`}>{items.map((entry) => <li key={entry.value.draft.slug}>
            <button type="button" className="item-link" onClick={() => select(entry)} disabled={busy}>
              {entry.value.draft.title} <small>{entry.value.published ? "Published" : "Draft"}</small>
            </button></li>)}</ul>
        </aside>
        <div>
          <form onSubmit={save} className="editor">
            <label>Title<input value={item.title} onChange={(e) => {
              const title = e.target.value;
              setItem((current) => ({ ...current, title, ...(!saved && !slugEdited ? { slug: slugFromTitle(title) } : {}) }));
            }} disabled={busy} required /></label>
            <label>Slug <small>Lowercase letters, numbers, and hyphens; cannot be changed later.</small>
              <input value={item.slug} onChange={(e) => { setSlugEdited(true); update({ slug: e.target.value }); }} disabled={!!saved || busy} required /></label>
            <label>Summary<textarea rows={2} value={item.summary} onChange={(e) => update({ summary: e.target.value })} disabled={busy} /></label>
            <label>Description <small>Markdown is supported.</small>
              <textarea rows={9} value={item.description} onChange={(e) => update({ description: e.target.value })} disabled={busy} /></label>
            <div>
              <strong>Item images</strong>
              <p>Choose images for the item page and select a primary image for the collection.</p>
              <MediaPicker disabled={busy} onBusyChange={setBusy} selectLabel="Add image" onSelect={(id) => {
                const images = catalogImages(item);
                if (!images.includes(id)) update({ imageIds: [...images, id], imageId: item.imageId ?? id });
              }} />
              <div className="catalog-image-list">{catalogImages(item).map((id, index) => <div key={id} className="catalog-image">
                <img className="preview-image" src={`/api/editor/images/${encodeURIComponent(id)}`} alt={`Item image ${index + 1}`} />
                <label className="check-label"><input type="radio" name="primary-image" checked={item.imageId === id}
                  disabled={busy} onChange={() => update({ imageId: id, imageIds: catalogImages(item) })} /> Primary image</label>
                <button type="button" className="text-button" disabled={busy} onClick={() => {
                  const remaining = catalogImages(item).filter((imageId) => imageId !== id);
                  update({ imageIds: remaining, imageId: item.imageId === id ? remaining[0] ?? null : item.imageId });
                }}>Remove image</button>
              </div>)}</div>
            </div>
            {error && <p role="alert" className="notice error">{error}</p>}
            {message && <p role="status" className="notice">{message}</p>}
            <div className="actions"><button type="submit" disabled={busy}>Save draft</button>
              <button type="submit" value="publish" disabled={busy}>Publish</button>
              <button type="button" disabled={busy || !saved?.value.published || dirty} onClick={() => void publish(false)}>Unpublish</button>
              <button type="button" disabled={busy || !saved} onClick={() => void remove()}>Delete</button></div>
          </form>
          <section className="preview"><h2>Draft preview</h2><h3>{item.title || "Untitled item"}</h3><p>{item.summary}</p><div className="markdown"><Markdown>{item.description}</Markdown></div></section>
        </div>
      </div>
  </>;
}
