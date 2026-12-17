import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Input: a Minecraft Java 1.21.11 client JAR extracted with the matching pt_br.json
// from Mojang's version manifest: https://piston-meta.mojang.com/mc/game/version_manifest_v2.json
// Client SHA-1: ba2df812c2d12e0219c489c4cd9a5e1f0760f5bd
// Output: catalog.json (read by the server) and revisao.md (human review of every prompt).
const input = process.argv[2];
if (!input) throw new Error("Uso: node catalog/generate.mjs <diretório dos dados extraídos>");
const VERSION = "20261217-2";
const GAME = "1.21.11";

const read = path => JSON.parse(readFileSync(join(input, path), "utf8"));
const list = path => readdirSync(join(input, path)).filter(file => file.endsWith(".json")).map(file => file.slice(0, -5));
const lang = read("pt_br.json");
const data = "data/minecraft";
const strip = name => name.replace(/^minecraft:/, "");
const unique = values => [...new Set(values)];
const words = text => text.trim().split(/\s+/).filter(Boolean);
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

const itemTags = (...names) => unique(names.flatMap(name => tag("item", name)));
const biomeTags = (...names) => unique(names.flatMap(name => tag("worldgen/biome", name)));

// ---------------------------------------------------------------- registries
const itemIds = list("assets/minecraft/items");
const blockStates = new Set(list("assets/minecraft/blockstates"));
const creativeOnly = new Set(words(`air barrier light structure_void structure_block jigsaw command_block
  chain_command_block repeating_command_block command_block_minecart debug_stick knowledge_book test_block
  test_instance_block petrified_oak_slab`));
const survivalItems = itemIds.filter(id => !creativeOnly.has(id) && !id.endsWith("_spawn_egg"));
const itemName = id => lang[`item.minecraft.${id}`] ?? lang[`block.minecraft.${id}`];
const blockItems = survivalItems.filter(id => blockStates.has(id) && lang[`block.minecraft.${id}`]);
const isBlock = new Set(blockItems);

const mobIds = itemIds.filter(id => id.endsWith("_spawn_egg")).map(id => id.replace(/_spawn_egg$/, ""));
const biomeIds = list(`${data}/worldgen/biome`).filter(id => id !== "the_void");
const biome = id => read(`${data}/worldgen/biome/${id}.json`);

const enchantmentFolder = `${data}/enchantment`;
const enchantments = Object.fromEntries(list(enchantmentFolder).map(id => [
  id, expand("item", read(`${enchantmentFolder}/${id}.json`).supported_items)
]));
const enchantable = item => Object.keys(enchantments).filter(id => enchantments[id].includes(item));
const enchantmentsFor = ids => unique(ids.flatMap(enchantable));

// Food has no data tag: the components live in code, so the edible list is curated for 1.21.11.
const meats = words("beef porkchop chicken mutton rabbit");
const fish = words("cod salmon tropical_fish pufferfish");
const foods = words(`apple baked_potato beef beetroot beetroot_soup bread cake carrot chicken chorus_fruit cod
  cooked_beef cooked_chicken cooked_cod cooked_mutton cooked_porkchop cooked_rabbit cooked_salmon cookie dried_kelp
  enchanted_golden_apple glow_berries golden_apple golden_carrot honey_bottle melon_slice mushroom_stew mutton
  poisonous_potato porkchop potato pufferfish pumpkin_pie rabbit rabbit_stew rotten_flesh salmon spider_eye
  suspicious_stew sweet_berries tropical_fish`);
// Ingredients and look-alikes that are not edible: they let a player miss on purpose.
const foodLookalikes = words(`wheat egg blue_egg brown_egg sugar milk_bucket cocoa_beans pumpkin melon brown_mushroom
  red_mushroom honeycomb popped_chorus_fruit glistering_melon_slice fermented_spider_eye`);
const isFood = new Set(foods);
const edible = ids => ids.filter(id => isFood.has(id));

const names = {
  Criaturas: new Map(mobIds.map(id => [id, lang[`entity.minecraft.${id}`]])),
  Comidas: new Map([...foods, ...foodLookalikes].map(id => [id, itemName(id)])),
  Blocos: new Map(blockItems.map(id => [id, lang[`block.minecraft.${id}`]])),
  Itens: new Map(survivalItems.map(id => [id, itemName(id)])),
  Biomas: new Map(biomeIds.map(id => [id, lang[`biome.minecraft.${id}`]])),
  Encantamentos: new Map(Object.keys(enchantments).map(id => [id, lang[`enchantment.minecraft.${id}`]]))
};
for (const [category, map] of Object.entries(names)) {
  for (const [id, name] of map) if (!name) throw new Error(`Sem nome em português: ${category}/${id}`);
}
const categoryOrder = ["Criaturas", "Comidas", "Blocos", "Itens", "Biomas", "Encantamentos"];
const categories = Object.fromEntries(categoryOrder.map(category => [
  category, unique([...names[category].values()]).sort(collator.compare)
]));

// ---------------------------------------------------------------- recipes and loot
const recipeFolder = `${data}/recipe`;
const recipes = list(recipeFolder).map(id => read(`${recipeFolder}/${id}.json`));
const crafts = recipes.filter(recipe => ["minecraft:crafting_shaped", "minecraft:crafting_shapeless"].includes(recipe.type))
  .map(recipe => ({
    output: strip(recipe.result.id),
    inputs: (recipe.ingredients ?? Object.values(recipe.key)).flatMap(value => expand("item", value))
  }));
const craftWith = (...ingredients) => unique(crafts
  .filter(recipe => ingredients.every(id => recipe.inputs.includes(id))).map(recipe => recipe.output));
const cooked = inputs => unique(recipes.filter(recipe => recipe.type === "minecraft:smelting"
  && expand("item", recipe.ingredient).some(id => inputs.includes(id))).map(recipe => strip(recipe.result.id)));
const smeltingOutputs = unique(recipes.filter(recipe => recipe.type === "minecraft:smelting")
  .map(recipe => strip(recipe.result.id)));
const stonecut = from => unique(recipes.filter(recipe => recipe.type === "minecraft:stonecutting"
  && expand("item", recipe.ingredient).includes(from)).map(recipe => strip(recipe.result.id)));

function lootItems(node, found = new Set()) {
  if (!node || typeof node !== "object") return found;
  if (node.type === "minecraft:item" && typeof node.name === "string") {
    // An enchanted "book" entry is an enchanted book in game.
    const enchanted = node.name === "minecraft:book" && JSON.stringify(node.functions ?? []).includes("enchant");
    found.add(enchanted ? "enchanted_book" : strip(node.name));
  }
  if (node.type === "minecraft:tag" && typeof node.name === "string") for (const id of tag("item", strip(node.name))) found.add(id);
  for (const value of Object.values(node)) lootItems(value, found);
  return found;
}
const lootFrom = (...paths) => unique(paths.flatMap(path => [...lootItems(read(`${data}/loot_table/${path}.json`))]));
const lootFolder = folder => list(`${data}/loot_table/${folder}`).map(id => `${folder}/${id}`);
const entityLoot = new Map(list(`${data}/loot_table/entities`).filter(id => mobIds.includes(id))
  .map(id => [id, lootItems(read(`${data}/loot_table/entities/${id}.json`))]));
// Mobs killed while burning drop the smelted version of their raw meat.
const mobDrops = id => {
  const items = [...(entityLoot.get(id) ?? [])];
  return unique([...items, ...cooked(items.filter(item => isFood.has(item)))]);
};
const droppedBy = item => mobIds.filter(id => mobDrops(id).includes(item));

// ---------------------------------------------------------------- biomes
const nether = biomeTags("is_nether");
const overworld = biomeTags("is_overworld");
const coldBiomes = overworld.filter(id => biome(id).has_precipitation && biome(id).temperature < 0.15);
const dryBiomes = biomeIds.filter(id => !biome(id).has_precipitation);
const structure = name => tag("worldgen/biome", `has_structure/${name}`);
const villageBiomes = unique(words("plains desert savanna taiga snowy").flatMap(kind => structure(`village_${kind}`)));
const spawnTypes = ["creature", "monster", "ambient", "water_creature", "water_ambient", "underground_water_creature", "axolotls"];
const landTypes = ["creature", "monster"];
const spawnIn = (biomes, types = spawnTypes) =>
  unique(biomes.flatMap(id => types.flatMap(type => (biome(id).spawners[type] ?? []).map(spawn => strip(spawn.type)))))
    .filter(id => mobIds.includes(id));
const biomesWith = mob => biomeIds.filter(id => spawnIn([id]).includes(mob));

// ---------------------------------------------------------------- base obviousness
// 1 = first answer most players give ... 5 = obscure, technical or a colour/wood variant.
// Prompts override the top answers; everything else falls back to these defaults.
function levels(table) {
  const map = new Map();
  for (const [level, ids] of Object.entries(table)) for (const id of words(ids)) {
    if (map.has(id)) throw new Error(`Nível base repetido: ${id}`);
    map.set(id, Number(level));
  }
  return map;
}

const mobFame = levels({
  1: "creeper zombie skeleton",
  2: "spider enderman cow pig sheep chicken villager wolf horse ender_dragon iron_golem cat slime witch wither ghast",
  3: `blaze phantom piglin zombified_piglin magma_cube wither_skeleton guardian squid dolphin turtle panda llama bat
    drowned axolotl bee fox parrot rabbit polar_bear donkey goat frog snow_golem zombie_villager cave_spider
    silverfish shulker pillager warden mooshroom ocelot camel cod salmon pufferfish wandering_trader happy_ghast`,
  4: `evoker vindicator ravager vex husk stray breeze creaking allay sniffer armadillo mule hoglin zoglin strider
    piglin_brute endermite elder_guardian glow_squid tadpole tropical_fish skeleton_horse zombie_horse copper_golem
    nautilus bogged`,
  5: "trader_llama zombie_nautilus camel_husk parched"
});

