export const SEEK_SECONDS = 10;
export const VOLUME_STEP = 0.1;
export const HIDE_CONTROLS_MS = 3000;
export const START_TIMEOUT_MS = 40_000;
export const SAVE_EVERY_SECONDS = 5;
export const MIN_RESUME_SECONDS = 15;
export const FINISHED_RATIO = 0.95;
const PROBE_TIMEOUT_MS = 8000;

export const Phase = { Loading: "loading", Playing: "playing", Paused: "paused", Error: "error" } as const;
export type Phase = (typeof Phase)[keyof typeof Phase];

export const Failure = { Format: "format", Refused: "refused", InUse: "inUse", Silent: "silent" } as const;
export type Failure = (typeof Failure)[keyof typeof Failure];

export const FAILURE_TEXT: Record<Failure, { title: string; detail: string }> = {
  [Failure.Format]: {
    title: "Formato não suportado",
    detail: "Este navegador não consegue reproduzir este vídeo. Tente em outro navegador ou aparelho.",
  },
  [Failure.Refused]: {
    title: "O provedor recusou",
    detail: "Confira se a assinatura está ativa. Se outro aparelho estiver assistindo, feche-o e tente de novo.",
  },
  [Failure.InUse]: {
    title: "Assinatura em uso",
    detail: "Outro aparelho está usando a sua assinatura. Feche o vídeo nele e tente de novo.",
  },
  [Failure.Silent]: {
    title: "O vídeo não chegou",
    detail: "O provedor não está enviando imagem. Outro aparelho pode estar usando a assinatura.",
  },
};

const REFUSED_STATUS: readonly number[] = [401, 403];
const IN_USE_STATUS: readonly number[] = [409, 429, 456, 458];

export function failureForStatus(status: number | undefined, fallback: Failure): Failure {
  if (status === undefined) return fallback;
  if (IN_USE_STATUS.includes(status)) return Failure.InUse;
  if (REFUSED_STATUS.includes(status)) return Failure.Refused;
  return status >= 400 ? Failure.Silent : fallback;
}

/** O elemento de vídeo não informa o motivo da falha; consulta o endereço e solta a conexão. */
export async function probeFailure(url: string): Promise<Failure> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { headers: { Range: "bytes=0-0" }, redirect: "manual", signal: controller.signal });
    // Filme entregue direto pelo provedor: não dá para ler a resposta dele.
    if (response.type === "opaqueredirect") return Failure.Silent;
    return failureForStatus(response.status, Failure.Format);
  } catch {
    return Failure.Silent;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const rest = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

// localStorage pode estar bloqueado (navegação privada); retomar é opcional.
export function readPosition(key: string): number {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

export function savePosition(key: string, time: number, duration: number): void {
  try {
    if (time < MIN_RESUME_SECONDS || time > duration * FINISHED_RATIO) localStorage.removeItem(key);
    else localStorage.setItem(key, String(Math.floor(time)));
  } catch {}
}

export function loadScript(address: string): Promise<void> {
  if ("startLive" in window) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = address;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(address));
    };
    document.head.appendChild(script);
  });
}

const CUSHION_SECONDS = 8;
const PERCENT_TOLERANCE_SECONDS = 0.5;

/** Quanto da reserva de vídeo já chegou, de 0 a 100. */
export function bufferPercent({ buffered, currentTime }: HTMLVideoElement): number {
  for (let position = 0; position < buffered.length; position++) {
    if (buffered.start(position) <= currentTime + PERCENT_TOLERANCE_SECONDS && buffered.end(position) > currentTime) {
      return Math.min(100, Math.round(((buffered.end(position) - currentTime) / CUSHION_SECONDS) * 100));
    }
  }
  return 0;
}
