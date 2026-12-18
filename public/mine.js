const canvas = document.querySelector("#shaft");
const viewport = canvas.parentElement;
const hud = document.querySelector("#round-hud");
const reward = document.querySelector("#round-reward");
const ctx = canvas.getContext("2d");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const colors = ["#b9ed79", "#8ee8ef", "#ffca8a", "#dbb7ff"];
const confettiColors = [...colors, "#ffb184", "#f1ce80", "#fff5de"];
// Trauma do tremor por raridade: o deslocamento usa trauma², então o comum treme pouco e o lendário forte.
const rattle = { comum: .35, incomum: .45, rara: .6, epica: .8, lendaria: 1 };

const TEX = 16; // texels por lado de cada bloco
const ICON_GRID = 8;
const CUBE_EDGE = 4;
const MINER_HEIGHT = 42;
const blockHeight = 16; // maior tamanho de um bloco na tela, em px do canvas
const MAX_GAIN = 25; // nenhuma rodada cava mais que isso: um salto maior é recarga, não escavação
const FALL = 90; // ms da queda curta depois de quebrar um bloco
const STAGES = 5; // golpes (e estágios de rachadura) por bloco
const SLOTS = 9;
const IDLE_MS = 66; // mina parada: ~15 quadros por segundo

// Ritmo da escavação, em ms por bloco: os primeiros racham devagar e o ritmo acelera.
// 3 blocos ≈ 1,1 s; 25 blocos ≈ 5,8 s. Ajuste aqui.
function blockTime(index) {
  return 170 + 230 * .85 ** index;
}

// Blocos e minérios com paleta própria (arte original, gerada por código).
const BLOCKS = {
  grama: { label: "Terra", item: "terra", palette: ["#6b4a33", "#7a5538", "#5e402c", "#86603f"], top: ["#5f9a3a", "#6fae44", "#538a33", "#7cbd4c"] },
  terra: { label: "Terra", palette: ["#6b4a33", "#7a5538", "#5e402c", "#86603f"] },
  cascalho: { label: "Cascalho", palette: ["#7d756e", "#6a625c", "#8c847b", "#57504b", "#9a8f86"] },
  pedra: { label: "Pedra", palette: ["#7b7b7b", "#868686", "#707070", "#8f8f8f", "#686868"] },
  ardosia: { label: "Ardósia", palette: ["#4b4f58", "#53575f", "#43464e", "#5c606a"], vein: "#34373d" },
  basalto: { label: "Basalto", palette: ["#4d4955", "#57525f", "#45414c", "#605a68"], vein: "#38353f" },
  magma: { label: "Bloco de magma", palette: ["#5a2a22", "#6b3024", "#4c231d", "#612c22"], glow: ["#ff8a2a", "#ffb347"] }
};
const ORES = {
  carvao: { label: "Carvão", color: "#2c2c2c", light: "#575757", dark: "#151515", shape: "lump" },
  ferro: { label: "Ferro bruto", color: "#d6ab8c", light: "#f3d7c2", dark: "#9c7358", shape: "lump" },
  cobre: { label: "Cobre bruto", color: "#d0744a", light: "#f3a77d", dark: "#8c4426", shape: "lump" },
  ouro: { label: "Ouro bruto", color: "#efc531", light: "#fff2a1", dark: "#a8820f", shape: "lump" },
  redstone: { label: "Redstone", color: "#d1201f", light: "#ff6a5a", dark: "#7c0d0d", shape: "dust" },
  lapis: { label: "Lápis-lazúli", color: "#2c50c0", light: "#7092f2", dark: "#182d77", shape: "gem" },
  diamante: { label: "Diamante", color: "#4fe0d8", light: "#d0fffb", dark: "#1f8f8a", shape: "gem" },
  esmeralda: { label: "Esmeralda", color: "#2fc761", light: "#a9f6c0", dark: "#16773a", shape: "gem" }
};
const SHAPES = {
  lump: ["........", "..##....", ".####.#.", ".#####..", "..#####.", ".######.", "..####..", "........"],
  gem: ["...##...", "..####..", ".######.", "########", ".######.", "..####..", "...##...", "........"],
  dust: ["........", "...#....", ".#.##.#.", "..####..", ".######.", "..#.##..", "....#...", "........"]
};
const INCLUSIONS = [
  ["..l..", ".lcc.", "lccdd", ".cdd."],
  [".ll.", "lccc", ".ccd", "..d."],
  ["..l.", ".lcc", "ccdd", ".d.."]
];
const HARDHATS = [
  ["#d9ffa5", "#66883e"],
  ["#bbfbff", "#377d88"],
  ["#ffe0ab", "#995834"],
  ["#f0daff", "#755096"]
];
const terrain = [
  { from: 0, name: "Superfície", block: "terra", ores: [] },
  { from: 6, name: "Cascalho", block: "cascalho", ores: [["carvao", .08], ["ferro", .04]] },
  { from: 19, name: "Pedra", block: "pedra", ores: [["carvao", .08], ["ferro", .06], ["cobre", .06]] },
  { from: 45, name: "Ardósia", block: "ardosia", ores: [["ferro", .04], ["ouro", .05], ["redstone", .05], ["lapis", .05]] },
  { from: 82, name: "Basalto", block: "basalto", ores: [["ouro", .05], ["redstone", .03], ["diamante", .05], ["esmeralda", .03]] },
  { from: 120, name: "Magma", block: "magma", ores: [["ouro", .06], ["diamante", .07]] }
];
// Rachadura original: os texels aparecem nesta ordem, um trecho a cada golpe.
const CRACK = [[3, 3], [4, 4], [4, 3], [2, 2], [5, 5], [1, 2], [6, 5], [2, 1], [6, 6], [5, 2], [6, 1], [1, 5], [2, 6],
  [0, 1], [7, 7], [3, 6], [6, 2], [1, 6], [0, 6], [7, 0], [4, 7], [3, 0], [7, 4], [0, 3], [5, 7], [2, 4]];

let width = canvas.width;
let height = canvas.height;
let overlayBottom = 0;
let drawn = [0];
let targets = [0];
let jobs = [];
let solo = true;
let guides = false;
let tags = false;
let player = 0;
let initialized = false;
let frame = 0;
let idleTimer = 0;
let previousTime = 0;
let cam = null;
let trauma = 0;
let swingAt = -Infinity;
let swingHit = true;
let confettiLayer = null;
let lastResult = null;
let moods = [];
let banner = null;
const particles = [];
const flyers = [];
const breaks = [];
const inventory = [];
const tiles = new Map();
const icons = new Map();
const cubes = new WeakMap();
const patterns = [];
const patternMatrix = new DOMMatrix();

function rect(x, y, w, h, color) {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  const left = Math.floor(x);
  const top = Math.floor(y);
  ctx.fillRect(left, top, Math.ceil(x + w) - left, Math.ceil(y + h) - top);
}