const biomeFame = levels({
  1: "plains desert forest",
  2: "jungle ocean savanna taiga swamp snowy_plains birch_forest river beach nether_wastes the_end",
  3: `dark_forest mushroom_fields badlands ice_spikes snowy_taiga cherry_grove mangrove_swamp lush_caves deep_dark
    warm_ocean frozen_ocean deep_ocean bamboo_jungle flower_forest sunflower_plains frozen_river cold_ocean
    crimson_forest warped_forest soul_sand_valley basalt_deltas pale_garden dripstone_caves meadow`,
  4: `grove snowy_slopes jagged_peaks frozen_peaks stony_peaks windswept_hills windswept_forest savanna_plateau
    eroded_badlands wooded_badlands old_growth_pine_taiga old_growth_birch_forest sparse_jungle stony_shore
    snowy_beach lukewarm_ocean end_highlands small_end_islands old_growth_spruce_taiga windswept_savanna`,
  5: "windswept_gravelly_hills deep_cold_ocean deep_frozen_ocean deep_lukewarm_ocean end_midlands end_barrens"
});

const enchantmentFame = levels({
  1: "sharpness unbreaking mending efficiency fortune protection",
  2: "silk_touch looting fire_aspect power infinity knockback feather_falling thorns",
  3: `flame punch respiration aqua_affinity depth_strider frost_walker smite bane_of_arthropods loyalty riptide
    multishot quick_charge luck_of_the_sea lure fire_protection blast_protection`,
  4: `sweeping_edge channeling impaling piercing projectile_protection binding_curse vanishing_curse soul_speed
    swift_sneak density breach wind_burst`,
  5: "lunge"
});

const foodFame = levels({
  1: "bread apple cooked_beef",
  2: `cooked_porkchop cooked_chicken carrot potato golden_apple cake cookie baked_potato melon_slice beef porkchop
    chicken rotten_flesh wheat egg milk_bucket`,
  3: `cooked_mutton mutton cooked_cod cooked_salmon cod salmon pumpkin_pie mushroom_stew enchanted_golden_apple
    golden_carrot sweet_berries beetroot spider_eye pufferfish honey_bottle dried_kelp cooked_rabbit rabbit sugar
    cocoa_beans pumpkin melon brown_mushroom red_mushroom`,
  4: `rabbit_stew beetroot_soup suspicious_stew glow_berries chorus_fruit poisonous_potato tropical_fish
    glistering_melon_slice fermented_spider_eye honeycomb`,
  5: "blue_egg brown_egg popped_chorus_fruit"
});

// Blocks and items share ids. Curated fame for base things; variants come from the rules below.
const objectTable = levels({
  1: `diamond iron_ingot gold_ingot coal stick torch crafting_table furnace chest dirt grass_block stone cobblestone
    sand glass obsidian tnt bucket water_bucket bow arrow ender_pearl bread apple diamond_block`,
  2: `emerald redstone lapis_lazuli copper_ingot netherite_ingot charcoal string bone rotten_flesh gunpowder ender_eye
    blaze_rod slime_ball leather feather paper book lava_bucket milk_bucket crossbow trident shield elytra
    totem_of_undying compass clock map fishing_rod shears flint_and_steel saddle golden_apple wheat wheat_seeds
    egg sugar snowball flint bone_meal enchanted_book potion minecart rail iron_block gold_block emerald_block
    diamond_ore iron_ore coal_ore gold_ore redstone_ore lapis_ore emerald_ore gravel bedrock netherrack end_stone
    glowstone ice snow_block cactus sugar_cane pumpkin melon jack_o_lantern bookshelf enchanting_table anvil ladder
    iron_door piston lever hopper dispenser ender_chest beacon brewing_stand cake stone_bricks bricks sandstone
    clay lantern nether_star dragon_egg spawner sponge slime_block cobweb mossy_cobblestone deepslate granite diorite
    andesite magma_block soul_sand redstone_torch redstone_block coal_block glass_pane carrot potato barrel campfire
    firework_rocket painting item_frame ancient_debris netherite_block golden_carrot melon_slice cooked_beef
    cooked_porkchop cooked_chicken beef porkchop chicken repeater poppy dandelion sunflower short_grass
    brown_mushroom red_mushroom kelp lapis_block iron_nugget gold_nugget quartz_block cookie`,
  3: `quartz raw_iron raw_gold raw_copper amethyst_shard nether_wart blaze_powder ghast_tear magma_cream spider_eye
    fermented_spider_eye glowstone_dust ink_sac cocoa_beans prismarine_shard nautilus_shell heart_of_the_sea
    turtle_scute phantom_membrane rabbit_foot experience_bottle name_tag lead armor_stand glow_item_frame
    carrot_on_a_stick honeycomb honey_bottle glass_bottle bowl brick nether_brick clay_ball bundle netherite_scrap
    shulker_shell chorus_fruit end_crystal fire_charge writable_book enchanted_golden_apple splash_potion
    turtle_helmet mace copper_block lightning_rod smooth_stone terracotta red_sand basalt blackstone crying_obsidian
    nether_quartz_ore nether_gold_ore copper_ore bone_block hay_block honey_block beehive observer sticky_piston
    dropper comparator note_block jukebox redstone_lamp powered_rail cauldron grindstone stonecutter smithing_table
    lectern bell blast_furnace smoker scaffolding iron_bars flower_pot end_rod sea_lantern prismarine
    skeleton_skull wither_skeleton_skull creeper_head packed_ice blue_ice snow mud moss_block pointed_dripstone tuff
    amethyst_block sculk sculk_sensor cobbled_deepslate nether_bricks soul_torch soul_lantern respawn_anchor
    vine lily_pad bamboo blue_orchid red_tulip rose_bush dead_bush pumpkin_pie mushroom_stew sweet_berries beetroot
    beetroot_seeds pumpkin_seeds melon_seeds cooked_mutton mutton cooked_cod cooked_salmon cod salmon baked_potato
    soul_soil end_portal_frame music_disc_cat dried_kelp cod_bucket salmon_bucket axolotl_bucket powder_snow_bucket
    filled_map wind_charge rabbit_hide composter tripwire_hook trapped_chest daylight_detector conduit target`,
  4: `glow_ink_sac prismarine_crystals spyglass brush breeze_rod echo_shard recovery_compass goat_horn trial_key
    ominous_bottle dragon_breath firework_star written_book tipped_arrow spectral_arrow lingering_potion wolf_armor
    copper_nugget detector_rail activator_rail loom cartography_table fletching_table dark_prismarine
    prismarine_bricks purpur_block end_stone_bricks chorus_flower dragon_head zombie_head player_head mycelium podzol
    coarse_dirt mud_bricks azalea flowering_azalea dripstone_block calcite budding_amethyst amethyst_cluster
    sculk_shrieker sculk_catalyst suspicious_sand suspicious_gravel decorated_pot crafter trial_spawner vault
    copper_bulb copper_grate cut_copper copper_bars copper_chain copper_lantern copper_torch copper_chest resin_block
    resin_clump resin_bricks creaking_heart pale_moss_block glow_lichen spore_blossom big_dripleaf moss_carpet
    torchflower pitcher_plant allium azure_bluet orange_tulip white_tulip pink_tulip oxeye_daisy cornflower
    lily_of_the_valley wither_rose peony lilac pink_petals tall_grass fern crimson_fungus warped_fungus lodestone
    gilded_blackstone chiseled_bookshelf smooth_quartz quartz_pillar red_sandstone smooth_sandstone cut_sandstone
    sniffer_egg turtle_egg packed_mud ochre_froglight verdant_froglight pearlescent_froglight red_nether_bricks
    soul_campfire tinted_glass iron_trapdoor shroomlight nether_wart_block crimson_nylium warped_nylium
    dried_kelp_block seagrass sea_pickle mangrove_propagule tropical_fish_bucket pufferfish_bucket tadpole_bucket
    torchflower_seeds pitcher_pod glow_berries heavy_weighted_pressure_plate light_weighted_pressure_plate
    netherite_upgrade_smithing_template disc_fragment_5 armadillo_scute blue_egg brown_egg honeycomb_block bee_nest
    calibrated_sculk_sensor iron_chain`,
  5: `warped_wart_block chiseled_copper copper_golem_statue sculk_vein reinforced_deepslate rooted_dirt small_dripleaf
    hanging_roots wildflowers leaf_litter firefly_bush bush cactus_flower short_dry_grass tall_dry_grass
    open_eyeblossom closed_eyeblossom large_fern crimson_roots warped_roots nether_sprouts twisting_vines
    weeping_vines piglin_head chiseled_quartz_block quartz_bricks chiseled_sandstone purpur_pillar frogspawn
    ominous_trial_key chorus_plant heavy_core cracked_nether_bricks chiseled_nether_bricks popped_chorus_fruit
    mushroom_stem brown_mushroom_block red_mushroom_block`
});

const colorOffset = { white: 0, red: 0, black: 0, blue: 1, green: 1, yellow: 1, orange: 2, pink: 2, purple: 2,
  light_blue: 2, lime: 2, gray: 2, brown: 2, cyan: 2, magenta: 3, light_gray: 3 };
const colorFamily = { wool: 2, carpet: 3, concrete: 3, concrete_powder: 4, terracotta: 3, glazed_terracotta: 4,
  stained_glass: 3, stained_glass_pane: 4, bed: 2, banner: 3, candle: 3, shulker_box: 3, dye: 2, bundle: 4, harness: 4 };
