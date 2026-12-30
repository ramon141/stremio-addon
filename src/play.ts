import type { IncomingMessage, ServerResponse } from "node:http";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { DatabaseSync } from "node:sqlite";
import axios from "axios";
import { PLAYLIST_USER_AGENT, REQUEST_TIMEOUT_MS } from "./constants.ts";

const PLAY_PATH = /^\/play\/(video|channel)\/(\d{1,12})$/;
const FORWARDED = ["content-type", "content-length", "content-range", "accept-ranges"] as const;

function fail(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  response.end(message);
}

/** Repassa o vídeo do provedor, para o endereço com usuário e senha nunca chegar ao navegador. */
async function relay(request: IncomingMessage, response: ServerResponse, url: string): Promise<void> {
  // O provedor só aceita uma conexão: a de origem cai junto com a do navegador.
  const controller = new AbortController();
  response.on("close", () => controller.abort());
  const headersTimeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const upstream = await axios.get<Readable>(url, {
      responseType: "stream",
      signal: controller.signal,
      decompress: false,
      validateStatus: () => true,
      headers: {
        "User-Agent": PLAYLIST_USER_AGENT,
        "Accept-Encoding": "identity",
        ...(request.headers.range ? { Range: request.headers.range } : {}),
      },
    });
    clearTimeout(headersTimeout);
    if (![200, 206, 416].includes(upstream.status)) {
      upstream.data.destroy();
      console.log(`Provedor recusou o vídeo: HTTP ${upstream.status}`);
      fail(response, 502, `O provedor respondeu com erro ${upstream.status}.`);
      return;
    }
    const headers: Record<string, string> = { "Cache-Control": "no-store" };
    for (const name of FORWARDED) {
      const value = upstream.headers[name];
      if (value) headers[name] = String(value);
    }
    response.writeHead(upstream.status, headers);
    await pipeline(upstream.data, response);
  } catch {
    // Sem detalhes no registro: o erro do axios carrega a URL com as credenciais.
    if (!response.headersSent && !response.destroyed) fail(response, 502, "Não foi possível acessar o provedor.");
    else response.destroy();
  } finally {
    clearTimeout(headersTimeout);
  }
}

/** Retorna false quando a rota não é de reprodução. */
export function handlePlay(request: IncomingMessage, response: ServerResponse, db: DatabaseSync): boolean {
  const path = request.url?.split("?")[0] ?? "";
  if (!path.startsWith("/play/")) return false;
  const [, type, rowid] = path.match(PLAY_PATH) ?? [];
  if (!rowid || request.method !== "GET") {
    fail(response, 404, "Vídeo inexistente.");
    return true;
  }
  const table = type === "video" ? "streams" : "channels";
  const row = db.prepare(`SELECT url FROM ${table} WHERE rowid = ?`).get(Number(rowid));
  if (!row) fail(response, 404, "Vídeo inexistente.");
  else void relay(request, response, String(row.url));
  return true;
}
