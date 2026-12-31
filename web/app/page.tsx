"use client";

import { enableRemote } from "../lib/remote";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useEffect, useState } from "react";
import { Browse } from "../components/site/Browse";
import { Detail } from "../components/site/Detail";
import { Hero } from "../components/site/Hero";
import { focusRing, Notice, primaryButton, Rail, Skeleton, Tile, type Open } from "../components/site/media";
import { ApiRoute, Kind, type Browse as BrowseData, type Card, type Home } from "../lib/catalog";
import { browseUrl, useApi, useLibrary, type Watched } from "../lib/library";

const HOME = "home";
type Tab = typeof HOME | Kind;
const TABS: { id: Tab; label: string }[] = [
  { id: HOME, label: "Início" },
  { id: Kind.Movie, label: "Filmes" },
  { id: Kind.Series, label: "Séries" },
  { id: Kind.Channel, label: "Canais ao vivo" },
];
const titleOf = (tab: Tab): string => TABS.find((entry) => entry.id === tab)?.label ?? "";
const SEARCH_DELAY_MS = 350;

/** Uma fileira por tipo quando a busca é feita no Início. */
function SearchRail({ kind, search, onOpen, onAll }: { kind: Kind; search: string; onOpen: Open; onAll: () => void }) {
  const { data, failed, retry } = useApi<BrowseData>(browseUrl(kind, "", search));
  if (failed) {
    return (
      <p role="alert" className="px-5 py-4 sm:px-10">
        Não deu para buscar em {titleOf(kind)}.{" "}
        <button type="button" onClick={retry} className={`font-semibold text-signal underline ${focusRing}`}>
          Tentar de novo
        </button>
      </p>
    );
  }
  if (data && !data.items.length) {
    return <p className="px-5 py-4 text-muted sm:px-10">{titleOf(kind)}: nada com esse nome.</p>;
  }
  return (
    <Rail title={titleOf(kind)} wide={kind === Kind.Channel} action="Ver tudo" onAction={onAll}>
      {data
        ? data.items.map((card) => <Tile key={card.id} card={card} onOpen={onOpen} />)
        : Array.from({ length: 8 }, (_, index) => <Skeleton key={index} count={1} wide={kind === Kind.Channel} />)}
    </Rail>
  );
}