const woodOffset = { oak: 0, birch: 1, spruce: 1, jungle: 2, dark_oak: 2, acacia: 2, cherry: 2, mangrove: 3,
  bamboo: 3, crimson: 3, warped: 3, pale_oak: 3 };
const woodFamily = { planks: 1, log: 1, stem: 1, block: 1, leaves: 2, sapling: 2, door: 2, stairs: 2, slab: 2,
  fence: 2, fence_gate: 3, trapdoor: 3, button: 3, pressure_plate: 3, sign: 2, hanging_sign: 4, boat: 2, raft: 2,
  chest_boat: 3, chest_raft: 3, wood: 4, hyphae: 4, shelf: 4, mosaic: 4, mosaic_stairs: 5, mosaic_slab: 5 };
const materialOffset = { diamond: 0, iron: 0, stone: 1, golden: 1, wooden: 1, leather: 1, netherite: 2, copper: 2,
  chainmail: 3 };
const materialFamily = { sword: 1, pickaxe: 1, axe: 1, shovel: 2, hoe: 2, spear: 3, helmet: 1, chestplate: 1,
  leggings: 2, boots: 2, horse_armor: 3, nautilus_armor: 4 };
const clamp = level => Math.max(1, Math.min(5, level));
const prefixOf = (id, table) => Object.keys(table).sort((a, b) => b.length - a.length).find(key => id.startsWith(key + "_"));

function objectFame(id) {
  if (objectTable.has(id)) return objectTable.get(id);
  if (/^(waxed_)?(exposed|weathered|oxidized)_/.test(id) || id.startsWith("waxed_") || id.startsWith("infested_")) return 5;
  if (/_pottery_sherd$|_banner_pattern$|_armor_trim_smithing_template$/.test(id)) return 5;
  if (id.startsWith("music_disc_")) return 4;
  if (id.startsWith("stripped_")) return clamp(objectFame(id.slice(9)) + 3);
  for (const [offsets, families] of [[colorOffset, colorFamily], [woodOffset, woodFamily], [materialOffset, materialFamily]]) {
    const prefix = prefixOf(id, offsets);
    const family = prefix && id.slice(prefix.length + 1);
    if (family && families[family]) return clamp(families[family] + offsets[prefix]);
  }
  if (id.startsWith("deepslate_") && id.endsWith("_ore")) return clamp(objectFame(id.slice(10)) + 2);
  for (const [suffix, add] of [["_stairs", 1], ["_slab", 1], ["_wall", 2]]) {
    if (id.endsWith(suffix)) return clamp(baseFame(id.slice(0, -suffix.length)) + add);
  }
  for (const [prefix, add] of [["polished_", 1], ["mossy_", 1], ["smooth_", 1], ["chiseled_", 2], ["cracked_", 2], ["cut_", 2]]) {
    if (id.startsWith(prefix)) return clamp(baseFame(id.slice(prefix.length)) + add);
  }
  if (/_coral(_fan|_block)?$/.test(id) || id.startsWith("dead_")) return 5;
  return 4;
}
const baseFame = id => objectTable.get(id) ?? objectTable.get(id + "s") ?? objectFame(id);

const fame = {
  Criaturas: id => mobFame.get(id) ?? 4,
  Comidas: id => foodFame.get(id) ?? 4,
  Blocos: objectFame,
  Itens: objectFame,
  Biomas: id => biomeFame.get(id) ?? 4,
  Encantamentos: id => enchantmentFame.get(id) ?? 4
};
for (const [category, table] of [["Criaturas", mobFame], ["Comidas", foodFame], ["Biomas", biomeFame],
  ["Encantamentos", enchantmentFame], ["Itens", objectTable]]) {
  for (const id of table.keys()) if (!names[category].has(id)) throw new Error(`Nível base para id inexistente: ${category}/${id}`);
}
for (const [category, table] of [["Criaturas", mobFame], ["Biomas", biomeFame], ["Encantamentos", enchantmentFame]]) {
  for (const id of names[category].keys()) if (!table.has(id)) throw new Error(`Falta nível base: ${category}/${id}`);
}

// ---------------------------------------------------------------- answer sets
const blocks = ids => unique(ids).filter(id => isBlock.has(id));
const blockTag = (...tags) => blocks(unique(tags.flatMap(name => tag("block", name))));
const tools = [...itemTags("pickaxes", "axes", "shovels", "hoes"), ...words("shears brush flint_and_steel fishing_rod")];
const weapons = [...itemTags("swords", "axes", "spears"), ...words("bow crossbow trident mace")];
const armor = itemTags("head_armor", "chest_armor", "leg_armor", "foot_armor");
const planks = itemTags("planks");
const hostileMobs = unique([...spawnIn([...overworld, ...nether, ...biomeTags("is_end")], ["monster"]),
  ...words(`blaze wither_skeleton piglin_brute guardian elder_guardian shulker evoker vindicator vex ravager pillager
    warden breeze bogged creaking ender_dragon wither silverfish endermite magma_cube ghast hoglin zoglin phantom
    slime witch drowned husk stray zombie_villager cave_spider`)])
  .filter(id => mobIds.includes(id) && !words("enderman zombified_piglin camel_husk ocelot zombie_horse").includes(id));
const lightBlocks = blocks([...words(`torch soul_torch redstone_torch copper_torch lantern soul_lantern copper_lantern
    glowstone sea_lantern shroomlight jack_o_lantern end_rod magma_block beacon redstone_lamp glow_lichen
    ochre_froglight verdant_froglight pearlescent_froglight amethyst_cluster crying_obsidian campfire soul_campfire
    sea_pickle respawn_anchor conduit`), ...itemTags("candles"),
  ...blockItems.filter(id => /(^|_)copper_bulb$/.test(id) && !id.startsWith("waxed_"))]);
const storage = blocks([...words("chest trapped_chest ender_chest barrel dispenser dropper hopper chiseled_bookshelf decorated_pot"),
  ...itemTags("shulker_boxes", "copper_chests", "wooden_shelves")]);
const fallingBlocks = blocks([...words(`sand red_sand gravel suspicious_sand suspicious_gravel anvil chipped_anvil
  damaged_anvil dragon_egg pointed_dripstone scaffolding`), ...tag("block", "concrete_powder")]);
const netherBlocks = blocks(words(`netherrack soul_sand soul_soil basalt blackstone glowstone nether_quartz_ore
  nether_gold_ore ancient_debris magma_block nether_wart_block warped_wart_block crimson_nylium warped_nylium
  crimson_stem warped_stem shroomlight crimson_fungus warped_fungus crimson_roots warped_roots nether_sprouts
  weeping_vines twisting_vines nether_bricks nether_brick_fence gilded_blackstone nether_wart bone_block gravel`));
const redstoneBlocks = blocks([...words(`redstone_block redstone_torch repeater comparator piston sticky_piston observer
    dispenser dropper hopper lever tripwire_hook redstone_lamp daylight_detector target note_block tnt powered_rail
    detector_rail activator_rail trapped_chest sculk_sensor calibrated_sculk_sensor crafter lectern lightning_rod
    copper_bulb`), ...itemTags("buttons"), ...tag("block", "pressure_plates")]);
const workBlocks = blocks(words(`crafting_table furnace blast_furnace smoker anvil chipped_anvil damaged_anvil
  enchanting_table brewing_stand grindstone stonecutter loom cartography_table smithing_table fletching_table crafter
  composter cauldron lectern barrel`));
const jobBlocks = blocks(words(`blast_furnace smoker cartography_table brewing_stand composter barrel fletching_table
  cauldron lectern stonecutter loom smithing_table grindstone`));
const undergroundRock = blocks(words("stone deepslate granite diorite andesite tuff calcite dripstone_block smooth_basalt bedrock obsidian"));
const flowers = blocks([...itemTags("small_flowers"), ...words("sunflower lilac rose_bush peony pink_petals wildflowers pitcher_plant")]);
const brickBlocks = blockItems.filter(id => id.endsWith("bricks") && !id.startsWith("infested_"));
const throwables = words("snowball egg blue_egg brown_egg ender_pearl splash_potion lingering_potion experience_bottle trident wind_charge ender_eye");
const farmCrops = words(`wheat_seeds beetroot_seeds melon_seeds pumpkin_seeds carrot potato sugar_cane cactus bamboo
  cocoa_beans nether_wart sweet_berries glow_berries kelp torchflower_seeds pitcher_pod brown_mushroom red_mushroom`);
const brewing = words(`nether_wart blaze_powder spider_eye fermented_spider_eye sugar redstone glowstone_dust gunpowder
  ghast_tear magma_cream glistering_melon_slice golden_carrot rabbit_foot pufferfish dragon_breath phantom_membrane
  turtle_helmet breeze_rod slime_block stone cobweb`);
const flying = words("bee bat parrot phantom ghast happy_ghast blaze vex allay ender_dragon wither");
const neverAttack = words(`cow pig sheep chicken horse donkey mule rabbit cat ocelot parrot bat fox turtle cod salmon
  tropical_fish squid glow_squid camel sniffer armadillo frog tadpole mooshroom axolotl strider happy_ghast
  skeleton_horse zombie_horse`);
const tameable = words("wolf cat parrot horse donkey mule llama trader_llama skeleton_horse zombie_horse nautilus");
const neutralMobs = words("bee dolphin enderman iron_golem llama trader_llama panda polar_bear wolf zombified_piglin spider");
const breedable = words(`cow mooshroom pig sheep chicken horse donkey llama trader_llama rabbit wolf cat ocelot fox
  turtle panda bee axolotl goat frog camel sniffer armadillo strider hoglin`);
