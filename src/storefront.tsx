import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import type { CatalogItem, Page, Post } from "../packages/catalog-model/src/index";
import { cmsClient } from "../packages/cms-client/src/index";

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
      .then(({ palette }) => { document.documentElement.dataset.theme = palette; })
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
  return <div className="shell">
    <header className="topbar storefront-topbar" ref={headerRef}><a className="brand" href="/">FIELD <span>&</span> FORM</a>
      <button ref={menuButtonRef} className="menu-toggle" type="button" aria-label={menuOpen ? "Close menu" : "Open menu"}
        aria-expanded={menuOpen} aria-controls="main-navigation" onClick={() => setMenuOpen((open) => !open)}>
        <span aria-hidden="true">{menuOpen ? "×" : "☰"}</span>
      </button>
      <nav id="main-navigation" className={menuOpen ? "menu-open" : ""} aria-label="Main navigation"
        onClick={(event) => { if (event.target instanceof Element && event.target.closest("a")) setMenuOpen(false); }}>
        <a href="/">Home</a><a href="/#collection">Collection</a><a href="/blog">Blog</a>
        {pages.filter((entry) => entry.showInMenu).sort((a, b) => a.menuOrder - b.menuOrder || a.title.localeCompare(b.title) || a.slug.localeCompare(b.slug))
          .map((entry) => <a href={`/pages/${encodeURIComponent(entry.slug)}`} key={entry.slug}>{entry.title}</a>)}
        <a href="/admin">Editor sign in</a>
      </nav>
    </header>
    {menuError && <p role="alert" className="notice error">Could not load navigation: {menuError}</p>}
    {themeError && <p role="alert" className="notice error">Could not load the site theme: {themeError}</p>}
    {path === "/" ? <Home /> : page?.[1] ? <PageView slug={page[1]} />
      : path === "/blog" || path === "/blog/" ? <Blog />
      : post?.[1] ? <PostView slug={post[1]} /> : <main className="collection"><h1>Page not found</h1></main>}
    <footer>FIELD &amp; FORM <span>Thoughtful things, simply presented.</span></footer>
  </div>;
}

function Home() {
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    cmsClient.catalog().then(setItems).catch((err: Error) => setError(err.message));
  }, []);

  return <main>
      <section className="hero">
        <p className="eyebrow">A considered collection</p>
        <h1>Objects with a story.</h1>
        <p>Explore our catalog and get in touch to ask about a piece.</p>
        <a className="button" href="#collection">Explore the collection</a>
      </section>
      <section id="collection" className="collection">
        <div className="section-heading"><div><p className="eyebrow">Made to be discovered</p><h2>The collection</h2></div></div>
        {error && <p role="alert">Could not load the catalog: {error}</p>}
        {!items && !error && <p>Loading catalog…</p>}
        {items?.length === 0 && <p>No items have been published yet.</p>}
        <div className="grid">
          {items?.map((item) => <article className="card" key={item.slug}>
            {item.imageId
              ? <img src={`/api/catalog/${encodeURIComponent(item.slug)}/image`} alt="" />
              : <div className="image-placeholder">FIELD &amp; FORM</div>}
            <div className="card-body"><h3>{item.title}</h3><p>{item.summary}</p>
              <details><summary>View details</summary><div className="markdown"><Markdown>{item.description}</Markdown></div></details>
              <a href={`mailto:hello@example.com?subject=${encodeURIComponent(`Inquiry: ${item.title}`)}`}>Ask about this item →</a>
            </div>
          </article>)}
        </div>
      </section>
    </main>;
}

function PageView({ slug }: { slug: string }) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { cmsClient.contentItem("pages", slug).then(setPage).catch((err: Error) => setError(err.message)); }, [slug]);
  return <main className="collection">
    {error ? <p role="alert">Could not load page: {error}</p> : !page ? <p>Loading page…</p>
      : <article><h1>{page.title}</h1><div className="markdown"><Markdown>{page.body}</Markdown></div></article>}
  </main>;
}

function Blog() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { cmsClient.content("posts").then(setPosts).catch((err: Error) => setError(err.message)); }, []);
  return <main className="collection">
    <div className="section-heading"><h1>Blog</h1></div>
    {error && <p role="alert">Could not load posts: {error}</p>}
    {!posts && !error && <p>Loading posts…</p>}
    {posts?.length === 0 && <p>No posts have been published yet.</p>}
    <div className="grid">{posts?.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug)).map((post) =>
      <article className="card" key={post.slug}>
        {post.imageId && <img src={`/api/media/${encodeURIComponent(post.imageId)}`} alt="" />}
        <div className="card-body"><time dateTime={post.date}>{post.date}</time><h2>{post.title}</h2><p>{post.summary}</p>
          <a href={`/blog/${encodeURIComponent(post.slug)}`}>Read post</a></div>
      </article>)}</div>
  </main>;
}

function PostView({ slug }: { slug: string }) {
  const [post, setPost] = useState<Post | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { cmsClient.contentItem("posts", slug).then(setPost).catch((err: Error) => setError(err.message)); }, [slug]);
  return <main className="collection">
    {error ? <p role="alert">Could not load post: {error}</p> : !post ? <p>Loading post…</p>
      : <article><h1>{post.title}</h1><time dateTime={post.date}>{post.date}</time>
        {post.imageId && <img className="post-image" src={`/api/media/${encodeURIComponent(post.imageId)}`} alt="" />}
        <div className="markdown"><Markdown>{post.body}</Markdown></div></article>}
  </main>;
}
