"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchStatus, REFRESH_MS, Route, sendPlaylist, Source, type Status } from "../../lib/api";

const format = (value: number | undefined): string => value?.toLocaleString("pt-BR") ?? "–";
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal";

export default function Page() {
  const [status, setStatus] = useState<Status | null>(null);
  const [source, setSource] = useState<Source>(Source.File);
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [tvAddress, setTvAddress] = useState("");
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(() => fetchStatus().then(setStatus, () => setStatus(null)), []);

  useEffect(() => {
    setTvAddress(window.location.origin + Route.Tv);
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const busy = sending || status?.running === true;
  const ready = source === Source.File ? file !== null : link.trim() !== "";
  const { feitos = 0, de = 0 } = status?.progress ?? {};
  const percent = status?.running && de > 0 ? Math.round((feitos / de) * 100) : null;
  const error = failure ?? status?.error;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setFailure(null);
    const result =
      source === Source.File && file
        ? await sendPlaylist(Route.Upload, file)
        : await sendPlaylist(Route.Url, link.trim());
    setFailure(result);
    if (!result) {
      setFile(null);
      setLink("");
    }
    await refresh();
    setSending(false);
  }

  async function refreshNow() {
    setSending(true);
    setFailure(await sendPlaylist(Route.Refresh));
    await refresh();
    setSending(false);
  }

  const headline = sending
    ? "Enviando a lista, não feche a página"
    : (status?.step ?? "Conectando");

  return (
    <main className="mx-auto max-w-3xl px-5 pb-16 pt-10 sm:pt-16">
      <header className="mb-10">
        <a href="/" className={`mb-6 inline-block rounded text-sm font-medium text-muted underline-offset-4 hover:underline ${focusRing}`}>
          Voltar para assistir
        </a>
        <img src="/logo.svg" alt="" className="mb-4 size-20" />
        <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">Olga<span className="text-signal">TV</span></h1>
        <p className="mt-3 max-w-xl text-lg text-muted">
          Envie uma lista M3U e os canais, filmes e séries ficam disponíveis para assistir.
        </p>
      </header>

      <dl className="mb-10 flex flex-wrap items-end gap-x-12 gap-y-6">
        <div>
          <dd className="font-display text-7xl font-bold leading-none tabular-nums">{format(status?.summary.canais)}</dd>
          <dt className="mt-2 flex items-center gap-2 text-muted">
            <span className="size-2 rounded-full bg-onair" aria-hidden />
            canais ao vivo
          </dt>
        </div>
        <div>
          <dd className="font-display text-4xl font-semibold tabular-nums">{format(status?.summary.titulos)}</dd>
          <dt className="mt-1 text-muted">filmes e séries</dt>
        </div>
        <div>
          <dd className="font-display text-4xl font-semibold tabular-nums">{format(status?.summary.identificados)}</dd>
          <dt className="mt-1 text-muted">identificados</dt>
        </div>
        <div>
          <dd className="font-display text-4xl font-semibold tabular-nums">{format(status?.summary.naoEncontrados)}</dd>
          <dt className="mt-1 text-muted">não encontrados</dt>
        </div>
      </dl>

      {status && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-line bg-white p-5 sm:px-8">
          <div>
            <p className="font-medium">
              {status.automatic ? "Atualização automática a cada 24 horas" : "Atualização automática desligada"}
            </p>
            <p className="text-muted">
              {status.updatedAt
                ? `Lista recebida em ${new Date(status.updatedAt).toLocaleString("pt-BR")}`
                : "Nenhuma lista recebida por aqui ainda"}
              {!status.automatic && ". Importe por um link para ligar."}
            </p>
          </div>
          {status.automatic && (
            <button
              type="button"
              disabled={busy}
              onClick={refreshNow}
              className={`rounded-full bg-ink px-6 py-2.5 font-semibold text-white disabled:bg-line disabled:text-muted ${focusRing}`}
            >
              Atualizar agora
            </button>
          )}
        </div>
      )}

      <form onSubmit={submit} className="rounded-3xl border border-line bg-white p-5 sm:p-8">
        <fieldset disabled={busy} className="disabled:opacity-60">
          <legend className="sr-only">Nova lista</legend>
          <div className="mb-6 inline-flex rounded-full bg-studio p-1">
            {[
              { value: Source.File, label: "Enviar arquivo" },
              { value: Source.Link, label: "Usar um link" },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={source === option.value}
                onClick={() => setSource(option.value)}
                className={`rounded-full px-5 py-2 font-medium text-muted aria-pressed:bg-ink aria-pressed:text-white ${focusRing}`}
              >
                {option.label}
              </button>
            ))}
          </div>

          {source === Source.File ? (
            <label
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (!busy) setFile(event.dataTransfer.files[0] ?? null);
              }}
              className={`flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-4 py-12 text-center has-focus-visible:border-signal ${dragging ? "border-signal bg-signal/5" : "border-line"}`}
            >
              <span className="break-all font-display text-xl font-semibold">
                {file ? file.name : "Arraste a lista para cá"}
              </span>
              <span className="mt-1 text-muted">
                {file ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : "ou clique para escolher o arquivo M3U"}
              </span>
              <input
                type="file"
                accept=".m3u,.m3u8"
                className="sr-only"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </label>
          ) : (
            <label className="block">
              <span className="mb-2 block font-medium">Link da lista M3U</span>
              <input
                type="url"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="http://seu-provedor.com/lista.m3u"
                className={`w-full rounded-xl border border-line px-4 py-3 ${focusRing}`}
              />
            </label>
          )}

          <button
            type="submit"
            disabled={!ready}
            className={`mt-6 w-full rounded-full bg-signal px-7 py-3 font-semibold text-white hover:bg-ink disabled:bg-line disabled:text-muted sm:w-auto ${focusRing}`}
          >
            Importar lista
          </button>
        </fieldset>
      </form>

      <section aria-live="polite" className="mt-8">
        <p className="flex justify-between gap-4 font-medium">
          <span>{headline}</span>
          {percent !== null && (
            <span className="tabular-nums text-muted">
              {format(feitos)} de {format(de)}
            </span>
          )}
        </p>
        {busy && (
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-line">
            <div
              className={`color-bars h-full ${percent === null ? "animate-pulse motion-reduce:animate-none" : ""}`}
              style={{ clipPath: `inset(0 ${100 - (percent ?? 100)}% 0 0)` }}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-xl bg-onair/10 px-4 py-3 text-onair">
            {error}
          </p>
        )}
      </section>

      <footer className="mt-12 border-t border-line pt-6">
        <p className="font-medium">Endereço para abrir na TV</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <code className="break-all text-muted">{tvAddress}</code>
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(tvAddress).then(() => setCopied(true))}
            className={`rounded-full border border-line bg-white px-4 py-1.5 text-sm font-medium ${focusRing}`}
          >
            {copied ? "Copiado" : "Copiar endereço"}
          </button>
        </div>
      </footer>
    </main>
  );
}
