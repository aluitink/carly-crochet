import { Children, createContext, Fragment, useContext, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";

type ImageDetails = { src: string; alt: string };
const ImageViewerContext = createContext<((image: ImageDetails) => void) | null>(null);

export function ImageViewerProvider({ children }: { children: ReactNode }) {
  const [image, setImage] = useState<ImageDetails | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  function show(next: ImageDetails) {
    setImage(next);
    dialog.current?.showModal();
  }

  return <ImageViewerContext.Provider value={show}>
    {children}
    <dialog ref={dialog} className="image-viewer" aria-label="Enlarged image" onClose={() => setImage(null)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          dialog.current?.close();
        }
      }}>
      <button type="button" aria-label="Close image" onClick={() => dialog.current?.close()}>×</button>
      {image && <img src={image.src} alt={image.alt} />}
    </dialog>
  </ImageViewerContext.Provider>;
}

export function ZoomImage({ src, alt, className, title }: {
  src: string;
  alt: string;
  className?: string;
  title?: string;
}) {
  const show = useContext(ImageViewerContext);
  if (!show) throw new Error("ZoomImage requires an ImageViewerProvider.");
  return <button type="button" className={`zoom-image ${className ?? ""}`}
    aria-label={`View ${alt || "image"} larger`} onClick={() => show({ src, alt })}>
    <img src={src} alt={alt} title={title} />
  </button>;
}

export function ViewerMarkdown({ children }: { children: string }) {
  return <Markdown components={{
    img: ({ node: _node, src, alt, title }) => src
      ? <ZoomImage src={src} alt={alt ?? ""} {...(title ? { title } : {})} /> : null,
    a: ({ node, children: linkChildren, ...props }) => {
      if (!node?.children.some((child) => child.type === "element" && child.tagName === "img")) {
        return <a {...props}>{linkChildren}</a>;
      }
      return <>{Children.toArray(linkChildren).map((child, index) =>
        node.children[index]?.type === "element" && node.children[index]?.tagName === "img"
          ? <Fragment key={index}>{child}</Fragment>
          : <a {...props} key={index}>{child}</a>)}</>;
    },
  }}>{children}</Markdown>;
}
