export const Route = {
  Status: "/admin/status",
  Upload: "/admin/upload",
  Url: "/admin/url",
  Refresh: "/admin/refresh",
  Tv: "/tv.html",
} as const;
export type ImportRoute = typeof Route.Upload | typeof Route.Url | typeof Route.Refresh;

export const Source = { File: "file", Link: "link" } as const;
export type Source = (typeof Source)[keyof typeof Source];

export const REFRESH_MS = 3000;

export interface Status {
  running: boolean;
  step: string;
  error: string | null;
  automatic: boolean;
  updatedAt: number | null;
  progress: { feitos?: number; de?: number };
  summary: { canais: number; titulos: number; identificados: number; naoEncontrados: number };
}

export async function fetchStatus(): Promise<Status> {
  const response = await fetch(Route.Status);
  if (!response.ok) throw new Error("Sem resposta do servidor.");
  return response.json();
}

/** Devolve a mensagem de erro, ou null quando a lista foi aceita. */
export async function sendPlaylist(route: ImportRoute, body?: File | string): Promise<string | null> {
  try {
    const response = await fetch(route, { method: "POST", headers: { "x-admin": "1" }, body });
    if (response.ok) return null;
    const failure: { error: string } = await response.json();
    return failure.error;
  } catch {
    return "A conexão caiu durante o envio. Tente de novo.";
  }
}