const snowyLand = words("snowy_plains ice_spikes snowy_taiga grove snowy_slopes frozen_peaks jagged_peaks snowy_beach");
const foodIngredients = unique(crafts.filter(recipe => isFood.has(recipe.output)).flatMap(recipe => recipe.inputs))
  .filter(id => names.Comidas.has(id));
const itemTagExists = name => readdirSync(join(input, `${data}/tags/item`)).includes(`${name}.json`);
const tempts = item => mobIds.filter(id => {
  const own = id === "mooshroom" ? "cow" : id;
  const file = [`${own}_tempt_items`, `${own}_food`].find(itemTagExists);
  return file && tag("item", file).includes(item);
});
const fishing = path => lootFrom(`gameplay/fishing/${path}`);
const hostileDrops = unique([...hostileMobs, "enderman", "zombified_piglin"].flatMap(mobDrops))
  .filter(id => names.Itens.has(id));

// ---------------------------------------------------------------- prompts
const prompts = [];
function ask(level, id, category, prompt, answers, tiers = {}, shift = 0) {
  prompts.push({ level, id, category, prompt, answers: unique(answers), tiers, shift });
}
const facil = (...args) => ask("facil", ...args);
const dificil = (...args) => ask("dificil", ...args);

// Criaturas
facil("criatura-qualquer", "Criaturas", "Cite uma criatura do Minecraft.", mobIds, {
  1: "creeper zombie skeleton", 2: "spider enderman cow pig sheep chicken villager wolf horse ender_dragon iron_golem" });
facil("criatura-hostil", "Criaturas", "Cite um monstro que ataca você.", hostileMobs, {
  1: "creeper zombie skeleton spider", 2: "witch slime phantom drowned blaze ghast wither_skeleton pillager" });
facil("animal-pacifico", "Criaturas", "Cite um animal que nunca ataca você.", neverAttack, {
  1: "cow pig sheep chicken", 2: "horse rabbit cat squid turtle", 4: "glow_squid tadpole" });
facil("criatura-voa", "Criaturas", "Cite uma criatura que voa.", flying, {
  1: "bee bat ender_dragon parrot", 2: "phantom ghast", 3: "wither happy_ghast", 4: "blaze allay vex" });
facil("criatura-agua", "Criaturas", "Cite uma criatura que vive na água.", [...tag("entity_type", "aquatic"), "drowned", "frog"], {
  1: "squid dolphin", 2: "cod salmon tropical_fish pufferfish turtle axolotl guardian drowned",
  3: "elder_guardian frog glow_squid", 4: "tadpole nautilus" });
facil("criatura-nether", "Criaturas", "Cite uma criatura que aparece no Nether.",
  [...spawnIn(nether, landTypes), "blaze", "wither_skeleton", "piglin_brute"], {
    1: "ghast piglin blaze", 2: "zombified_piglin wither_skeleton magma_cube hoglin", 3: "strider",
    4: "enderman skeleton piglin_brute" });
facil("criatura-morta-viva", "Criaturas", "Cite uma criatura morta-viva.", tag("entity_type", "undead"), {
  1: "zombie skeleton", 2: "drowned zombie_villager husk wither_skeleton zombified_piglin", 3: "wither phantom stray" });
facil("animal-domesticar", "Criaturas", "Cite um animal que dá para domesticar.", tameable, {
  1: "wolf cat horse", 2: "parrot donkey llama", 3: "mule", 4: "trader_llama skeleton_horse zombie_horse nautilus" });
facil("criatura-solta-comida", "Criaturas", "Cite uma criatura que solta comida ao morrer.",
  unique(foods.flatMap(droppedBy)), { 1: "cow pig chicken", 2: "sheep rabbit zombie cod salmon" });
facil("criatura-montar", "Criaturas", "Cite uma criatura em que dá para montar.",
  [...tag("entity_type", "can_equip_saddle"), ...tag("entity_type", "can_equip_harness"), "llama", "trader_llama"], {
    1: "horse pig", 2: "donkey mule camel happy_ghast llama", 3: "strider" });
facil("criatura-neutra", "Criaturas", "Cite uma criatura que só ataca se for provocada.", neutralMobs, {
  1: "enderman wolf bee", 2: "zombified_piglin iron_golem polar_bear llama", 3: "spider", 4: "dolphin panda" });
facil("animal-reproduzir", "Criaturas", "Cite um animal que dá para reproduzir.", breedable, {
  1: "cow pig sheep chicken", 2: "horse wolf cat rabbit" });
facil("criatura-deserto", "Criaturas", "Cite uma criatura que aparece no deserto.", spawnIn(["desert"], landTypes), {
  1: "husk rabbit camel", 2: "zombie skeleton creeper spider", 4: "witch slime zombie_villager" });
facil("criatura-neve", "Criaturas", "Cite uma criatura que aparece na neve.", spawnIn(snowyLand, landTypes), {
  1: "polar_bear rabbit fox wolf", 2: "stray goat", 4: "cow pig chicken sheep witch slime zombie_villager" });

dificil("criatura-queima-sol", "Criaturas", "Qual criatura pega fogo quando fica no sol?",
  tag("entity_type", "burn_in_daylight").filter(id => mobIds.includes(id)), {
    1: "zombie skeleton", 2: "phantom drowned zombie_villager stray" });
dificil("criatura-sela", "Criaturas", "Em qual criatura dá para colocar uma sela?", tag("entity_type", "can_equip_saddle"), {
  1: "horse pig", 2: "donkey mule camel", 3: "strider" });
dificil("criatura-invasao", "Criaturas", "Qual inimigo aparece numa invasão de vila?",
  tag("entity_type", "raiders").filter(id => mobIds.includes(id)), { 1: "pillager ravager", 2: "vindicator evoker witch" });
dificil("criatura-julgamento", "Criaturas", "Qual criatura toma dano extra de Julgamento?",
  tag("entity_type", "sensitive_to_smite").filter(id => mobIds.includes(id)), {
    1: "zombie skeleton", 2: "wither drowned zombie_villager wither_skeleton husk zombified_piglin" });
dificil("criatura-ruina-artropodes", "Criaturas", "Qual criatura toma dano extra de Ruína dos Artrópodes?",
  tag("entity_type", "sensitive_to_bane_of_arthropods").filter(id => mobIds.includes(id)), {
    1: "spider cave_spider", 2: "silverfish bee", 3: "endermite" });
dificil("criatura-polvora", "Criaturas", "Qual criatura pode deixar cair pólvora?", droppedBy("gunpowder"), {
  1: "creeper", 2: "ghast witch" });
dificil("criatura-linha", "Criaturas", "Qual criatura pode deixar cair linha?", droppedBy("string"), {
  1: "spider", 2: "cave_spider", 3: "cat" });
dificil("criatura-empalamento", "Criaturas", "Qual criatura toma dano extra de Empalamento?",
  tag("entity_type", "sensitive_to_impaling").filter(id => mobIds.includes(id)), {
    1: "guardian dolphin squid", 2: "elder_guardian turtle axolotl cod salmon" });
dificil("criatura-congelamento", "Criaturas", "Qual criatura não congela na neve fofa?",
  tag("entity_type", "freeze_immune_entity_types"), { 1: "polar_bear snow_golem", 2: "stray", 4: "wither" });
dificil("criatura-osso", "Criaturas", "Qual criatura pode deixar cair osso?", droppedBy("bone"), {
  1: "skeleton", 2: "wither_skeleton stray skeleton_horse" });
dificil("criatura-tesoura", "Criaturas", "Em qual criatura dá para usar tesoura?",
  list(`${data}/loot_table/shearing`).filter(id => mobIds.includes(id)), { 1: "sheep", 2: "mooshroom snow_golem", 4: "bogged" });
dificil("criatura-sem-dano-queda", "Criaturas", "Qual criatura não toma dano de queda?",
  tag("entity_type", "fall_damage_immune").filter(id => mobIds.includes(id)), {
    1: "chicken bat", 2: "cat ghast blaze phantom bee parrot iron_golem" });
dificil("criatura-segue-trigo", "Criaturas", "Qual animal segue você se você segurar trigo?", tempts("wheat"), {
  1: "cow sheep", 2: "goat mooshroom" });
dificil("criatura-golem", "Criaturas", "Qual criatura é um golem?", words("iron_golem snow_golem copper_golem"), {
  1: "iron_golem", 2: "snow_golem", 3: "copper_golem" });

// Comidas
facil("comida-qualquer", "Comidas", "Cite uma comida do Minecraft.", foods, {
  1: "bread apple cooked_beef", 2: "cooked_porkchop cooked_chicken carrot potato golden_apple cake" });
facil("comida-sem-carne", "Comidas", "Cite uma comida sem carne nem peixe.",
  foods.filter(id => ![...meats, ...fish, ...cooked([...meats, ...fish]), "rotten_flesh", "spider_eye", "rabbit_stew"].includes(id)), {
    1: "bread apple carrot", 2: "potato baked_potato cake cookie melon_slice golden_apple" });
facil("comida-bancada", "Comidas", "Cite uma comida que dá para fazer na bancada.",
  edible(crafts.map(recipe => recipe.output)), {
    1: "bread cake golden_apple", 2: "cookie pumpkin_pie mushroom_stew golden_carrot", 3: "rabbit_stew beetroot_soup",
    4: "suspicious_stew honey_bottle dried_kelp" });
facil("carne-ou-peixe", "Comidas", "Cite uma carne ou um peixe.", edible(itemTags("meat", "fishes")), {
  1: "cooked_beef cooked_chicken cooked_porkchop", 2: "beef chicken porkchop cod salmon cooked_cod cooked_salmon",
  4: "tropical_fish pufferfish rotten_flesh" });
