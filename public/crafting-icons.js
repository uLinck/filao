import originalTextures from "./crafting-textures.js";
import atlas from "./crafting-sprites.js";

// Ilustrações do Filão, desenhadas em uma grade de 24 pixels.
const size = 24;
const sprites = new Map();
const composedSprites = new Map();
const materials = [
  [/(^|_)light_blue(_|$)/, 198, 68, 59], [/(^|_)light_gray(_|$)/, 52, 10, 62],
  [/(^|_)white(_|$)|paper|quartz|bone|feather/, 46, 29, 81],
  [/(^|_)black(_|$)|ink_sac|coal|obsidian|blackstone/, 262, 13, 35],
  [/(^|_)blue(_|$)|lapis/, 220, 60, 56], [/(^|_)cyan(_|$)|diamond|prismarine/, 173, 64, 53],
  [/(^|_)purple(_|$)|amethyst/, 273, 51, 61], [/(^|_)magenta(_|$)|purpur/, 311, 53, 58],
  [/(^|_)pink(_|$)|cherry/, 343, 58, 72], [/(^|_)red(_|$)|redstone|crimson/, 355, 66, 52],
  [/warped|oxidized/, 176, 53, 41], [/weathered|exposed/, 152, 32, 53],
  [/(^|_)orange(_|$)|copper|acacia|pumpkin/, 21, 68, 55], [/(^|_)yellow(_|$)|gold|honey|blaze/, 44, 78, 59],
  [/(^|_)lime(_|$)|slime/, 85, 60, 55], [/(^|_)green(_|$)|emerald|cactus|moss/, 129, 57, 45],
  [/(^|_)gray(_|$)|gunpowder|flint/, 224, 13, 44],
  [/iron|chain|heavy_core/, 211, 10, 67], [/glass|ice/, 193, 42, 67],
  [/deepslate|netherite|basalt/, 222, 12, 39], [/tuff|granite|andesite|diorite|stone|gravel/, 42, 12, 53],
  [/sand|birch|bamboo|wheat/, 45, 53, 66], [/mangrove|brick|leather/, 17, 46, 47],
  [/dark_oak|spruce|resin/, 28, 43, 38], [/planks|log|wood|oak|jungle|stick|chest|book|brown/, 33, 47, 54],
  [/flower|leaves|seeds|kelp|vine|grass|fern|sapling|bush/, 107, 47, 49]
];

const outlines = {
  gem: [[4, 4], [17, 2], [22, 9], [18, 18], [9, 22], [2, 14]],
  metal: [[2, 15], [6, 8], [18, 5], [22, 9], [22, 15], [6, 20]],
  lump: [[2, 15], [5, 10], [8, 10], [10, 5], [16, 6], [18, 10], [21, 11], [22, 17], [16, 21], [5, 20]],
  dye: [[7, 4], [17, 4], [19, 8], [17, 10], [20, 13], [21, 18], [17, 22], [7, 22], [3, 18], [4, 13], [7, 10], [5, 8]],
  sheet: [[3, 6], [18, 3], [22, 9], [20, 19], [6, 22], [2, 17]],
  template: [[3, 6], [17, 2], [21, 5], [22, 17], [8, 22], [4, 19]],
  shield: [[3, 4], [12, 2], [21, 4], [20, 13], [17, 18], [12, 22], [7, 18], [4, 13]],
  bottle: [[9, 2], [15, 2], [15, 7], [20, 12], [20, 19], [17, 22], [7, 22], [4, 19], [4, 12], [9, 7]],
  rod: [[3, 17], [15, 5], [19, 3], [21, 7], [18, 11], [7, 22], [3, 22]],
  leaf: [[3, 16], [6, 10], [12, 4], [22, 2], [20, 12], [16, 17], [8, 18], [4, 22], [2, 21]],
  chain: [[15, 2], [21, 3], [22, 8], [19, 13], [14, 14], [13, 19], [8, 22], [3, 21], [2, 16], [5, 11], [10, 10], [11, 5]],
  tunic: [[8, 3], [10, 5], [14, 5], [16, 3], [22, 7], [20, 13], [17, 12], [18, 22], [6, 22], [7, 12], [4, 13], [2, 7]],
  legs: [[5, 3], [19, 3], [21, 21], [14, 21], [12, 12], [10, 21], [3, 21]],
  boots: [[3, 5], [10, 5], [10, 12], [12, 14], [13, 12], [13, 5], [20, 5], [20, 14], [22, 16], [22, 21], [14, 21], [12, 19], [10, 21], [2, 21], [2, 16], [3, 14]],
  helmet: [[5, 4], [17, 3], [21, 6], [22, 19], [17, 22], [16, 13], [8, 13], [8, 20], [3, 19], [3, 8]],
  tool: [[3, 18], [11, 10], [6, 8], [6, 5], [11, 3], [19, 4], [22, 7], [21, 12], [17, 12], [16, 8], [14, 13], [7, 22], [3, 22]]
};