function random(x, y) {
  // Mistura completa (estilo murmur): sem ela, minérios vizinhos formavam fileiras repetidas.
  let hash = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul((y | 0) + 0x165667b1, 0x9e3779b1);
  hash = Math.imul(hash ^ (hash >>> 15), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function emit(name, detail) {
  document.dispatchEvent(new CustomEvent(`filao:${name}`, { detail }));
}

const isSelf = seat => solo ? seat === 0 : seat === player;

function stratum(depth) {
  for (let index = terrain.length - 1; index > 0; index--) {
    if (depth >= terrain[index].from) return terrain[index];
  }
  return terrain[0];
}

export function layerName(depth) {
  return stratum(depth).name;
}

// ---------------------------------------------------------------- texturas
function makeCanvas(w, h = w) {
  const element = document.createElement("canvas");
  element.width = w;
  element.height = h;
  return element;
}

function texel(block, x, y, seed) {
  const { palette, top, vein, glow } = BLOCKS[block];
  const grain = random(x + seed * 17, y + seed * 29);
  const offset = Math.floor(y / 3) % 2;
  const patch = random(Math.floor((x + offset) / 3) + seed * 5, Math.floor(y / 3) + seed * 7);
  if (top && y < 3 + Math.floor(random(Math.floor(x / 2) + seed * 8, 5) * 3)) {
    return top[Math.floor((grain * .4 + patch * .6) * top.length)];
  }
  if (block === "ardosia" && y % 5 === 3 && patch < .65) return vein;
  if (block === "basalto" && (x + seed % 3) % 5 === 0 && patch < .8) return vein;
  if (glow && ((x + seed) % 7 === 2 || (y + seed) % 6 === 3) && patch > .32) return glow[grain > .71 ? 1 : 0];
  if ((block === "terra" || block === "grama") && grain > .92 && patch < .45) return "#a0805f";
  return palette[Math.floor((grain * .23 + patch * .77) * palette.length)];
}

function paintBlock(paint, block, seed, ox = 0, oy = 0) {
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      paint.fillStyle = texel(block, x, y, seed);
      paint.fillRect(ox + x, oy + y, 1, 1);
    }
  }
  // A luz vem de cima, deixando visível o contorno de cada bloco na parede.
  paint.fillStyle = "#fff1c721";
  paint.fillRect(ox, oy, TEX - 1, 1);
  paint.fillRect(ox, oy + 1, 1, TEX - 2);
  paint.fillStyle = "#14101546";
  paint.fillRect(ox, oy + TEX - 1, TEX, 1);
  paint.fillRect(ox + TEX - 1, oy, 1, TEX - 1);
}

function tile(block, ore, variant) {
  const key = `${block}|${ore ?? ""}|${variant}`;
  let image = tiles.get(key);
  if (image) return image;
  image = makeCanvas(TEX);
  const paint = image.getContext("2d");
  paintBlock(paint, block, variant);
  if (ore) {
    const { color, light, dark } = ORES[ore];
    const seed = ore.length * 31 + variant * 7;
    const tones = { l: light, c: color, d: dark };
    const sites = [[1, 2], [8, 4], [4, 10]];
    sites.forEach(([left, top], cluster) => {
      const x = left + Math.floor(random(seed + cluster * 7, 91) * 3);
      const y = top + Math.floor(random(seed + cluster * 11, 37) * 2);
      const shape = INCLUSIONS[(cluster + variant) % INCLUSIONS.length];
      shape.forEach((row, dy) => {
        for (let dx = 0; dx < row.length; dx++) {
          const tint = tones[row[dx]];
          if (!tint) continue;
          paint.fillStyle = tint;
          paint.fillRect(x + dx, y + dy, 1, 1);
        }
      });
    });
  }
  tiles.set(key, image);
  return image;
}

// Fundo de cada camada: um padrão de 4×4 blocos com variações, pintado de uma vez por faixa.
function layerPattern(index) {
  if (patterns[index]) return patterns[index];
  const sheet = makeCanvas(TEX * 4);
  const paint = sheet.getContext("2d");
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) paintBlock(paint, terrain[index].block, row * 4 + col, col * TEX, row * TEX);
  }
  return (patterns[index] = ctx.createPattern(sheet, "repeat"));
}

function blockCube(face) {
  if (cubes.has(face)) return cubes.get(face);
  const image = makeCanvas(TEX + CUBE_EDGE);
  const paint = image.getContext("2d");
  for (let edge = 0; edge < CUBE_EDGE; edge++) {
    const row = CUBE_EDGE - edge - 1;
    paint.drawImage(face, 0, edge, TEX, 1, edge + 1, row, TEX, 1);
    paint.fillStyle = "#fff0bf44";
    paint.fillRect(edge + 1, row, TEX, 1);
    paint.drawImage(face, TEX - edge - 1, 0, 1, TEX, TEX + edge, row, 1, TEX);
    paint.fillStyle = "#20172073";
    paint.fillRect(TEX + edge, row, 1, TEX);
  }
  paint.drawImage(face, 0, CUBE_EDGE);
  cubes.set(face, image);
  return image;
}

function icon(item) {
  let image = icons.get(item);
  if (image) return image;
  const ore = ORES[item];
  if (!ore) image = blockCube(tile(item, null, 0));
  else {
    image = makeCanvas(ICON_GRID);
    const paint = image.getContext("2d");
    const shape = SHAPES[ore.shape];
    const empty = (x, y) => shape[y]?.[x] !== "#";
    for (let y = 0; y < ICON_GRID; y++) {
      for (let x = 0; x < ICON_GRID; x++) {
        if (empty(x, y)) continue;
        paint.fillStyle = empty(x, y - 1) || empty(x - 1, y) ? ore.light : empty(x, y + 1) || empty(x + 1, y) ? ore.dark : ore.color;
        paint.fillRect(x, y, 1, 1);
      }
    }
  }
  icons.set(item, image);
  return image;
}

// O que existe na coluna de cada minerador, por profundidade: estável entre partidas e recargas.
function laneBlock(seat, depth) {
  const layer = stratum(depth);
  let roll = random(seat * 31 + 7, depth * 3 + 11);
  for (const [ore, chance] of layer.ores) {
    if ((roll -= chance) < 0) return { block: layer.block, ore, item: ore, label: ORES[ore].label };
  }
  const block = depth === 0 ? "grama" : layer.block;
  return { block, ore: null, item: BLOCKS[block].item ?? block, label: BLOCKS[block].label };
}

function blockImage(info, depth, seat) {
  return tile(info.block, info.ore, Math.floor(random(seat + 3, depth) * 4));
}

function voxel(x, y, w, h, edge, front, cap, side) {
  for (let step = 0; step < edge; step++) {
    rect(x + step + 1, y - step - 1, w, 1, cap);
    rect(x + w + step, y - step - 1, 1, h, side);
  }
  rect(x, y, w, h, front);
}

