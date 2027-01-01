// Contrato entre o servidor (src/api.ts) e o site. Mudanças aqui afetam os dois lados.
export const Kind = { Movie: "movie", Series: "series", Channel: "channel" } as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export const ApiRoute = {
  Home: "/api/home", // GET -> Home
  Browse: "/api/browse", // GET ?kind&category&search&skip -> Browse
  Detail: "/api/detail", // GET ?id -> Detail
  Saved: "/api/saved", // GET -> Saved; POST ?list&id&on=1|0 -> Saved
  Progress: "/api/progress", // POST ?id&season&episode&label&seconds
} as const;
export const SavedList = { Favorites: "favorites", Recent: "recent" } as const;
export type SavedList = (typeof SavedList)[keyof typeof SavedList];
export const PAGE_SIZE = 60;

export interface Card {
  id: string;
  kind: Kind;
  name: string;
  poster: string | null;
  category: string;
}

export interface Hero extends Card {
  backdrop: string | null;
  overview: string | null;
}

export interface Row {
  title: string;
  kind: Kind;
  category: string;
  items: Card[];
}

export interface Home {
  hero: Hero[];
  rows: Row[];
}

export interface Browse {
  items: Card[];
  total: number;
  categories: string[];
}

export interface Saved {
  favorites: Card[];
  recent: Card[];
}

export interface PlaySource {
  /** Endereço no próprio servidor, ex.: /play/video/123 ou /play/channel/45 */
  url: string;
  /** "Dublado", "Legendado" ou a qualidade do canal */
  label: string;
}

export interface Episode {
  episode: number;
  sources: PlaySource[];
}

export interface Season {
  season: number;
  episodes: Episode[];
}

export interface Detail extends Card {
  backdrop: string | null;
  overview: string | null;
  year: number | null;
  rating: number | null;
  /** Filmes e canais */
  sources: PlaySource[];
  /** Séries */
  seasons: Season[];
  /** Onde parou em cada episódio, o último assistido primeiro; vale para todos os aparelhos */
  progress: Progress[];
}

export interface Progress {
  /** 0 em filmes */
  season: number;
  episode: number;
  label: string;
  seconds: number;
}
