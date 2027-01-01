import type { DatabaseSync } from "node:sqlite";
import { SavedList, type Card, type Progress, type Saved } from "../web/lib/catalog.ts";

const RECENT_SIZE = 30;

export const isSavedList = (name: string | null): name is SavedList =>
  name === SavedList.Favorites || name === SavedList.Recent;

/** Guarda só o identificador: nome e capa vêm sempre do catálogo atual. */
export function markSaved(db: DatabaseSync, list: SavedList, id: string, on: boolean): void {
  // Regravar gera um rowid novo, e é ele que define o "mais recente primeiro".
  if (on) db.prepare("INSERT OR REPLACE INTO saved (list, id) VALUES (?, ?)").run(list, id);
  else db.prepare("DELETE FROM saved WHERE list = ? AND id = ?").run(list, id);
}

/** As listas valem para todos os aparelhos. O que sumiu da programação fica de fora. */
export function readSaved(db: DatabaseSync, cards: Map<string, Card>): Saved {
  const read = (list: SavedList): Card[] =>
    db
      .prepare("SELECT id FROM saved WHERE list = ? ORDER BY rowid DESC")
      .all(list)
      .flatMap((row) => cards.get(String(row.id)) ?? []);
  return { favorites: read(SavedList.Favorites), recent: read(SavedList.Recent).slice(0, RECENT_SIZE) };
}

/** Um ponto por episódio. Segundos negativos significam que terminou: não há o que continuar. */
export function markProgress(db: DatabaseSync, id: string, progress: Progress): void {
  const { season, episode, label, seconds } = progress;
  if (seconds < 0) db.prepare("DELETE FROM watched WHERE id = ? AND season = ? AND episode = ?").run(id, season, episode);
  // Regravar gera um rowid novo: o primeiro da lista é sempre o último assistido.
  else db.prepare("INSERT OR REPLACE INTO watched (id, season, episode, label, seconds) VALUES (?, ?, ?, ?, ?)").run(id, season, episode, label, seconds);
}

export function readProgress(db: DatabaseSync, id: string): Progress[] {
  return db
    .prepare("SELECT season, episode, label, seconds FROM watched WHERE id = ? ORDER BY rowid DESC")
    .all(id)
    .map((row) => ({ season: Number(row.season), episode: Number(row.episode), label: String(row.label), seconds: Number(row.seconds) }));
}