// ---------------------------------------------------------------- cenário
function mountain(surface, silhouette, tint) {
  for (let x = 0; x < width; x += 8) {
    const point = x * (silhouette.length - 1) / width;
    const index = Math.floor(point);
    const distance = point - index;
    const peak = silhouette[index] * (1 - distance) + silhouette[index + 1] * distance;
    const top = surface - Math.round(peak / 4) * 4;
    rect(x, top, 8, surface - top, tint);
  }
}

function cloud(x, y, size, light) {
  rect(x, y + 6, size, 6, light);
  rect(x + 7, y, size * .63, 7, light);
  rect(x + 13, y - 4, size * .32, 4, light);
}

function tree(x, surface, size) {
  const trunk = Math.round(size * .62);
  const leaves = Math.round(size * 1.5);
  const edge = Math.max(1, Math.round(size / 3));
  voxel(x - trunk / 2, surface - size * 4, trunk, size * 4, edge, "#604733", "#826743", "#473c28");
  rect(x - 1, surface - size * 2, 1, size * 2, "#896844");
  const canopy = surface - size * 4.5;
  voxel(x - leaves * 1.5, canopy, leaves * 3, leaves, edge, "#386b38", "#608b48", "#254f31");
  voxel(x - leaves, canopy - leaves, leaves * 2, leaves, edge, "#487b3d", "#769e52", "#305935");
  for (let patch = 0; patch < 5; patch++) {
    const px = x - leaves * 1.4 + random(patch, size) * leaves * 2.6;
    const py = canopy + random(size, patch + 8) * (leaves - 2);
    rect(px, py, 2, 2, patch % 2 ? "#4e8243" : "#2d5831");
  }
}

function drawSky(surface, time) {
  if (surface < 0) return;
  const sky = ctx.createLinearGradient(0, surface - height * .7, 0, surface);
  sky.addColorStop(0, "#5f95c9");
  sky.addColorStop(.7, "#9cc6e4");
  sky.addColorStop(1, "#d9e9d0");
  rect(0, 0, width, surface, sky);

  const sunX = Math.floor(width * .19);
  const sunY = surface - height * .48;
  rect(sunX, sunY, 26, 26, "#fff3b0");
  rect(sunX + 4, sunY + 4, 18, 18, "#fffbe0");

  // Nuvens quadradas andando devagar (paradas com movimento reduzido).
  const drift = motion.matches ? 0 : time / 1000;
  const lap = width + 140;
  [[.65, .47, 57, 6], [.34, .37, 44, 4], [.10, .30, 39, 5]].forEach(([at, rise, size, speed]) => {
    const x = ((at * width + drift * speed) % lap + lap) % lap - 70;
    cloud(x, surface - height * rise, size, "#f4f6f2");
  });
  mountain(surface, [77, 127, 106, 53, 91, 114, 85, 129, 72], "#7c9aa8");
  mountain(surface, [46, 62, 29, 55, 43, 22, 46, 71, 40], "#56805f");

  tree(width * .06, surface, 8);
  tree(width * .15, surface, 6);
  tree(width * .25, surface, 5);
  tree(width * .78, surface, 5);
  tree(width * .87, surface, 8);
  tree(width * .96, surface, 6);
}

function glow(x, y, radius, color) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, color);
  light.addColorStop(1, "transparent");
  rect(x - radius, y - radius, radius * 2, radius * 2, light);
}

function drawLava(x, y, size, time, seed) {
  const wave = Math.sin(time / 260 + seed);
  rect(x, y, size, size, "#c8481a");
  rect(x, y + size * .2, size, size * .25, wave > 0 ? "#ff8a2a" : "#f06a1e");
  rect(x + size * .5, y + size * .6, size * .4, size * .2, wave > .4 ? "#ffd166" : "#ff9a35");
  glow(x + size / 2, y + size / 2, size * 1.6, "#ff7a2a40");
}

function drawEarth(surface, scale, time) {
  const k = scale / TEX;
  patternMatrix.a = k;
  patternMatrix.d = k;
  patternMatrix.e = 0;
  patternMatrix.f = Math.round(surface);
  terrain.forEach((layer, index) => {
    const top = Math.max(0, surface + layer.from * scale);
    const end = Math.min(height, index + 1 < terrain.length ? surface + terrain[index + 1].from * scale : height);
    if (end <= top) return;
    const pattern = layerPattern(index);
    pattern.setTransform(patternMatrix);
    ctx.fillStyle = pattern;
    ctx.fillRect(0, Math.floor(top), width, Math.ceil(end - top));
  });
  if (scale < 5) return;

  const cols = Math.ceil(width / scale);
  const firstRow = Math.max(0, Math.floor(-surface / scale));
  const lastRow = Math.ceil((height - surface) / scale);
  if (firstRow === 0) {
    for (let col = 0; col < cols; col++) ctx.drawImage(tile("grama", null, col % 4), col * scale, Math.round(surface), scale, scale);
  }
  // Fronteiras irregulares entre camadas, como blocos que avançam um no outro.
  for (let index = 1; index < terrain.length; index++) {
    const row = terrain[index].from;
    if (row < firstRow - 1 || row > lastRow) continue;
    for (let col = 0; col < cols; col++) {
      const roll = random(col, row * 7);
      if (roll < .4) ctx.drawImage(tile(terrain[index - 1].block, null, col % 4), col * scale, surface + row * scale, scale, scale);
      else if (roll > .82) ctx.drawImage(tile(terrain[index].block, null, col % 4), col * scale, surface + (row - 1) * scale, scale, scale);
    }
  }
  // Minérios e lava espalhados no fundo.
  for (let row = Math.max(1, firstRow); row < lastRow; row++) {
    const layer = stratum(row);
    for (let col = 0; col < cols; col++) {
      const x = col * scale;
      const y = surface + row * scale;
      if (row >= 100 && random(col + 77, row * 3) < .02) {
        drawLava(x, y, scale, time, col + row);
        continue;
      }
      let roll = random(col * 13 + 5, row * 17 + 3) / .45;
      for (const [ore, chance] of layer.ores) {
        if ((roll -= chance) < 0) {
          ctx.drawImage(tile(layer.block, ore, (col + row) % 4), x, y, scale, scale);
          break;
        }
      }
    }
  }
}

function drawTorch(x, y, time, seed) {
  const flicker = motion.matches ? 0 : Math.sin(time / 90 + seed * 1.7) + Math.sin(time / 37 + seed);
  glow(x + 1, y - 2, 20 + flicker * 1.5, "#ffb95c55");
  rect(x, y, 2, 7, "#7a5a3a");
  rect(x - 1, y - 3, 4, 3, flicker > .6 ? "#ffe08a" : "#ffb347");
  rect(x, y - 4 - (flicker > 0 ? 1 : 0), 2, 2, "#fff2b8");
}

