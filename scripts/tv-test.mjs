// Testa a versão de TV (/tv.html) no Chromium 68, o motor do webOS 5. Ver TESTES.md.
// Uso: npm run test:tv   (com o addon rodando; BASE e CHROMIUM68 podem ser trocados por variável)
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.BASE || "http://127.0.0.1:7010";
const CHROMIUM = process.env.CHROMIUM68 || join(homedir(), "Applications/chromium-68/chrome-mac/Chromium.app/Contents/MacOS/Chromium");
const OUT = "dist/tv-test";
const PORT = 9333;
mkdirSync(OUT, { recursive: true });
const browser = spawn(CHROMIUM, ["--headless", "--disable-gpu", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), "c68-tv-test")}`, "about:blank"], { stdio: "ignore" });
process.on("exit", () => browser.kill());
await new Promise((resolve) => setTimeout(resolve, 4000));

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const ws = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
let id = 0; const waiting = new Map(); const errors = [];
ws.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) waiting.get(message.id)(message);
  if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text + " " + (message.params.exceptionDetails.exception?.description ?? ""));
};
await new Promise((resolve) => (ws.onopen = resolve));
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`sem resposta do navegador em ${method} ${params.expression ?? ""}`)), 20_000);
  waiting.set(++id, (message) => { clearTimeout(timer); resolve(message); });
  ws.send(JSON.stringify({ id, method, params }));
});
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const run = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result.result.value;
// O headless antigo não fotografa com animações infinitas rodando: desliga só durante a foto.
const shot = async (name) => {
  await run("var still=document.createElement('style');still.id='still';still.textContent='*,*:before,*:after{animation:none!important;transition:none!important}';document.head.appendChild(still)");
  await wait(800);
  try {
    writeFileSync(join(OUT, name), Buffer.from((await send("Page.captureScreenshot")).result.data, "base64"));
  } catch {
    console.log(`foto ${name} não saiu`);
  }
  await run("document.getElementById('still').remove()");
};
const state = () => run(`JSON.stringify({foco:document.activeElement.textContent.slice(0,30),detalhe:!document.getElementById('detail').hidden,player:!document.getElementById('player').hidden,msg:document.getElementById('message').textContent,cartoes:document.querySelectorAll('.card').length})`);
// KeyboardEvent sintético não preenche keyCode neste navegador; força o valor.
const press = async (code) => { await run(`(function(){var event=new KeyboardEvent('keydown',{bubbles:true,cancelable:true});Object.defineProperty(event,'keyCode',{value:${code}});document.dispatchEvent(event);})()`); await wait(500); };
await send("Runtime.enable"); await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `${BASE}/tv.html` }); await wait(3000);
await run(`(function(){var field=document.querySelector('input[name=senha]');if(field){field.value=${JSON.stringify(process.env.SITE_PASSWORD ?? "")};field.form.submit();}})()`); await wait(7000);
console.log("inicio", await state()); await shot("menu.png"); await press(40); await press(39); console.log("setas", await state()); await shot("home.png");
await run("document.querySelector('[data-tab=series]').click()"); await wait(5000); console.log("series", await state()); await shot("series.png");
await run("document.querySelector('.card').click()"); await wait(4000); console.log("detalhe", await state()); await shot("detail.png");
await run("[...document.querySelectorAll('#detail .pill')].find(pill=>pill.textContent.startsWith('Epis')).click()"); await wait(8000); console.log("player", await state()); await shot("player.png");
await press(461); console.log("voltar1", await state()); await press(461); console.log("voltar2", await state()); await press(461); console.log("inicio de novo", await state());
await run("document.querySelector('[data-tab=search]').click()"); await run("document.querySelector('input').value='dexter';document.querySelector('form button, form').dispatchEvent(new Event('submit',{cancelable:true}))"); await wait(5000); console.log("busca", await state());
console.log("erros", JSON.stringify(errors)); ws.close();
process.exit(errors.length ? 1 : 0);
