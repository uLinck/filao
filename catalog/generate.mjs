import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Input: a Minecraft Java 1.21.11 client JAR extracted with the matching pt_br.json
// from Mojang's version manifest: https://piston-meta.mojang.com/mc/game/version_manifest_v2.json
// Client SHA-1: ba2df812c2d12e0219c489c4cd9a5e1f0760f5bd
const input = process.argv[2];
if (!input) throw new Error("Uso: node catalog/generate.mjs <diretório dos dados extraídos>");
const read = path => JSON.parse(readFileSync(join(input, path), "utf8"));
const list = path => readdirSync(join(input, path)).filter(file => file.endsWith(".json")).map(file => file.slice(0, -5));
const lang = read("pt_br.json");
const data = "data/minecraft";
const registry = "assets/minecraft";
const strip = name => name.replace(/^minecraft:/, "");
const unique = values => [...new Set(values)];
const collator = new Intl.Collator("pt-BR");

function tag(kind, name) {
  return read(`${data}/tags/${kind}/${name}.json`).values.flatMap(value => expand(kind, value));
}

function expand(kind, value) {
  if (Array.isArray(value)) return value.flatMap(entry => expand(kind, entry));
  if (!value) return [];
  const id = typeof value === "object" ? value.id : value;
  return id.startsWith("#") ? tag(kind, strip(id.slice(1))) : [strip(id)];
}

const recipeFolder = `${data}/recipe`;
const recipes = list(recipeFolder).map(id => read(`${recipeFolder}/${id}.json`));
const crafts = recipes.filter(recipe => ["minecraft:crafting_shaped", "minecraft:crafting_shapeless"].includes(recipe.type))
  .map(recipe => ({
    output: strip(recipe.result.id),
    inputs: (recipe.ingredients ?? Object.values(recipe.key)).flatMap(value => expand("item", value))
  }));

function craftWith(...ingredients) {
  return unique(crafts.filter(recipe => ingredients.every(id => recipe.inputs.includes(id))).map(recipe => recipe.output));
}

function oven(inputs) {
  return unique(recipes.filter(recipe => recipe.type === "minecraft:smelting"
    && expand("item", recipe.ingredient).some(id => inputs.includes(id))).map(recipe => strip(recipe.result.id)));
}

const enchantmentFolder = `${data}/enchantment`;
const enchantments = Object.fromEntries(list(enchantmentFolder).map(id => [
  id, expand("item", read(`${enchantmentFolder}/${id}.json`).supported_items)
]));
const enchantable = item => Object.keys(enchantments).filter(id => enchantments[id].includes(item));
const structure = name => tag("worldgen/biome", `has_structure/${name}`);

const blockIds = list(`${registry}/blockstates`);
const itemIds = list(`${registry}/items`);
const mobIds = itemIds.filter(id => id.endsWith("_spawn_egg")).map(id => id.replace(/_spawn_egg$/, ""))
  .filter(id => id !== "illusioner").concat("wither", "ender_dragon", "snow_golem", "iron_golem");
const nether = tag("worldgen/biome", "is_nether");
const cold = [...list(`${data}/worldgen/biome`)].filter(id => {
  const biome = read(`${data}/worldgen/biome/${id}.json`);
  return biome.has_precipitation && biome.temperature < 0.15;
});
const ores = blockIds.filter(id => id.endsWith("_ore") && !/^(nether|deepslate)_/.test(id));
const metals = ["iron_ore", "gold_ore", "copper_ore",
  "deepslate_iron_ore", "deepslate_gold_ore", "deepslate_copper_ore", "nether_gold_ore", "ancient_debris"];
const meats = ["beef", "porkchop", "chicken", "rabbit", "mutton", "cod", "salmon"];
const foods = [
  ...meats, ...oven(meats), "apple", "baked_potato", "beetroot", "beetroot_soup", "bread",
  "cake", "carrot", "chorus_fruit", "cookie", "dried_kelp", "enchanted_golden_apple",
  "glow_berries", "golden_apple", "golden_carrot", "honey_bottle", "melon_slice", "mushroom_stew",
  "poisonous_potato", "potato", "pufferfish", "pumpkin_pie", "rabbit_stew",
  "rotten_flesh", "spider_eye", "suspicious_stew", "sweet_berries", "tropical_fish"
];

function lootContains(node, item) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "minecraft:item" && node.name === `minecraft:${item}`) return true;
  return Object.values(node).some(value => lootContains(value, item));
}