function objectShape(id) {
  if (/_chestplate$|^leather$|^rabbit_hide$/.test(id)) return "tunic";
  if (id.endsWith("_leggings")) return "legs";
  if (id.endsWith("_boots")) return "boots";
  if (/_helmet$|_head$|_skull$/.test(id)) return "helmet";
  if (/pickaxe$|_axe$|_shovel$|_hoe$|_sword$|_spear$|trident|brush|bow$/.test(id)) return "tool";
  if (/_ingot$|^brick$|^nether_brick$/.test(id)) return "metal";
  if (id.endsWith("_dye") || id === "ink_sac") return "dye";
  if (/_nugget$|^raw_|^charcoal$|^coal$|^flint$|^clay_ball$|^snowball$|gunpowder|_powder$|^redstone$/.test(id)) return "lump";
  if (/^(diamond|emerald|lapis_lazuli|quartz|amethyst_shard|prismarine_shard|echo_shard|slime_ball|honeycomb)$/.test(id)) return "gem";
  if (id === "shield") return "shield";
  if (id.endsWith("_template")) return "template";
  if (/paper|book$|map$|_banner$|_sherd$/.test(id)) return "sheet";
  if (/_bucket$|potion|_bottle$/.test(id)) return "bottle";
  if (/^stick$|feather|_rod$|_torch$|^torch$|^arrow$|_rocket$|_candle$|^bone$/.test(id)) return "rod";
  if (/_chain$|^chain$|^string$|lead$/.test(id)) return "chain";
  if (/flower|sapling|seeds|wheat|vine|fern|kelp|^sugar_cane$|^dead_bush$/.test(id)) return "leaf";
  return "block";
}

function polygon(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
}

