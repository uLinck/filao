const canvas = document.querySelector("#shaft");
const ctx = canvas.getContext("2d");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const colors = ["#b9ed79", "#8ee8ef"];
const terrain = [
  { from: 0, name: "Superfície", rock: ["#795038", "#895c3e", "#986945", "#613e2c"] },
  { from: 6, name: "Cascalho", rock: ["#655a49", "#6c6351", "#514d40", "#756958"] },
  { from: 19, name: "Pedra", rock: ["#4e5250", "#575d56", "#444c49", "#64695f"] },
  { from: 45, name: "Ardósia", rock: ["#3e404b", "#454953", "#363841", "#515661"] },
  { from: 82, name: "Basalto", rock: ["#3b343c", "#4d414a", "#322d34", "#56474e"] },
  { from: 120, name: "Magma", rock: ["#543035", "#65373b", "#48292c", "#733f3c"] }
];
const oreColors = [null, "#c1a16f", "#8eb084", "#7cc1af", "#b08dd5", "#e89262"];
const width = 480;
const ground = 81;
const lanes = [158, 322];
let height = 344;
let drawn = [0, 0];
let targets = [0, 0];
let viewTop = 0;
let viewScale = 1;
let frame = 0;
let previousTime = 0;

function rect(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h));
}

function random(x, y) {
  const result = Math.imul(x + 109, 0x27d4eb2d) ^ Math.imul(y + 307, 0x9e3779b1);
  return ((result ^ (result >>> 15)) >>> 0) / 4294967296;
}

function stratum(depth) {
  for (let index = terrain.length - 1; index > 0; index--) {
    if (depth >= terrain[index].from) return index;
  }
  return 0;
}

export function layerName(depth) {
  return terrain[stratum(depth)].name;
}

function mountain(points, offset, color) {
  const block = 8;
  for (let x = 0; x < width; x += block) {
    const segment = Math.min(points.length - 2, Math.floor(x / 48));
    const part = (x - segment * 48) / 48;
    const top = offset + points[segment] * (1 - part) + points[segment + 1] * part;
    const y = Math.round(top / 4) * 4;
    rect(x, y, block, ground - y, color);
  }
}

function tree(x, y, size) {
  rect(x - 2, y - size * 5, 5, size * 5, "#795539");
  rect(x + 1, y - size * 5, 2, size * 5, "#553e2c");
  rect(x - size * 2, y - size * 5, size * 4, size * 2, "#42633a");
  rect(x - size * 1.5, y - size * 6, size * 3, size * 2, "#5c8443");
  rect(x - size, y - size * 7, size * 2, size * 2, "#78a34f");
  rect(x + size * .6, y - size * 4, size * 1.3, size, "#375636");
}

function drawSky() {
  rect(0, 0, width, ground, "#79bbce");
  rect(0, 37, width, ground - 37, "#a0ccd0");
  rect(61, 11, 26, 26, "#fae9ac");
  rect(61, 11, 26, 4, "#fff3cc");
  rect(146, 17, 60, 8, "#e4eee4");
  rect(157, 12, 29, 7, "#e4eee4");
  rect(345, 10, 47, 7, "#e4eee4");
  rect(361, 6, 21, 6, "#e4eee4");
  mountain([46, 39, 52, 37, 32, 51, 57, 37, 28, 43, 39], 0, "#6e9a8b");
  mountain([20, 31, 15, 20, 41, 46, 25, 19, 34, 28, 13], 31, "#547a59");
  tree(48, 79, 6);
  tree(73, 79, 4);
  tree(393, 79, 6);
  tree(419, 79, 8);
  tree(446, 79, 5);
  for (let x = 0; x < width; x += 8) {
    const grass = random(x, 1);
    rect(x, ground - grass * 3, 8, 6, grass > .55 ? "#9bb855" : "#668b42");
    if (grass > .8) rect(x + 2, ground - 6, 2, 6, "#bdcf64");
  }
}

function mineral(x, y, tint, scale, seed) {
  const step = Math.max(1, Math.round(scale / 7));
  const size = step * 2;
  rect(x, y + step, size + step, size, tint);
  rect(x + step, y, size, size, tint);
  rect(x + step, y, step, step, "#d1d8a9");
  if (seed > .96) rect(x + size * 2, y + size, size, size, tint);
}

function drawEarth(worldY, block) {
  const first = Math.max(0, Math.floor((viewTop - ground) / block));
  const last = Math.ceil((viewTop + height - ground) / block);
  const tileWidth = 17;
  for (let row = first; row <= last; row++) {
    const y = worldY + row * block;
    for (let col = 0; col <= width / tileWidth; col++) {
      const depth = Math.max(0, row + Math.floor(3 * random(col, 4)));
      const index = stratum(depth);
      const rock = terrain[index].rock;
      const value = random(col, row);
      const x = col * tileWidth;
      rect(x, y, tileWidth, Math.ceil(block), rock[Math.floor(value * rock.length)]);
      if (value > .32) rect(x + 2, y + block * .26, 4 + value * 5, 2, rock[3]);
      if (value < .35 && block > 4) rect(x + 8, y + block * .62, 3, 2, rock[0]);
      if (value > .925 && index) mineral(x + 5, y + block * .2, oreColors[index], block, value);
    }
  }
}