function drawLane(x, depth, surface, scale, index, laneWidth, time) {
  const left = x - laneWidth / 2;
  const feet = surface + depth * scale;
  if (depth > 0) {
    const opening = surface - 1;
    rect(left, opening, laneWidth, feet - opening, "#080c0bc8");
    rect(left, opening, 2, feet - opening, "#00000080");
    rect(left + laneWidth - 2, opening, 2, feet - opening, "#00000080");
    const ladderWidth = Math.min(26, laneWidth - 14);
    const ladderLeft = x - ladderWidth / 2;
    rect(ladderLeft, opening, 2, feet - opening, "#7a5a3c");
    rect(ladderLeft + ladderWidth - 2, opening, 2, feet - opening, "#7a5a3c");
    const firstRung = Math.max(0, Math.floor(-opening / 9));
    for (let rung = firstRung; opening + rung * 9 < Math.min(feet, height + 9); rung++) {
      rect(ladderLeft, opening + rung * 9, ladderWidth, 2, "#9a7550");
    }
    for (let row = 6; row < depth - 1; row += 8) {
      const y = surface + row * scale;
      if (y < -20 || y > height + 10) continue;
      const side = (row / 8 + index) % 2 ? left + 4 : left + laneWidth - 6;
      drawTorch(side, y, time, row + index * 13);
    }
  }

  // A coluna mostra o mesmo bloco quadrado que racha, cai e entra no inventário.
  const blockLeft = Math.round(x - scale / 2);
  if (scale >= 4) {
    const first = Math.ceil(depth - 1e-6);
    for (let row = first; ; row++) {
      const y = Math.round(surface + row * scale);
      if (y > height) break;
      if (y + scale < 0) continue;
      const face = blockImage(laneBlock(index, row), row, index);
      const size = Math.round(scale);
      if (row === first) {
        const edge = Math.max(1, Math.round(size * CUBE_EDGE / TEX));
        ctx.drawImage(blockCube(face), blockLeft, y - edge, size + edge, size + edge);
      } else {
        const nextY = Math.round(surface + (row + 1) * scale);
        ctx.drawImage(face, blockLeft, y, size, nextY - y);
      }
    }
  }
  const job = jobs[index];
  if (scale >= 4 && job && !job.cracked && job.hits > 0) {
    const row = job.from + job.broken;
    const shown = Math.ceil(Math.min(STAGES, job.hits) / STAGES * CRACK.length);
    const pixel = scale / ICON_GRID;
    const y = Math.round(surface + row * scale);
    for (let point = 0; point < shown; point++) {
      const [cx, cy] = CRACK[point];
      rect(blockLeft + cx * pixel, y + cy * pixel, pixel, pixel, "#100a09d9");
      rect(blockLeft + cx * pixel, y + cy * pixel, pixel, Math.max(1, pixel / 3), "#e9dcc066");
    }
  }

  if (surface >= -12) {
    voxel(left - 4, surface - 5, laneWidth + 8, 4, 2, "#8f6b45", "#b48c5c", "#5d402b");
    rect(left - 3, surface, 5, 8, "#6e5238");
    rect(left + laneWidth - 2, surface, 5, 8, "#6e5238");
  }
}

function drawMiner(x, foot, index, pose) {
  const tint = colors[index];
  const [hatLight, hatShade] = HARDHATS[index];
  const top = foot - MINER_HEIGHT;
  const lit = solo || index === player;
  glow(x + 7, top + 3, lit ? 39 : 28, lit ? "#ffdd9652" : "#ffdd9634");
  rect(x - 12, foot + 1, 27, 2, "#00000055");

  voxel(x - 8, foot - 13, 7, 13, 3, "#44536a", "#647189", "#30384b");
  voxel(x + 1, foot - 13, 7, 13, 3, "#4f6077", "#6a7990", "#293547");
  rect(x - 8, foot - 5, 7, 5, "#282126");
  rect(x + 1, foot - 5, 7, 5, "#30262a");
  rect(x - 8, foot - 1, 7, 1, "#191b24");
  rect(x + 1, foot - 1, 7, 1, "#191b24");

  voxel(x - 8, top + 16, 16, 14, 4, "#866047", "#ad8158", "#604635");
  rect(x - 6, top + 17, 3, 10, tint);
  rect(x + 3, top + 17, 3, 10, hatShade);
  rect(x - 5, top + 24, 10, 3, "#dbb573");
  rect(x - 8, top + 28, 16, 2, "#392f2a");
  rect(x - 1, top + 28, 3, 2, "#e1c390");
  voxel(x - 13, top + 18, 5, 12, 2, "#a27053", "#ca9468", "#704735");
  rect(x - 13, top + 18, 5, 5, "#634b42");

  // O rosto e a aba do capacete conservam faces cúbicas em todas as poses.
  voxel(x - 10, top, 18, 17, 4, "#ce976f", "#eab782", "#8f5d46");
  rect(x - 10, top + 4, 3, 12, "#9c664d");
  rect(x + 8, top + 7, 3, 5, "#bb8764");
  rect(x - 6, top + 8, 4, 3, "#fff1dd");
  rect(x + 1, top + 8, 4, 3, "#fff1dd");
  rect(x - 4, top + 8, 2, 3, "#25252d");
  rect(x + 3, top + 8, 2, 3, "#25252d");
  rect(x - 1, top + 12, 3, 1, "#9d624d");
  rect(x - 3, top + 15, 8, 1, "#6c443a");
  voxel(x - 11, top, 20, 6, 4, tint, hatLight, hatShade);
  rect(x - 11, top + 5, 21, 1, hatShade);
  voxel(x + 2, top + 1, 6, 4, 1, "#f9dc95", "#fff8cd", "#bd9056");
  rect(x + 3, top + 1, 3, 2, "#fff7d3");

  if (pose === 1) {
    voxel(x + 10, top + 9, 5, 11, 2, "#bd875e", "#e2b082", "#80523e");
    rect(x + 12, top - 7, 3, 17, "#937250");
    voxel(x + 5, top - 7, 14, 3, 2, "#bdc7c6", "#e5ece6", "#788080");
    rect(x + 17, top - 4, 3, 4, "#a0aea5");
  } else if (pose === 2) {
    voxel(x + 9, top + 24, 9, 5, 2, "#bd875e", "#e2b082", "#80523e");
    rect(x + 16, top + 25, 9, 3, "#937250");
    voxel(x + 22, top + 21, 3, 12, 2, "#bdc7c6", "#e5ece6", "#788080");
    rect(x + 24, top + 33, 3, 4, "#a0aea5");
  } else if (pose === 3) {
    voxel(x + 10, top + 9, 5, 12, 2, "#bd875e", "#e2b082", "#80523e");
    rect(x + 10, top + 16, 5, 5, "#634b42");
  } else {
    voxel(x + 9, top + 19, 5, 11, 2, "#bd875e", "#e2b082", "#80523e");
    rect(x + 9, top + 19, 5, 6, "#634b42");
    rect(x + 15, top + 19, 3, 14, "#937250");
    voxel(x + 11, top + 19, 13, 3, 2, "#bdc7c6", "#e5ece6", "#788080");
    rect(x + 22, top + 22, 3, 4, "#a0aea5");
  }
}

