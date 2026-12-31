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

/**
 * O provedor recusa entregar filmes a servidores, mas aceita o aparelho de casa. O primeiro
 * redirecionamento leva a um endereço sem usuário e senha, que o navegador pode abrir sozinho.
 */
export function directAddress(origin: string, location: string | undefined): string | null {
  if (!location) return null;
  const source = new URL(origin);
  const target = new URL(location, source);
  const [, , user, secret] = source.pathname.split("/");
  if (!user || !secret || [user, secret].some((credential) => target.href.includes(credential))) return null;
  target.protocol = "https:";
  target.port = "";
  return target.href;
}

async function findDirectAddress(url: string): Promise<string | null> {
  try {
    // Pedido normal: ao consultar só o cabeçalho, o provedor não redireciona.
    const reply = await axios.get<Readable>(url, {
      responseType: "stream",
      maxRedirects: 0,
      timeout: REQUEST_TIMEOUT_MS,
      validateStatus: () => true,
      headers: { "User-Agent": PLAYLIST_USER_AGENT },
    });
    reply.data.destroy();
    const location = reply.headers.location;
    return directAddress(url, typeof location === "string" ? location : undefined);
  } catch {
    return null;
  }
}

/** Manda o aparelho buscar o filme direto; quando não dá, repassa pelo servidor. */
async function deliverVideo(request: IncomingMessage, response: ServerResponse, url: string): Promise<void> {
  const address = await findDirectAddress(url);
  if (!address) return relay(request, response, url);
  response.writeHead(302, { Location: address, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  response.end();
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
  else {
    const deliver = type === "video" ? deliverVideo : relay;
    void deliver(request, response, String(row.url));
  }
  return true;
}