export default function Page() {
  useEffect(enableRemote, []);
  const [tab, setTab] = useState<Tab>(HOME);
  const [category, setCategory] = useState("");
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<{ card: Card; layoutId: string } | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const home = useApi<Home>(ApiRoute.Home);
  const library = useLibrary();

  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const onOpen: Open = (card, layoutId) => setOpen({ card, layoutId });
  const saved = (id: string) => library.list.some((item) => item.id === id);
  const go = (next: Tab, nextCategory = "") => {
    setTab(next);
    setCategory(nextCategory);
    window.scrollTo({ top: 0 });
  };

  const saveRail = (title: string, cards: Card[], note?: (card: Card) => string | undefined) =>
    cards.length > 0 && (
      <Rail title={title}>
        {cards.map((card) => (
          <Tile key={card.id} card={card} onOpen={onOpen} note={note?.(card)} />
        ))}
      </Rail>
    );
  const episodeNote = (card: Card) => {
    const entry: Watched | undefined = library.watched.find((item) => item.card.id === card.id);
    return entry && card.kind === Kind.Series ? `Temporada ${entry.season}, episódio ${entry.episode}` : undefined;
  };

  function content() {
    if (tab !== HOME) {
      return (
        <Browse
          key={`${tab}|${category}`}
          kind={tab}
          initialCategory={category}
          search={search}
          title={titleOf(tab)}
          onOpen={onOpen}
        />
      );
    }
    if (search) {
      return (
        <div className="pt-24">
          <h1 className="px-5 font-display text-4xl font-bold tracking-tight sm:px-10">Resultados para “{search}”</h1>
          {Object.values(Kind).map((kind) => (
            <SearchRail key={`${kind}|${search}`} kind={kind} search={search} onOpen={onOpen} onAll={() => go(kind)} />
          ))}
        </div>
      );
    }
    if (home.failed) {
      return (
        <div className="pt-24">
          <Notice title="Não deu para carregar" text="Confira a conexão e tente de novo.">
            <button type="button" className={primaryButton} onClick={home.retry}>
              Tentar de novo
            </button>
          </Notice>
        </div>
      );
    }
    if (!home.data) {
      return (
        <div aria-busy="true" aria-label="Carregando">
          <div className="shimmer h-[34rem]" />
          <div className="flex gap-4 overflow-hidden px-5 py-10 sm:px-10">
            {Array.from({ length: 10 }, (_, index) => (
              <div key={index} className="w-32 shrink-0 sm:w-44">
                <Skeleton count={1} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    const { hero, rows } = home.data;
    if (!hero.length && !rows.length) {
      return (
        <div className="pt-24">
          <Notice title="A OlgaTV está vazia" text="Envie uma lista para os filmes, séries e canais aparecerem aqui.">
            <a href="/admin" className={primaryButton}>
              Enviar uma lista
            </a>
          </Notice>
        </div>
      );
    }
    return (
      <>
        {hero.length > 0 && <Hero items={hero} onOpen={onOpen} saved={saved} onToggle={library.toggle} />}
        <div className={hero.length ? "" : "pt-24"}>
          {saveRail("Continuar assistindo", library.watched.map((entry) => entry.card), episodeNote)}
          {saveRail("Minha lista", library.list)}
          {rows.map((row) => (
            <motion.div
              key={`${row.kind}|${row.title}`}
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "0px 0px -80px" }}
              transition={{ duration: 0.5 }}
            >
              <Rail
                title={row.title}
                wide={row.kind === Kind.Channel}
                action="Ver tudo"
                onAction={() => go(row.kind, row.category)}
              >
                {row.items.map((card) => (
                  <Tile key={card.id} card={card} onOpen={onOpen} />
                ))}
              </Rail>
            </motion.div>
          ))}
        </div>
      </>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <header
        className={`fixed inset-x-0 top-0 z-30 flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 transition-colors sm:px-10 ${scrolled || tab !== HOME || search ? "bg-white/90 shadow-sm backdrop-blur-xl" : "bg-linear-to-b from-white from-30% via-white/80 to-transparent"}`}
      >
        <button type="button" onClick={() => { setText(""); setSearch(""); go(HOME); }} className={`flex items-center gap-2 rounded-lg ${focusRing}`}>
          <img src="/logo.svg" alt="" className="size-10" />
          <span className="font-display text-xl font-bold tracking-tight">Olga<span className="text-signal">TV</span></span>
        </button>
        <nav aria-label="Seções" className="no-scrollbar order-3 flex w-full gap-1 overflow-x-auto lg:order-none lg:w-auto">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-current={tab === entry.id ? "page" : undefined}
              onClick={() => go(entry.id)}
              className={`relative shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition-colors 2xl:text-base ${tab === entry.id ? "text-white" : "hover:bg-ink/10"} ${focusRing}`}
            >
              {tab === entry.id && (
                <motion.span layoutId="tab" className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 420, damping: 34 }} />
              )}
              <span className="relative">{entry.label}</span>
            </button>
          ))}
        </nav>
        <label className="ml-auto min-w-0 flex-1 sm:max-w-72">
          <span className="sr-only">Buscar</span>
          <input
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Buscar filme, série ou canal"
            className={`w-full rounded-full bg-white px-4 py-2 text-sm ring-1 ring-line ${focusRing}`}
          />
        </label>
      </header>

      <main className="min-h-screen overflow-x-clip pb-10">{content()}</main>

      <footer className="px-5 pb-8 text-sm text-muted sm:px-10">
        <a href="/admin" className={`rounded underline-offset-4 hover:underline ${focusRing}`}>
          Administração
        </a>
      </footer>

      <AnimatePresence>
        {open && (
          <Detail
            key={open.layoutId}
            card={open.card}
            layoutId={open.layoutId}
            last={library.watched.find((entry) => entry.card.id === open.card.id)}
            saved={saved(open.card.id)}
            onToggle={() => library.toggle(open.card)}
            onWatch={library.remember}
            onClose={() => setOpen(null)}
          />
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
