import { useCallback, useEffect, useState } from "react";
import { ApiRoute, Kind, type Card } from "./catalog";

/** Busca no servidor com os estados de carregando, erro e "tentar de novo". */
export function useApi<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch(url, { signal: controller.signal })
      .then((response): Promise<T> => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json();
      })
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [url, attempt]);

  return { data, failed, retry: () => setAttempt((value) => value + 1) };
}

export const browseUrl = (kind: Kind, category = "", search = "", skip = 0): string =>
  `${ApiRoute.Browse}?${new URLSearchParams({ kind, category, search, skip: String(skip) })}`;

export interface Watched {
  card: Card;
  season: number;
  episode: number;
  label: string;
}

const StorageKey = { Continue: "continuar-assistindo", List: "minha-lista" } as const;
const CONTINUE_LIMIT = 20;

function read<T>(key: string): T[] {
  try {
    const stored: T[] = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function write<T>(key: string, value: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sem espaço ou navegação privada: a lista vale só enquanto a página estiver aberta.
  }
}

export function useLibrary() {
  const [watched, setWatched] = useState<Watched[]>([]);
  const [list, setList] = useState<Card[]>([]);

  useEffect(() => {
    setWatched(read<Watched>(StorageKey.Continue));
    setList(read<Card>(StorageKey.List));
  }, []);

  const remember = useCallback((entry: Watched) => {
    setWatched((current) => {
      const next = [entry, ...current.filter((item) => item.card.id !== entry.card.id)].slice(0, CONTINUE_LIMIT);
      write(StorageKey.Continue, next);
      return next;
    });
  }, []);

  const toggle = useCallback((card: Card) => {
    setList((current) => {
      const next = current.some((item) => item.id === card.id)
        ? current.filter((item) => item.id !== card.id)
        : [card, ...current];
      write(StorageKey.List, next);
      return next;
    });
  }, []);

  return { watched, list, remember, toggle };
}