facil("comida-de-criatura", "Comidas", "Cite uma comida que uma criatura solta ao morrer.",
  edible(unique(mobIds.flatMap(mobDrops))), {
    1: "beef porkchop chicken", 2: "cooked_beef cooked_porkchop cooked_chicken mutton rotten_flesh",
    4: "carrot potato spider_eye tropical_fish pufferfish cooked_rabbit cooked_mutton", 5: "baked_potato" });
facil("comida-sem-preparo", "Comidas", "Cite uma comida que não precisa de bancada nem fornalha.",
  foods.filter(id => !crafts.some(recipe => recipe.output === id) && !smeltingOutputs.includes(id)), {
    1: "apple carrot potato", 2: "melon_slice beef porkchop chicken sweet_berries" });
facil("ingrediente-comida", "Comidas", "Cite um ingrediente de alguma receita de comida.", foodIngredients, {
  1: "wheat sugar egg", 2: "milk_bucket cocoa_beans pumpkin carrot apple", 3: "brown_mushroom red_mushroom beetroot",
  4: "baked_potato cooked_rabbit" });

dificil("comida-fornalha", "Comidas", "Qual comida sai pronta da fornalha?", edible(smeltingOutputs), {
  1: "cooked_beef cooked_porkchop cooked_chicken", 2: "baked_potato cooked_cod cooked_salmon cooked_mutton",
  3: "cooked_rabbit", 4: "dried_kelp" });
dificil("comida-tigela", "Comidas", "Qual comida é servida numa tigela?",
  edible(craftWith("bowl")).concat("suspicious_stew"), { 1: "mushroom_stew", 2: "rabbit_stew beetroot_soup", 4: "suspicious_stew" });
dificil("comida-trigo", "Comidas", "Qual comida leva trigo na receita?", edible(craftWith("wheat")), {
  1: "bread", 2: "cake cookie" });
dificil("comida-planta", "Comidas", "Qual comida dá para colher direto de uma planta?",
  words("apple beetroot carrot chorus_fruit glow_berries melon_slice poisonous_potato potato sweet_berries"), {
    1: "carrot potato apple", 2: "melon_slice beetroot sweet_berries", 3: "glow_berries", 4: "chorus_fruit poisonous_potato" });
dificil("comida-efeito", "Comidas", "Qual comida dá algum efeito quando você come?",
  words("golden_apple enchanted_golden_apple rotten_flesh spider_eye pufferfish poisonous_potato suspicious_stew chorus_fruit honey_bottle chicken"), {
    1: "golden_apple enchanted_golden_apple", 2: "rotten_flesh spider_eye pufferfish poisonous_potato",
    3: "suspicious_stew chorus_fruit", 4: "honey_bottle chicken" });
dificil("comida-pesca", "Comidas", "Qual comida você consegue pescando?", edible([...fishing("fish"), ...fishing("junk")]), {
  1: "cod salmon", 2: "pufferfish tropical_fish", 4: "rotten_flesh" });
dificil("comida-bau-vila", "Comidas", "Qual comida pode aparecer num baú de vila?", edible(lootFrom(...lootFolder("chests/village"))), {
  1: "bread apple", 2: "potato" });
dificil("comida-fruta", "Comidas", "Qual fruta ou baga dá para comer?",
  words("apple melon_slice sweet_berries glow_berries chorus_fruit golden_apple enchanted_golden_apple"), {
    1: "apple melon_slice", 2: "sweet_berries glow_berries golden_apple", 4: "chorus_fruit enchanted_golden_apple" });
dificil("comida-dourada", "Comidas", "Qual comida dourada existe no jogo?",
  words("golden_apple enchanted_golden_apple golden_carrot"), { 1: "golden_apple", 2: "golden_carrot enchanted_golden_apple" });

// Blocos
facil("bloco-qualquer", "Blocos", "Cite um bloco do Minecraft.", blockItems, {
  1: "dirt stone grass_block cobblestone", 2: "sand oak_planks glass obsidian oak_log diamond_block tnt bedrock crafting_table" });
facil("bloco-minerio", "Blocos", "Cite um minério.", [...blockItems.filter(id => id.endsWith("_ore")), "ancient_debris"], {
  1: "diamond_ore iron_ore coal_ore gold_ore", 2: "redstone_ore emerald_ore lapis_ore copper_ore",
  3: "nether_quartz_ore nether_gold_ore ancient_debris deepslate_diamond_ore" });
facil("bloco-tronco", "Blocos", "Cite um tipo de tronco ou madeira.", blocks(itemTags("logs")), {
  1: "oak_log birch_log", 2: "spruce_log jungle_log dark_oak_log acacia_log", 3: "cherry_log mangrove_log" });
facil("bloco-tabua", "Blocos", "Cite um tipo de tábua.", blocks(planks), {
  1: "oak_planks birch_planks", 2: "spruce_planks jungle_planks dark_oak_planks", 3: "acacia_planks cherry_planks" });
facil("bloco-escada", "Blocos", "Cite um tipo de escada de bloco.", blocks(itemTags("stairs")), {
  1: "oak_stairs cobblestone_stairs", 2: "stone_brick_stairs stone_stairs birch_stairs spruce_stairs brick_stairs" });
facil("bloco-laje", "Blocos", "Cite um tipo de laje.", blocks(itemTags("slabs")), {
  1: "stone_slab oak_slab cobblestone_slab", 2: "smooth_stone_slab birch_slab spruce_slab stone_brick_slab" });
facil("bloco-cerca", "Blocos", "Cite uma cerca ou um portão de cerca.", blocks(itemTags("fences", "fence_gates")), {
  1: "oak_fence oak_fence_gate", 2: "birch_fence spruce_fence nether_brick_fence" });
facil("bloco-porta", "Blocos", "Cite uma porta ou um alçapão.", blocks(itemTags("doors", "trapdoors")), {
  1: "oak_door iron_door oak_trapdoor", 2: "birch_door spruce_door iron_trapdoor" });
facil("bloco-luz", "Blocos", "Cite um bloco que ilumina.", lightBlocks, {
  1: "torch lantern glowstone", 2: "sea_lantern redstone_lamp jack_o_lantern campfire" });
facil("bloco-flor", "Blocos", "Cite uma flor.", flowers, {
  1: "poppy dandelion", 2: "sunflower rose_bush blue_orchid red_tulip" });
facil("bloco-folhas", "Blocos", "Cite um tipo de folhas.", blocks(itemTags("leaves")), {
  1: "oak_leaves birch_leaves", 2: "spruce_leaves jungle_leaves dark_oak_leaves acacia_leaves", 3: "cherry_leaves azalea_leaves" });
facil("bloco-guardar", "Blocos", "Cite um bloco onde dá para guardar itens.", storage, {
  1: "chest barrel ender_chest", 2: "shulker_box trapped_chest", 3: "hopper dispenser dropper copper_chest" });
facil("bloco-rocha", "Blocos", "Cite uma rocha que aparece debaixo da terra.", undergroundRock, {
  1: "stone deepslate", 2: "granite diorite andesite bedrock", 3: "tuff obsidian", 4: "calcite dripstone_block smooth_basalt" });
facil("bloco-vidro", "Blocos", "Cite um tipo de vidro.", blockItems.filter(id => /(^|_)glass(_pane)?$/.test(id)), {
  1: "glass glass_pane", 2: "white_stained_glass black_stained_glass", 3: "tinted_glass" });
facil("bloco-la", "Blocos", "Cite uma lã ou um tapete.", blocks(itemTags("wool", "wool_carpets")), {
  1: "white_wool black_wool red_wool", 2: "blue_wool green_wool yellow_wool white_carpet red_carpet" });
facil("bloco-cai", "Blocos", "Cite um bloco que cai quando fica sem apoio.", fallingBlocks, {
  1: "sand gravel", 2: "red_sand anvil", 3: "white_concrete_powder suspicious_sand suspicious_gravel scaffolding",
  4: "dragon_egg pointed_dripstone" });
facil("bloco-nether", "Blocos", "Cite um bloco que aparece naturalmente no Nether.", netherBlocks, {
  1: "netherrack soul_sand glowstone", 2: "nether_quartz_ore basalt blackstone magma_block nether_bricks ancient_debris" });
facil("bloco-redstone", "Blocos", "Cite um bloco usado em circuitos de redstone.", redstoneBlocks, {
  1: "redstone_torch repeater piston redstone_block", 2: "comparator lever sticky_piston observer redstone_lamp stone_button" });
facil("bloco-trabalho", "Blocos", "Cite um bloco de trabalho, como a bancada.", workBlocks, {
  1: "crafting_table furnace anvil enchanting_table", 2: "brewing_stand smithing_table blast_furnace smoker",
  3: "grindstone stonecutter loom cartography_table" });
facil("bloco-concreto", "Blocos", "Cite um tipo de concreto.", blockItems.filter(id => /_concrete(_powder)?$/.test(id)), {
  1: "white_concrete black_concrete red_concrete", 2: "blue_concrete gray_concrete white_concrete_powder" });
facil("bloco-muda", "Blocos", "Cite uma muda de árvore.", blocks(itemTags("saplings")), {
  1: "oak_sapling birch_sapling", 2: "spruce_sapling jungle_sapling", 3: "acacia_sapling dark_oak_sapling cherry_sapling",
  4: "mangrove_propagule azalea flowering_azalea pale_oak_sapling" });
facil("bloco-tijolos", "Blocos", "Cite um bloco feito de tijolos.", brickBlocks, {
  1: "bricks stone_bricks", 2: "nether_bricks mossy_stone_bricks cracked_stone_bricks" });

