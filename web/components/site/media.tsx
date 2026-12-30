"use client";

import { motion } from "motion/react";
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Kind, type Card } from "../../lib/catalog";

export type Open = (card: Card, layoutId: string) => void;

export const focusRing = "focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-signal";
export const primaryButton = `inline-flex items-center justify-center gap-2 rounded-full bg-ink px-6 py-3 font-semibold text-white shadow-lg shadow-ink/20 transition hover:bg-signal active:scale-95 ${focusRing}`;
export const softButton = `inline-flex items-center justify-center gap-2 rounded-full bg-white/90 px-6 py-3 font-semibold text-ink ring-1 ring-line backdrop-blur transition hover:ring-ink active:scale-95 ${focusRing}`;

/** Imagem com um cartão desenhado quando a capa falta ou não carrega. */
export function Art({ src, name, fit = "object-cover" }: { src: string | null; name: string; fit?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  if (!src || broken === src) {
    return (
      <span className="flex size-full flex-col justify-between bg-linear-to-br from-white to-line p-3 text-left">
        <span className="color-bars h-1.5 w-10 rounded-full" />
        <span className="line-clamp-4 font-display text-base font-bold leading-tight text-ink">{name}</span>
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      ref={(image) => {
        if (image?.complete) setLoaded(true);
      }}
      onLoad={() => setLoaded(true)}
      onError={() => setBroken(src)}
      className={`size-full transition-opacity duration-500 ${fit} ${loaded ? "opacity-100" : "opacity-0"}`}
    />
  );
}

export function Tile({ card, onOpen, note }: { card: Card; onOpen: Open; note?: string }) {
  const layoutId = useId();
  const channel = card.kind === Kind.Channel;
  return (
    <motion.button
      type="button"
      data-tile
      onClick={() => onOpen(card, layoutId)}
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      whileHover={{ y: -8, scale: 1.04 }}
      whileFocus={{ y: -8, scale: 1.04 }}
      whileTap={{ scale: 0.97 }}
      transition={{ type: "spring", stiffness: 320, damping: 26 }}
      className={`group block w-full rounded-2xl text-left ${focusRing}`}
    >
      <motion.span
        layoutId={layoutId}
        className={`relative block overflow-hidden rounded-2xl shadow-md shadow-ink/10 ring-1 ring-ink/5 transition-shadow group-hover:shadow-2xl group-hover:shadow-ink/25 ${channel ? "aspect-video bg-ink p-4" : "aspect-2/3 bg-white"}`}
      >
        <Art src={card.poster} name={card.name} fit={channel ? "object-contain" : "object-cover"} />
        {channel && <span className="absolute right-2 top-2 size-2 rounded-full bg-onair" aria-hidden />}
      </motion.span>
      <span className="mt-2 block truncate text-sm font-semibold 2xl:text-base">{card.name}</span>
      <span className="block truncate text-xs text-muted 2xl:text-sm">{note ?? card.category}</span>
    </motion.button>
  );
}

const DRAG_THRESHOLD = 8;

/** Fileira horizontal: arraste com o mouse, deslize no toque, setas na tela e no teclado. */
export function Rail({
  title,
  action,
  onAction,
  wide,
  children,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  wide?: boolean;
  children: ReactNode[];
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef({ active: false, moved: false, x: 0, left: 0 });

  const scroll = (direction: number) =>
    track.current?.scrollBy({ left: direction * track.current.clientWidth * 0.85, behavior: "smooth" });

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || !track.current) return;
    drag.current = { active: true, moved: false, x: event.clientX, left: track.current.scrollLeft };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state.active || !track.current) return;
    const distance = event.clientX - state.x;
    if (Math.abs(distance) > DRAG_THRESHOLD) state.moved = true;
    if (state.moved) track.current.scrollLeft = state.left - distance;
  };
  const release = () => (drag.current.active = false);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step || !track.current) return;
    const tiles = [...track.current.querySelectorAll<HTMLElement>("[data-tile]")];
    const target = tiles[tiles.findIndex((tile) => tile === document.activeElement) + step];
    if (!target) return;
    event.preventDefault();
    target.focus();
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const arrow = `hidden size-10 place-items-center rounded-full bg-white text-xl shadow ring-1 ring-line transition hover:bg-ink hover:text-white sm:grid ${focusRing}`;

  return (
    <section className="py-4" aria-label={title}>
      <div className="flex items-center gap-3 px-5 sm:px-10">
        <h2 className="min-w-0 truncate font-display text-xl font-bold tracking-tight sm:text-2xl 2xl:text-3xl">
          {title}
        </h2>
        {action && (
          <button
            type="button"
            onClick={onAction}
            className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold text-signal hover:bg-signal/10 ${focusRing}`}
          >
            {action}
          </button>
        )}
        <div className="ml-auto flex gap-2">
          <button type="button" aria-label={`Voltar em ${title}`} onClick={() => scroll(-1)} className={arrow}>
            ‹
          </button>
          <button type="button" aria-label={`Avançar em ${title}`} onClick={() => scroll(1)} className={arrow}>
            ›
          </button>
        </div>
      </div>
      <motion.div
        layoutScroll
        ref={track}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerLeave={release}
        onClickCapture={(event) => {
          // Soltar depois de arrastar não deve abrir o título.
          if (drag.current.moved) event.stopPropagation();
          drag.current.moved = false;
        }}
        onKeyDown={onKeyDown}
        className="no-scrollbar flex gap-4 overflow-x-auto scroll-px-10 px-5 pb-6 pt-5 sm:gap-5 sm:px-10"
      >
        {children.map((child, index) => (
          <div
            key={index}
            className={`shrink-0 ${wide ? "w-48 sm:w-60 2xl:w-72" : "w-32 sm:w-44 2xl:w-56"}`}
          >
            {child}
          </div>
        ))}
      </motion.div>
    </section>
  );
}

export function Skeleton({ count = 12, wide }: { count?: number; wide?: boolean }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={`shimmer rounded-2xl ${wide ? "aspect-video" : "aspect-2/3"}`} />
      ))}
    </>
  );
}

export function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      className="mx-auto flex max-w-md flex-col items-center px-6 py-24 text-center"
      role="status"
    >
      <div className="color-bars mb-6 h-2 w-32 rounded-full" aria-hidden />
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      <p className="mt-2 text-muted">{text}</p>
      <div className="mt-6">{children}</div>
    </motion.div>
  );
}
