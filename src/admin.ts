import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { createWriteStream, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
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
  PLAYLIST_LINK_FILE,
  PLAYLIST_USER_AGENT,
  REFRESH_CHECK_MS,
  REFRESH_INTERVAL_MS,
  REFRESH_RETRY_MS,
} from "./constants.ts";
import { databasePath } from "./db.ts";
import { serveStatic } from "./static.ts";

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
const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

const dataFile = (name: string): string => join(dirname(databasePath()), name);
let lastAttempt = 0;

function savedLink(): string | null {
  try {
    return readFileSync(dataFile(PLAYLIST_LINK_FILE), "utf8").trim() || null;
  } catch {
    return null;
  }
}

/** Data em que a lista guardada foi recebida. */
function listUpdatedAt(): number | null {
  return statSync(dataFile(PLAYLIST_FILE), { throwIfNoEntry: false })?.mtimeMs ?? null;
}

/** Vencida após o intervalo; se a última tentativa falhou, espera antes de repetir. */
export function isRefreshDue(updatedAt: number | null, attemptedAt: number, now: number): boolean {
  return now - (updatedAt ?? 0) >= REFRESH_INTERVAL_MS && now - attemptedAt >= REFRESH_RETRY_MS;
}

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
  const target = dataFile(PLAYLIST_FILE);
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

async function receive(source: () => Promise<Readable>, onListSaved: () => void): Promise<void> {
  Object.assign(state, { running: true, step: "Recebendo a lista", error: null, progress: {} });
  try {
    startImport(await save(await source()), onListSaved);
  } catch (error) {
    const message = error instanceof UserError ? error.message : "Falha ao receber a lista.";
    Object.assign(state, { running: false, step: "Importação não iniciada", error: message });
    throw error;
  }
}

/** O link só é guardado depois que a lista dele chegou inteira; arquivo enviado desliga a atualização. */
async function receiveFrom(request: IncomingMessage, path: string, onListSaved: () => void): Promise<void> {
  if (path === AdminRoute.Upload) {
    await receive(async () => request, onListSaved);
    rmSync(dataFile(PLAYLIST_LINK_FILE), { force: true });
    return;
  }
  const link =
    path === AdminRoute.Url ? (await readText(request, MAX_URL_BODY_BYTES)).trim() : savedLink();
  if (!link) throw new UserError("Nenhum link cadastrado.");
  lastAttempt = Date.now();
  await receive(() => download(link), onListSaved);
  writeFileSync(dataFile(PLAYLIST_LINK_FILE), link, { mode: 0o600 });
}

/** Baixa de novo a lista do link cadastrado quando ela vence. */
export function scheduleRefresh(onListSaved: () => void): void {
  const check = (): void => {
    const link = savedLink();
    if (!link || state.running || !isRefreshDue(listUpdatedAt(), lastAttempt, Date.now())) return;
    lastAttempt = Date.now();
    receive(() => download(link), onListSaved).catch((error: Error) => console.log(error.message));
  };
  check();
  setInterval(check, REFRESH_CHECK_MS);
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
    send(response, 200, { ...state, summary: summary(db), automatic: savedLink() !== null, updatedAt: listUpdatedAt() });
  } else if (request.method === "GET") {
    void serveStatic(response, path, true);
  } else if (
    request.method === "POST" &&
    (path === AdminRoute.Upload || path === AdminRoute.Url || path === AdminRoute.Refresh) &&
    request.headers[ADMIN_HEADER]
  ) {
    // O cabeçalho próprio impede que outro site envie listas usando a sua senha salva.
    if (state.running) {
      send(response, 409, { error: "Já existe uma importação em andamento." });
      return true;
    }
    receiveFrom(request, path, onListSaved).then(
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
