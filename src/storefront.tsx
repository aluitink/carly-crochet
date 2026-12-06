import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import type { CatalogItem } from "../packages/catalog-model/src/index";
import { cmsClient } from "../packages/cms-client/src/index";

export function Storefront() {
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    cmsClient.catalog().then(setItems).catch((err: Error) => setError(err.message));
  }, []);

  return <div className="shell">
    <header className="topbar"><a className="brand" href="/">FIELD <span>&</span> FORM</a><a href="/admin">Editor sign in</a></header>
    <main>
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
    </main>
    <footer>FIELD &amp; FORM <span>Thoughtful things, simply presented.</span></footer>
  </div>;
}
