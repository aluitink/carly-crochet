import { useEffect, useRef, useState } from "react";
import type { CatalogItem, Page, Post } from "../packages/catalog-model/src/index";
import { catalogImages } from "../packages/catalog-model/src/index";
import { cmsClient } from "../packages/cms-client/src/index";
import { ImageViewerProvider, ViewerMarkdown, ZoomImage } from "./image-viewer";

export function Storefront() {
  const [pages, setPages] = useState<Page[]>([]);
  const [menuError, setMenuError] = useState("");
  const [themeError, setThemeError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cmsClient.content("pages").then(setPages).catch((err: Error) => setMenuError(err.message));
  }, []);

  useEffect(() => {
    cmsClient.theme()
      .then(({ palette }) => {
        document.documentElement.dataset.theme = palette;
        try { localStorage.setItem("chcc-theme", palette); } catch {}
      })
      .catch((err: Error) => setThemeError(err.message));
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) setMenuOpen(false);
    }
    function onResize() {
      if (window.matchMedia("(min-width: 701px)").matches) setMenuOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onResize);
    };
  }, [menuOpen]);

  const path = location.pathname;
  const page = /^\/pages\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(path);
  const post = /^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(path);
  const item = /^\/collection\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(path);
  return <ImageViewerProvider><div className="shell" id="top">
    <header className="topbar storefront-topbar" ref={headerRef}><a className="brand" href="/" aria-label="Carly's Hand Crafted Crochet home"><span className="brand-mark" aria-hidden="true">CHCC</span><span className="brand-name">CARLY'S<small>HAND CRAFTED CROCHET</small></span></a>
      <button ref={menuButtonRef} className="menu-toggle" type="button" aria-label={menuOpen ? "Close menu" : "Open menu"}
        aria-expanded={menuOpen} aria-controls="main-navigation" onClick={() => setMenuOpen((open) => !open)}>
        <span aria-hidden="true">{menuOpen ? "×" : "☰"}</span>
      </button>
      <nav id="main-navigation" className={menuOpen ? "menu-open" : ""} aria-label="Main navigation"
        onClick={(event) => { if (event.target instanceof Element && event.target.closest("a")) setMenuOpen(false); }}>
        <a href="/">Home</a><a href="/collection">Collection</a><a href="/blog">Blog</a>
        {pages.filter((entry) => entry.showInMenu).sort((a, b) => a.menuOrder - b.menuOrder || a.title.localeCompare(b.title) || a.slug.localeCompare(b.slug))
          .map((entry) => <a href={`/pages/${encodeURIComponent(entry.slug)}`} key={entry.slug}>{entry.title}</a>)}
      </nav>
    </header>
    {menuError && <p role="alert" className="notice error">Could not load navigation: {menuError}</p>}
    {themeError && <p role="alert" className="notice error">Could not load the site theme: {themeError}</p>}
    {path === "/" ? <Home /> : page?.[1] ? <PageView slug={page[1]} />
      : path === "/collection" || path === "/collection/" ? <Collection />
      : path === "/blog" || path === "/blog/" ? <Blog />
      : post?.[1] ? <PostView slug={post[1]} /> : item?.[1] ? <CatalogItemView slug={item[1]} />
      : <main className="collection"><h1>Page not found</h1></main>}
    <footer className="storefront-footer">
      <div><p className="footer-label">Made one stitch at a time.</p><div className="footer-brand">Carly's<br />Hand Crafted Crochet</div></div>
      <div className="footer-end"><p>Come explore the collection.</p><a href="#top">Back to top ↑</a> <a href="/admin">Log in</a></div>
    </footer>
  </div></ImageViewerProvider>;
}

