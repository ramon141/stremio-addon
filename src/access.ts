import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { LOGIN_ATTEMPTS, LOGIN_PATH, LOGIN_WINDOW_MS, SESSION_COOKIE, SESSION_SECONDS } from "./constants.ts";

const failures: number[] = [];

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();
const matches = (given: string, expected: string): boolean => timingSafeEqual(digest(given), digest(expected));

/** O valor do cookie depende da senha: trocar a senha encerra todos os acessos. */
export const sessionToken = (password: string): string =>
  createHmac("sha256", password).update(SESSION_COOKIE).digest("base64url");

/**
 * Só os arquivos gerados pelo Next dispensam senha (a administração usa e tem a própria).
 * O caminho precisa já estar normalizado, para que "/_next/../api" não passe por aqui.
 */
export function isPublicPath(rawPath: string): boolean {
  return rawPath.startsWith("/_next/") && new URL(rawPath, "http://local").pathname === rawPath;
}

export function hasSession(cookieHeader: string | undefined, password: string): boolean {
  const cookie = cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  return cookie !== undefined && matches(cookie.slice(SESSION_COOKIE.length + 1), sessionToken(password));
}

// A TV é escura; o site continua claro.
const DARK_STYLE = `:root { color-scheme: dark; } body { background: #0d1220; color: #f2f5fb; }
  input { background: #1b2338; border-color: #39435f; color: #f2f5fb; } button { background: #4a6cff; border-color: #4a6cff; }`;

function loginPage(response: ServerResponse, status: number, next: string, message: string): void {
  response.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  // Compatível com o navegador das TVs antigas (Chromium 68).
  response.end(`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sua programação</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; padding: 18vh 20px 0; background: #eef1f6; color: #16213a; font: 20px sans-serif; text-align: center; }
  .bars { width: 140px; height: 10px; margin: 0 auto 24px; border-radius: 8px; background: linear-gradient(90deg,#c9ced6 14%,#f2c700 0,#f2c700 28%,#12b5c9 0,#12b5c9 43%,#2bac4a 0,#2bac4a 57%,#c43fa6 0,#c43fa6 71%,#d92d3a 0,#d92d3a 86%,#2346c9 0); }
  input, button { font: inherit; border-radius: 40px; padding: 14px 32px; border: 3px solid #d5dbe6; }
  button { margin-top: 16px; background: #16213a; border-color: #16213a; color: #fff; }
  input:focus, button:focus { outline: none; border-color: #2346c9; box-shadow: 0 0 0 4px rgba(35,70,201,.35); }
  p { color: #d92d3a; min-height: 1.4em; }
  ${next === "tv" ? DARK_STYLE : ""}
</style></head><body>
<div class="bars"></div><h1>Sua programação</h1>
<form method="post" action="${LOGIN_PATH}?next=${next}">
  <div><input name="senha" type="password" inputmode="numeric" placeholder="Senha de acesso" aria-label="Senha de acesso" required autofocus></div>
  <button>Entrar</button>
</form><p role="alert">${message}</p></body></html>`);
}

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1024) break;
  }
  return new URLSearchParams(body);
}

async function login(request: IncomingMessage, response: ServerResponse, password: string, next: string): Promise<void> {
  const now = Date.now();
  while (failures.length > 0 && now - failures[0] > LOGIN_WINDOW_MS) failures.shift();
  if (failures.length >= LOGIN_ATTEMPTS) {
    loginPage(response, 429, next, "Muitas tentativas. Aguarde alguns minutos.");
    return;
  }
  const form = await readForm(request);
  if (!matches(form.get("senha") ?? "", password)) {
    failures.push(now);
    loginPage(response, 401, next, "Senha incorreta.");
    return;
  }
  const secure = request.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  response.writeHead(303, {
    "Set-Cookie": `${SESSION_COOKIE}=${sessionToken(password)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure}`,
    Location: next === "tv" ? "/tv.html" : "/",
  });
  response.end();
}

/** Retorna true quando já respondeu: tela de senha ou acesso negado. */
export function handleAccess(request: IncomingMessage, response: ServerResponse): boolean {
  const [path, query] = (request.url ?? "/").split("?");
  if (isPublicPath(path)) return false;

  const password = process.env.SITE_PASSWORD;
  if (!password) {
    response.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Defina a senha de acesso para liberar o site.");
    return true;
  }
  // Destino depois de entrar: só as duas telas conhecidas, nunca um endereço vindo de fora.
  const next = path === "/tv.html" || new URLSearchParams(query).get("next") === "tv" ? "tv" : "site";
  if (path === LOGIN_PATH) {
    if (request.method === "POST") login(request, response, password, next).catch(() => response.destroy());
    else loginPage(response, 200, next, "");
    return true;
  }
  if (hasSession(request.headers.cookie, password)) return false;

  if (path.startsWith("/api/") || path.startsWith("/play/")) {
    response.writeHead(401);
    response.end();
  } else {
    response.writeHead(302, { Location: `${LOGIN_PATH}?next=${next}` });
    response.end();
  }
  return true;
}
