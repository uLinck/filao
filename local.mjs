import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";

import worker from "./dist/server/index.js";

const sqlite = new DatabaseSync(":memory:");
sqlite.exec(readFileSync(new URL("./drizzle/0000_salas.sql", import.meta.url), "utf8"));
const db = {
  prepare(sql) {
    return {
      bind(...args) {
        const statement = sqlite.prepare(sql);
        return {
          run: () => ({ meta: { changes: statement.run(...args).changes } }),
          first: () => statement.get(...args)
        };
      }
    };
  }
};

const port = Number(process.env.FILAO_PORT ?? "4173");
const server = createServer(async (incoming, outgoing) => {
  const options = { method: incoming.method, headers: incoming.headers };
  if (incoming.method !== "GET" && incoming.method !== "HEAD") {
    options.body = Readable.toWeb(incoming);
    options.duplex = "half";
  }
  const request = new Request(new URL(incoming.url, `http://127.0.0.1:${port}`), options);
  const response = await worker.fetch(request, { DB: db });
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
});

server.listen(port, "0.0.0.0", () => console.log(`Filão disponível em http://127.0.0.1:${port}`));