const entityLoot = `${data}/loot_table/entities`;
const lootTables = new Map(list(entityLoot).filter(id => mobIds.includes(id))
  .map(id => [id, read(`${entityLoot}/${id}.json`)]));
const drops = item => [...lootTables.keys()].filter(id => lootContains(lootTables.get(id), item));

const groups = {
  "Blocos": blockIds.filter(id => itemIds.includes(id)).map(id => [id, lang[`block.minecraft.${id}`]]),
  "Itens": itemIds.map(id => [id, lang[`item.minecraft.${id}`] ?? lang[`block.minecraft.${id}`]]),
  "Comidas": foods.map(id => [id, lang[`item.minecraft.${id}`] ?? lang[`block.minecraft.${id}`]]),
  "Encantamentos": Object.keys(enchantments).map(id => [id, lang[`enchantment.minecraft.${id}`]]),
  "Biomas": list(`${data}/worldgen/biome`).filter(id => id !== "the_void")
    .map(id => [id, lang[`biome.minecraft.${id}`]]),
  "Criaturas": mobIds.map(id => [id, lang[`entity.minecraft.${id}`]])
};
const categories = Object.fromEntries(Object.entries(groups).map(([category, entries]) => [
  category, unique(entries.map(([, name]) => name).filter(Boolean)).sort(collator.compare)
]));