// Balão ao lado da cabeça, para não colidir com as etiquetas do duelo que ficam em cima.
function drawBubble(x, top, text) {
  ctx.font = "bold 10px monospace";
  const w = Math.ceil(ctx.measureText(text).width) + 8;
  const left = x + 16 + w > width - 2 ? x - 16 - w : x + 16;
  const y = top - 6;
  rect(left - 1, y - 1, w + 2, 16, "#1b1b1b");
  rect(left, y, w, 14, "#f4f1e6");
  rect(left < x ? left + w - 3 : left + 1, y + 14, 3, 3, "#1b1b1b");
  ctx.fillStyle = "#1b1b1b";
  ctx.fillText(text, left + 4, y + 11);
}

function drawSparkles(x, top, time, seed) {
  for (let spark = 0; spark < 7; spark++) {
    if (Math.sin(time / 90 + spark * 2.1 + seed) < 0) continue;
    const sx = x + (random(spark, seed) - .5) * 60;
    const sy = top + (random(seed, spark) - .3) * 50;
    const tint = spark % 2 ? "#fff6b0" : "#d7b7ff";
    rect(sx - 1, sy, 3, 1, tint);
    rect(sx, sy - 1, 1, 3, tint);
  }
}

function drawBat(x, y, time) {
  const up = Math.floor(time / 110) % 2;
  rect(x - 2, y - 1, 5, 4, "#2a2230");
  rect(x - 1, y, 1, 1, "#ff5a4a");
  rect(x + 1, y, 1, 1, "#ff5a4a");
  rect(x - 8, y + (up ? -3 : 1), 6, 2, "#3a3044");
  rect(x + 3, y + (up ? -3 : 1), 6, 2, "#3a3044");
}

// ---------------------------------------------------------------- partículas e itens
function spawnBits(x, y, info, count, force = 1) {
  const palette = BLOCKS[info.block].palette;
  for (let piece = 0; piece < count; piece++) {
    particles.push({
      x: x + (Math.random() - .5) * 26,
      y: y - Math.random() * 6,
      vx: (Math.random() - .5) * 220 * force,
      vy: (-60 - Math.random() * 190) * force,
      size: 2 + Math.floor(Math.random() * 3),
      color: info.ore && Math.random() < .35 ? ORES[info.ore].color : palette[Math.floor(Math.random() * palette.length)],
      life: .45 + Math.random() * .55
    });
  }
}

function drawParticles(step) {
  let kept = 0;
  for (const piece of particles) {
    piece.life -= step;
    piece.vy += 900 * step;
    piece.x += piece.vx * step;
    piece.y += piece.vy * step;
    if (piece.life <= 0 || piece.y > height + 10) continue;
    particles[kept++] = piece;
    ctx.globalAlpha = Math.min(1, piece.life * 4);
    rect(piece.x + 1, piece.y + 1, piece.size, piece.size, "#0000008c");
    rect(piece.x, piece.y, piece.size, piece.size, piece.color);
    rect(piece.x, piece.y, piece.size, 1, "#ffffff59");
  }
  particles.length = kept;
  ctx.globalAlpha = 1;
}

function slotFor(item) {
  let slot = inventory.find(entry => entry.item === item);
  if (slot) return slot;
  slot = { item, count: 0, bump: 0 };
  if (inventory.length >= SLOTS) {
    // Hotbar cheia: sai o bloco comum menos coletado (minérios ficam).
    const plain = inventory.filter(entry => !ORES[entry.item]);
    const pool = plain.length ? plain : inventory;
    const out = pool.reduce((least, entry) => entry.count < least.count ? entry : least);
    inventory[inventory.indexOf(out)] = slot;
  } else inventory.push(slot);
  return slot;
}

function hotbarLayout() {
  const size = Math.max(16, Math.min(24, Math.floor((width - 12) / SLOTS)));
  return { size, left: Math.round((width - size * SLOTS) / 2), top: height - size - 6 };
}

function drawHotbar(time) {
  if (!inventory.length) return;
  const { size, left, top } = hotbarLayout();
  rect(left - 3, top - 3, size * SLOTS + 6, size + 6, "#1a1a1acc");
  ctx.font = `bold ${size < 20 ? 8 : 9}px monospace`;
  for (let index = 0; index < SLOTS; index++) {
    const x = left + index * size;
    rect(x, top, size, size, "#3a3a3a");
    rect(x, top, size, 2, "#202020");
    rect(x, top, 2, size, "#202020");
    rect(x + 2, top + size - 2, size - 2, 2, "#6b6b6b");
    rect(x + size - 2, top + 2, 2, size - 2, "#6b6b6b");
    const slot = inventory[index];
    if (!slot) continue;
    const pop = slot.bump > time ? 2 : 0;
    ctx.drawImage(icon(slot.item), x + 4 - pop, top + 4 - pop, size - 8 + pop * 2, size - 8 + pop * 2);
    if (slot.count > 1) {
      const text = String(slot.count);
      const tx = x + size - 2 - Math.ceil(ctx.measureText(text).width);
      ctx.fillStyle = "#1a1a1a";
      ctx.fillText(text, tx + 1, top + size - 2);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, tx, top + size - 3);
    }
  }
}

function drawFlyers(time) {
  const { size, left, top } = hotbarLayout();
  let kept = 0;
  for (const flyer of flyers) {
    const t = Math.min(1, (time - flyer.at) / 650);
    const index = inventory.indexOf(flyer.slot);
    if (t >= 1 || index < 0) {
      if (index >= 0) {
        flyer.slot.count++;
        flyer.slot.bump = time + 140;
      }
      continue;
    }
    flyers[kept++] = flyer;
    const ease = 1 - (1 - t) ** 3;
    const tx = left + index * size + size / 2;
    const ty = top + size / 2;
    const x = flyer.x + (tx - flyer.x) * ease;
    const y = flyer.y + (ty - flyer.y) * ease - Math.sin(Math.PI * t) * 36;
    const s = 10 + (size - 18) * t;
    ctx.drawImage(icon(flyer.slot.item), Math.round(x - s / 2), Math.round(y - s / 2), Math.round(s), Math.round(s));
  }
  flyers.length = kept;
}

function collect(seat, info, x, y, time) {
  if (!isSelf(seat)) return;
  const slot = slotFor(info.item);
  if (x == null || motion.matches) {
    slot.count++;
    return;
  }
  flyers.push({ slot, x, y, at: time });
}

