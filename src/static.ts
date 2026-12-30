import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = fileURLToPath(new URL("../web/out", import.meta.url));
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/**
 * Traduz o caminho pedido em um arquivo de web/out. Retorna null se sair da pasta, ou se for
 * um arquivo da administração pedido por fora de /admin (que não passa pela senha).
 */
export function staticFile(path: string, isAdmin = false): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const relative = decoded.replace(/^\/+|\/+$/g, "") || "index";
  const file = resolve(webRoot, extname(relative) ? relative : `${relative}.html`);
  if (!file.startsWith(webRoot + sep) || file.includes("\0")) return null;
  const inAdmin = /^admin(?:[./\\]|$)/i.test(file.slice(webRoot.length + 1));
  return inAdmin && !isAdmin ? null : file;
}

export async function serveStatic(response: ServerResponse, path: string, isAdmin = false): Promise<void> {
  const file = staticFile(path, isAdmin);
  try {
    if (!file) throw new Error("fora da pasta");
    const content = await readFile(file);
    const immutable = path.startsWith("/_next/static/");
    response.writeHead(200, {
      "Content-Type": contentTypes[extname(file)] ?? "application/octet-stream",
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
    response.end(content);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Página não encontrada.");
  }
}
