"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useId, useState } from "react";
import type { Hero as HeroItem } from "../../lib/catalog";
import { Art, focusRing, primaryButton, softButton, type Open } from "./media";

const ROTATE_SECONDS = 8;

export function Hero({
  items,
  onOpen,
  saved,
  onToggle,
}: {
  items: HeroItem[];
  onOpen: Open;
  saved: (id: string) => boolean;
  onToggle: (item: HeroItem) => void;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const still = useReducedMotion();
  const layoutId = useId();
  const item = items[index % items.length];

  return (
    <section
      aria-roledescription="carrossel"
      aria-label="Destaques"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative isolate flex min-h-[34rem] items-end overflow-hidden sm:min-h-[38rem] 2xl:min-h-[48rem]"
    >
      <AnimatePresence initial={false}>
        <motion.div
          key={item.id}
          initial={{ opacity: 0, scale: 1.08 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          transition={{ opacity: { duration: 0.9 }, scale: { duration: ROTATE_SECONDS, ease: "easeOut" } }}
          className="absolute inset-0 -z-10"
        >
          {item.backdrop ? (
            <Art src={item.backdrop} name="" fit="object-cover object-top" />
          ) : (
            // Sem imagem larga: a própria capa, desfocada, vira o fundo.
            <div className="size-full scale-125 opacity-60 blur-2xl">
              <Art src={item.poster} name="" />
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      <div className="absolute inset-0 -z-10 bg-linear-to-t from-studio via-studio/70 to-transparent md:bg-linear-to-r md:via-studio/80" />
      <div className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-linear-to-t from-studio to-transparent" />

      <div className="flex w-full items-end justify-between gap-10 px-5 pb-10 sm:px-10">
        <AnimatePresence mode="wait">
          <motion.div
            key={item.id}
            initial="hidden"
            animate="shown"
            exit={{ opacity: 0, y: -12 }}
            variants={{ shown: { transition: { staggerChildren: 0.08 } } }}
            className="max-w-xl 2xl:max-w-3xl"
          >
            {[
              <h1 key="title" className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl 2xl:text-7xl">
                {item.name}
              </h1>,
              <p key="category" className="mt-3 font-semibold text-signal">{item.category}</p>,
              <p key="overview" className="mt-2 line-clamp-3 text-base text-muted sm:text-lg 2xl:text-xl">
                {item.overview}
              </p>,
              <div key="actions" className="mt-6 flex flex-wrap gap-3">
                <button type="button" className={primaryButton} onClick={() => onOpen(item, layoutId)}>
                  <span aria-hidden>▶</span> Assistir
                </button>
                <button type="button" className={softButton} aria-pressed={saved(item.id)} onClick={() => onToggle(item)}>
                  <span aria-hidden>{saved(item.id) ? "✓" : "+"}</span> Minha lista
                </button>
              </div>,
            ].map((child) => (
              <motion.div key={child.key} variants={{ hidden: { opacity: 0, y: 24 }, shown: { opacity: 1, y: 0 } }}>
                {child}
              </motion.div>
            ))}
          </motion.div>
        </AnimatePresence>

        <AnimatePresence mode="wait">
          <motion.button
            key={item.id}
            type="button"
            aria-label={`Ver ${item.name}`}
            onClick={() => onOpen(item, layoutId)}
            initial={{ opacity: 0, rotate: 6, x: 40 }}
            animate={{ opacity: 1, rotate: 2, x: 0 }}
            exit={{ opacity: 0, rotate: -4, x: -20 }}
            whileHover={{ rotate: 0, scale: 1.04 }}
            className={`hidden w-56 shrink-0 rounded-3xl lg:block 2xl:w-72 ${focusRing}`}
          >
            <motion.span layoutId={layoutId} className="block aspect-2/3 overflow-hidden rounded-3xl shadow-2xl shadow-ink/30 ring-4 ring-white">
              <Art src={item.poster} name={item.name} />
            </motion.span>
          </motion.button>
        </AnimatePresence>
      </div>

      <div className="absolute bottom-3 left-5 flex gap-2 sm:left-10">
        {items.map((entry, position) => (
          <button
            key={entry.id}
            type="button"
            aria-label={`Destaque ${position + 1}: ${entry.name}`}
            aria-current={position === index % items.length}
            onClick={() => setIndex(position)}
            className={`h-2 overflow-hidden rounded-full bg-ink/20 transition-all aria-current:w-14 ${position === index % items.length ? "w-14" : "w-4"} ${focusRing}`}
          >
            {position === index % items.length && (
              // O próprio indicador marca o tempo da rotação.
              <span
                className="color-bars hero-timer block h-full"
                style={{
                  animationDuration: `${ROTATE_SECONDS}s`,
                  animationPlayState: paused ? "paused" : "running",
                  animationName: still ? "none" : undefined,
                }}
                onAnimationEnd={() => setIndex((current) => (current + 1) % items.length)}
              />
            )}
          </button>
        ))}
      </div>
    </section>
  );
}
