import { mkdir, readFile, readdir, writeFile, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import catalog from "./catalog/catalog.json" with { type: "json" };
import craftingCatalog from "./catalog/crafting.json" with { type: "json" };
import craftingSprites from "./catalog/crafting-sprites.json" with { type: "json" };

const ids = new Set();
for (const question of catalog.prompts) {
  const options = catalog.categories[question.category];
  const answers = Object.entries(question.answers ?? {});
  if (!options || answers.length < 2 || ids.has(question.id) || !["facil", "dificil"].includes(question.level)
      || answers.some(([name, tier]) => !options.includes(name) || ![1, 2, 3, 4, 5].includes(tier))) {
    throw new Error(`Confira as respostas da pergunta: ${question.id ?? question.prompt}`);
  }
  ids.add(question.id);
}

const pool = Object.fromEntries(Object.keys(catalog.categories).map(category => {
  const count = level => catalog.prompts.filter(question => question.category === category && question.level === level).length;
  return [category, { facil: count("facil"), dificil: count("dificil") }];
}));

const files = {
  "/": ["public/menu.html", "text/html"],
  "/escavacao": ["public/index.html", "text/html"],
  "/crafting": ["public/crafting.html", "text/html"],
  "/crafting.css": ["public/crafting.css", "text/css"],
  "/crafting.js": ["public/crafting.js", "text/javascript"],
  "/crafting-rules.js": ["public/crafting-rules.js", "text/javascript"],
  "/crafting-icons.js": ["public/crafting-icons.js", "text/javascript"],
  "/style.css": ["public/style.css", "text/css"],
  "/game.js": ["public/game.js", "text/javascript"],
  "/mine.js": ["public/mine.js", "text/javascript"],
  "/stats.js": ["public/stats.js", "text/javascript"],
  "/audio.js": ["public/audio.js", "text/javascript"],
  "/audio.css": ["public/audio.css", "text/css"],
  "/reactions.js": ["public/reactions.js", "text/javascript"],
  "/reactions.css": ["public/reactions.css", "text/css"]
};

const assets = {};
for (const [url, [path, type]] of Object.entries(files)) {
  assets[url] = [await readFile(path, "utf8"), type + "; charset=utf-8"];
}
assets["/catalog.js"] = [
  `export const version = ${JSON.stringify(catalog.version)};
export const game = ${JSON.stringify(catalog.game)};
export const categories = ${JSON.stringify(catalog.categories)};
export const pool = ${JSON.stringify(pool)};`,
  "text/javascript; charset=utf-8"
];
assets["/crafting-textures.js"] = ["export default new Map();", "text/javascript; charset=utf-8"];
const spritePng = await readFile("public/crafting-sprites.png");
const spriteHash = createHash("sha256").update(spritePng).digest("hex").slice(0, 16);
const spriteUrl = `/crafting-sprites-${spriteHash}.png`;
assets["/crafting-sprites.js"] = [
  `export default ${JSON.stringify({ ...craftingSprites, rows: spritePng.readUInt32BE(20) / craftingSprites.size, url: spriteUrl })};`,
  "text/javascript; charset=utf-8"
];
const rooms = (await readFile("rooms.js", "utf8")).replace(/^import .*\r?\n/gm, "");
const craftingRules = assets["/crafting-rules.js"][0].replace(/^export /gm, "");
const craftingServer = (await readFile("crafting-server.js", "utf8"))
  .replace(/^import .*\r?\n/gm, "").replace(/^export /gm, "");
const manifest = JSON.parse(await readFile(".openai/hosting.json", "utf8"));
if (!manifest.project_id || manifest.d1 !== "DB") throw new Error("Hosting manifest is incomplete.");

const worker = `
const catalog = ${JSON.stringify(catalog)};
const craftingCatalog = ${JSON.stringify(craftingCatalog)};
${rooms}
${craftingRules}
${craftingServer}
const assets = ${JSON.stringify(assets)};
assets["/crafting-catalog.js"] = ["export default " + JSON.stringify(craftingCatalog) + ";", "text/javascript; charset=utf-8"];
let spriteBytes;
function spriteAtlas() {
  if (!spriteBytes) {
    const binary = atob(${JSON.stringify(spritePng.toString("base64"))});
    spriteBytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) spriteBytes[index] = binary.charCodeAt(index);
  }
  return spriteBytes;
}
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    let path = url.pathname;
    if (path === "/api/crafting") return craftingRequest(request);
    if (path === "/api/crafting/duel") return craftingDuelRequest(request, databaseStore(env.DB));
    if (path.startsWith("/api/")) return roomRequest(request, databaseStore(env.DB));
    if (path === ${JSON.stringify(spriteUrl)}) {
      const body = request.method === "HEAD" ? null : spriteAtlas();
      return new Response(body, { headers: {
        "Content-Type": "image/png",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable"
      } });
    }
    if (path === "/" && ["sala", "partida", "desafio"].some(key => url.searchParams.has(key))) path = "/escavacao";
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
await mkdir("dist/.openai/drizzle", { recursive: true });
await writeFile("dist/server/index.js", worker);
await copyFile(".openai/hosting.json", "dist/.openai/hosting.json");
for (const name of (await readdir("drizzle")).filter(name => name.endsWith(".sql"))) {
  await copyFile(`drizzle/${name}`, `dist/.openai/drizzle/${name}`);
}
