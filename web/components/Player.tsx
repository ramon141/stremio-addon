"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import {
  bufferPercent,
  Failure,
  FAILURE_TEXT,
  failureForStatus,
  formatTime,
  HIDE_CONTROLS_MS,
  loadScript,
  Phase,
  probeFailure,
  readPosition,
  SAVE_EVERY_SECONDS,
  savePosition,
  SEEK_SECONDS,
  START_TIMEOUT_MS,
  VOLUME_STEP,
} from "./player-utils";
import type Mpegts from "mpegts.js";

export interface PlayerProps {
  url: string;
  live: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onNext?: () => void;
}

interface LiveCallbacks {
  onBuffering: (active: boolean) => void;
  onBlocked: () => void;
  onFail: (type?: string, info?: { code?: number }) => void;
}

declare global {
  interface Window {
    /** Definido em public/live.js, o mesmo da TV. */
    startLive: (mpegts: typeof Mpegts, video: HTMLVideoElement, url: string, callbacks: LiveCallbacks) => () => void;
    holdFilm: (video: HTMLVideoElement, onBlocked: () => void) => () => void;
  }
}

/** O iPhone só amplia o próprio elemento de vídeo. */
type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

const ICON = {
  play: "M8 5v14l11-7z",
  pause: "M6 5h4v14H6zM14 5h4v14h-4z",
  back: "M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z",
  next: "M6 5v14l9-7zM16 5h3v14h-3z",
  volume: "M4 9v6h4l5 5V4L8 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z",
  muted: "M4 9v6h4l5 5V4L8 9zm11 .4L16.4 8l2.1 2.1L20.600 8 22 9.4 19.900 11.5l2.100 2.1-1.400 1.4-2.100-2.1-2.100 2.1-1.400-1.4 2.100-2.1z",
  pip: "M3 5h18v14H3zm2 2v10h14V7zm6 4h7v5h-7z",
  full: "M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z",
  rewind: "M11 6v12l-8.5-6zm10 0v12l-8.500-6z",
  forward: "M3 6l8.500 6L3 18zm10 0l8.500 6-8.500 6z",
} as const;

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal";

interface ControlProps {
  icon: keyof typeof ICON;
  label: string;
  onClick: () => void;
  primary?: boolean;
  children?: ReactNode;
}

function Control({ icon, label, onClick, primary = false, children }: ControlProps) {
  return (
    <motion.button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      whileHover={{ scale: 1.1 }}
      whileTap={{ scale: 0.9 }}
      className={`flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full ${
        primary ? "bg-signal text-white shadow-lg shadow-signal/40" : "text-ink hover:bg-studio"
      } ${children ? "px-4" : ""} ${focusRing}`}
    >
      <svg viewBox="0 0 24 24" className="size-6 fill-current" aria-hidden>
        <path d={ICON[icon]} />
      </svg>
      {children}
    </motion.button>
  );
}