function miner(x, y, index) {
  const tint = colors[index];
  const left = x - 11;
  const top = y - 28;
  rect(left - 2, top - 1, 24, 29, "#161a17");
  rect(left + 3, top, 15, 4, tint);
  rect(left, top + 4, 22, 5, tint);
  rect(left + 13, top + 3, 5, 5, "#fff6b8");
  rect(left + 4, top + 9, 14, 8, "#be9874");
  rect(left + 11, top + 10, 5, 2, "#242a24");
  rect(left + 1, top + 17, 20, 5, tint);
  rect(left + 4, top + 17, 4, 7, "#526343");
  rect(left + 14, top + 17, 4, 7, "#526343");
  rect(left + 3, top + 23, 7, 5, "#a0a38b");
  rect(left + 13, top + 23, 7, 5, "#a0a38b");
}

function drawLane(x, depth, block, index, y) {
  const end = y + depth * block;
  const mouth = y + 3;
  if (depth > 0) {
    rect(x - 19, mouth, 39, Math.max(0, end - mouth + 4), "#232925");
    rect(x - 19, mouth, 3, Math.max(0, end - mouth + 4), "#30372b");
    rect(x + 16, mouth, 3, Math.max(0, end - mouth + 4), "#181e1a");
    rect(x - 12, mouth, 2, Math.max(0, end - mouth), "#6e5840");
    rect(x + 10, mouth, 2, Math.max(0, end - mouth), "#6e5840");
    const firstRung = Math.max(0, Math.floor((viewTop - ground) / 10));
    for (let rung = firstRung; mouth + rung * 10 < end; rung++) {
      rect(x - 12, mouth + rung * 10, 24, 2, "#6e5840");
      if (rung % 5 === 2 && mouth + rung * 10 + 8 < end) {
        const lampY = mouth + rung * 10 + 1;
        rect(x + 12, lampY + 1, 2, 7, "#a46d40");
        rect(x + 11, lampY, 4, 4, "#f5bb56");
        rect(x + 12, lampY - 1, 2, 3, "#fceaa2");
      }
    }
    rect(x - 17, end + 2, 34, 2, colors[index]);
  }
  rect(x - 26, y - 5, 52, 5, "#a68b5d");
  rect(x - 23, y, 5, 7, "#846a46");
  rect(x + 18, y, 5, 7, "#846a46");
  if (Math.abs(targets[index] - depth) > .4) {
    for (let speck = 0; speck < 8; speck++) {
      const seed = random(speck, Math.floor(depth));
      rect(x + (seed - .5) * 53, end - 6 - random(speck, 8) * 26, 2, 2, colors[index]);
    }
  }
  miner(x, end, index);
}

function drawRuler(y, block) {
  rect(20, Math.max(0, y + 8), 1, height - Math.max(0, y + 8), "#9cab8c");
  ctx.font = "10px monospace";
  const firstTick = Math.max(0, Math.ceil((viewTop - ground) / (block * 10)) * 10);
  for (let depth = firstTick; y + depth * block < height; depth += 10) {
    const tick = y + depth * block + 8;
    rect(20, tick, 9, 1, "#b5bf9e");
    ctx.fillStyle = "#e0e4cd";
    ctx.fillText(String(depth).padStart(2, "0"), 34, tick + 4);
  }
}

function render(time) {
  frame = 0;
  const pace = motion.matches ? 1 : Math.min(1, 1 - Math.exp(-Math.min(time - previousTime, 35) / 175));
  previousTime = time;
  drawn = drawn.map((value, index) => Math.abs(value - targets[index]) < .03
    ? targets[index] : value + (targets[index] - value) * pace);
  const deepest = Math.max(...drawn);
  const shallowest = Math.min(...drawn);
  const preferredScale = Math.min(9, Math.max(1.25, (height - 112) / Math.max(1, deepest - shallowest)));
  const scroll = Math.max(0, ground + deepest * preferredScale - height + 42);
  viewScale = Math.abs(viewScale - preferredScale) < .03 ? preferredScale : viewScale + (preferredScale - viewScale) * pace;
  viewTop = Math.abs(viewTop - scroll) < .5 ? scroll : viewTop + (scroll - viewTop) * pace;
  const y = ground - viewTop;
  rect(0, 0, width, height, "#283e39");
  if (y > 0) {
    ctx.save();
    ctx.translate(0, -Math.floor(viewTop));
    drawSky();
    ctx.restore();
  }
  drawEarth(y, viewScale);
  if (y > 0) rect(0, y, width, 3, "#8db64e");
  lanes.forEach((x, index) => drawLane(x, drawn[index], viewScale, index, y));
  drawRuler(y, viewScale);
  if (drawn.some((value, index) => value !== targets[index]) || viewScale !== preferredScale || viewTop !== scroll) {
    frame = requestAnimationFrame(render);
  }
}

function refresh() {
  if (!frame) {
    previousTime = performance.now();
    frame = requestAnimationFrame(render);
  }
}

export function setMineDepths(depths) {
  if (depths.some((depth, index) => depth !== targets[index])) {
    targets = depths;
    refresh();
  }
}

new ResizeObserver(([entry]) => {
  const size = entry.contentRect;
  if (size.width <= 0) return;
  height = Math.round(size.height * width / size.width);
  canvas.width = width;
  canvas.height = height;
  refresh();
}).observe(canvas);
