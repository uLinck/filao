import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Dados extraídos do cliente oficial Minecraft Java 1.21.11 e pt_br.json da mesma versão.
const input = process.argv[2];
if (!input) throw new Error("Uso: node catalog/generate-crafting.mjs <diretório dos dados extraídos>");
const read = filename => JSON.parse(readFileSync(filename, "utf8"));
const lang = read(join(input, "pt_br.json"));
const data = join(input, "data", "minecraft");
const assets = join(input, "assets", "minecraft");
const strip = name => name.replace(/^minecraft:/, "");
const tags = new Map();
const recipes = [];

function options(ingredient) {
  if (Array.isArray(ingredient)) return [...new Set(ingredient.flatMap(options))].sort();
  if (typeof ingredient === "object") return options(ingredient.id);
  if (!ingredient.startsWith("#")) return [strip(ingredient)];
  const tag = strip(ingredient.slice(1));
  if (!tags.has(tag)) tags.set(tag, options(read(join(data, "tags", "item", `${tag}.json`)).values));
  return tags.get(tag);
}

function slot(ingredient) {
  const items = options(ingredient);
  return items.length === 1 ? items[0] : items;
}

function add(output, count, cells, width = 0) {
  if (cells.length && cells.every(cell => !Array.isArray(cell) || cell.length)) {
    recipes.push([output, count ?? 1, cells, width]);
  }
}

const recipeDir = join(data, "recipe");
for (const file of readdirSync(recipeDir).filter(file => file.endsWith(".json")).sort()) {
  const { type, ingredients, pattern, key, result, input, material } = read(join(recipeDir, file));
  if (type === "minecraft:crafting_shapeless") add(strip(result.id), result.count, ingredients.map(slot));
  if (type === "minecraft:crafting_transmute") add(strip(result.id), result.count, [slot(input), slot(material)]);
  if (type === "minecraft:crafting_shaped") {
    const cells = [...pattern.join("")].map(symbol => symbol === " " ? null : slot(key[symbol]));
    add(strip(result.id), result.count, cells, pattern[0].length);
  }
}

// Receitas especiais. Quando a combinação exige um estado do item, a peça da
// paleta identifica esse estado; o resultado ainda mostra o item, sem simular
// componentes como durabilidade, cor, conteúdo ou padrões.
const variants = new Map();
function variant(id, state, label) {
  const key = `${id}:${state}`;
  variants.set(key, { id, label });
  return key;
}
const pot = slot("#minecraft:decorated_pot_ingredients");
add("decorated_pot", 1, [null, pot, null, pot, null, pot, null, pot, null], 3);
add("tipped_arrow", 8, Array.from({ length: 9 }, (_, i) => i === 4 ? "lingering_potion" : "arrow"), 3);
const banners = options("#minecraft:banners");
const decoratedBanners = banners.map(id => variant(id, "patterned", "com padrão"));
add("shield", 1, ["shield", [...banners, ...decoratedBanners]]);
for (const [index, banner] of banners.entries()) add(banner, 1, [banner, decoratedBanners[index]]);
const map = variant("filled_map", "explored", "explorado");
const scalableMap = variant("filled_map", "scalable", "ampliável");
add("filled_map", 1, Array.from({ length: 9 }, (_, i) => i === 4 ? scalableMap : "paper"), 3);
const book = variant("written_book", "original", "original ou primeira cópia");
for (let copies = 1; copies <= 8; copies++) {
  add("filled_map", copies + 1, [[map, scalableMap], ...Array(copies).fill("map")]);
  add("written_book", copies, [book, ...Array(copies).fill(slot("#minecraft:book_cloning_target"))]);
}
for (const tool of new Set([...options("#minecraft:enchantable/durability"), "wolf_armor"])) {
  const damaged = variant(tool, "damaged", "danificado");
  add(tool, 1, [damaged, damaged]);
}
const dyes = Object.keys(lang).filter(key => /^item\.minecraft\.\w+_dye$/.test(key)).map(key => key.split(".").at(-1));
for (let n = 1; n <= 8; n++) {
  for (const armor of options("#minecraft:dyeable")) add(armor, 1, [armor, ...Array(n).fill(dyes)]);
  add("firework_star", 1, ["firework_star", ...Array(n).fill(dyes)]);
}
for (let powder = 1; powder <= 3; powder++) {
  for (let stars = 0; stars <= 8 - powder; stars++) {
    add("firework_rocket", 3, ["paper", ...Array(powder).fill("gunpowder"), ...Array(stars).fill("firework_star")]);
  }
}
for (const shape of [null, ["fire_charge", "gold_nugget", "feather", ...options("#minecraft:skulls")]]) {
  for (const flicker of [null, "glowstone_dust"]) {
    for (const trail of [null, "diamond"]) {
      const extras = [shape, flicker, trail].filter(Boolean);
      for (let n = 1; n <= 8 - extras.length; n++) {
        add("firework_star", 1, ["gunpowder", ...Array(n).fill(dyes), ...extras]);
      }
    }
  }
}

const inputs = [...new Set(recipes.flatMap(([, , cells]) => cells.flat()).filter(Boolean))].sort();
const items = [...new Set([...inputs, ...recipes.map(([item]) => item)])].sort();
const names = Object.fromEntries(items.map(item => {
  const itemVariant = variants.get(item);
  const id = itemVariant?.id ?? item;
  const name = lang[`item.minecraft.${id}`] ?? lang[`block.minecraft.${id}`];
  if (!name) throw new Error(`Item sem tradução: ${item}`);
  return [item, itemVariant ? `${name} (${itemVariant.label})` : name];
}));

// Só os caminhos são incorporados ao jogo. Os PNGs vêm do JAR carregado localmente pelo jogador.
const textureFile = path => `assets/minecraft/textures/${strip(path)}.png`;
const texturePaths = new Set(readFileSync(join(input, "textures.txt"), "utf8").split(/\r?\n/));
function readAsset(path) { return existsSync(path) ? read(path) : null; }
function modelTextures(model) {
  if (!model) return {};
  const data = readAsset(join(assets, "models", `${strip(model)}.json`));
  return { ...modelTextures(data?.parent), ...data?.textures };
}
function modelName(definition) {
  if (!definition) return null;
  return (typeof definition?.model === "string" ? definition.model : null)
    ?? (definition?.type === "minecraft:special" ? definition.base : null)
    ?? modelName(definition?.fallback ?? definition?.on_false ?? definition?.default);
}
const textures = Object.fromEntries(items.flatMap(item => {
  const id = variants.get(item)?.id ?? item;
  const definition = readAsset(join(assets, "items", `${id}.json`));
  const model = modelName(definition?.model);
  const modelLayers = modelTextures(model);
  const candidates = [`item/${id}`, modelLayers.layer0, modelLayers.side, modelLayers.all, modelLayers.front,
    modelLayers.top, modelLayers.end, modelLayers.block, modelLayers.particle, `block/${id}`, `item/${id}_16`,
    ...Object.values(modelLayers)];
  const texture = candidates.filter(Boolean).map(textureFile).find(path => texturePaths.has(path));
  return texture ? [[item, texture]] : [];
}));

writeFileSync(new URL("crafting.json", import.meta.url),
  `{\n  "inputs": ${JSON.stringify(inputs)},\n  "names": ${JSON.stringify(names, null, 2).replaceAll("\n", "\n  ")},\n  "textures": ${JSON.stringify(textures, null, 2).replaceAll("\n", "\n  ")},\n  "recipes": [\n    ${recipes.map(recipe => JSON.stringify(recipe)).join(",\n    ")}\n  ]\n}\n`);