function fill(ctx, points, color) {
  polygon(ctx, points);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawBlock(ctx, id, color, seed) {
  const y = /_carpet$|_pressure_plate$/.test(id) ? 11 : /_slab$/.test(id) ? 8 : 2;
  const depth = y === 11 ? 3 : 5;
  const top = [[2, y + depth], [12, y], [22, y + depth], [12, y + 2 * depth]];
  const left = [[2, y + depth], [12, y + 2 * depth], [12, 23], [2, 23 - depth]];
  const right = [[12, y + 2 * depth], [22, y + depth], [22, 23 - depth], [12, 23]];
  fill(ctx, left, color(-8));
  fill(ctx, right, color(-22));
  fill(ctx, top, color(17));
  const boards = /planks|wood|log|bamboo/.test(id);
  const masonry = /bricks|tiles|polished|smooth|cut_|chiseled/.test(id);
  const translucent = /glass|ice/.test(id);

  for (const face of [left, right, top]) {
    ctx.save();
    polygon(ctx, face);
    ctx.clip();
    if (boards || masonry) {
      ctx.strokeStyle = color(-26, .7);
      ctx.lineWidth = 1;
      for (let band = -4; band <= 24; band += 4) {
        ctx.beginPath();
        ctx.moveTo(0, band);
        ctx.lineTo(24, band + (face === right ? -12 : 12));
        ctx.stroke();
      }
      if (masonry) {
        ctx.fillStyle = color(-23, .45);
        for (let row = 7; row <= 20; row += 5) {
          ctx.fillRect(5 + row % 3, row, 1, 3);
          ctx.fillRect(16 + row % 4, row, 1, 3);
        }
      }
    } else if (translucent) {
      ctx.fillStyle = color(32, .8);
      ctx.fillRect(5, 10, 1, 6);
      ctx.fillRect(8, 12, 1, 4);
      ctx.fillRect(18, 12, 1, 4);
    } else {
      for (let speck = 0; speck < 30; speck++) {
        const n = Math.imul(seed ^ (speck + 1), 0x85ebca6b) >>> 0;
        ctx.fillStyle = color(speck % 2 ? 17 : -28, .42);
        ctx.fillRect(n % 23, (n >>> 9) % 23, 1 + speck % 3, 1);
      }
    }
    ctx.restore();
  }
  if (/_log$|_stem$/.test(id)) {
    fill(ctx, [[7, y + 5], [12, y + 2], [17, y + 5], [12, y + 8]], color(-13));
    fill(ctx, [[10, y + 5], [12, y + 4], [14, y + 5], [12, y + 6]], color(23));
  }
  if (id.includes("chiseled")) {
    fill(ctx, [[4, y + 9], [10, y + 12], [10, y + 16], [4, y + 13]], color(-23));
    fill(ctx, [[14, y + 12], [20, y + 9], [20, y + 13], [14, y + 16]], color(7));
  }
  if (/^chest$|_chest$/.test(id)) {
    fill(ctx, [[3, 11], [12, 16], [22, 11], [22, 13], [12, 18], [3, 13]], color(-30));
    fill(ctx, [[10, 14], [13, 15], [13, 18], [10, 17]], "#e9bd75");
  }
}

function drawObject(ctx, id, shape, color, seed) {
  const outline = outlines[shape];
  fill(ctx, outline.map(([x, y]) => [x, y + 1]), "#0f0b08a8");
  fill(ctx, outline, color(0));
  ctx.save();
  polygon(ctx, outline);
  ctx.clip();
  fill(ctx, [[0, 2], [24, 0], [24, 5], [0, 17]], color(23));
  fill(ctx, [[0, 21], [24, 9], [24, 25], [0, 25]], color(-19));
  if (shape === "gem") {
    fill(ctx, [[4, 4], [13, 7], [17, 2], [22, 9], [18, 18], [13, 7], [2, 14]], color(11, .72));
    fill(ctx, [[9, 9], [13, 8], [9, 15], [7, 14]], color(33));
  } else if (shape === "sheet") {
    for (let row = 8; row <= 15; row += 3) {
      fill(ctx, [[6, row + 2], [16, row], [16, row + 1], [6, row + 3]], color(-24, .64));
    }
  } else if (shape === "dye") {
    fill(ctx, [[5, 7], [17, 6], [19, 8], [17, 11], [7, 11]], color(-24));
    fill(ctx, [[7, 13], [15, 12], [17, 14], [13, 18], [8, 18]], color(25));
  } else if (shape === "template") {
    fill(ctx, [[7, 8], [15, 5], [18, 7], [19, 15], [9, 19]], color(-22));
    fill(ctx, [[10, 11], [13, 8], [17, 10], [17, 13], [12, 15]], "#d7b8f0");
  } else if (shape === "shield") {
    fill(ctx, [[6, 6], [12, 4], [18, 6], [17, 13], [12, 19], [7, 13]], "#936841");
    fill(ctx, [[9, 10], [12, 8], [15, 10], [12, 15]], "#d9c4a2");
  } else if (shape === "boots") {
    fill(ctx, [[10, 8], [14, 8], [14, 16], [12, 19], [10, 16]], color(-32));
  } else if (shape === "bottle") {
    fill(ctx, [[3, 15], [19, 12], [22, 22], [3, 22]], color(7));
    ctx.fillStyle = color(32);
    ctx.fillRect(7, 12, 2, 5);
    ctx.fillStyle = "#9b633b";
    ctx.fillRect(9, 2, 6, 3);
  } else if (shape === "chain") {
    fill(ctx, [[16, 5], [19, 6], [18, 9], [14, 11], [13, 9]], "#241b15");
    fill(ctx, [[8, 13], [10, 15], [8, 19], [5, 18], [5, 15]], "#241b15");
  } else if (shape === "tool") {
    fill(ctx, [[2, 18], [13, 9], [16, 12], [7, 23], [2, 23]], "#a16c41");
  } else if (shape === "rod" && /torch|candle/.test(id)) {
    fill(ctx, [[14, 3], [18, 1], [21, 3], [22, 8], [18, 11], [14, 8]], /soul/.test(id) ? "#7beded" : "#ffcf69");
  } else if (shape === "leaf") {
    fill(ctx, [[5, 19], [19, 6], [19, 8], [7, 20]], color(-26));
  } else {
    ctx.fillStyle = color(22, .52);
    for (let dot = 0; dot < 5; dot++) {
      const n = Math.imul(seed ^ (dot + 1), 0x9e3779b1) >>> 0;
      ctx.fillRect(4 + n % 15, 6 + (n >>> 10) % 10, 2, 1);
    }
  }
  ctx.restore();
}

export function drawCraftIcon(ctx, item) {
  const id = item.split(":")[0];
  const seed = [...id].reduce((hash, char) => Math.imul(hash, 31) + char.charCodeAt(0) | 0, 1);
  const [, hue, saturation, light] = materials.find(([pattern]) => pattern.test(id))
    ?? [null, (seed >>> 0) % 360, 22, 53];
  const color = (delta, alpha = 1) => `hsl(${hue} ${saturation}% ${Math.max(12, Math.min(94, light + delta))}% / ${alpha})`;
  const shape = objectShape(id);
  if (shape === "block") drawBlock(ctx, id, color, seed);
  else drawObject(ctx, id, shape, color, seed);
}

function drawFallback(item) {
  const icon = document.createElement("canvas");
  icon.className = "craft-icon";
  icon.width = icon.height = size;
  icon.setAttribute("aria-hidden", "true");
  const ctx = icon.getContext("2d");
  if (sprites.has(item)) ctx.drawImage(sprites.get(item), 0, 0);
  else {
    drawCraftIcon(ctx, item);
    sprites.set(item, icon);
  }
  return icon;
}

function publicSprite(item) {
  const index = atlas.tiles[item];
  if (!Number.isInteger(index)) return drawFallback(item);
  const icon = document.createElement("span");
  icon.className = "craft-icon craft-atlas-icon";
  icon.setAttribute("aria-hidden", "true");
  const x = index % atlas.columns;
  const y = Math.floor(index / atlas.columns);
  icon.style.backgroundImage = `url("${atlas.url}")`;
  icon.style.backgroundSize = `${atlas.columns * 100}% ${atlas.rows * 100}%`;
  icon.style.backgroundPosition = `${x / Math.max(1, atlas.columns - 1) * 100}% ${y / Math.max(1, atlas.rows - 1) * 100}%`;
  return icon;
}

async function composeTextures(layers) {
  const images = await Promise.all(layers.map(async ([url]) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  }));
  const frameSize = image => Math.min(image.naturalWidth, image.naturalHeight);
  const side = Math.max(...images.map(frameSize));
  const [sprite, layer] = Array.from({ length: 2 }, () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = side;
    return canvas;
  });
  const context = sprite.getContext("2d");
  const layerContext = layer.getContext("2d", { willReadFrequently: true });
  layerContext.imageSmoothingEnabled = false;

  images.forEach((image, index) => {
    const frame = frameSize(image);
    const [, tint] = layers[index];
    layerContext.clearRect(0, 0, side, side);
    layerContext.drawImage(image, 0, 0, frame, frame, 0, 0, side, side);
    if (tint !== null) {
      const pixels = layerContext.getImageData(0, 0, side, side);
      const red = ((tint >> 16) & 255) / 255;
      const green = ((tint >> 8) & 255) / 255;
      const blue = (tint & 255) / 255;
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] *= red;
        pixels.data[i + 1] *= green;
        pixels.data[i + 2] *= blue;
      }
      layerContext.putImageData(pixels, 0, 0);
    }
    context.drawImage(layer, 0, 0);
  });
  return sprite;
}

export function createCraftIcon(item) {
  const layers = originalTextures.get(item);
  if (!layers?.length) return publicSprite(item);
  if (layers.length > 1 || layers[0][1] !== null) {
    const icon = document.createElement("canvas");
    icon.className = "craft-icon";
    icon.width = icon.height = size;
    icon.setAttribute("aria-hidden", "true");
    if (!composedSprites.has(item)) {
      composedSprites.set(item, composeTextures(layers).catch(() => {
        composedSprites.delete(item);
        return null;
      }));
    }
    composedSprites.get(item).then(sprite => {
      if (!sprite) return icon.replaceWith(publicSprite(item));
      icon.width = sprite.width;
      icon.height = sprite.height;
      icon.getContext("2d").drawImage(sprite, 0, 0);
    });
    return icon;
  }
  const icon = document.createElement("img");
  icon.className = "craft-icon";
  icon.alt = "";
  icon.width = icon.height = size;
  icon.addEventListener("error", () => icon.replaceWith(publicSprite(item)), { once: true });
  icon.src = layers[0][0];
  return icon;
}
