import { useEffect, useRef, useState, type FormEvent } from "react";
import { pageSchema, postSchema, type Page, type Post } from "../packages/catalog-model/src/index";
import type { Document, Versioned } from "../packages/cms-core/src/index";
import { cmsClient } from "../packages/cms-client/src/index";
import { DraftMarkdown, MediaPicker } from "./media-picker";
import { slugFromTitle } from "./editor-slug";

type Content = Page | Post;
type Saved = Versioned<Document<Page>> | Versioned<Document<Post>>;
type Kind = "pages" | "posts";

function empty(kind: Kind): Content {
  return kind === "pages"
    ? { slug: "", title: "", body: "", showInMenu: false, menuOrder: 0 }
    : { slug: "", title: "", summary: "", body: "", date: new Date().toISOString().slice(0, 10), imageId: null };
}

export function ContentEditor({ kind }: { kind: Kind }) {
  const [entries, setEntries] = useState<Saved[]>([]);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [item, setItem] = useState<Content>(() => empty(kind));
  const [slugEdited, setSlugEdited] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const listButtonRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  async function load() {
    setEntries(kind === "pages" ? await cmsClient.contentDrafts("pages") : await cmsClient.contentDrafts("posts"));
  }
  useEffect(() => { load().catch((err: Error) => setError(err.message)); }, [kind]);

  const dirty = saved ? JSON.stringify(item) !== JSON.stringify(saved.value.draft) : true;

  function select(entry: Saved | null) {
    const changed = saved ? dirty : JSON.stringify(item) !== JSON.stringify(empty(kind));
    if (changed && !window.confirm("Discard unsaved changes?")) return;
    setSaved(entry);
    setItem(entry ? { ...entry.value.draft } : empty(kind));
    setSlugEdited(false);
    setMessage("");
    setError("");
    setListOpen(false);
    if (entry && window.matchMedia("(max-width: 700px)").matches) listButtonRef.current?.focus();
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const publishAfterSave = submitter instanceof HTMLButtonElement && submitter.value === "publish";
    setMessage(""); setError("");
    const parsed = kind === "pages" ? pageSchema.safeParse(item) : postSchema.safeParse(item);
    if (!parsed.success) {
      setError(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
      return;
    }
    setBusy(true);
    let draftSaved = false;
    let published = false;
    try {
      let result = saved && !dirty && publishAfterSave ? saved : "showInMenu" in parsed.data
        ? saved ? await cmsClient.saveContent("pages", parsed.data, saved.etag) : await cmsClient.createContent("pages", parsed.data)
        : saved ? await cmsClient.saveContent("posts", parsed.data, saved.etag) : await cmsClient.createContent("posts", parsed.data);
      setSaved(result);
      published = true;
      setItem(result.value.draft);
      draftSaved = true;
      if (publishAfterSave) {
        result = kind === "pages"
          ? await cmsClient.publishContent("pages", result.value.draft.slug, result.etag, true)
          : await cmsClient.publishContent("posts", result.value.draft.slug, result.etag, true);
        setSaved(result);
      }
      await load();
      setMessage(publishAfterSave ? "Published." : "Draft saved.");
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Request failed.";
      setError(published ? `Published, but the list could not be refreshed: ${detail}`
        : draftSaved && publishAfterSave ? `Draft saved, but publishing failed: ${detail}` : detail);
    } finally { setBusy(false); }
  }

  async function publish(publishItem: boolean) {
    if (!saved) return;
    setBusy(true); setMessage(""); setError("");
    try {
      const result = kind === "pages"
        ? await cmsClient.publishContent("pages", saved.value.draft.slug, saved.etag, publishItem)
        : await cmsClient.publishContent("posts", saved.value.draft.slug, saved.etag, publishItem);
      setSaved(result);
      await load();
      setMessage(publishItem ? "Published." : "Unpublished.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update publication.");
    } finally { setBusy(false); }
  }

  async function remove() {
    if (!saved || !window.confirm("Permanently delete this content and its published version? Images will be retained.")) return;
    setBusy(true); setMessage(""); setError("");
    try {
      await cmsClient.deleteContent(kind, saved.value.draft.slug, saved.etag);
      setSaved(null);
      setItem(empty(kind));
      setSlugEdited(false);
      await load();
      setMessage("Content deleted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete content.");
    } finally { setBusy(false); }
  }

  function insertImage(id: string, alt: string) {
    const textarea = bodyRef.current;
    const start = textarea?.selectionStart ?? item.body.length;
    const end = textarea?.selectionEnd ?? start;
    const markdown = `![${alt.replace(/[\[\]\\]/g, "\\$&")}](/api/media/${id})`;
    setItem((current) => ({ ...current, body: current.body.slice(0, start) + markdown + current.body.slice(end) }));
    requestAnimationFrame(() => {
      if (document.querySelector("dialog[open]")) return;
      textarea?.focus();
      textarea?.setSelectionRange(start + markdown.length, start + markdown.length);
    });
  }

  return <>
    <h2>{kind === "pages" ? "Pages" : "Blog posts"}</h2>
    <div className="admin-layout">
      <aside><button type="button" onClick={() => select(null)} disabled={busy}>+ New {kind === "pages" ? "page" : "post"}</button>
        {entries.length > 0 && <button ref={listButtonRef} type="button" className="item-list-toggle" aria-expanded={listOpen}
          aria-controls={`${kind}-item-list`} onClick={() => setListOpen((open) => !open)}>
          {listOpen ? `Hide saved ${kind === "pages" ? "pages" : "posts"}` : `Show saved ${kind === "pages" ? "pages" : "posts"} (${entries.length})`}
        </button>}
        <ul id={`${kind}-item-list`} className={`item-list${listOpen ? "" : " item-list-collapsed"}`}>{entries.map((entry) => <li key={entry.value.draft.slug}>
          <button type="button" className="item-link" onClick={() => select(entry)} disabled={busy}>
            {entry.value.draft.title} <small>{entry.value.published ? "Published" : "Draft"}</small>
          </button>
        </li>)}</ul>
      </aside>
      <div>
        <form className="editor" onSubmit={save}>
          <label>Title<input value={item.title} onChange={(e) => {
            const title = e.target.value;
            setItem((current) => ({ ...current, title, ...(!saved && !slugEdited ? { slug: slugFromTitle(title) } : {}) }));
          }} disabled={busy} required /></label>
          <label>Slug <small>Lowercase letters, numbers, and hyphens; cannot be changed later.</small>
            <input value={item.slug} onChange={(e) => { setSlugEdited(true); setItem((current) => ({ ...current, slug: e.target.value })); }} disabled={!!saved || busy} required /></label>
          {"showInMenu" in item && <>
            <label className="check-label"><input type="checkbox" checked={item.showInMenu} disabled={busy}
              onChange={(e) => setItem({ ...item, showInMenu: e.target.checked })} /> Include in menu</label>
            <label>Menu order <small>Lower numbers appear first.</small><input type="number" min="0" max="10000" value={item.menuOrder} disabled={busy}
              onChange={(e) => setItem({ ...item, menuOrder: e.target.valueAsNumber })} required /></label>
          </>}
          {"summary" in item && <>
            <label>Summary<textarea rows={2} value={item.summary} disabled={busy} onChange={(e) => setItem({ ...item, summary: e.target.value })} /></label>
            <label>Post date<input type="date" value={item.date} disabled={busy} required onChange={(e) => setItem({ ...item, date: e.target.value })} /></label>
            {item.imageId && <div><img className="preview-image" src={`/api/editor/images/${encodeURIComponent(item.imageId)}`} alt="Selected post image" />
              <button type="button" className="text-button" disabled={busy} onClick={() => setItem({ ...item, imageId: null })}>Remove cover image</button></div>}
          </>}
          <label>Body <small>Markdown is supported.</small>
            <textarea ref={bodyRef} rows={12} value={item.body} disabled={busy}
              onChange={(e) => setItem((current) => ({ ...current, body: e.target.value }))} /></label>
          <MediaPicker disabled={busy} onBusyChange={setBusy} onInsert={insertImage} selectLabel="Choose cover image"
            {...("imageId" in item ? {
              onSelect: (id: string) => setItem((current) => "imageId" in current ? { ...current, imageId: id } : current),
            } : {})} />
          {error && <p role="alert" className="notice error">{error}</p>}
          {message && <p role="status" className="notice">{message}</p>}
          <div className="actions">
            <button type="submit" disabled={busy}>Save draft</button>
            <button type="submit" value="publish" disabled={busy}>Publish</button>
            <button type="button" disabled={busy || !saved?.value.published || dirty} onClick={() => void publish(false)}>Unpublish</button>
            <button type="button" disabled={busy || !saved} onClick={() => void remove()}>Delete</button>
          </div>
        </form>
        <section className="preview"><h2>Draft preview</h2><h3>{item.title || "Untitled"}</h3>
          {"summary" in item && <p>{item.summary}</p>}
          <div className="markdown"><DraftMarkdown>{item.body}</DraftMarkdown></div>
        </section>
      </div>
    </div>
  </>;
}