// ---------------------------------------------------------------- escavação
function finishJob(seat, quiet = false) {
  const job = jobs[seat];
  if (!job) return;
  jobs[seat] = undefined;
  drawn[seat] = targets[seat];
  emit("dug", { seat, self: isSelf(seat), total: job.total });
  const mood = moods[seat];
  if (mood) mood.hopAt = performance.now();
  if (quiet || !isSelf(seat)) return;
  const rarity = lastResult?.rarity;
  trauma = Math.min(1, trauma + (rattle[rarity] ?? rattle.comum));
  if (rarity === "lendaria") confetti((reward.hidden ? canvas : reward).getBoundingClientRect());
}

function breakBlock(seat, job) {
  job.broken++;
  job.cracked = true;
  const depth = job.from + job.broken;
  const info = laneBlock(seat, depth - 1);
  const self = isSelf(seat);
  emit("dig", { seat, self, gained: job.broken, total: job.total, depth });
  if (stratum(depth) !== stratum(depth - 1)) {
    const name = layerName(depth);
    emit("layer", { seat, self, name, depth });
    if (self) banner = { text: `Nova camada: ${name}`, at: performance.now() };
  }
  emit("drop", { seat, self, item: info.item, label: info.label, ore: Boolean(info.ore) });
  breaks.push({ seat, row: depth - 1, info });
  if (self) trauma = Math.max(trauma, .38);
}

function advance(seat, now) {
  const job = jobs[seat];
  while (job && jobs[seat] === job) {
    const length = blockTime(job.broken - (job.cracked ? 1 : 0));
    const elapsed = now - job.start;
    if (!job.cracked) {
      const progress = Math.max(0, elapsed) / (length - FALL);
      const hits = Math.min(STAGES, Math.floor(progress * STAGES + .5));
      if (hits > job.hits) {
        job.hits = hits;
        job.chips = (job.chips ?? 0) + 1;
      }
      if (elapsed < length - FALL) return;
      breakBlock(seat, job);
    }
    if (elapsed < length) return;
    job.start += length;
    job.cracked = false;
    job.hits = 0;
    if (job.broken >= job.total) finishJob(seat);
  }
}

function laneDepth(seat, now) {
  const job = jobs[seat];
  if (!job) return targets[seat];
  const base = job.from + job.broken;
  if (!job.cracked) return base;
  const length = blockTime(job.broken - 1);
  const t = Math.min(1, Math.max(0, (now - job.start - (length - FALL)) / FALL));
  return base - 1 + t * t;
}

// Escavação sem animação (movimento reduzido, aba oculta): mesmos eventos, de uma vez.
function settleJob(seat) {
  const job = jobs[seat];
  if (!job) return;
  const self = isSelf(seat);
  for (let depth = job.from + job.broken + 1; depth <= job.from + job.total; depth++) {
    const info = laneBlock(seat, depth - 1);
    if (stratum(depth) !== stratum(depth - 1)) emit("layer", { seat, self, name: layerName(depth), depth });
    emit("drop", { seat, self, item: info.item, label: info.label, ore: Boolean(info.ore) });
    collect(seat, info);
  }
  job.broken = job.total;
  emit("dig", { seat, self, gained: job.total, total: job.total, depth: job.from + job.total });
  finishJob(seat, true);
}

// ---------------------------------------------------------------- guias
function drawRuler(surface, scale) {
  const tickTop = Math.max(overlayBottom + 8, surface, 12);
  const tickBottom = height - 10;
  const step = Math.max(10, Math.ceil(30 / (scale * 10)) * 10);
  const firstTick = Math.max(0, Math.ceil((tickTop - surface) / (scale * step)) * step);
  rect(9, tickTop, 1, tickBottom - tickTop, "#adba9c7d");
  ctx.font = "10px monospace";
  for (let depth = firstTick; surface + depth * scale < tickBottom; depth += step) {
    const y = surface + depth * scale;
    const text = String(depth);
    rect(9, y, 6, 1, "#cfdbba");
    rect(16, y - 6, 8 + text.length * 6, 12, "#1b2926");
    ctx.fillStyle = "#edf0dd";
    ctx.fillText(text, 20, Math.round(y) + 3);
  }
}

function drawRarityBands(surface, scale, origin) {
  const tiers = [
    { blocks: 8, label: "Incomum", color: "#f1ce80" },
    { blocks: 12, label: "Rara", color: "#83d9dc" },
    { blocks: 16, label: "Épica", color: "#d4a9e9" }
  ];
  ctx.font = "10px monospace";
  for (const { blocks, label, color } of tiers) {
    const y = surface + (origin + blocks) * scale;
    if (y < overlayBottom + 24 || y > height - 14) continue;
    for (let x = 26; x < width - 15; x += 10) rect(x, y, 4, 1, color);
    const text = `${label} +${blocks}`;
    const textWidth = Math.ceil(ctx.measureText(text).width);
    rect(width - textWidth - 20, y - 7, textWidth + 8, 15, "#1b2926");
    ctx.fillStyle = color;
    ctx.fillText(text, width - textWidth - 16, Math.round(y) + 4);
  }
}

// Faixa logo acima da hotbar (as etiquetas do duelo ficam no alto); sobe para baixo do HUD se o minerador estiver ali.
function drawBanner(time, ownFoot) {
  if (!banner) return false;
  const age = time - banner.at;
  if (age > 1500) {
    banner = null;
    return false;
  }
  ctx.font = "bold 12px monospace";
  const w = Math.ceil(ctx.measureText(banner.text).width) + 20;
  const x = Math.round((width - w) / 2);
  const low = hotbarLayout().top - 34;
  const base = ownFoot > low - 40 && ownFoot - 40 < low + 24 ? Math.min(height * .45, overlayBottom + 10) : low;
  const y = Math.round(base) - (age < 150 ? Math.round((150 - age) / 15) : 0);
  ctx.globalAlpha = Math.min(1, age / 150, (1500 - age) / 300);
  rect(x - 2, y - 2, w + 4, 24, "#14100c");
  rect(x, y, w, 20, "#3d3226");
  rect(x, y, w, 2, "#6b5a44");
  ctx.fillStyle = "#ffe08a";
  ctx.fillText(banner.text, x + 10, y + 14);
  ctx.globalAlpha = 1;
  return true;
}

