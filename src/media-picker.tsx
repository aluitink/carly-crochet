import { useEffect, useState } from "react";
import Markdown, { defaultUrlTransform } from "react-markdown";
import { cmsClient } from "../packages/cms-client/src/index";

export function DraftMarkdown({ children }: { children: string }) {
  return <Markdown urlTransform={(url) => {
    const match = /^\/api\/media\/([0-9a-f-]{36})$/i.exec(url);
    return match ? `/api/editor/images/${match[1]}` : defaultUrlTransform(url);
  }}>{children}</Markdown>;
}

export function MediaPicker({ onSelect, markdown = false, disabled = false, onBusyChange }: {
  onSelect: (id: string, alt: string) => void;
  markdown?: boolean;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [images, setImages] = useState<string[]>([]);
  const [alt, setAlt] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setError("");
    try {
      setImages(await cmsClient.images());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load images.");
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function upload(file: File) {
    setBusy(true);
    onBusyChange?.(true);
    setError("");
    try {
      const { id } = await cmsClient.upload(file);
      setImages((current) => [id, ...current]);
      if (!markdown) onSelect(id, alt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload image.");
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return <section className="media-picker">
    <h3>Image library</h3>
    <button type="button" className="text-button" disabled={disabled || busy} onClick={() => void refresh()}>Refresh library</button>
    <label>Upload image <small>PNG, JPEG or WebP, up to 10 MB.</small>
      <input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled || busy} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void upload(file);
        event.target.value = "";
      }} />
    </label>
    {markdown && <label>Image description <small>Describe the image for accessibility; leave empty if decorative.</small>
      <input value={alt} disabled={disabled} onChange={(event) => setAlt(event.target.value)} />
    </label>}
    {error && <p role="alert" className="notice error">{error}</p>}
    {images.length === 0 && <p>No images uploaded yet.</p>}
    <div className="media-grid">{images.map((id) => <button type="button" key={id} disabled={disabled || busy}
      onClick={() => onSelect(id, alt)} aria-label={`${markdown ? "Insert" : "Select"} image ${id}`}>
      <img src={`/api/editor/images/${encodeURIComponent(id)}`} alt="" />
    </button>)}</div>
  </section>;
}