dificil("bloco-sinalizador", "Blocos", "Qual bloco serve na pirâmide de um sinalizador?", blockTag("beacon_base_blocks"), {
  1: "iron_block diamond_block", 2: "gold_block emerald_block", 3: "netherite_block" });
dificil("bloco-minerio-pedra", "Blocos", "Qual minério pode aparecer no meio da pedra comum?",
  blockItems.filter(id => id.endsWith("_ore") && !/^(nether|deepslate)_/.test(id)), {
    1: "coal_ore iron_ore", 2: "gold_ore diamond_ore redstone_ore copper_ore", 3: "lapis_ore emerald_ore" });
dificil("bloco-conduite", "Blocos", "Qual bloco serve na estrutura de um conduíte?",
  words("prismarine prismarine_bricks dark_prismarine sea_lantern"), {
    1: "prismarine", 2: "prismarine_bricks dark_prismarine", 3: "sea_lantern" });
dificil("bloco-rocha-nether", "Blocos", "Qual rocha forma o terreno do Nether?", blockTag("base_stone_nether"), {
  1: "netherrack", 2: "basalt blackstone" });
dificil("bloco-abafa-sculk", "Blocos", "Qual bloco abafa seus passos perto de um sensor de sculk?", blockTag("dampens_vibrations"), {
  1: "white_wool", 2: "black_wool red_wool white_carpet" });
dificil("bloco-gelo", "Blocos", "Qual gelo dá para usar numa pista de barco?", words("ice packed_ice blue_ice"), {
  1: "blue_ice", 2: "packed_ice ice" });
dificil("bloco-profissao", "Blocos", "Qual bloco dá profissão a um aldeão?", jobBlocks, {
  1: "lectern composter", 2: "smithing_table blast_furnace smoker brewing_stand grindstone" });
dificil("bloco-minerio-nether", "Blocos", "Qual minério só aparece no Nether?", words("nether_quartz_ore nether_gold_ore ancient_debris"), {
  1: "nether_quartz_ore", 2: "nether_gold_ore ancient_debris" });
dificil("bloco-cortador-tijolos", "Blocos", "O que o cortador de pedras faz com tijolos de pedra?", blocks(stonecut("stone_bricks")), {
  1: "stone_brick_stairs stone_brick_slab", 2: "stone_brick_wall chiseled_stone_bricks" });
dificil("bloco-cortador-cobre", "Blocos", "O que o cortador de pedras faz com um bloco de cobre?", blocks(stonecut("copper_block")), {
  1: "cut_copper", 2: "cut_copper_stairs cut_copper_slab", 3: "chiseled_copper copper_grate" });
dificil("bloco-fornalha", "Blocos", "Qual bloco dá para fazer na fornalha?", blocks(smeltingOutputs), {
  1: "glass stone", 2: "smooth_stone terracotta", 3: "cracked_stone_bricks sponge deepslate smooth_sandstone" });

// Itens
facil("item-ferramenta", "Itens", "Cite uma ferramenta.", tools, {
  1: "diamond_pickaxe iron_pickaxe", 2: "diamond_axe iron_axe stone_pickaxe wooden_pickaxe diamond_shovel iron_shovel shears fishing_rod" });
facil("item-arma", "Itens", "Cite uma arma para usar em combate.", weapons, {
  1: "diamond_sword iron_sword bow", 2: "netherite_sword crossbow trident stone_sword wooden_sword", 3: "mace golden_sword diamond_axe" });
facil("item-armadura", "Itens", "Cite uma peça de armadura.", armor, {
  1: "diamond_chestplate diamond_helmet iron_chestplate",
  2: "iron_helmet diamond_leggings diamond_boots iron_leggings iron_boots netherite_chestplate" });
facil("item-corante", "Itens", "Cite um corante.", survivalItems.filter(id => id.endsWith("_dye")), {
  1: "red_dye blue_dye", 2: "white_dye black_dye yellow_dye green_dye" });
facil("item-bau-vila", "Itens", "Cite um item que pode aparecer num baú de vila.", lootFrom(...lootFolder("chests/village")), {
  1: "bread emerald apple", 2: "iron_ingot wheat potato diamond", 5: "tall_grass fern gray_wool brown_wool acacia_sapling" });
facil("fabricar-graveto", "Itens", "Cite algo que dá para fabricar com gravetos.", craftWith("stick"), {
  1: "torch wooden_pickaxe ladder", 2: "wooden_sword diamond_pickaxe iron_pickaxe diamond_sword bow fishing_rod oak_fence" });
facil("fabricar-ferro", "Itens", "Cite algo que dá para fabricar com lingote de ferro.", craftWith("iron_ingot"), {
  1: "iron_pickaxe iron_sword bucket iron_block",
  2: "iron_helmet iron_chestplate iron_leggings iron_boots iron_axe iron_shovel shears shield iron_door",
  3: "anvil hopper minecart cauldron compass rail iron_bars iron_nugget flint_and_steel iron_hoe" });
facil("fabricar-tabua", "Itens", "Cite algo que dá para fabricar com tábuas.", unique(planks.flatMap(id => craftWith(id))), {
  1: "crafting_table chest stick", 2: "oak_door oak_stairs oak_slab oak_fence wooden_pickaxe wooden_sword oak_boat" });
facil("fabricar-cobre", "Itens", "Cite algo que dá para fabricar com lingote de cobre.", craftWith("copper_ingot"), {
  1: "copper_block copper_pickaxe copper_sword copper_axe",
  2: "copper_shovel copper_hoe copper_helmet copper_chestplate copper_leggings copper_boots copper_bars",
  3: "lightning_rod copper_door copper_trapdoor copper_chain copper_chest copper_nugget",
  4: "spyglass brush copper_spear" });
facil("fabricar-diamante", "Itens", "Cite algo que dá para fabricar com diamante.", craftWith("diamond"), {
  1: "diamond_pickaxe diamond_sword diamond_block",
  2: "diamond_axe diamond_shovel diamond_hoe diamond_helmet diamond_chestplate diamond_leggings diamond_boots enchanting_table",
  4: "jukebox diamond_spear" });
facil("fabricar-ouro", "Itens", "Cite algo que dá para fabricar com lingote de ouro.", craftWith("gold_ingot"), {
  1: "golden_apple gold_block golden_pickaxe golden_sword",
  2: "golden_helmet golden_chestplate golden_leggings golden_boots golden_axe clock",
  3: "golden_shovel golden_hoe powered_rail gold_nugget", 4: "golden_spear netherite_ingot light_weighted_pressure_plate" });
facil("fabricar-pedregulho", "Itens", "Cite algo que dá para fabricar com pedregulho.", craftWith("cobblestone"), {
  1: "furnace stone_pickaxe stone_sword", 2: "stone_axe stone_shovel cobblestone_stairs cobblestone_slab cobblestone_wall",
  3: "stone_hoe lever dispenser dropper piston brewing_stand", 4: "andesite diorite observer stone_spear" });
facil("fabricar-redstone", "Itens", "Cite algo que dá para fabricar com pó de redstone.", craftWith("redstone"), {
  1: "redstone_torch repeater redstone_block piston", 2: "compass clock redstone_lamp dispenser observer dropper" });
facil("fabricar-vidro", "Itens", "Cite algo que dá para fabricar com vidro.", craftWith("glass"), {
  1: "glass_pane glass_bottle", 2: "beacon", 3: "end_crystal daylight_detector tinted_glass" });
facil("item-barco", "Itens", "Cite um barco ou uma jangada.", itemTags("boats", "chest_boats"), {
  1: "oak_boat birch_boat", 2: "spruce_boat oak_chest_boat bamboo_raft" });
facil("item-drop-monstro", "Itens", "Cite um item que um monstro solta ao morrer.", hostileDrops, {
  1: "bone rotten_flesh gunpowder arrow", 2: "string spider_eye ender_pearl blaze_rod slime_ball",
  5: "ochre_froglight verdant_froglight pearlescent_froglight" });
facil("item-balde", "Itens", "Cite um tipo de balde.", survivalItems.filter(id => /(^|_)bucket$/.test(id)), {
  1: "water_bucket lava_bucket bucket", 2: "milk_bucket", 3: "cod_bucket salmon_bucket axolotl_bucket powder_snow_bucket",
  4: "tropical_fish_bucket pufferfish_bucket tadpole_bucket" });
facil("item-arremessar", "Itens", "Cite um item que dá para arremessar.", throwables, {
  1: "snowball ender_pearl egg", 2: "trident splash_potion", 3: "experience_bottle ender_eye wind_charge",
  4: "lingering_potion" });
facil("item-plantar", "Itens", "Cite algo que dá para plantar numa fazenda.", farmCrops, {
  1: "wheat_seeds carrot potato", 2: "beetroot_seeds pumpkin_seeds melon_seeds sugar_cane",
  3: "cactus bamboo cocoa_beans nether_wart sweet_berries",
  4: "kelp glow_berries torchflower_seeds pitcher_pod brown_mushroom red_mushroom" });
facil("item-pocao", "Itens", "Cite um ingrediente de poção.", brewing, {
  1: "nether_wart blaze_powder", 2: "spider_eye fermented_spider_eye sugar redstone glowstone_dust gunpowder ghast_tear magma_cream",
  3: "glistering_melon_slice golden_carrot rabbit_foot pufferfish dragon_breath phantom_membrane",
  4: "turtle_helmet breeze_rod slime_block stone cobweb" });

dificil("fabricar-linha", "Itens", "O que dá para fabricar com linha?", craftWith("string"), {
  1: "bow fishing_rod", 2: "crossbow white_wool", 3: "lead scaffolding" });