// Tremor por trauma decrescente; soma de senos (suave e contínua), nunca ruído novo a cada quadro.
function applyShake(time, step) {
  trauma = Math.max(0, trauma - step * 1.3);
  const power = trauma * trauma;
  if (!power) {
    if (canvas.style.transform) canvas.style.transform = "";
    return;
  }
  const t = time / 1000;
  const x = 9 * power * (Math.sin(t * 43) * .6 + Math.sin(t * 71 + 1.7) * .4);
  const y = 7 * power * (Math.sin(t * 53 + .9) * .6 + Math.sin(t * 83 + 2.3) * .4);
  const turn = .7 * power * Math.sin(t * 37 + .4);
  canvas.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${turn.toFixed(2)}deg) scale(${(1 + .07 * power).toFixed(3)})`;
}

// ---------------------------------------------------------------- quadro
function render(time) {
  frame = 0;
  const elapsed = Math.max(0, Math.min(time - previousTime, 40));
  const step = elapsed / 1000;
  previousTime = time;
  const calm = motion.matches;
  if (calm) jobs.forEach((_, seat) => settleJob(seat));
  targets.forEach((_, seat) => advance(seat, time));
  drawn = targets.map((_, seat) => laneDepth(seat, time));

  const cameraPlayer = solo ? 0 : player;
  const near = solo ? drawn[0] : Math.min(...drawn);
  const far = solo ? drawn[0] : Math.max(...drawn);
  const focus = drawn[cameraPlayer] ?? 0;
  let settling = false;
  if (!cam || calm) cam = { near, far, focus };
  else {
    const pace = 1 - Math.exp(-elapsed / 110);
    for (const [key, value] of [["near", near], ["far", far], ["focus", focus]]) {
      cam[key] = Math.abs(value - cam[key]) < .01 ? value : cam[key] + (value - cam[key]) * pace;
      settling ||= cam[key] !== value;
    }
  }
  // Etiquetas de resposta ficam sobre a cabeça dos mineradores: reserva espaço abaixo do HUD.
  const top = Math.min(height * .72, Math.max(height * .26, overlayBottom + (tags ? 88 : 42)));
  const bottom = hotbarLayout().top - 8; // sempre acima da hotbar, para a câmera não pular quando ela aparece
  const anchor = Math.min(bottom, Math.max(top + 10, height * .49));
  const scale = Math.min(blockHeight, (bottom - top) / Math.max(1, cam.far - cam.near));
  const surface = Math.round(Math.min(bottom - cam.far * scale, Math.max(top - cam.near * scale, anchor - cam.focus * scale)));
  const spacing = width / (drawn.length + 1);
  const laneWidth = Math.max(30, Math.min(48, spacing - 14));
  const lanes = drawn.map((_, index) => Math.round(spacing * (index + 1)));
  const own = cameraPlayer;
  const swing = calm ? Infinity : time - swingAt;

  drawSky(surface, time);
  drawEarth(surface, scale, time);
  // Brilho de lava subindo do fundo nas camadas mais profundas.
  const bottomDepth = (height - surface) / scale;
  if (bottomDepth > 110) {
    const heat = ctx.createLinearGradient(0, height - 90, 0, height);
    heat.addColorStop(0, "transparent");
    heat.addColorStop(1, `rgba(255, 110, 30, ${Math.min(.4, (bottomDepth - 110) / 60).toFixed(2)})`);
    rect(0, height - 90, width, 90, heat);
  }
  if (guides) drawRarityBands(surface, scale, targets[cameraPlayer]);
  lanes.forEach((x, index) => drawLane(x, drawn[index], surface, scale, index, laneWidth, time));

  // Mina viva: poeira na luz, gotas pingando e um morcego de vez em quando no fundo.
  if (!calm) {
    lanes.forEach((x, index) => {
      const feet = surface + drawn[index] * scale;
      const shaft = feet - Math.max(surface, 0);
      if (shaft < 30) return;
      for (let speck = 0; speck < 5; speck++) {
        const sx = x - laneWidth / 2 + 4 + random(index, speck) * (laneWidth - 8) + Math.sin(time / 900 + speck) * 3;
        const sy = feet - ((random(speck, index) * shaft + time * .01 * (1 + speck % 3)) % shaft);
        rect(sx, sy, 1, 1, "#efe2c466");
      }
      const cycle = 3600 + index * 700;
      const t = (time % cycle) / 600;
      if (t < 1) rect(x + laneWidth / 2 - 4, Math.max(surface, feet - 6 * scale) + t * t * 3 * scale, 1, 2, "#86bde0");
    });
    if (bottomDepth > 50) {
      const phase = (time % 14000) / 14000;
      if (phase < .3) drawBat(-20 + phase / .3 * (width + 40), height * .66 + Math.sin(time / 180) * 6, time);
    }
  }

  for (const hit of breaks) {
    const x = lanes[hit.seat];
    const y = surface + hit.row * scale + scale / 2;
    if (x == null) continue;
    spawnBits(x, y, hit.info, 10, 1);
    collect(hit.seat, hit.info, x, y, time);
  }
  breaks.length = 0;

  let reacting = false;
  lanes.forEach((x, index) => {
    const job = jobs[index];
    const mood = moods[index];
    let pose = 0;
    if (index === own && swing < 380) pose = swing < 140 ? 1 : 2;
    else if (job && !job.cracked) {
      const progress = Math.max(0, time - job.start) / (blockTime(job.broken) - FALL) * STAGES;
      pose = progress % 1 < .5 ? 1 : 2;
    } else if (mood?.kind === "wrong" && time - mood.at < 3000) pose = 3;
    if (job?.chips) {
      job.chips = 0;
      spawnBits(x + 10, surface + (job.from + job.broken) * scale, laneBlock(index, job.from + job.broken), 2, .5);
    }
    let hop = 0;
    if (mood?.hopAt && mood.blocks && !calm) {
      const age = time - mood.hopAt;
      const big = mood.blocks >= 16;
      const length = big ? 760 : 380;
      if (age < length) hop = Math.abs(Math.sin(Math.PI * age / 380)) * (big ? 14 : 7);
      if (age < (big ? 1400 : length)) reacting = true;
      if (big && age < 1400) drawSparkles(x, surface + drawn[index] * scale - 30, time, index);
    }
    const foot = surface + drawn[index] * scale - Math.round(hop);
    const head = foot - MINER_HEIGHT - CUBE_EDGE;
    drawMiner(x, foot, index, pose);
    if (mood && !job && time - mood.at < 3000) {
      if (mood.kind === "wrong") drawBubble(x, head, "?");
      else if (mood.kind === "timeout") drawBubble(x, head, "Zzz");
      if (mood.kind === "wrong" || mood.kind === "timeout") reacting = true;
    }
    viewport.style.setProperty(`--miner-${index}-x`, `${(x * 100 / width).toFixed(2)}%`);
    viewport.style.setProperty(`--miner-${index}-y`, `${(head * 100 / height).toFixed(2)}%`);
  });
  if (!swingHit && swing >= 140) {
    swingHit = true;
    const depth = targets[own] ?? 0;
    spawnBits(lanes[own] + 22, surface + depth * scale, laneBlock(own, depth), 5);
  }
  drawParticles(step);
  drawFlyers(time);
  if (guides) drawRuler(surface, scale);
  drawHotbar(time);
  const bannerOn = drawBanner(time, surface + (drawn[own] ?? 0) * scale);
  applyShake(time, step);

  const busy = jobs.some(Boolean) || particles.length || flyers.length || trauma > 0 || swing < 380
    || bannerOn || settling || reacting || inventory.some(slot => slot.bump > time);
  if (busy && !calm) frame = requestAnimationFrame(render);
  else if (!calm && !document.hidden) idleTimer = setTimeout(tick, IDLE_MS);
  else if (reacting) idleTimer = setTimeout(tick, 600);
}

function tick() {
  idleTimer = 0;
  refresh();
}

function refresh() {
  if (frame) return;
  clearTimeout(idleTimer);
  idleTimer = 0;
  previousTime = performance.now();
  frame = requestAnimationFrame(render);
}

export function setMineDepths(depths, options = {}) {
  const nextSolo = options.solo ?? true;
  const nextGuides = options.guides ?? false;
  const nextTags = options.tags ?? false;
  const nextPlayer = Math.max(0, Math.min(depths.length - 1, options.player ?? 0));
  const changedSeats = depths.length !== targets.length;
  if (initialized && nextSolo === solo && nextGuides === guides && nextTags === tags && nextPlayer === player
      && !changedSeats && depths.every((depth, index) => depth === targets[index])) return;

  const previous = targets;
  const reset = !initialized || nextSolo !== solo || changedSeats
    || depths.some((depth, index) => depth < previous[index] || depth - previous[index] > MAX_GAIN);
  solo = nextSolo;
  guides = nextGuides;
  tags = nextTags;
  player = nextPlayer;
  targets = [...depths];
  if (depths.every(depth => depth === 0)) inventory.length = 0;

  if (reset) {
    // Primeira tela, recarga ou troca de assentos: estado final na hora, mas quem cresceu ainda recebe filao:dug.
    initialized = true;
    jobs = [];
    drawn = [...depths];
    cam = null;
    particles.length = 0;
    flyers.length = 0;
    breaks.length = 0;
    const grown = depths.map((depth, seat) => depth - (previous[seat] ?? 0)).map((gain, seat) => gain > 0 ? seat : -1).filter(seat => seat >= 0);
    queueMicrotask(() => grown.forEach(seat => emit("dug", { seat, self: isSelf(seat), total: targets[seat] - (previous[seat] ?? 0) })));
  } else {
    const now = performance.now();
    depths.forEach((depth, seat) => {
      const gain = depth - previous[seat];
      if (gain <= 0) return;
      if (jobs[seat]) jobs[seat].total += gain;
      else jobs[seat] = { from: previous[seat], total: gain, broken: 0, start: now, cracked: false, hits: 0, chips: 0 };
    });
    // Movimento reduzido: emite tudo depois que game.js terminar de montar a revelação.
    if (motion.matches) queueMicrotask(() => jobs.forEach((_, seat) => settleJob(seat)));
  }
  refresh();
}

const observer = new ResizeObserver(entries => {
  for (const entry of entries) {
    if (entry.target !== canvas) continue;
    const size = entry.contentRect;
    if (size.width <= 0 || size.height <= 0) continue;
    width = Math.max(240, Math.min(480, Math.round(size.width)));
    height = Math.round(size.height * width / size.width);
    canvas.width = width;
    canvas.height = height;
    ctx.imageSmoothingEnabled = false;
  }
  if (canvas.clientWidth > 0) {
    overlayBottom = Math.max(...[hud, reward]
      .filter(element => !element.hidden)
      .map(element => element.offsetTop + element.offsetHeight), 0) * width / canvas.clientWidth;
  }
  refresh();
});
observer.observe(canvas);
observer.observe(hud);
observer.observe(reward);
motion.addEventListener("change", refresh);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    // Aba oculta não anima: termina as escavações para ninguém ficar esperando.
    jobs.forEach((_, seat) => settleJob(seat));
    clearTimeout(idleTimer);
    idleTimer = 0;
  } else refresh();
});
ctx.imageSmoothingEnabled = false;
refresh();

// Confete pixelado numa camada temporária sobre a página; ela some quando o último pedaço cai.
export function confetti(box) {
  if (motion.matches || confettiLayer) return;
  const unit = 3;
  const layer = confettiLayer = document.createElement("canvas");
  layer.className = "confetti";
  layer.setAttribute("aria-hidden", "true");
  layer.width = Math.ceil(innerWidth / unit);
  layer.height = Math.ceil(innerHeight / unit);
  document.body.append(layer);
  const paint = layer.getContext("2d");
  const originX = (box ? box.left + box.width / 2 : innerWidth / 2) / unit;
  const originY = (box ? box.top + box.height / 2 : innerHeight / 3) / unit;
  const bits = Array.from({ length: 110 }, (_, index) => {
    const angle = -Math.PI / 2 + (Math.random() - .5) * 2.4;
    const speed = 80 + Math.random() * 190;
    return {
      x: originX, y: originY, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      spin: 4 + Math.random() * 8, size: 1 + index % 2, color: confettiColors[index % confettiColors.length]
    };
  });
  const start = performance.now();
  let last = start;
  const step = now => {
    const dt = Math.max(0, Math.min(now - last, 40)) / 1000;
    const age = now - start;
    last = now;
    paint.clearRect(0, 0, layer.width, layer.height);
    paint.globalAlpha = Math.max(0, Math.min(1, (3200 - age) / 700));
    let visible = false;
    for (const bit of bits) {
      bit.vx *= 1 - 1.6 * dt;
      bit.vy = Math.min(bit.vy + 300 * dt, 70);
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      if (bit.y > layer.height) continue;
      visible = true;
      paint.fillStyle = bit.color;
      const tall = Math.round((bit.size + 1) * Math.abs(Math.cos(age / 1000 * bit.spin)));
      paint.fillRect(Math.round(bit.x), Math.round(bit.y), bit.size + 1, Math.max(1, tall));
    }
    if (visible && age < 3200) requestAnimationFrame(step);
    else {
      layer.remove();
      confettiLayer = null;
    }
  };
  requestAnimationFrame(step);
}

// Efeitos de jogo a partir dos eventos de game.js.
document.addEventListener("filao:answer", () => {
  if (motion.matches) return;
  swingAt = performance.now();
  swingHit = false;
  refresh();
});
document.addEventListener("filao:result", ({ detail }) => {
  lastResult = detail;
  const now = performance.now();
  moods = (detail.results ?? []).map(({ kind, blocks }) => ({ kind, blocks, at: now, hopAt: 0 }));
  refresh();
});
document.addEventListener("filao:finish", ({ detail }) => {
  if (detail.mode === "duel" ? detail.won && !detail.tie : detail.goal != null && detail.depth > detail.goal) confetti();
});
document.addEventListener("filao:record", () => confetti());