export function Player({ url, live, title, subtitle, onClose, onNext }: PlayerProps) {
  const container = useRef<HTMLDivElement>(null);
  const video = useRef<FullscreenVideo>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>(Phase.Loading);
  const [failure, setFailure] = useState<Failure>(Failure.Silent);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [percentLoaded, setPercentLoaded] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [visible, setVisible] = useState(true);
  const [canPip, setCanPip] = useState(false);

  // A posição é guardada pelo nome: os endereços mudam quando a lista é reimportada.
  const positionKey = `player:position:${title}|${subtitle ?? ""}`;

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    let disposed = false;
    let destroy = () => {};
    let savedAt = 0;
    setPhase(Phase.Loading);
    setTime(0);
    setDuration(0);
    setBuffered(0);

    const release = () => {
      destroy();
      destroy = () => {};
      element.pause();
      element.removeAttribute("src");
      element.load();
    };
    let failed = false;
    const fail = (reason: Failure) => {
      if (disposed || failed) return;
      failed = true;
      clearTimeout(startTimer);
      // Solta a conexão na hora: o provedor aceita só uma.
      release();
      setFailure(reason);
      setPhase(Phase.Error);
    };
    const startTimer = setTimeout(() => fail(Failure.Silent), START_TIMEOUT_MS);

    const play = () => {
      element.play().catch((error: Error) => {
        // Reprodução automática bloqueada: espera o toque no botão.
        if (!disposed && error.name === "NotAllowedError") {
          clearTimeout(startTimer);
          setPhase(Phase.Paused);
        }
      });
    };

    const handlers: Partial<Record<keyof HTMLMediaElementEventMap, () => void>> = {
      playing: () => {
        clearTimeout(startTimer);
        setPhase(Phase.Playing);
      },
      pause: () => {
        // Pausa feita para juntar reserva no ao vivo.
        if (element.hasAttribute("data-buffering")) return;
        if (!failed) setPhase(Phase.Paused);
        // Ao soltar o vídeo a posição volta a zero; não apagar a que está salva.
        if (!live && element.currentTime > 0) savePosition(positionKey, element.currentTime, element.duration);
      },
      waiting: () => setPhase(Phase.Loading),
      loadedmetadata: () => {
        setDuration(element.duration);
        const saved = live ? 0 : readPosition(positionKey);
        if (saved > 0 && saved < element.duration) element.currentTime = saved;
      },
      durationchange: () => setDuration(element.duration),
      timeupdate: () => {
        setTime(element.currentTime);
        if (live || Math.abs(element.currentTime - savedAt) < SAVE_EVERY_SECONDS) return;
        savedAt = element.currentTime;
        savePosition(positionKey, element.currentTime, element.duration);
      },
      progress: () => {
        const ranges = element.buffered;
        if (ranges.length) setBuffered(ranges.end(ranges.length - 1));
      },
      volumechange: () => {
        setVolume(element.volume);
        setMuted(element.muted);
      },
      error: () => {
        // No ao vivo quem avisa é o mpegts.js.
        if (live || !element.getAttribute("src")) return;
        release();
        void probeFailure(url).then(fail);
      },
      ended: () => {
        if (!live) savePosition(positionKey, element.duration, element.duration);
      },
    };
    const entries = Object.entries(handlers);
    entries.forEach(([name, handler]) => element.addEventListener(name, handler));

    if (live) {
      Promise.all([import("mpegts.js"), loadScript("/live.js")]).then(
        ([{ default: mpegts }]) => {
          if (disposed || failed) return;
          if (!mpegts.isSupported()) return fail(Failure.Format);
          destroy = window.startLive(mpegts, element, new URL(url, window.location.origin).href, {
            onBuffering: (active) => {
              if (active) setPhase(Phase.Loading);
            },
            onBlocked: () => {
              clearTimeout(startTimer);
              setPhase(Phase.Paused);
            },
            onFail: (type, info) => {
              const fallback = type === mpegts.ErrorTypes.MEDIA_ERROR ? Failure.Format : Failure.Silent;
              fail(failureForStatus(info?.code, fallback));
            },
          });
        },
        () => fail(Failure.Format),
      );
    } else {
      loadScript("/live.js").then(
        () => {
          if (disposed || failed) return;
          destroy = window.holdFilm(element, () => setPhase(Phase.Paused));
          element.src = url;
          play();
        },
        () => fail(Failure.Silent),
      );
    }

    return () => {
      disposed = true;
      clearTimeout(startTimer);
      if (!live && element.currentTime > 0) savePosition(positionKey, element.currentTime, element.duration);
      entries.forEach(([name, handler]) => element.removeEventListener(name, handler));
      release();
    };
  }, [url, live, attempt, positionKey]);

  const wake = useCallback(() => {
    setVisible(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setVisible(false), HIDE_CONTROLS_MS);
  }, []);

  useEffect(() => {
    setCanPip(document.pictureInPictureEnabled);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    container.current?.focus();
    wake();
    return () => {
      document.body.style.overflow = overflow;
      clearTimeout(hideTimer.current);
    };
  }, [wake]);

  useEffect(() => {
    if (phase !== Phase.Loading) return;
    const update = () => {
      if (video.current) setPercentLoaded(bufferPercent(video.current));
    };
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, [phase]);

  const togglePlay = () => {
    const element = video.current;
    if (!element || phase === Phase.Error) return;
    if (element.paused) element.play().catch(() => setPhase(Phase.Paused));
    else element.pause();
  };
  const seek = (target: number) => {
    const element = video.current;
    if (!element || live || !Number.isFinite(element.duration)) return;
    element.currentTime = Math.min(Math.max(target, 0), element.duration);
  };
  const changeVolume = (value: number) => {
    const element = video.current;
    if (!element) return;
    element.volume = Math.min(Math.max(value, 0), 1);
    element.muted = element.volume === 0;
  };
  const toggleMute = () => {
    if (video.current) video.current.muted = !video.current.muted;
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (container.current?.requestFullscreen) void container.current.requestFullscreen();
    else video.current?.webkitEnterFullscreen?.();
  };
  const togglePip = () => {
    if (!canPip) return;
    const action = document.pictureInPictureElement
      ? document.exitPictureInPicture()
      : video.current?.requestPictureInPicture();
    action?.catch(() => {});
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      // Botões e controles deslizantes já tratam estas teclas sozinhos.
      if (target instanceof HTMLButtonElement && (event.key === " " || event.key === "Enter")) return;
      if (target instanceof HTMLInputElement && event.key.startsWith("Arrow")) return;
      const shortcuts: Record<string, () => void> = {
        " ": togglePlay,
        k: togglePlay,
        ArrowLeft: () => seek((video.current?.currentTime ?? 0) - SEEK_SECONDS),
        ArrowRight: () => seek((video.current?.currentTime ?? 0) + SEEK_SECONDS),
        ArrowUp: () => changeVolume((video.current?.volume ?? 0) + VOLUME_STEP),
        ArrowDown: () => changeVolume((video.current?.volume ?? 0) - VOLUME_STEP),
        m: toggleMute,
        f: toggleFullscreen,
        p: togglePip,
        n: () => onNext?.(),
        Escape: onClose,
      };
      const action = shortcuts[event.key.length === 1 ? event.key.toLowerCase() : event.key];
      if (!action) return;
      event.preventDefault();
      action();
      wake();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onVideoPointer = (event: PointerEvent) => {
    if (event.pointerType === "mouse") togglePlay();
    else if (visible) setVisible(false);
    else wake();
  };

  const showControls = phase !== Phase.Error && (visible || phase === Phase.Paused);
  const percent = (value: number) => (duration > 0 && Number.isFinite(duration) ? (value / duration) * 100 : 0);
  const silent = muted || volume === 0;

  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        ref={container}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        initial={{ opacity: 0, scale: 1.04 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        onPointerMove={wake}
        onFocus={wake}
        className={`fixed inset-0 z-50 h-dvh overflow-hidden bg-black font-sans outline-none ${showControls ? "" : "cursor-none"}`}
      >
        <video
          ref={video}
          playsInline
          onPointerUp={onVideoPointer}
          onDoubleClick={toggleFullscreen}
          className="size-full object-contain"
        />

        <AnimatePresence>
          {(showControls || phase === Phase.Error) && (
            <motion.header
              key="header"
              initial={{ y: -80, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -80, opacity: 0 }}
              className="absolute inset-x-3 top-3 flex items-center gap-3 rounded-full bg-white/90 py-2 pl-2 pr-5 text-ink shadow-xl backdrop-blur sm:inset-x-auto sm:left-6 sm:top-6 sm:max-w-[70%]"
            >
              <Control icon="back" label="Fechar (Esc)" onClick={onClose} />
              <div className="min-w-0">
                <h2 className="truncate font-display text-lg font-semibold leading-tight">{title}</h2>
                {subtitle && <p className="truncate text-sm text-muted">{subtitle}</p>}
              </div>
              {live && (
                <span className="ml-auto flex shrink-0 items-center gap-2 rounded-full bg-onair/10 px-3 py-1 text-sm font-semibold text-onair">
                  <motion.span
                    animate={{ opacity: [1, 0.25, 1] }}
                    transition={{ duration: 1.6, repeat: Infinity }}
                    className="size-2 rounded-full bg-onair"
                    aria-hidden
                  />
                  Ao vivo
                </span>
              )}
            </motion.header>
          )}

          {phase === Phase.Loading && (
            <motion.div
              key="loading"
              role="status"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-4"
            >
              <div className="flex h-12 items-center gap-1.5" aria-hidden>
                {["#c9ced6", "#f2c700", "#12b5c9", "#2bac4a", "#c43fa6", "#d92d3a", "#2346c9"].map((color, index) => (
                  <motion.span
                    key={color}
                    className="h-12 w-2 rounded-full"
                    style={{ backgroundColor: color }}
                    animate={{ scaleY: [0.3, 1, 0.3] }}
                    transition={{ duration: 0.9, repeat: Infinity, delay: index * 0.09 }}
                  />
                ))}
              </div>
              <span className="rounded-full bg-white/90 px-4 py-1.5 text-sm font-medium text-ink">
                {live ? "Sintonizando" : "Carregando"} {percentLoaded}%
              </span>
            </motion.div>
          )}

          {phase === Phase.Paused && (
            <motion.button
              key="resume"
              type="button"
              aria-label="Reproduzir"
              onClick={togglePlay}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 1.6, opacity: 0 }}
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              className={`absolute inset-0 m-auto flex size-20 items-center justify-center rounded-full bg-white/95 text-signal shadow-2xl ${focusRing}`}
            >
              <svg viewBox="0 0 24 24" className="size-10 fill-current" aria-hidden>
                <path d={ICON.play} />
              </svg>
            </motion.button>
          )}

          {phase === Phase.Error && (
            <motion.div
              key="error"
              role="alert"
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              className="absolute inset-0 m-auto h-fit w-[min(28rem,calc(100%-2rem))] overflow-hidden rounded-3xl bg-white text-center text-ink shadow-2xl"
            >
              <div className="color-bars h-2" aria-hidden />
              <div className="p-7">
                <h3 className="font-display text-2xl font-bold">{FAILURE_TEXT[failure].title}</h3>
                <p className="mt-2 text-muted">{FAILURE_TEXT[failure].detail}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setAttempt((value) => value + 1)}
                    className={`rounded-full bg-signal px-6 py-3 font-semibold text-white hover:bg-ink ${focusRing}`}
                  >
                    Tentar de novo
                  </button>
                  {onNext && (
                    <button
                      type="button"
                      onClick={onNext}
                      className={`rounded-full border border-line px-6 py-3 font-semibold ${focusRing}`}
                    >
                      Próximo episódio
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className={`rounded-full border border-line px-6 py-3 font-semibold ${focusRing}`}
                  >
                    Voltar
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {showControls && (
            <motion.div
              key="controls"
              initial={{ y: 120, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 120, opacity: 0 }}
              transition={{ type: "spring", damping: 26, stiffness: 240 }}
              className="absolute inset-x-3 bottom-3 mx-auto max-w-4xl rounded-3xl bg-white/90 px-3 py-2 text-ink shadow-2xl backdrop-blur pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:bottom-6 sm:px-5 sm:py-3"
            >
              {!live && (
                <div className="flex items-center gap-3 text-sm tabular-nums text-muted">
                  <span>{formatTime(time)}</span>
                  <div className="group relative flex h-6 flex-1 items-center">
                    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-line transition-[height] group-hover:h-2.5">
                      <div className="absolute inset-y-0 left-0 bg-muted/30" style={{ width: `${percent(buffered)}%` }} />
                      <div className="absolute inset-y-0 left-0 bg-signal" style={{ width: `${percent(time)}%` }} />
                    </div>
                    <span
                      className="pointer-events-none absolute size-4 -translate-x-1/2 rounded-full border-2 border-white bg-signal shadow transition-transform group-hover:scale-125 group-has-focus-visible:ring-4 group-has-focus-visible:ring-signal/30"
                      style={{ left: `${percent(time)}%` }}
                      aria-hidden
                    />
                    <input
                      type="range"
                      aria-label="Posição do vídeo"
                      aria-valuetext={`${formatTime(time)} de ${formatTime(duration)}`}
                      min={0}
                      max={Number.isFinite(duration) ? duration : 0}
                      step={1}
                      value={time}
                      onChange={(event) => seek(Number(event.target.value))}
                      className="absolute inset-0 w-full cursor-pointer opacity-0"
                    />
                  </div>
                  <span>{formatTime(duration)}</span>
                </div>
              )}

              <div className="flex items-center gap-1 sm:gap-2">
                <Control
                  icon={phase === Phase.Paused ? "play" : "pause"}
                  label={phase === Phase.Paused ? "Reproduzir (espaço)" : "Pausar (espaço)"}
                  onClick={togglePlay}
                  primary
                />
                {!live && (
                  <>
                    <Control icon="rewind" label={`Voltar ${SEEK_SECONDS} segundos`} onClick={() => seek(time - SEEK_SECONDS)} />
                    <Control icon="forward" label={`Avançar ${SEEK_SECONDS} segundos`} onClick={() => seek(time + SEEK_SECONDS)} />
                  </>
                )}
                <Control icon={silent ? "muted" : "volume"} label={silent ? "Ativar som (M)" : "Silenciar (M)"} onClick={toggleMute} />
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={silent ? 0 : volume}
                  onChange={(event) => changeVolume(Number(event.target.value))}
                  className="hidden w-24 accent-signal sm:block"
                />
                <div className="ml-auto flex items-center gap-1 sm:gap-2">
                  {onNext && (
                    <Control icon="next" label="Próximo episódio (N)" onClick={onNext}>
                      <span className="hidden text-sm font-semibold sm:inline">Próximo episódio</span>
                    </Control>
                  )}
                  {canPip && <Control icon="pip" label="Janela flutuante (P)" onClick={togglePip} />}
                  <Control icon="full" label="Tela cheia (F)" onClick={toggleFullscreen} />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </MotionConfig>
  );
}
