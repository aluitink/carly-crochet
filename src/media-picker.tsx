import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import Markdown, { defaultUrlTransform } from "react-markdown";
import { cmsClient } from "../packages/cms-client/src/index";

export function DraftMarkdown({ children }: { children: string }) {
  return <Markdown urlTransform={(url) => {
    const match = /^\/api\/media\/([0-9a-f-]{36})$/i.exec(url);
    return match ? `/api/editor/images/${match[1]}` : defaultUrlTransform(url);
  }}>{children}</Markdown>;
}

export function MediaPicker({ onSelect, onInsert, disabled = false, onBusyChange, selectLabel = "Choose image" }: {
  onSelect?: (id: string) => void;
  onInsert?: (id: string, alt: string) => void;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  selectLabel?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const refreshId = useRef(0);
  const [mode, setMode] = useState<"select" | "insert">("select");
  const [images, setImages] = useState<string[]>([]);
  const [alt, setAlt] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  async function refresh() {
    const requestId = ++refreshId.current;
    setLoading(true);
    setError("");
    try {
      const result = await cmsClient.images();
      if (requestId === refreshId.current) setImages(result);
    } catch (err) {
      if (requestId === refreshId.current) setError(err instanceof Error ? err.message : "Could not load images.");
    } finally {
      if (requestId === refreshId.current) setLoading(false);
    }
  }

  function open(nextMode: "select" | "insert") {
    setMode(nextMode);
    setAlt("");
    dialogRef.current?.showModal();
    closeRef.current?.focus();
    void refresh();
  }

  function choose(id: string) {
    dialogRef.current?.close();
    if (mode === "insert") onInsert?.(id, alt);
    else onSelect?.(id);
  }

  async function upload(file: File) {
    setBusy(true);
    onBusyChange?.(true);
    setError("");
    try {
      const { id } = await cmsClient.upload(file);
      setImages((current) => [id, ...current]);
      if (mode === "select") choose(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload image.");
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return <>
    <div className="actions">
      {onSelect && <button type="button" disabled={disabled} onClick={() => open("select")}>{selectLabel}</button>}
      {onInsert && <button type="button" disabled={disabled} onClick={() => open("insert")}>Insert image in Markdown</button>}
    </div>
    {createPortal(<dialog ref={dialogRef} className="media-picker" aria-label="Image library"
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          if (!busy) dialogRef.current?.close();
        }
      }}>
      <h3>Image library</h3>
      <button type="button" className="text-button" disabled={disabled || busy || loading} onClick={() => void refresh()}>Refresh library</button>
      <label>Upload image <small>PNG, JPEG or WebP, up to 10 MB.</small>
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled || busy || loading} onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
          event.target.value = "";
        }} />
      </label>
      {mode === "insert" && <label>Image description <small>Describe the image for accessibility; leave empty if decorative.</small>
        <input value={alt} disabled={disabled} onChange={(event) => setAlt(event.target.value)} />
      </label>}
      {error && <p role="alert" className="notice error">{error}</p>}
      {loading && <p role="status">Loading images…</p>}
      {!loading && !error && images.length === 0 && <p>No images uploaded yet.</p>}
      <div className="media-grid">{images.map((id) => <button type="button" key={id} disabled={disabled || busy || loading}
        onClick={() => choose(id)} aria-label={`${mode === "insert" ? "Insert" : "Select"} image ${id}`}>
        <img src={`/api/editor/images/${encodeURIComponent(id)}`} alt="" loading="lazy" />
      </button>)}</div>
      <button ref={closeRef} type="button" aria-disabled={busy} onClick={() => { if (!busy) dialogRef.current?.close(); }}>Close</button>
    </dialog>, document.body)}
  </>;
}