function Home() {
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [error, setError] = useState("");
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [postsError, setPostsError] = useState("");

  useEffect(() => {
    cmsClient.catalog().then(setItems).catch((err: Error) => setError(err.message));
    cmsClient.content("posts").then(setPosts).catch((err: Error) => setPostsError(err.message));
  }, []);

  const featured = items?.find((item) => item.imageId);

  return <main>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span aria-hidden="true">✳</span> Carly's Hand Crafted Crochet</p>
          <h1>Made by hand,<br /><em>made to be loved.</em></h1>
          <p>Explore Carly's crochet collection and get in touch to ask about a piece.</p>
          <a className="button hero-button" href="#collection">Explore the collection <span aria-hidden="true">↗</span></a>
        </div>
        <div className="hero-visual">
          {featured
            ? <a className="hero-link" href={`/collection/${encodeURIComponent(featured.slug)}`}>
                <div className="hero-image"><img src={`/api/catalog/${encodeURIComponent(featured.slug)}/image`} alt={featured.title} /></div>
                <div className="hero-caption"><span>{featured.title} <span aria-hidden="true">↗</span></span></div>
              </a>
            : <><div className="hero-image"><div className="hero-image-placeholder" aria-hidden="true"><span>CHCC</span></div></div>
              <div className="hero-caption"><span>The collection / No. 01</span><span>Made one stitch at a time.</span></div></>}
          <span className="hero-stamp" aria-hidden="true">MADE<br />BY HAND <span>✳</span></span>
        </div>
      </section>
      <section id="collection" className="collection">
        <div className="collection-intro"><span>01 / THE COLLECTION</span><p>Crochet pieces to discover,<br />one stitch at a time.</p><span aria-hidden="true">↓</span></div>
        <div className="section-heading"><div><p className="eyebrow">Made to be discovered</p><h2>New in the collection<span className="heading-period">.</span></h2></div>
          {items && <p className="collection-count">{String(items.length).padStart(2, "0")} {items.length === 1 ? "piece" : "pieces"} to explore</p>}</div>
        {error && <p role="alert">Could not load the catalog: {error}</p>}
        {!items && !error && <p>Loading catalog…</p>}
        {items?.length === 0 && <p>No items have been published yet.</p>}
        <CatalogGrid items={items?.slice(0, 3) ?? []} />
        <a className="section-link" href="/collection">View the entire collection <span aria-hidden="true">↗</span></a>
      </section>
      <section className="collection home-journal" aria-labelledby="journal-heading">
        <div className="collection-intro"><span>02 / THE JOURNAL</span><p>Notes from behind<br />the stitches.</p><span aria-hidden="true">↓</span></div>
        <div className="section-heading"><div><p className="eyebrow">Notes &amp; stories</p><h2 id="journal-heading">From the journal<span className="heading-period">.</span></h2></div></div>
        {postsError && <p role="alert">Could not load posts: {postsError}</p>}
        {!posts && !postsError && <p>Loading posts…</p>}
        {posts?.length === 0 && <p>No posts have been published yet.</p>}
        <PostGrid posts={recentPosts(posts ?? []).slice(0, 3)} heading="h3" />
        <a className="section-link" href="/blog">View the blog <span aria-hidden="true">↗</span></a>
      </section>
    </main>;
}

function CatalogGrid({ items }: { items: CatalogItem[] }) {
  return <div className="grid">{items.map((item, index) => <article className="card" key={item.slug}>
    {item.imageId
      ? <ZoomImage src={`/api/catalog/${encodeURIComponent(item.slug)}/image`} alt={item.title} />
      : <div className="image-placeholder">CHCC</div>}
    <div className="card-body"><div className="card-meta"><span>CHCC / COLLECTION</span><span>NO. {String(index + 1).padStart(2, "0")}</span></div>
      <h3><a href={`/collection/${encodeURIComponent(item.slug)}`}>{item.title} <span aria-hidden="true">↗</span></a></h3><p>{item.summary}</p>
    </div>
  </article>)}</div>;
}

function Collection() {
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { cmsClient.catalog().then(setItems).catch((err: Error) => setError(err.message)); }, []);
  return <main className="collection">
    <div className="section-heading page-heading"><div><p className="eyebrow">Made to be discovered</p><h1>The collection<span className="heading-period">.</span></h1></div>
      {items && <p className="collection-count">{String(items.length).padStart(2, "0")} {items.length === 1 ? "piece" : "pieces"} to explore</p>}</div>
    {error && <p role="alert">Could not load the catalog: {error}</p>}
    {!items && !error && <p>Loading catalog…</p>}
    {items?.length === 0 && <p>No items have been published yet.</p>}
    <CatalogGrid items={items ?? []} />
  </main>;
}