dificil("fabricar-papel", "Itens", "O que dá para fabricar com papel?", craftWith("paper"), {
  1: "book map", 2: "firework_rocket", 3: "cartography_table" });
dificil("fabricar-ametista", "Itens", "O que dá para fabricar com fragmentos de ametista?", craftWith("amethyst_shard"), {
  1: "spyglass amethyst_block", 2: "tinted_glass", 4: "calibrated_sculk_sensor" });
dificil("fabricar-favo", "Itens", "O que dá para fabricar com favo de mel?", craftWith("honeycomb"), {
  1: "candle beehive honeycomb_block" });
dificil("fabricar-obsidiana", "Itens", "O que dá para fabricar com obsidiana?", craftWith("obsidian"), {
  1: "enchanting_table ender_chest", 2: "beacon" });
dificil("fundir-minerio", "Itens", "Você minerou com Toque Suave. O que sai ao fundir os minérios?",
  cooked(words("iron_ore gold_ore copper_ore deepslate_iron_ore deepslate_gold_ore deepslate_copper_ore nether_gold_ore ancient_debris")), {
    1: "iron_ingot gold_ingot", 2: "copper_ingot", 3: "netherite_scrap" });
dificil("fabricar-polvora", "Itens", "O que dá para fabricar com pólvora?", craftWith("gunpowder"), {
  1: "tnt", 2: "firework_rocket fire_charge" });
dificil("fabricar-pepita-ouro", "Itens", "O que dá para fabricar com pepitas de ouro?", craftWith("gold_nugget"), {
  1: "gold_ingot", 2: "golden_carrot glistering_melon_slice" });
dificil("item-naufragio", "Itens", "Qual item pode aparecer num baú de naufrágio?",
  lootFrom("chests/shipwreck_map", "chests/shipwreck_supply", "chests/shipwreck_treasure"), {
    1: "emerald diamond iron_ingot", 2: "gold_ingot paper map" });
dificil("item-minerio", "Itens", "Qual item sai quando você quebra um minério?",
  unique(blockItems.filter(id => id.endsWith("_ore")).flatMap(id => lootFrom(`blocks/${id}`))).filter(id => !id.endsWith("_ore")), {
    1: "diamond coal raw_iron", 2: "emerald raw_gold redstone lapis_lazuli raw_copper" });
dificil("item-material-armadura", "Itens", "Qual material serve para fabricar armadura?",
  unique(crafts.filter(recipe => armor.includes(recipe.output) || recipe.output === "wolf_armor").flatMap(recipe => recipe.inputs))
    .concat("netherite_ingot"), {
    1: "diamond iron_ingot", 2: "leather gold_ingot netherite_ingot", 3: "copper_ingot", 4: "turtle_scute armadillo_scute" });
dificil("item-templo-deserto", "Itens", "Qual item pode aparecer no baú de um templo do deserto?", lootFrom("chests/desert_pyramid"), {
  1: "diamond gold_ingot emerald", 2: "bone rotten_flesh iron_ingot" });
dificil("item-fortaleza", "Itens", "Qual item pode aparecer num baú de fortaleza do Nether?", lootFrom("chests/nether_bridge"), {
  1: "diamond gold_ingot nether_wart", 2: "iron_ingot saddle obsidian" });
dificil("item-pesca-tesouro", "Itens", "Qual tesouro pode vir na vara de pesca?", fishing("treasure"), {
  1: "enchanted_book saddle", 2: "name_tag bow nautilus_shell" });
dificil("item-pesca-lixo", "Itens", "Qual lixo pode vir na vara de pesca?", fishing("junk"), {
  1: "leather_boots rotten_flesh stick", 2: "bone string bowl lily_pad" });
dificil("item-escambo-piglin", "Itens", "O que um piglin pode te dar em troca de ouro?", lootFrom("gameplay/piglin_bartering"), {
  1: "ender_pearl obsidian", 2: "string quartz fire_charge crying_obsidian" });
dificil("item-presente-gato", "Itens", "Qual presente um gato pode trazer de manhã?", lootFrom("gameplay/cat_morning_gift"), {
  1: "feather rotten_flesh", 2: "string rabbit_hide rabbit_foot" });
dificil("item-areia-suspeita", "Itens", "O que pode sair ao escovar areia ou cascalho suspeito?", lootFrom(...lootFolder("archaeology")), {
  1: "emerald diamond", 2: "gold_nugget coal" });

// Biomas
facil("bioma-qualquer", "Biomas", "Cite um bioma do Minecraft.", biomeIds, {
  1: "plains desert forest", 2: "jungle ocean savanna taiga swamp snowy_plains" });
facil("bioma-mundo-normal", "Biomas", "Cite um bioma do mundo normal.", overworld, {
  1: "plains desert forest", 2: "jungle ocean savanna taiga swamp snowy_plains" });
facil("bioma-floresta", "Biomas", "Cite um bioma de floresta, taiga ou selva.", biomeTags("is_forest", "is_jungle", "is_taiga"), {
  1: "forest jungle taiga", 2: "birch_forest dark_forest snowy_taiga bamboo_jungle flower_forest" });
facil("bioma-agua", "Biomas", "Cite um bioma de oceano, rio ou praia.", biomeTags("is_ocean", "is_river", "is_beach"), {
  1: "ocean river beach", 2: "deep_ocean warm_ocean frozen_ocean cold_ocean" });
facil("bioma-frio", "Biomas", "Cite um bioma frio ou com neve.", coldBiomes, {
  1: "snowy_plains ice_spikes snowy_taiga", 2: "frozen_ocean frozen_river snowy_slopes frozen_peaks" });
facil("bioma-montanha", "Biomas", "Cite um bioma de montanha ou colina.", [...biomeTags("is_mountain", "is_hill"), "grove", "windswept_savanna"], {
  1: "jagged_peaks stony_peaks windswept_hills", 2: "frozen_peaks snowy_slopes meadow cherry_grove", 3: "windswept_forest", 4: "grove" });
facil("bioma-outra-dimensao", "Biomas", "Cite um bioma do Nether ou do End.", [...nether, ...biomeTags("is_end")], {
  1: "nether_wastes the_end", 2: "crimson_forest warped_forest soul_sand_valley", 3: "basalt_deltas end_highlands" });
facil("bioma-sem-chuva", "Biomas", "Cite um bioma onde nunca chove.", dryBiomes, {
  1: "desert nether_wastes", 2: "savanna badlands the_end" });

dificil("bioma-vila", "Biomas", "Em qual bioma pode aparecer uma vila?", villageBiomes, {
  1: "plains desert", 2: "savanna taiga snowy_plains" });
dificil("bioma-lobo", "Biomas", "Em qual bioma aparecem lobos?", biomesWith("wolf"), {
  1: "forest taiga", 2: "snowy_taiga" });
dificil("bioma-nether", "Biomas", "Qual bioma existe no Nether?", nether, {
  1: "nether_wastes", 2: "crimson_forest warped_forest soul_sand_valley", 3: "basalt_deltas" });
dificil("bioma-fortaleza", "Biomas", "Em qual bioma pode gerar uma fortaleza do Nether?", structure("nether_fortress"), {
  1: "nether_wastes", 2: "soul_sand_valley crimson_forest warped_forest" });
dificil("bioma-iglu", "Biomas", "Em qual bioma pode aparecer um iglu?", structure("igloo"), {
  1: "snowy_plains", 2: "snowy_taiga" });
dificil("bioma-naufragio", "Biomas", "Em qual bioma pode aparecer um naufrágio?", structure("shipwreck"), {
  1: "ocean", 2: "deep_ocean warm_ocean cold_ocean" });
dificil("bioma-end", "Biomas", "Qual bioma faz parte do End?", biomeTags("is_end"), {
  1: "the_end", 2: "end_highlands small_end_islands" });
dificil("bioma-monumento", "Biomas", "Em qual bioma pode gerar um monumento oceânico?", structure("ocean_monument"), {
  1: "deep_ocean", 2: "deep_cold_ocean deep_lukewarm_ocean" });
dificil("bioma-posto-avancado", "Biomas", "Em qual bioma pode gerar um posto avançado de saqueadores?", structure("pillager_outpost"), {
  1: "plains desert", 2: "savanna taiga" });
dificil("bioma-ruina-trilha", "Biomas", "Em qual bioma pode gerar uma ruína de trilha?", structure("trail_ruins"), {
  1: "taiga jungle", 2: "snowy_taiga old_growth_pine_taiga" });
dificil("bioma-cavalo", "Biomas", "Em qual bioma aparecem cavalos selvagens?", biomesWith("horse"), {
  1: "plains", 2: "savanna sunflower_plains" });
dificil("bioma-raposa", "Biomas", "Em qual bioma aparecem raposas?", biomesWith("fox"), {
  1: "taiga", 2: "snowy_taiga" });
dificil("bioma-urso-polar", "Biomas", "Em qual bioma aparecem ursos-polares?", biomesWith("polar_bear"), {
  1: "snowy_plains ice_spikes", 2: "frozen_ocean" });
dificil("bioma-cabra", "Biomas", "Em qual bioma aparecem cabras?", biomesWith("goat"), {
  1: "jagged_peaks snowy_slopes", 2: "frozen_peaks" });
dificil("bioma-coelho", "Biomas", "Em qual bioma aparecem coelhos?", biomesWith("rabbit"), {
  1: "desert snowy_plains", 2: "flower_forest snowy_taiga" });
dificil("bioma-caverna", "Biomas", "Qual bioma fica dentro das cavernas?", words("lush_caves dripstone_caves deep_dark"), {
  1: "lush_caves deep_dark", 2: "dripstone_caves" });