// Prompt order lists estimated common answers first. The remaining valid answers
// come from the game data and share the same score.
const scenarios = [
  ["Itens", "Você fez papel de cana. O que dá para fabricar com ele?", craftWith("paper"), ["book", "firework_rocket", "map"]],
  ["Itens", "Uma aranha deixou linha. O que dá para fabricar com ela?", craftWith("string"), ["bow", "fishing_rod", "white_wool", "crossbow"]],
  ["Itens", "Após fundir cobre, o que dá para fabricar com os lingotes?", craftWith("copper_ingot"), ["copper_block", "lightning_rod", "spyglass", "brush"]],
  ["Itens", "Você achou um geodo. O que dá para fabricar com fragmentos de ametista?", craftWith("amethyst_shard"), ["spyglass", "tinted_glass", "amethyst_block"]],
  ["Itens", "Você fundiu areia. O que dá para fabricar com o vidro comum?", craftWith("glass"), ["glass_bottle", "glass_pane", "beacon", "end_crystal"]],
  ["Itens", "Você voltou da mina com pó de redstone. Qual receita usa esse pó?", craftWith("redstone"), ["redstone_torch", "repeater", "compass", "redstone_block"]],
  ["Itens", "Você aparou uma colmeia. O que dá para fabricar com o favo de mel?", craftWith("honeycomb"), ["candle", "honeycomb_block", "beehive"]],
  ["Itens", "Sobrou obsidiana do portal. O que dá para fabricar com ela?", craftWith("obsidian"), ["enchanting_table", "ender_chest", "beacon"]],
  ["Itens", "Você minerou com Toque suave. Qual metal pode obter fundindo os blocos de minério?", oven(metals), ["iron_ingot", "gold_ingot", "copper_ingot"]],
  ["Itens", "Um creeper deixou pólvora. O que dá para fabricar com ela?", craftWith("gunpowder"), ["tnt", "firework_rocket", "firework_star"]],
  ["Itens", "Você fundiu ferro. O que dá para fabricar usando o lingote?", craftWith("iron_ingot"), ["iron_pickaxe", "shield", "bucket", "iron_block", "shears"]],
  ["Itens", "Você juntou pepitas de ouro. Qual receita usa as pepitas diretamente?", craftWith("gold_nugget"), ["gold_ingot", "golden_carrot", "glistering_melon_slice"]],
  ["Itens", "Qual bloco o cortador de pedras faz com um bloco de cobre novo?",
    recipes.filter(recipe => recipe.type === "minecraft:stonecutting"
      && expand("item", recipe.ingredient).includes("copper_block")).map(recipe => strip(recipe.result.id)),
    ["cut_copper", "cut_copper_stairs", "cut_copper_slab"]],
  ["Comidas", "Você pescou bacalhau e salmão. Qual comida dá para fazer na fornalha?", oven(["cod", "salmon"]), ["cooked_salmon", "cooked_cod"]],
  ["Comidas", "Seu estoque tem carne crua. Qual carne pronta você pode tirar da fornalha?", oven(meats.slice(0, 5)), ["cooked_beef", "cooked_porkchop", "cooked_chicken"]],
  ["Comidas", "Você levou tigelas na expedição. Qual refeição leva uma tigela vazia?",
    [...craftWith("bowl").filter(id => foods.includes(id)), "suspicious_stew"], ["mushroom_stew", "rabbit_stew", "beetroot_soup"]],
  ["Comidas", "A horta rendeu cenouras. Qual comida dá para preparar com elas na bancada?", craftWith("carrot").filter(id => foods.includes(id)), ["golden_carrot", "rabbit_stew"]],
  ["Comidas", "Você colheu trigo. Qual comida usa trigo na receita?", craftWith("wheat").filter(id => foods.includes(id)), ["bread", "cake", "cookie"]],
  ["Comidas", "Qual sobremesa dá para preparar com açúcar na bancada?", craftWith("sugar").filter(id => foods.includes(id)), ["cake", "pumpkin_pie"]],
  ["Blocos", "Qual bloco funciona na pirâmide que ativa um sinalizador?", tag("block", "beacon_base_blocks"), ["iron_block", "gold_block", "diamond_block", "emerald_block"]],
  ["Blocos", "Você cavou na pedra cinza. Qual minério pode aparecer nela?", ores, ["diamond_ore", "coal_ore", "iron_ore", "gold_ore"]],
  ["Blocos", "Vai montar um conduíte submerso. Qual bloco funciona na armação?",
    ["prismarine", "prismarine_bricks", "dark_prismarine", "sea_lantern"], ["prismarine", "sea_lantern"]],
  ["Blocos", "Tirou o apoio durante a escavação. Qual bloco granular pode despencar?",
    ["sand", "gravel", "red_sand", "suspicious_sand", "suspicious_gravel", ...tag("block", "concrete_powder")], ["sand", "gravel", "red_sand"]],
  ["Blocos", "Você abriu um túnel no Nether. Qual rocha forma o terreno?",
    tag("block", "base_stone_nether"), ["netherrack", "basalt", "blackstone"]],
  ["Blocos", "Perto de um sensor de sculk, qual bloco de lã pode abafar seus passos?",
    tag("block", "wool"), ["white_wool", "black_wool", "red_wool", "green_wool"]],
  ["Blocos", "Vai fazer uma pista de barco. Qual bloco de gelo pode usar?",
    ["ice", "packed_ice", "blue_ice"], ["blue_ice", "packed_ice", "ice"]],
  ["Biomas", "Você atravessou o portal do Nether. Em qual bioma pode ter saído?", nether, ["nether_wastes", "crimson_forest", "soul_sand_valley"]],
  ["Biomas", "Você procura blazes numa fortaleza. Em qual bioma a fortaleza pode gerar?", structure("nether_fortress"), ["nether_wastes", "soul_sand_valley"]],
  ["Biomas", "Vai procurar o porão de um iglu. Em qual bioma há iglus?", structure("igloo"), ["snowy_plains", "snowy_taiga"]],
  ["Biomas", "Você procura um naufrágio de barco. Em qual bioma oceânico ele pode gerar?", structure("shipwreck"), ["ocean", "cold_ocean", "warm_ocean"]],
  ["Biomas", "Nas ilhas externas do End, em qual bioma pode gerar uma cidade?", structure("end_city"), ["end_highlands", "end_midlands"]],
  ["Biomas", "Você quer coletar neve. Em qual bioma ela pode cair naturalmente?", cold, ["snowy_plains", "snowy_taiga", "ice_spikes", "frozen_peaks"]],
  ["Biomas", "Você quer negociar com aldeões. Em qual bioma pode gerar uma vila?",
    unique(["plains", "desert", "savanna", "taiga", "snowy"].flatMap(kind => structure(`village_${kind}`))),
    ["plains", "desert", "savanna", "taiga"]],
  ["Biomas", "Mergulhou atrás de guardiões. Em qual bioma pode gerar um monumento oceânico?", structure("ocean_monument"), ["deep_ocean", "deep_cold_ocean"]],
  ["Biomas", "Você procura uma torre de saqueadores. Qual bioma pode ter um posto avançado?", structure("pillager_outpost"), ["plains", "desert", "savanna", "taiga"]],
  ["Biomas", "Quer escavar cascalho suspeito numa ruína de trilha. Em qual bioma ela pode gerar?", structure("trail_ruins"), ["taiga", "jungle", "old_growth_pine_taiga"]],
  ["Criaturas", "A primeira noite acabou. Qual criatura pode pegar fogo ao pegar sol?",
    tag("entity_type", "burn_in_daylight").filter(id => mobIds.includes(id)), ["zombie", "skeleton"]],
  ["Criaturas", "Você achou uma sela. Em qual criatura pode colocá-la?",
    tag("entity_type", "can_equip_saddle"), [["horse", "pig"], ["donkey", "mule"], "camel", "strider"]],
  ["Criaturas", "Uma invasão começou na vila. Qual inimigo pode aparecer entre as ondas?",
    tag("entity_type", "raiders").filter(id => id !== "illusioner"), ["pillager", "ravager", "witch", "vindicator"]],
  ["Criaturas", "Contra qual criatura sua espada com Julgamento causa dano extra?",
    tag("entity_type", "sensitive_to_smite").filter(id => mobIds.includes(id)), ["zombie", "skeleton", "wither", "drowned"]],
  ["Criaturas", "Qual criatura recebe dano extra de uma espada com Ruína dos Artrópodes?",
    tag("entity_type", "sensitive_to_bane_of_arthropods").filter(id => mobIds.includes(id)), ["spider", "cave_spider", "silverfish"]],
  ["Criaturas", "Precisa de pólvora para foguetes. Qual criatura pode deixá-la cair ao morrer?", drops("gunpowder"), ["creeper", "ghast", "witch"]],
  ["Criaturas", "Precisa de linha para pescar. Qual criatura pode deixá-la cair ao morrer?", drops("string"), ["spider", "cave_spider", "strider"]],
  ["Criaturas", "No Java, qual criatura recebe dano extra de um tridente com Empalamento?",
    tag("entity_type", "sensitive_to_impaling").filter(id => mobIds.includes(id)), ["guardian", "elder_guardian", "squid", "dolphin"]],
  ["Criaturas", "Você atravessou neve fofa. Qual criatura é imune ao congelamento?",
    tag("entity_type", "freeze_immune_entity_types"), ["polar_bear", "stray", "snow_golem"]],
  ["Encantamentos", "Você levou um arco à bigorna. Qual encantamento dá para aplicar?", enchantable("bow"), ["power", "infinity", "flame", "unbreaking"]],
  ["Encantamentos", "Um saqueador deixou uma besta. Qual encantamento ela aceita na bigorna?", enchantable("crossbow"), ["quick_charge", "multishot", "piercing", "mending"]],
  ["Encantamentos", "Um afogado deixou um tridente. Qual encantamento ele aceita na bigorna?", enchantable("trident"), ["loyalty", "riptide", "channeling", "impaling"]],
  ["Encantamentos", "Vai explorar uma montanha. Qual encantamento pode aplicar às botas na bigorna?", enchantable("diamond_boots"), ["feather_falling", "protection", "frost_walker", "depth_strider"]],
  ["Encantamentos", "Antes de mergulhar, qual encantamento você pode aplicar ao capacete na bigorna?", enchantable("diamond_helmet"), ["respiration", "aqua_affinity", "protection", "mending"]],
  ["Encantamentos", "Sua picareta de diamante é nova. Qual encantamento ela aceita na bigorna?", enchantable("diamond_pickaxe"), ["fortune", "silk_touch", "efficiency", "unbreaking"]],
  ["Encantamentos", "Vai pescar antes do anoitecer. Qual encantamento a vara aceita na bigorna?", enchantable("fishing_rod"), ["luck_of_the_sea", "lure", "mending", "unbreaking"]],
  ["Encantamentos", "Qual encantamento a bigorna aceita na sua espada de diamante?", enchantable("diamond_sword"), ["sharpness", "looting", "fire_aspect", "knockback"]]
];

const prompts = scenarios.map(([category, prompt, answerIds, common]) => {
  const labels = new Map(groups[category]);
  const accepted = unique(answerIds);
  const scores = Object.fromEntries(accepted.map(id => {
    const name = labels.get(id);
    if (!name) throw new Error(`Sem opção em português: ${category}/${id} em "${prompt}"`);
    const priority = common.findIndex(entry => Array.isArray(entry) ? entry.includes(id) : entry === id);
    const score = priority < 0 ? 24 : common.flat().length === accepted.length
      ? [4, 14, 21, 24][priority] ?? 24
      : [4, 8, 12, 16, 19, 21][priority] ?? 24;
    return [name, score];
  }));
  if (Object.keys(scores).length < 2) throw new Error(`Pergunta sem alternativas suficientes: ${prompt}`);
  return { category, prompt, scores };
});

const catalog = { version: "1.21.11", categories, prompts };
writeFileSync(new URL("./java-1.21.11.json", import.meta.url), JSON.stringify(catalog, null, 2) + "\n");
console.log(`${prompts.length} perguntas. Opções por categoria:`);
console.table(Object.fromEntries(Object.entries(categories).map(([name, entries]) => [name, entries.length])));
