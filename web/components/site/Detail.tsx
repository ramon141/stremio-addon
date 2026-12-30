"use client";

import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { ApiRoute, Kind, type Card, type Detail as DetailData, type PlaySource } from "../../lib/catalog";
import { useApi, type Watched } from "../../lib/library";
import { Player } from "../Player";
import { Art, focusRing, primaryButton, softButton } from "./media";

interface Playing {
  season: number;
  episode: number;
  source: PlaySource;
}

/** Vários vídeos com o mesmo nome viram "Dublado", "Dublado 2"... */
function options(sources: PlaySource[]): PlaySource[] {
  const seen = new Map<string, number>();
  return sources.map((source) => {
    const count = (seen.get(source.label) ?? 0) + 1;
    seen.set(source.label, count);
    return count > 1 ? { ...source, label: `${source.label} ${count}` } : source;
  });
}

const pick = (sources: PlaySource[], label: string): PlaySource | undefined =>
  options(sources).find((source) => source.label === label) ?? options(sources)[0];

export function Detail({
  card,
  layoutId,
  last,
  saved,
  onToggle,
  onWatch,
  onClose,
}: {
  card: Card;
  layoutId: string;
  last?: Watched;
  saved: boolean;
  onToggle: () => void;
  onWatch: (entry: Watched) => void;
  onClose: () => void;
}) {
  const { data, failed, retry } = useApi<DetailData>(`${ApiRoute.Detail}?id=${encodeURIComponent(card.id)}`);
  const [season, setSeason] = useState(last?.season ?? 0);
  const [label, setLabel] = useState(last?.label ?? "");
  const [playing, setPlaying] = useState<Playing | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const channel = card.kind === Kind.Channel;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
      opener?.focus({ preventScroll: true });
    };
  }, []);

  const episodes = data?.seasons.flatMap((entry) => entry.episodes.map((item) => ({ ...item, season: entry.season }))) ?? [];
  const current = data?.seasons.find((entry) => entry.season === season) ?? data?.seasons[0];
  const resume = episodes.find((item) => item.season === last?.season && item.episode === last?.episode) ?? episodes[0];
  const sources = card.kind === Kind.Series ? (resume?.sources ?? []) : (data?.sources ?? []);
  const labels = options(card.kind === Kind.Series ? (current?.episodes.flatMap((item) => item.sources) ?? []) : sources)
    .map((source) => (card.kind === Kind.Series ? source.label.replace(/ \d+$/, "") : source.label))
    .filter((value, position, all) => all.indexOf(value) === position);
  const chosen = labels.includes(label) ? label : (labels[0] ?? "");

  function play(list: PlaySource[], seasonNumber = 0, episode = 0) {
    const source = pick(list, chosen);
    if (!source) return;
    setPlaying({ season: seasonNumber, episode, source });
    onWatch({ card: { id: card.id, kind: card.kind, name: card.name, poster: card.poster, category: card.category }, season: seasonNumber, episode, label: chosen });
  }

  const position = episodes.findIndex((item) => item.season === playing?.season && item.episode === playing?.episode);
  const next = position >= 0 ? episodes[position + 1] : undefined;

  return (
    <dialog
      ref={dialog}
      aria-label={card.name}
      onCancel={(event) => {
        event.preventDefault();
        if (event.target !== event.currentTarget) return;
        if (playing) setPlaying(null);
        else onClose();
      }}
      className="m-0 size-full max-h-none max-w-none overflow-y-auto bg-transparent text-ink backdrop:bg-transparent"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 bg-ink/40 backdrop-blur-md"
      />
      <div className="pointer-events-none relative flex min-h-full items-end justify-center sm:items-start sm:p-8">
        <motion.article
          initial={{ opacity: 0, y: 80 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 60 }}
          transition={{ type: "spring", stiffness: 260, damping: 28 }}
          className="pointer-events-auto relative mt-14 w-full max-w-4xl overflow-hidden rounded-t-[2rem] bg-white shadow-2xl sm:mt-0 sm:rounded-[2rem]"
        >
          <button
            type="button"
            aria-label="Fechar"
            autoFocus
            onClick={onClose}
            className={`absolute right-4 top-4 z-10 grid size-11 place-items-center rounded-full bg-white text-xl shadow-lg transition hover:rotate-90 ${focusRing}`}
          >
            ✕
          </button>
          <div className="relative h-44 overflow-hidden bg-studio sm:h-80">
            {data?.backdrop ? (
              <Art src={data.backdrop} name="" fit="object-cover object-top" />
            ) : (
              <div className="size-full scale-125 opacity-50 blur-2xl">
                <Art src={card.poster} name="" />
              </div>
            )}
            <div className="absolute inset-0 bg-linear-to-t from-white to-transparent" />
          </div>

          <div className="relative -mt-20 flex flex-col gap-6 px-5 pb-8 sm:-mt-28 sm:flex-row sm:px-8">
            <motion.div
              layoutId={layoutId}
              className={`shrink-0 self-start overflow-hidden rounded-2xl shadow-xl ring-4 ring-white ${channel ? "aspect-video w-48 bg-ink p-4" : "aspect-2/3 w-32 bg-white sm:w-52"}`}
            >
              <Art src={card.poster} name={card.name} fit={channel ? "object-contain" : "object-cover"} />
            </motion.div>

            <div className="min-w-0 flex-1 sm:pt-28">
              <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{card.name}</h2>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
                {channel && <span className="rounded-full bg-onair px-3 py-1 text-white">Ao vivo</span>}
                {[data?.year, data?.rating ? `★ ${data.rating.toFixed(1)}` : null, card.category]
                  .filter(Boolean)
                  .map((fact) => (
                    <span key={fact} className="rounded-full bg-studio px-3 py-1">
                      {fact}
                    </span>
                  ))}
              </p>
              {data?.overview && <p className="mt-4 leading-relaxed text-muted">{data.overview}</p>}

              {failed && (
                <p role="alert" className="mt-4 rounded-xl bg-onair/10 px-4 py-3 text-onair">
                  Não deu para carregar este título.{" "}
                  <button type="button" onClick={retry} className={`font-semibold underline ${focusRing}`}>
                    Tentar de novo
                  </button>
                </p>
              )}
              {!data && !failed && (
                <div className="mt-5 space-y-3" aria-label="Carregando">
                  <div className="shimmer h-4 rounded-full" />
                  <div className="shimmer h-4 w-2/3 rounded-full" />
                  <div className="shimmer h-12 w-40 rounded-full" />
                </div>
              )}

              {labels.length > 1 && (
                <div role="group" aria-label={channel ? "Qualidade" : "Áudio"} className="mt-5 flex flex-wrap gap-2">
                  {labels.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={value === chosen}
                      onClick={() => setLabel(value)}
                      className={`rounded-full bg-studio px-4 py-2 text-sm font-semibold transition aria-pressed:bg-signal aria-pressed:text-white ${focusRing}`}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-5 flex flex-wrap gap-3">
                {sources.length > 0 && (
                  <button type="button" className={primaryButton} onClick={() => play(sources, resume?.season, resume?.episode)}>
                    <span aria-hidden>▶</span>
                    {card.kind === Kind.Series && resume
                      ? `${last ? "Continuar" : "Assistir"} T${resume.season}:E${resume.episode}`
                      : "Assistir"}
                  </button>
                )}
                <button type="button" className={softButton} aria-pressed={saved} onClick={onToggle}>
                  <motion.span key={String(saved)} initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }} aria-hidden>
                    {saved ? "✓" : "+"}
                  </motion.span>
                  {saved ? "Na minha lista" : "Minha lista"}
                </button>
              </div>
              {data && !sources.length && <p className="mt-4 text-muted">Nenhum vídeo disponível no momento.</p>}
            </div>
          </div>

          {data && current && (
            <div className="border-t border-line px-5 py-6 sm:px-8">
              <div role="group" aria-label="Temporadas" className="no-scrollbar flex gap-2 overflow-x-auto p-1">
                {data.seasons.map((entry) => (
                  <button
                    key={entry.season}
                    type="button"
                    aria-pressed={entry.season === current.season}
                    onClick={() => setSeason(entry.season)}
                    className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-line transition aria-pressed:bg-ink aria-pressed:text-white ${focusRing}`}
                  >
                    Temporada {entry.season}
                  </button>
                ))}
              </div>
              <motion.ol
                key={current.season}
                initial="hidden"
                animate="shown"
                variants={{ shown: { transition: { staggerChildren: 0.02 } } }}
                className="mt-4 grid gap-3 sm:grid-cols-2"
              >
                {current.episodes.map((item) => {
                  const watched = last?.season === current.season && last.episode === item.episode;
                  return (
                    <motion.li key={item.episode} variants={{ hidden: { opacity: 0, x: -16 }, shown: { opacity: 1, x: 0 } }}>
                      <button
                        type="button"
                        onClick={() => play(item.sources, current.season, item.episode)}
                        className={`group flex w-full items-center gap-4 rounded-2xl bg-studio p-3 text-left transition hover:bg-ink hover:text-white ${focusRing}`}
                      >
                        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-white font-display text-lg font-bold text-ink transition group-hover:scale-110">
                          {item.episode}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold">Episódio {item.episode}</span>
                          {watched && <span className="block text-sm text-onair">Último que você abriu</span>}
                        </span>
                        <span aria-hidden>▶</span>
                      </button>
                    </motion.li>
                  );
                })}
              </motion.ol>
            </div>
          )}
        </motion.article>
      </div>

      {playing && (
        <Player
          key={playing.source.url}
          url={playing.source.url}
          live={channel}
          title={card.name}
          subtitle={card.kind === Kind.Series ? `Temporada ${playing.season}, episódio ${playing.episode}` : playing.source.label}
          onClose={() => setPlaying(null)}
          onNext={next ? () => play(next.sources, next.season, next.episode) : undefined}
        />
      )}
    </dialog>
  );
}
