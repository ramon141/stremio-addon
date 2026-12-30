# Sua programação

Site para assistir a uma lista M3U (canais ao vivo, filmes e séries), com versão para TV LG antiga e página de administração.

## Configuração

Crie o arquivo `.env`:

```
SITE_PASSWORD=     # senha para assistir (digitada uma vez por aparelho)
ADMIN_PASSWORD=    # senha da página /admin
TMDB_API_TOKEN=    # opcionais: sinopses e imagens
TVDB_API_KEY=
OMDB_API_KEY=
```

Sem `SITE_PASSWORD` o site fica fechado; sem `ADMIN_PASSWORD` a administração fica desativada.

## Executar

Com Docker (Traefik já configurado; troque o domínio em `docker-compose.yml`):

```bash
docker compose up -d --build
```

Sem Docker (Node 24+):

```bash
npm ci && npm run build && npm start
```

## Endereços

- `/` — site
- `/tv.html` — versão para TVs antigas (usada pelo app em `tv/`)
- `/admin` — enviar uma lista M3U ou informar o link; lista de link é atualizada a cada 24h ou pelo botão "Atualizar agora"

## Lista

Envie pela administração ou rode `npm run import -- caminho/lista.m3u`. Os códigos descobertos ficam em `data/addon.db` e são reaproveitados. Correções manuais em `correcoes.txt`.

## TV e testes

`npm run tv` gera o pacote LG em `dist/`. Ver `TESTES.md`.
