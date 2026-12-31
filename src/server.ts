import { createServer } from "node:http";
import { handleAccess } from "./access.ts";
import { handleAdmin, scheduleRefresh } from "./admin.ts";
import { createApi } from "./api.ts";
import { DEFAULT_PORT } from "./constants.ts";
import { openDatabase } from "./db.ts";
import { handlePlay } from "./play.ts";
import { serveStatic } from "./static.ts";

const db = openDatabase();
const api = createApi(db);
const port = Number(process.env.PORT || DEFAULT_PORT);

scheduleRefresh(api.reset);

createServer((request, response) => {
  // A administração vem primeiro porque tem a própria senha.
  if (handleAdmin(request, response, db, api.reset)) return;
  if (handleAccess(request, response)) return;
  if (api.handle(request, response)) return;
  if (handlePlay(request, response, db)) return;
  const path = request.url?.split("?")[0] ?? "/";
  // O endereço principal abre a mesma tela da TV.
  void serveStatic(response, path === "/" ? "/tv.html" : path);
}).listen(port, () => console.log(`Site em http://127.0.0.1:${port}/`));