function CatalogItemView({ slug }: { slug: string }) {
  const [item, setItem] = useState<CatalogItem | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { cmsClient.catalogItem(slug).then(setItem).catch((err: Error) => setError(err.message)); }, [slug]);
  return <main className="collection">
    {error ? <p role="alert">Could not load catalog item: {error}</p> : !item ? <p>Loading catalog item…</p>
      : <article className="content-article item-article">
        <a className="item-back" href="/collection">← Back to the collection</a>
        <header className="item-heading"><p className="eyebrow">The collection / A closer look</p><h1>{item.title}</h1><p className="article-lede">{item.summary}</p></header>
        {catalogImages(item).length > 0 && <section className="item-gallery-section" aria-label="Item photos">
          <div className="item-section-heading"><span>A closer look</span><span>Select an image to enlarge ↗</span></div>
          <div className="catalog-gallery">{catalogImages(item).map((id, index) =>
            <figure className="catalog-photo" key={id}>
              <ZoomImage src={`/api/media/${encodeURIComponent(id)}`} alt={`${item.title} - image ${index + 1}`} />
              <figcaption><span>CHCC / DETAIL {String(index + 1).padStart(2, "0")}</span><span aria-hidden="true">↗</span></figcaption>
            </figure>)}</div>
        </section>}
        <div className="item-details">
          <p className="eyebrow">About this piece</p>
          <div className="markdown"><ViewerMarkdown>{item.description}</ViewerMarkdown></div>
          <a className="item-inquiry" href={`mailto:hello@example.com?subject=${encodeURIComponent(`Inquiry: ${item.title}`)}`}>Ask about this item <span aria-hidden="true">↗</span></a>
        </div>
      </article>}
  </main>;
}

function PageView({ slug }: { slug: string }) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { cmsClient.contentItem("pages", slug).then(setPage).catch((err: Error) => setError(err.message)); }, [slug]);
  return <main className="collection">
    {error ? <p role="alert">Could not load page: {error}</p> : !page ? <p>Loading page…</p>
      : <article className="content-article"><p className="eyebrow">Carly's Hand Crafted Crochet</p><h1>{page.title}</h1><div className="markdown"><ViewerMarkdown>{page.body}</ViewerMarkdown></div></article>}
  </main>;
}

function recentPosts(posts: Post[]) {
  return [...posts].sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

function PostGrid({ posts, heading: Heading }: { posts: Post[]; heading: "h2" | "h3" }) {
  return <div className="grid">{posts.map((post) =>
    <article className="card" key={post.slug}>
      {post.imageId && <ZoomImage src={`/api/media/${encodeURIComponent(post.imageId)}`} alt={post.title} />}
      <div className="card-body"><time dateTime={post.date}>{post.date}</time><Heading><a href={`/blog/${encodeURIComponent(post.slug)}`}>{post.title} <span aria-hidden="true">↗</span></a></Heading><p>{post.summary}</p>
        <a href={`/blog/${encodeURIComponent(post.slug)}`}>Read post</a></div>
    </article>)}</div>;
}

function Blog() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { cmsClient.content("posts").then(setPosts).catch((err: Error) => setError(err.message)); }, []);
  return <main className="collection">
    <div className="section-heading page-heading"><div><p className="eyebrow">Notes &amp; stories</p><h1>From the journal<span className="heading-period">.</span></h1></div></div>
    {error && <p role="alert">Could not load posts: {error}</p>}
    {!posts && !error && <p>Loading posts…</p>}
    {posts?.length === 0 && <p>No posts have been published yet.</p>}
    <PostGrid posts={recentPosts(posts ?? [])} heading="h2" />
  </main>;
}

function PostView({ slug }: { slug: string }) {
  const [post, setPost] = useState<Post | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { cmsClient.contentItem("posts", slug).then(setPost).catch((err: Error) => setError(err.message)); }, [slug]);
  return <main className="collection">
    {error ? <p role="alert">Could not load post: {error}</p> : !post ? <p>Loading post…</p>
      : <article className="content-article"><p className="eyebrow">Notes &amp; stories</p><h1>{post.title}</h1><time dateTime={post.date}>{post.date}</time>
        {post.imageId && <ZoomImage className="post-image" src={`/api/media/${encodeURIComponent(post.imageId)}`} alt={post.title} />}
        <div className="markdown"><ViewerMarkdown>{post.body}</ViewerMarkdown></div></article>}
  </main>;
}
