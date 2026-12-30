# Como testar

O servidor precisa estar rodando no ambiente de desenvolvimento (dev): senhas em `.env.dev` (12345678), que não vai para o servidor. No Mac a porta 7000 é do AirPlay, por isso usamos a 7010:

    PORT=7010 npm run dev

## Código

    npm run typecheck && npm test
    npm run build          # gera o site (web/out)
    npm run tv             # gera o pacote da TV em dist/

## TV antiga (webOS 5 = Chromium 68)

O emulador 5.0 da LG exige Mac Intel (VirtualBox), então testamos o motor do navegador:

1. Instalar uma vez (snapshot oficial, posição 561733 = Chromium 68, roda via Rosetta):

       D=$HOME/Applications/chromium-68; mkdir -p $D
       curl -o $D.zip https://storage.googleapis.com/chromium-browser-snapshots/Mac/561733/chrome-mac.zip
       ditto -x -k $D.zip $D

2. Teste automático (setas, abas, detalhe, player, voltar, busca; fotos em dist/tv-test):

       npm run test:tv

3. Teste manual:

       "$HOME/Applications/chromium-68/chrome-mac/Chromium.app/Contents/MacOS/Chromium" \
         --disable-gpu --user-data-dir=/tmp/c68 --window-size=1600,900 http://127.0.0.1:7010/tv.html

   Sem `--disable-gpu` a janela quebra no macOS atual.

   Controle remoto: setas, Enter; Esc faz o papel do botão voltar.

É um navegador sem atualizações de segurança: usar somente para o site local.

Sintaxe compatível (sem `?.`, `??`): extraia o `<script>` de `web/public/tv.html` e rode
`npx acorn --ecma2018 --silent arquivo.js`.

Não cobre: codecs de vídeo, memória e controle remoto da TV real.

## Simulador LG (webOS 22+)

Baixar em webostv.developer.lge.com (exige aceitar a licença) e abrir a pasta do app, sem IPK:

    npx -p @webos-tools/cli ares-launch -s 26 -sp ~/Applications/webOS-simulator-26/webOS_TV_26_Simulator_1.5.0 tv

## Site e administração no navegador atual

- `/` (computador 1366x850 e celular 390x844), `/admin` (senha em `.env`).
- Envio de lista: usar banco separado para não mexer no real, por exemplo
  `DB_PATH=/tmp/t.db ADMIN_PASSWORD=teste PORT=7011 SITE_PASSWORD=teste node src/server.ts`.
- Importação sem gastar consultas: `npm run import -- lista.m3u --limit 0`.
- Não apagar `data/addon.db`: guarda os códigos já consultados.

## Provedor

Se o vídeo não vier (401 ou 0 bytes), testar o mesmo canal no VLC. A conta permite 1 conexão.
