import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { createWriteStream } from "node:fs";
import { open, readFile, rename, rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import axios from "axios";
import {
  ADMIN_HEADER,
  AdminRoute,
  DOWNLOAD_TIMEOUT_MS,
  MAX_PLAYLIST_BYTES,
  MAX_URL_BODY_BYTES,
  PLAYLIST_FILE,
  PLAYLIST_HEADER,
  PLAYLIST_USER_AGENT,
} from "./constants.ts";
import { databasePath } from "./db.ts";

interface Progress {
  videos?: number;
  canais?: number;
  titulos?: number;
  aConsultar?: number;
  feitos?: number;
  de?: number;
}

interface ImportState {
  running: boolean;
  step: string;
  error: string | null;
  progress: Progress;
}

/** Erro cuja mensagem pode ser mostrada na tela. */
class UserError extends Error {}

const state: ImportState = { running: false, step: "Nenhuma importação em andamento", error: null, progress: {} };
const webRoot = fileURLToPath(new URL("../web/out", import.meta.url));
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};
const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

function authorized(request: IncomingMessage, password: string): boolean {
  const encoded = request.headers.authorization?.replace(/^Basic /, "") ?? "";
  const given = Buffer.from(encoded, "base64").toString().split(":").slice(1).join(":");
  return timingSafeEqual(digest(given), digest(password));
}

function send(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

function limit(maxBytes: number): Transform {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      total += chunk.length;
      done(total > maxBytes ? new UserError("Arquivo grande demais.") : null, chunk);
    },
  });
}

async function readText(source: Readable, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of source) {
    total += chunk.length;
    if (total > maxBytes) throw new UserError("Conteúdo grande demais.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function download(address: string): Promise<Readable> {
  if (!/^https?:\/\//i.test(address)) throw new UserError("Informe um link começando com http ou https.");
  try {
    const response = await axios.get<Readable>(address, {
      responseType: "stream",
      timeout: DOWNLOAD_TIMEOUT_MS,
      headers: { "User-Agent": PLAYLIST_USER_AGENT },
    });
    return response.data;
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    throw new UserError(status ? `O link respondeu com erro ${status}.` : "Não foi possível acessar o link.");
  }
}

async function save(source: Readable): Promise<string> {
  const target = join(dirname(databasePath()), PLAYLIST_FILE);
  const partial = `${target}.parcial`;
  try {
    await pipeline(source, limit(MAX_PLAYLIST_BYTES), createWriteStream(partial));
    const file = await open(partial);
    const { buffer } = await file.read(Buffer.alloc(64), 0, 64, 0);
    await file.close();
    if (!buffer.toString("utf8").replace(/^\uFEFF/, "").startsWith(PLAYLIST_HEADER)) {
      throw new UserError("O conteúdo recebido não é uma lista M3U.");
    }
    await rename(partial, target);
    return target;
  } finally {
    await rm(partial, { force: true });
  }
}

/** Roda a importação em outro processo, para o addon continuar respondendo. */
function startImport(playlist: string, onListSaved: () => void): void {
  const child = spawn(process.execPath, [fileURLToPath(new URL("./import.ts", import.meta.url)), playlist]);
  let errors = "";
  state.step = "Lendo a lista";
  child.stderr.on("data", (data: Buffer) => (errors += data.toString()));
  createInterface({ input: child.stdout }).on("line", (line) => {
    console.log(line);
    if (!line.startsWith("{")) return;
    const update: Progress = JSON.parse(line);
    Object.assign(state.progress, update);
    // A primeira linha sai depois que vídeos e canais já foram gravados.
    if (update.videos !== undefined) {
      state.step = "Identificando filmes e séries";
      onListSaved();
    }
  });
  child.on("close", (code) => {
    state.running = false;
    state.step = code === 0 ? "Importação concluída" : "Importação interrompida";
    if (code === 0) return;
    console.log(errors);
    state.error = errors.match(/^Error: (.*)$/m)?.[1] ?? "A importação falhou. Veja o registro do servidor.";
  });
}

function summary(db: DatabaseSync): object {
  return db
    .prepare(
      `SELECT (SELECT count(DISTINCT id) FROM channels) AS canais,
              (SELECT count(DISTINCT key) FROM streams) AS titulos,
              (SELECT count(*) FROM titles WHERE imdb_id IS NOT NULL) AS identificados,
              (SELECT count(*) FROM titles WHERE imdb_id IS NULL) AS naoEncontrados`,
    )
    .get()!;
}

async function receive(request: IncomingMessage, isUrl: boolean, onListSaved: () => void): Promise<void> {
  Object.assign(state, { running: true, step: "Recebendo a lista", error: null, progress: {} });
  try {
    const source = isUrl ? await download((await readText(request, MAX_URL_BODY_BYTES)).trim()) : request;
    startImport(await save(source), onListSaved);
  } catch (error) {
    Object.assign(state, { running: false, step: "Importação não iniciada" });
    throw error;
  }
}

/** Entrega a interface gerada pelo Next, sem sair da pasta dela. */
async function sendFile(response: ServerResponse, path: string): Promise<void> {
  const relative = path.slice(AdminRoute.Page.length).replace(/^\/+/, "") || "index.html";
  const file = resolve(webRoot, relative);
  try {
    if (!file.startsWith(webRoot + sep)) throw new Error("fora da pasta");
    const content = await readFile(file);
    response.writeHead(200, { "Content-Type": contentTypes[extname(file)] ?? "application/octet-stream" });
    response.end(content);
  } catch {
    send(response, 404, { error: "Página não encontrada. A interface foi gerada?" });
  }
}

/** Retorna false quando a rota não é da administração. */
export function handleAdmin(
  request: IncomingMessage,
  response: ServerResponse,
  db: DatabaseSync,
  onListSaved: () => void,
): boolean {
  const path = request.url?.split("?")[0] ?? "";
  if (path !== AdminRoute.Page && !path.startsWith(`${AdminRoute.Page}/`)) return false;

  const password = process.env.ADMIN_PASSWORD;
  if (!password) {
    send(response, 503, { error: "Defina a senha de administração para liberar esta página." });
    return true;
  }
  if (!authorized(request, password)) {
    response.writeHead(401, { "WWW-Authenticate": 'Basic realm="Administração", charset="UTF-8"' });
    response.end();
    return true;
  }

  if (request.method === "GET" && path === AdminRoute.Status) {
    send(response, 200, { ...state, summary: summary(db) });
  } else if (request.method === "GET") {
    void sendFile(response, path);
  } else if (
    request.method === "POST" &&
    (path === AdminRoute.Upload || path === AdminRoute.Url) &&
    request.headers[ADMIN_HEADER]
  ) {
    // O cabeçalho próprio impede que outro site envie listas usando a sua senha salva.
    if (state.running) {
      send(response, 409, { error: "Já existe uma importação em andamento." });
      return true;
    }
    receive(request, path === AdminRoute.Url, onListSaved).then(
      () => send(response, 202, {}),
      (error: Error) => {
        console.log(error.message);
        send(response, 400, { error: error instanceof UserError ? error.message : "Falha ao receber a lista." });
      },
    );
  } else {
    send(response, 404, { error: "Rota inexistente." });
  }
  return true;
}
