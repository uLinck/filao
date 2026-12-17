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
  ["Itens", "Você fez papel com cana-de-açúcar. O que pode fabricar na bancada usando esse papel?", craftWith("paper"), ["book", "firework_rocket", "map"]],
  ["Itens", "Sobrou linha depois da luta com aranhas. Qual receita usa linha diretamente?", craftWith("string"), ["bow", "fishing_rod", "white_wool", "crossbow"]],
  ["Itens", "Você fundiu cobre bruto. O que pode fabricar usando os lingotes de cobre?", craftWith("copper_ingot"), ["copper_block", "lightning_rod", "spyglass", "brush"]],
  ["Itens", "Você abriu um geodo e coletou fragmentos de ametista. Qual receita usa esses fragmentos?", craftWith("amethyst_shard"), ["spyglass", "tinted_glass", "amethyst_block"]],
  ["Itens", "Depois de fundir areia, você quer usar o vidro comum numa receita. O que pode fazer?", craftWith("glass"), ["glass_bottle", "glass_pane", "beacon", "end_crystal"]],
  ["Itens", "Você voltou da mina com redstone. Qual item usa pó de redstone na bancada?", craftWith("redstone"), ["redstone_torch", "repeater", "compass", "redstone_block"]],
  ["Itens", "Você aparou uma colmeia com tesoura. Qual receita usa o favo de mel colhido?", craftWith("honeycomb"), ["candle", "honeycomb_block", "beehive"]],
  ["Itens", "Você tem obsidiana além da necessária para o portal. Qual receita usa esse bloco?", craftWith("obsidian"), ["enchanting_table", "ender_chest", "beacon"]],
  ["Itens", "Você extraiu blocos de minério com Toque suave. Qual material metálico pode obter fundindo esses blocos?", oven(metals), ["iron_ingot", "gold_ingot", "copper_ingot"]],
  ["Itens", "O creeper deixou pólvora. Qual item você pode fazer na bancada usando essa pólvora?", craftWith("gunpowder"), ["tnt", "firework_rocket", "firework_star"]],
  ["Itens", "Pegou ferro de uma fornalha? Escolha uma receita que consome lingote de ferro diretamente.", craftWith("iron_ingot"), ["iron_pickaxe", "shield", "bucket", "iron_block", "shears"]],
  ["Itens", "Você tem pepitas de ouro. Escolha uma receita que usa essas pepitas diretamente.", craftWith("gold_nugget"), ["gold_ingot", "golden_carrot", "glistering_melon_slice"]],
  ["Itens", "Você colocou um bloco de cobre novo no cortador de pedras. Qual bloco pode sair dele?",
    recipes.filter(recipe => recipe.type === "minecraft:stonecutting"
      && expand("item", recipe.ingredient).includes("copper_block")).map(recipe => strip(recipe.result.id)),
    ["cut_copper", "cut_copper_stairs", "cut_copper_slab"]],
  ["Comidas", "A pescaria rendeu bacalhau e salmão crus. Qual comida você pode tirar da fornalha?", oven(["cod", "salmon"]), ["cooked_salmon", "cooked_cod"]],
  ["Comidas", "A fornalha está abastecida e você precisa de comida. Qual carne pronta ela pode produzir?", oven(meats.slice(0, 5)), ["cooked_beef", "cooked_porkchop", "cooked_chicken"]],
  ["Comidas", "Você levou tigelas na expedição. Qual refeição pode preparar usando uma tigela vazia?",
    [...craftWith("bowl").filter(id => foods.includes(id)), "suspicious_stew"], ["mushroom_stew", "rabbit_stew", "beetroot_soup"]],
  ["Comidas", "A horta rendeu cenouras. Qual comida você consegue preparar usando uma cenoura na bancada?", craftWith("carrot").filter(id => foods.includes(id)), ["golden_carrot", "rabbit_stew"]],
  ["Comidas", "O trigo cresceu perto da sua base. Qual comida usa trigo na receita?", craftWith("wheat").filter(id => foods.includes(id)), ["bread", "cake", "cookie"]],
  ["Comidas", "Você quer fabricar uma sobremesa com açúcar na bancada. Qual comida pode fazer?", craftWith("sugar").filter(id => foods.includes(id)), ["cake", "pumpkin_pie"]],
  ["Blocos", "Você quer ativar um sinalizador. Qual bloco pode usar na pirâmide embaixo dele?", tag("block", "beacon_base_blocks"), ["iron_block", "gold_block", "diamond_block", "emerald_block"]],
  ["Blocos", "Você abriu um túnel na pedra cinza do mundo normal. Qual minério pode encontrar nessa pedra?", ores, ["diamond_ore", "coal_ore", "iron_ore", "gold_ore"]],
  ["Blocos", "Você precisa reforçar um conduíte com uma armação submersa. Qual bloco funciona nessa armação?",
    ["prismarine", "prismarine_bricks", "dark_prismarine", "sea_lantern"], ["prismarine", "sea_lantern"]],
  ["Blocos", "Você retirou o apoio de um material granular durante a escavação. Qual destes blocos pode despencar?",
    ["sand", "gravel", "red_sand", "suspicious_sand", "suspicious_gravel", ...tag("block", "concrete_powder")], ["sand", "gravel", "red_sand"]],
  ["Blocos", "Está abrindo um túnel no Nether. Escolha uma das rochas que forma o terreno dessa dimensão.",
    tag("block", "base_stone_nether"), ["netherrack", "basalt", "blackstone"]],
  ["Blocos", "Você quer fazer um piso de lã para abafar os passos perto de um sensor de sculk. Qual bloco de lã pode usar?",
    tag("block", "wool"), ["white_wool", "black_wool", "red_wool", "green_wool"]],
  ["Blocos", "Você quer atravessar água mais rápido de barco. Qual bloco de gelo pode colocar no chão da pista?",
    ["ice", "packed_ice", "blue_ice"], ["blue_ice", "packed_ice", "ice"]],
  ["Biomas", "Você cruzou um portal e chegou ao Nether. Em qual bioma pode ter aparecido?", nether, ["nether_wastes", "crimson_forest", "soul_sand_valley"]],
  ["Biomas", "Você precisa achar uma fortaleza para lutar com blazes. Em qual bioma ela pode gerar?", structure("nether_fortress"), ["nether_wastes", "soul_sand_valley"]],
  ["Biomas", "Você quer resgatar um aldeão no porão de um iglu. Em qual bioma vale procurar um iglu?", structure("igloo"), ["snowy_plains", "snowy_taiga"]],
  ["Biomas", "Você está explorando de barco atrás de um naufrágio. Em qual bioma oceânico ele pode gerar?", structure("shipwreck"), ["ocean", "cold_ocean", "warm_ocean"]],
  ["Biomas", "Você entrou no portal depois do dragão e saiu nas ilhas externas. Em qual bioma pode gerar uma cidade do End?", structure("end_city"), ["end_highlands", "end_midlands"]],
  ["Biomas", "Você quer recolher neve que cai naturalmente. Escolha um bioma frio onde a precipitação é de neve.", cold, ["snowy_plains", "snowy_taiga", "ice_spikes", "frozen_peaks"]],
  ["Biomas", "Você precisa negociar com aldeões. Escolha um bioma em que uma vila pode gerar naturalmente.",
    unique(["plains", "desert", "savanna", "taiga", "snowy"].flatMap(kind => structure(`village_${kind}`))),
    ["plains", "desert", "savanna", "taiga"]],
  ["Biomas", "Você mergulhou atrás de um guardião. Em qual bioma pode gerar um monumento oceânico?", structure("ocean_monument"), ["deep_ocean", "deep_cold_ocean"]],
  ["Biomas", "Você está procurando uma torre de saqueadores. Qual bioma pode ter um posto avançado?", structure("pillager_outpost"), ["plains", "desert", "savanna", "taiga"]],
  ["Biomas", "Você quer escavar cascalho suspeito em uma ruína de trilha. Em qual bioma essa estrutura pode gerar?", structure("trail_ruins"), ["taiga", "jungle", "old_growth_pine_taiga"]],
  ["Criaturas", "A luz do sol chegou depois da primeira noite. Qual criatura pode pegar fogo exposta ao dia?",
    tag("entity_type", "burn_in_daylight").filter(id => mobIds.includes(id)), ["zombie", "skeleton"]],
  ["Criaturas", "Você segurou uma sela e encontrou vários animais. Em qual criatura ela pode ser equipada?",
    tag("entity_type", "can_equip_saddle"), ["horse", "pig", "donkey", "camel", "strider"]],
  ["Criaturas", "Uma invasão começou na vila. Qual inimigo pode aparecer entre as ondas?",
    tag("entity_type", "raiders").filter(id => id !== "illusioner"), ["pillager", "ravager", "witch", "vindicator"]],
  ["Criaturas", "Sua espada tem Julgamento. Contra qual criatura do jogo ela ganha dano extra?",
    tag("entity_type", "sensitive_to_smite").filter(id => mobIds.includes(id)), ["zombie", "skeleton", "wither", "drowned"]],
  ["Criaturas", "Sua espada tem Ruína dos Artrópodes. Qual criatura recebe dano extra com esse encantamento?",
    tag("entity_type", "sensitive_to_bane_of_arthropods").filter(id => mobIds.includes(id)), ["spider", "cave_spider", "silverfish"]],
  ["Criaturas", "Você quer pólvora para fazer foguetes. Qual criatura pode deixar cair pólvora se for derrotada?", drops("gunpowder"), ["creeper", "ghast", "witch"]],
  ["Criaturas", "Você quer linha para fabricar uma vara de pescar. Qual criatura pode deixar cair linha ao morrer?", drops("string"), ["spider", "cave_spider", "strider"]],
  ["Criaturas", "Seu tridente tem Empalamento. Qual criatura recebe o dano extra no Minecraft Java?",
    tag("entity_type", "sensitive_to_impaling").filter(id => mobIds.includes(id)), ["guardian", "elder_guardian", "squid", "dolphin"]],
  ["Criaturas", "Você entrou numa área de neve fofa. Qual criatura é imune ao dano de congelamento?",
    tag("entity_type", "freeze_immune_entity_types"), ["polar_bear", "stray", "snow_golem"]],
  ["Encantamentos", "Você achou um livro encantado e tem um arco. Qual encantamento dá para aplicar ao arco na bigorna?", enchantable("bow"), ["power", "infinity", "flame", "unbreaking"]],
  ["Encantamentos", "Um saqueador deixou uma besta. Qual encantamento a bigorna permite aplicar a essa arma?", enchantable("crossbow"), ["quick_charge", "multishot", "piercing", "mending"]],
  ["Encantamentos", "Um afogado deixou um tridente. Qual encantamento a bigorna aceita nesse tridente?", enchantable("trident"), ["loyalty", "riptide", "channeling", "impaling"]],
  ["Encantamentos", "Você montou equipamento para explorar uma montanha. Qual encantamento pode colocar nas botas na bigorna?", enchantable("diamond_boots"), ["feather_falling", "protection", "frost_walker", "depth_strider"]],
  ["Encantamentos", "Antes de mergulhar nas ruínas, qual encantamento a bigorna aceita no seu capacete?", enchantable("diamond_helmet"), ["respiration", "aqua_affinity", "protection", "mending"]],
  ["Encantamentos", "Fez uma picareta de diamante nova. Qual livro encantado pode combinar com ela na bigorna?", enchantable("diamond_pickaxe"), ["fortune", "silk_touch", "efficiency", "unbreaking"]],
  ["Encantamentos", "Vai pescar antes do anoitecer. Qual encantamento você consegue aplicar à vara na bigorna?", enchantable("fishing_rod"), ["luck_of_the_sea", "lure", "mending", "unbreaking"]],
  ["Encantamentos", "Você forjou uma espada de diamante. Qual encantamento a bigorna aceita nessa espada?", enchantable("diamond_sword"), ["sharpness", "looting", "fire_aspect", "knockback"]]
];

const prompts = scenarios.map(([category, prompt, answerIds, common]) => {
  const labels = new Map(groups[category]);
  const accepted = unique(answerIds);
  const scores = Object.fromEntries(accepted.map(id => {
    const name = labels.get(id);
    if (!name) throw new Error(`Sem opção em português: ${category}/${id} em "${prompt}"`);
    const priority = common.indexOf(id);
    const score = priority < 0 ? 24 : common.length === accepted.length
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
