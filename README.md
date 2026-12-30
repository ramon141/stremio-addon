# Stremio Addon

Este é um addon para o Stremio que fornece streams para filmes e séries.

## Sobre o Projeto

Este addon importa uma lista M3U para um banco SQLite. Filmes e séries são encontrados pelos IDs do IMDb; canais ao vivo aparecem em um catálogo próprio. Depois de importar, reinicie o addon para atualizar as categorias.

## Requisitos

- Docker
- Docker Compose
- Traefik configurado como proxy reverso

## Configuração

### 1. Configuração do Traefik

Antes de executar este projeto, é necessário ter o Traefik configurado. Se você ainda não tem o Traefik configurado, você pode seguir estas etapas:

1. Crie uma rede Docker para o Traefik:
```bash
docker network create traefik-network
```

2. Crie um diretório para o Traefik e os arquivos de configuração:
```bash
mkdir -p traefik
```

3. Crie o arquivo de configuração do Traefik (`traefik/traefik.yml`):
```yaml
api:
  dashboard: true
  insecure: true

entryPoints:
  web:
    address: ":80"
    http:
      redirections:
        entryPoint:
          to: websecure
          scheme: https

  websecure:
    address: ":443"

providers:
  docker:
    endpoint: "unix:///var/run/docker.sock"
    exposedByDefault: false

certificatesResolvers:
  letsencrypt:
    acme:
      email: seu-email@exemplo.com
      storage: /acme.json
      httpChallenge:
        entryPoint: web
```

4. Crie um arquivo vazio para armazenar os certificados HTTPS:
```bash
touch traefik/acme.json
chmod 600 traefik/acme.json
```

### 2. Configuração do Projeto

1. Clone este repositório:
```bash
git clone https://seu-repositorio/stremio-addon.git
cd stremio-addon
```

2. Crie o arquivo `.env` com as chaves (basta uma delas):
```
TMDB_API_TOKEN=
TVDB_API_KEY=
OMDB_API_KEY=
```

3. Importe a lista (copie o arquivo para a pasta `data`):
```bash
docker compose run --rm stremio-addon node src/import.ts data/lista.m3u
```
Sem Docker (Node 24+): `npm run import -- caminho/lista.m3u`. Os títulos não identificados ficam em `data/nao-encontrados.txt`. Para informar o código à mão, edite `correcoes.txt` (`nome na lista=tt123`). `--retry` consulta de novo apenas os não encontrados.

4. Edite o arquivo `docker-compose.yml` e substitua `stremio-addon.ramondev.site` pelo seu próprio domínio.

## Página de administração

Defina `ADMIN_PASSWORD` no `.env` e acesse `/admin` (qualquer usuário, essa senha) para enviar uma lista M3U ou informar o link dela. Sem a senha, a página fica desativada.

Sem Docker, gere a interface uma vez com `npm run build`.

## Site para assistir

A raiz do endereço (`/`) é um site sem login com canais, filmes e séries. O vídeo passa pelo servidor, então o usuário e a senha do provedor não chegam ao navegador; quem tiver o endereço, porém, usa a sua assinatura.

## Executando o Projeto

Para iniciar o projeto, execute:

```bash
docker-compose up -d
```

Para verificar os logs:

```bash
docker-compose logs -f
```

## Acessando o Addon

Após a execução, o addon estará disponível em:

```
https://stremio-addon.ramondev.site/
```

Para adicionar ao Stremio, use a URL:

```
https://stremio-addon.ramondev.site/manifest.json
```

## Estrutura do Projeto

- `src/addon.ts` - Servidor do addon
- `src/import.ts` - Importação da lista M3U
- `data/addon.db` - Banco SQLite gerado pela importação
- `Dockerfile` - Instruções para construir a imagem Docker
- `docker-compose.yml` - Configuração para orquestrar containers Docker com Traefik

## Licença
