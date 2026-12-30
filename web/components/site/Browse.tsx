"use client";

import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Kind, type Browse as BrowseData, type Card } from "../../lib/catalog";
import { browseUrl, useApi } from "../../lib/library";
import { focusRing, Notice, primaryButton, Skeleton, Tile, type Open } from "./media";

const gridClass = (wide: boolean) =>
  `grid gap-x-4 gap-y-7 ${wide ? "grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] 2xl:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]"}`;

/** Grade com rolagem infinita. Remonte (key) quando tipo, categoria ou busca mudarem. */
function Grid({ kind, category, search, onOpen }: { kind: Kind; category: string; search: string; onOpen: Open }) {
  const [items, setItems] = useState<Card[]>([]);
  const [skip, setSkip] = useState(0);
  const { data, failed, retry } = useApi<BrowseData>(browseUrl(kind, category, search, skip));
  const sentinel = useRef<HTMLDivElement>(null);
  const wide = kind === Kind.Channel;

  useEffect(() => {
    if (!data) return;
    setItems((current) => {
      const known = new Set(current.map((item) => item.id));
      return [...current, ...data.items.filter((item) => !known.has(item.id))];
    });
  }, [data]);

  const more = data !== null && data.items.length > 0 && items.length < data.total;

  useEffect(() => {
    const element = sentinel.current;
    if (!element || !more) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setSkip(items.length);
      },
      { rootMargin: "800px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [more, items.length]);

  if (data && !items.length && !data.items.length) {
    return <Notice title="Nada encontrado" text="Tente outro nome ou escolha outra categoria." />;
  }

  return (
    <>
      <div className={gridClass(wide)}>
        {items.map((card) => (
          <Tile key={card.id} card={card} onOpen={onOpen} />
        ))}
        {!data && !failed && <Skeleton wide={wide} />}
      </div>
      {failed && (
        <Notice title="Não deu para carregar" text="Confira a conexão e tente de novo.">
          <button type="button" className={primaryButton} onClick={retry}>
            Tentar de novo
          </button>
        </Notice>
      )}
      <div ref={sentinel} className="h-px" />
    </>
  );
}

export function Browse({ kind, search, title, initialCategory, onOpen }: {
  kind: Kind;
  search: string;
  title: string;
  initialCategory: string;
  onOpen: Open;
}) {
  const [category, setCategory] = useState(initialCategory);
  const { data } = useApi<BrowseData>(browseUrl(kind));
  const chip = `relative shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${focusRing}`;

  return (
    <div className="px-5 pt-24 sm:px-10">
      <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">
        {search ? `${title} com “${search}”` : title}
      </h1>
      <div role="group" aria-label="Categorias" className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 py-5 sm:-mx-10 sm:px-10">
        {["", ...(data?.categories ?? [])].map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={category === name}
            onClick={() => setCategory(name)}
            className={`${chip} ${category === name ? "text-white" : "bg-white ring-1 ring-line hover:ring-ink"}`}
          >
            {category === name && (
              <motion.span layoutId="chip" className="absolute inset-0 rounded-full bg-ink" />
            )}
            <span className="relative">{name || "Tudo"}</span>
          </button>
        ))}
      </div>
      <Grid key={`${kind}|${category}|${search}`} kind={kind} category={category} search={search} onOpen={onOpen} />
    </div>
  );
}