// Encantamentos
const allEnchantments = Object.keys(enchantments);
facil("encantamento-qualquer", "Encantamentos", "Cite um encantamento do Minecraft.", allEnchantments, {
  1: "sharpness unbreaking mending efficiency protection",
  2: "fortune silk_touch looting fire_aspect power infinity feather_falling knockback" });
facil("encantamento-armadura", "Encantamentos", "Cite um encantamento de armadura.", enchantmentsFor(armor), {
  1: "protection unbreaking", 2: "mending thorns feather_falling respiration" });
facil("encantamento-ferramenta", "Encantamentos", "Cite um encantamento de ferramenta.", enchantmentsFor(tools), {
  1: "efficiency fortune silk_touch", 2: "unbreaking mending", 3: "lure luck_of_the_sea", 4: "sharpness smite bane_of_arthropods" });
facil("encantamento-arma", "Encantamentos", "Cite um encantamento de arma.", enchantmentsFor(weapons), {
  1: "sharpness power", 2: "fire_aspect looting knockback infinity flame unbreaking" });
facil("encantamento-espada", "Encantamentos", "Cite um encantamento de espada.", enchantable("diamond_sword"), {
  1: "sharpness looting fire_aspect", 2: "unbreaking mending knockback", 3: "smite", 4: "bane_of_arthropods sweeping_edge" });
facil("encantamento-botas", "Encantamentos", "Cite um encantamento de botas.", enchantable("diamond_boots"), {
  1: "feather_falling protection", 2: "depth_strider frost_walker unbreaking mending" });
facil("encantamento-capacete", "Encantamentos", "Cite um encantamento de capacete.", enchantable("diamond_helmet"), {
  1: "respiration protection", 2: "aqua_affinity unbreaking mending" });
facil("encantamento-distancia", "Encantamentos", "Cite um encantamento de arco, besta ou tridente.",
  enchantmentsFor(words("bow crossbow trident")), {
    1: "power infinity flame", 2: "punch multishot loyalty riptide unbreaking mending", 3: "quick_charge channeling" });

dificil("encantamento-arco", "Encantamentos", "Qual encantamento um arco aceita?", enchantable("bow"), {
  1: "power infinity", 2: "flame punch unbreaking mending" });
dificil("encantamento-besta", "Encantamentos", "Qual encantamento uma besta aceita?", enchantable("crossbow"), {
  1: "multishot quick_charge", 2: "piercing unbreaking mending" });
dificil("encantamento-tridente", "Encantamentos", "Qual encantamento um tridente aceita?", enchantable("trident"), {
  1: "loyalty riptide channeling", 2: "impaling unbreaking mending" });
dificil("encantamento-picareta", "Encantamentos", "Qual encantamento uma picareta aceita?", enchantable("diamond_pickaxe"), {
  1: "efficiency fortune silk_touch", 2: "unbreaking mending" });
dificil("encantamento-vara-pesca", "Encantamentos", "Qual encantamento uma vara de pesca aceita?", enchantable("fishing_rod"), {
  1: "luck_of_the_sea lure", 2: "unbreaking mending" });
dificil("encantamento-mesa", "Encantamentos", "Qual encantamento pode sair na mesa de encantamentos?",
  tag("enchantment", "in_enchanting_table"), { 1: "sharpness efficiency protection", 2: "unbreaking fortune power silk_touch looting" });
dificil("encantamento-tesouro", "Encantamentos", "Qual encantamento nunca sai na mesa de encantamentos?",
  tag("enchantment", "treasure"), { 1: "mending", 2: "frost_walker soul_speed swift_sneak", 3: "binding_curse vanishing_curse" });
dificil("encantamento-maca", "Encantamentos", "Qual encantamento a maça aceita?", enchantable("mace"), {
  1: "density breach wind_burst", 2: "unbreaking mending" });
dificil("encantamento-lanca", "Encantamentos", "Qual encantamento a lança aceita?", enchantable("diamond_spear"), {
  1: "lunge sharpness", 2: "unbreaking mending" });
dificil("encantamento-calcas", "Encantamentos", "Qual encantamento as calças aceitam?", enchantable("diamond_leggings"), {
  1: "swift_sneak protection", 2: "unbreaking mending" });
dificil("encantamento-escudo", "Encantamentos", "Qual encantamento um escudo aceita?", enchantable("shield"), {
  1: "unbreaking mending" });
dificil("encantamento-elitros", "Encantamentos", "Qual encantamento os élitros aceitam?", enchantable("elytra"), {
  1: "unbreaking mending" });

// ---------------------------------------------------------------- build and check
const errors = [];
const warnings = [];
const fail = message => errors.push(message);
const seenIds = new Set();
const seenText = new Set();
const catalogPrompts = [];

for (const question of prompts) {
  const { id, category, level, prompt, tiers, shift } = question;
  const where = `${id} ("${prompt}")`;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) fail(`Id fora do padrão kebab-case: ${id}`);
  if (seenIds.has(id)) fail(`Id repetido: ${id}`);
  if (seenText.has(prompt)) fail(`Texto repetido: ${prompt}`);
  seenIds.add(id);
  seenText.add(prompt);
  const labels = names[category];
  const missing = question.answers.filter(answer => !labels.has(answer));
  if (missing.length) fail(`${where}: fora da categoria ${category}: ${missing.join(", ")}`);
  const answerIds = question.answers.filter(answer => labels.has(answer));
  const explicit = new Map();
  for (const [tier, ids] of Object.entries(tiers)) for (const answer of words(ids)) {
    if (!answerIds.includes(answer)) fail(`${where}: nível ${tier} para "${answer}", que não é resposta válida`);
    if (explicit.has(answer)) fail(`${where}: "${answer}" aparece em dois níveis`);
    explicit.set(answer, Number(tier));
  }
  // Answers without an explicit level never compete with the listed obvious ones.
  const floor = tiers[2] ? 3 : tiers[1] ? 2 : 1;
  const answers = {};
  for (const answer of answerIds) {
    const value = explicit.get(answer) ?? Math.max(floor, clamp(fame[category](answer) + shift));
    const name = labels.get(answer);
    answers[name] = Math.min(answers[name] ?? 5, value);
  }
  const values = Object.values(answers);
  if (values.some(value => !Number.isInteger(value) || value < 1 || value > 5)) fail(`${where}: nível fora de 1–5`);
  for (const name of Object.keys(answers)) if (!categories[category].includes(name)) fail(`${where}: "${name}" não está em ${category}`);
  const count = value => values.filter(entry => entry === value).length;
  if (level === "facil") {
    if (values.length < 10) fail(`${where}: pergunta fácil com ${values.length} respostas (mínimo 10)`);
    if (!count(1)) fail(`${where}: pergunta fácil sem resposta de nível 1`);
    if (count(4) + count(5) < 3) fail(`${where}: pergunta fácil com ${count(4) + count(5)} respostas de nível 4–5 (mínimo 3)`);
    if (prompt.length > 70) warnings.push(`${where}: ${prompt.length} caracteres`);
  } else if (values.length < 3) {
    fail(`${where}: pergunta difícil com ${values.length} respostas (mínimo 3)`);
  }
  if (level === "facil" && (count(1) < 2 || count(1) > 5)) warnings.push(`${where}: ${count(1)} respostas de nível 1`);
  const sorted = Object.fromEntries(Object.entries(answers).sort(([a, x], [b, y]) => x - y || collator.compare(a, b)));
  catalogPrompts.push({ id, category, level, prompt, answers: sorted });
}
if (errors.length) throw new Error(`Catálogo inválido:\n- ${errors.join("\n- ")}`);

const review = [];
for (const category of categoryOrder) {
  review.push(`## ${category}\n`);
  for (const question of catalogPrompts.filter(entry => entry.category === category)) {
    const groups = [1, 2, 3, 4, 5].map(level => Object.entries(question.answers)
      .filter(([, value]) => value === level).map(([name]) => name));
    review.push(`### ${question.prompt}\n\n\`${question.id}\` · ${question.level} · ${Object.keys(question.answers).length} respostas\n`);
    for (const [index, group] of groups.entries()) {
      if (index === 4) review.push(`- **5:** ${group.length} respostas`);
      else if (group.length) review.push(`- **${index + 1}:** ${group.join(", ")}`);
    }
    review.push("");
  }
}

const catalog = { version: VERSION, game: GAME, categories, prompts: catalogPrompts };
const catalogText = JSON.stringify(catalog) + "\n";
writeFileSync(new URL("./catalog.json", import.meta.url), catalogText);
writeFileSync(new URL("./revisao.md", import.meta.url),
  `# Revisão do catálogo ${VERSION} (Minecraft Java ${GAME})\n\nNíveis: 1 = primeira resposta da maioria … 5 = obscura (só contadas).\n\n${review.join("\n")}`);

for (const warning of warnings) console.warn(`Aviso: ${warning}`);
console.log(`catalog.json ${VERSION}: ${catalogPrompts.length} perguntas, ${(Buffer.byteLength(catalogText) / 1024).toFixed(0)} KB`);
console.table(Object.fromEntries(categoryOrder.map(category => {
  const own = catalogPrompts.filter(entry => entry.category === category);
  const easy = own.filter(entry => entry.level === "facil").length;
  return [category, { facil: easy, dificil: own.length - easy, opções: categories[category].length }];
})));
console.table(Object.fromEntries(["facil", "dificil"].map(level => {
  const values = catalogPrompts.filter(entry => entry.level === level).flatMap(entry => Object.values(entry.answers));
  return [level, Object.fromEntries([1, 2, 3, 4, 5].map(value => [`nível ${value}`, values.filter(entry => entry === value).length]))];
})));
