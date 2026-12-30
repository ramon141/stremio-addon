import { CHANNEL_GROUP, CHANNEL_ID_PREFIX, DEFAULT_QUALITY, Language, MediaType } from "./constants.ts";

export interface Item {
  type: MediaType;
  title: string;
  year: number | null;
  season: number;
  episode: number;
  language: Language;
  poster: string | null;
  /** Capa completa, para mostrar no site. */
  image: string | null;
  category: string;
  url: string;
}

const NOISE = /\[[^\]]*\]|\((?:L|PT-PT|HDR|Remake|Cinema|Globoplay|Vale a Pena Ver de Novo|provisional)\)/gi;
const EPISODE = /\bS(\d+)\s*E(\d+)\b|\b(\d{1,2})x(\d{1,3})\s*$/i;

export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " e ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export interface Channel {
  id: string;
  name: string;
  category: string;
  logo: string | null;
  quality: string;
  url: string;
}

const QUALITY = /\s+(SD|HD|FHD|4K)(?=\s|$)|\s*\[([^\]]*)\]/gi;

/** As várias qualidades de um canal compartilham o mesmo id. */
export function parseChannel(info: string, url: string): Channel | null {
  const raw = info.match(/tvg-name="(.*?)"(?= [\w-]+=|,)/)?.[1];
  const group = info.match(/group-title="([^"]*)"/)?.[1];
  if (!raw || !url || !group?.startsWith(CHANNEL_GROUP)) return null;

  const name = raw.replace(QUALITY, "").trim();
  if (!normalize(name)) return null;
  return {
    id: CHANNEL_ID_PREFIX + normalize(name.replace(/\+/g, " plus")).replace(/ /g, "-"),
    name,
    category: group.split("|").at(-1)?.trim() || CHANNEL_GROUP,
    logo: info.match(/tvg-logo="([^"]+)"/)?.[1] ?? null,
    quality: [...raw.matchAll(QUALITY)].map((match) => match[1] ?? match[2]).join(" ") || DEFAULT_QUALITY,
    url,
  };
}

/** Retorna null para canais ao vivo e linhas inválidas. */
export function parseEntry(info: string, url: string): Item | null {
  const type = Object.values(MediaType).find((media) => url.includes(`/${media}/`));
  const raw = info.match(/tvg-name="(.*?)"(?= [\w-]+=|,)/)?.[1];
  if (!type || !raw) return null;

  const episode = type === MediaType.Series ? raw.match(EPISODE) : null;
  if (type === MediaType.Series && !episode) return null;

  const year = raw.match(/\((19\d\d|20\d\d)\)/)?.[1];
  const title = (episode ? raw.slice(0, episode.index) : raw)
    .replace(NOISE, " ")
    .replace(/\((?:19|20)\d\d\)/g, " ")
    .replace(/(?<=\p{L}{2})\.(?=\p{L}{2}|\d)/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/[\s:–-]+$/, "")
    .trim();
  if (!normalize(title)) return null;

  const subtitled = /\[L\]|\(L\)/i.test(raw) || /group-title="[^"]*Legendad/i.test(info);
  return {
    type,
    title,
    year: year ? Number(year) : null,
    season: Number(episode?.[1] ?? episode?.[3] ?? 0),
    episode: Number(episode?.[2] ?? episode?.[4] ?? 0),
    language: subtitled ? Language.English : Language.Portuguese,
    poster: info.match(/image\.tmdb\.org\/+t\/p\/[^/"]+(\/[\w-]+\.\w+)/)?.[1] ?? null,
    image: info.match(/tvg-logo="([^"]+)"/)?.[1]?.replace(/^https?:\/\/image\.tmdb\.org\/+/, "https://image.tmdb.org/") ?? null,
    category: info.match(/group-title="([^"]*)"/)?.[1]?.split("|").at(-1)?.trim() || "Outros",
    url,
  };
}

/**
 * Agrupa as entradas que são o mesmo título, para consultar cada um só uma vez.
 * Filmes: mesma capa (ou mesmo nome e ano). Séries: mesmo nome ou mesma capa.
 */
/** Linhas no formato "nome na lista=tt123". Devolve nome normalizado -> código. */
export function parseCorrections(text: string): Map<string, string> {
  return new Map(
    [...text.matchAll(/^(?!#)(.+)=(tt\d+)\s*$/gm)].map(([, name, imdbId]) => [normalize(name), imdbId]),
  );
}

export function createGrouper(): (item: Item) => string {
  const seriesAliases = new Map<string, string>();
  return (item) => {
    const name = `${item.type}|${normalize(item.title)}|${item.year ?? ""}`;
    const poster = item.poster ? `${item.type}|${item.poster}` : null;
    if (item.type === MediaType.Movie) return poster ?? name;

    const key = seriesAliases.get(name) ?? (poster ? seriesAliases.get(poster) : undefined) ?? name;
    seriesAliases.set(name, key);
    if (poster) seriesAliases.set(poster, key);
    return key;
  };
}
