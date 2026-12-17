import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { questions } from "./questions.js";
import catalog from "./catalog/java-1.21.11.json" with { type: "json" };

for (const question of [...questions, ...catalog.prompts]) {
  const accepted = Object.keys(question.scores);
  const options = question.options ?? catalog.categories[question.category];
  if (accepted.length < 2 || accepted.some(name => !options.includes(name))) {
    throw new Error(`Confira as respostas da pergunta: ${question.prompt}`);
  }
}

if (new Set(catalog.prompts.map(question => question.prompt)).size !== catalog.prompts.length) {
  throw new Error("Existem perguntas repetidas no catálogo.");
}

const files = {
  "/": ["public/index.html", "text/html"],
  "/style.css": ["public/style.css", "text/css"],
  "/game.js": ["public/game.js", "text/javascript"],
  "/mine.js": ["public/mine.js", "text/javascript"]
};

const assets = {};
for (const [url, [path, type]] of Object.entries(files)) {
  assets[url] = [await readFile(path, "utf8"), type + "; charset=utf-8"];
}
assets["/catalog.js"] = [
  `export const version = ${JSON.stringify(catalog.version)};
export const categories = ${JSON.stringify(catalog.categories)};`,
  "text/javascript; charset=utf-8"
];

const questionSource = await readFile("questions.js", "utf8");
const rooms = (await readFile("rooms.js", "utf8")).replace(/^import .*\n/gm, "");
const manifest = JSON.parse(await readFile(".openai/hosting.json", "utf8"));
if (!manifest.project_id || manifest.d1 !== "DB") throw new Error("Hosting manifest is incomplete.");

const worker = `
${questionSource}
const catalog = ${JSON.stringify(catalog)};
${rooms}
const assets = ${JSON.stringify(assets)};
export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/api/")) return roomRequest(request, databaseStore(env.DB));
    const asset = Object.hasOwn(assets, path) && assets[path];
    if (!asset) return new Response("Página não encontrada.", { status: 404 });
    return new Response(asset[0], {
      headers: {
        "Content-Type": asset[1],
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-cache"
      }
    });
  }
};
`;

await mkdir("dist/server", { recursive: true });
await mkdir("dist/.openai", { recursive: true });
await writeFile("dist/server/index.js", worker);
await copyFile(".openai/hosting.json", "dist/.openai/hosting.json");
