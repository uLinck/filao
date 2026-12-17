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
const terrain = [
  { from: 0, name: "Superfície", rock: ["#684837", "#75513d", "#80573e", "#5a3a30"], ore: "#dfad78" },
  { from: 6, name: "Cascalho", rock: ["#635448", "#6b5d4d", "#756555", "#51443e"], ore: "#e1bb75" },
  { from: 19, name: "Pedra", rock: ["#4f5550", "#5a6059", "#626762", "#404945"], ore: "#a0d599" },
  { from: 45, name: "Ardósia", rock: ["#404852", "#46515a", "#515d66", "#343c46"], ore: "#82cfba" },
  { from: 82, name: "Basalto", rock: ["#464052", "#4d465a", "#574d62", "#393447"], ore: "#bf9be4" },
  { from: 120, name: "Magma", rock: ["#53383a", "#603d3e", "#6a4746", "#462c33"], ore: "#f0a073" }
];

const blockHeight = 14;
const blockWidth = 22;

let width = canvas.width;
let height = canvas.height;
let overlayBottom = 0;
let drawn = [0];
let targets = [0];
let solo = true;
let guides = false;
let tags = false;
let player = 0;
let frame = 0;
let previousTime = 0;
let particles = [];
let debris = [];
let trauma = 0;
let swingAt = -Infinity;
let swingHit = true;
let confettiLayer = null;

function rect(x, y, w, h, color) {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  const left = Math.floor(x);
  const top = Math.floor(y);
  ctx.fillRect(left, top, Math.ceil(x + w) - left, Math.ceil(y + h) - top);
}

function random(x, y) {
  const result = Math.imul(x + 109, 0x27d4eb2d) ^ Math.imul(y + 307, 0x9e3779b1);
  return ((result ^ (result >>> 15)) >>> 0) / 4294967296;
}

function stratum(depth) {
  for (let index = terrain.length - 1; index > 0; index--) {
    if (depth >= terrain[index].from) return terrain[index];
  }
  return terrain[0];
}

export function layerName(depth) {
  return stratum(depth).name;
}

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
  rect(x - 2, surface - size * 4, 5, size * 4, "#4d3e35");
  for (let tier = 0; tier < 4; tier++) {
    const spread = (tier + 1) * size * .65;
    const y = surface - size * (6 - tier);
    rect(x - spread, y, spread * 2 + 1, size + 1, "#304e43");
    rect(x - spread, y, spread + 1, size - 1, "#42705a");
  }
}

function drawSky(surface) {
  if (surface < 0) return;
  const sky = ctx.createLinearGradient(0, surface - height * .7, 0, surface);
  sky.addColorStop(0, "#4d8094");
  sky.addColorStop(.65, "#8fb8b9");
  sky.addColorStop(1, "#ddc696");
  rect(0, 0, width, surface, sky);

  const sunX = Math.floor(width * .19);
  const sunY = surface - height * .48;
  rect(sunX + 4, sunY, 20, 28, "#f7dda0");
  rect(sunX, sunY + 4, 28, 20, "#f7dda0");
  rect(sunX + 4, sunY + 2, 20, 4, "#fff0c2");

  cloud(width * .65, surface - height * .47, 57, "#d4ddd0");
  cloud(width * .34, surface - height * .37, 44, "#c3d3c7");
  cloud(width * .10, surface - height * .30, 39, "#d9d9bf");
  mountain(surface, [77, 127, 106, 53, 91, 114, 85, 129, 72], "#6c878d");
  mountain(surface, [46, 62, 29, 55, 43, 22, 46, 71, 40], "#476d67");

  tree(width * .06, surface, 8);
  tree(width * .15, surface, 6);
  tree(width * .25, surface, 5);
  tree(width * .78, surface, 5);
  tree(width * .87, surface, 8);
  tree(width * .96, surface, 6);
}

function mineral(x, y, tint) {
  rect(x + 2, y, 4, 3, tint);
  rect(x, y + 3, 7, 4, tint);
  rect(x + 2, y + 1, 2, 3, "#fff2be");
  rect(x + 7, y + 7, 3, 2, tint);
  rect(x - 3, y + 8, 2, 2, tint);
}

function drawEarth(surface, scale) {
  const firstRow = Math.max(0, Math.floor(-surface / blockHeight));
  const lastRow = Math.ceil((height - surface) / blockHeight);
  for (let row = firstRow; row < lastRow; row++) {
    const top = surface + row * blockHeight;
    const offset = row % 2 ? blockWidth / 2 : 0;
    for (let col = -1; col * blockWidth + offset < width; col++) {
      const x = col * blockWidth + offset;
      const { rock, ore } = stratum((row * blockHeight) / scale + 2 * random(col, 4));
      const texture = random(col, row);
      rect(x, top, blockWidth, blockHeight, rock[Math.floor(texture * rock.length)]);
      rect(x, top + blockHeight - 1, blockWidth, 1, rock[3]);
      if (texture > .27) rect(x + 2, top + 2, 8, 1, rock[2]);
      if (texture < .72) rect(x + 12, top + 8, 5, 2, rock[3]);
      if (texture > .93) mineral(x + 8, top + 3, ore);
    }
  }
  if (surface < 0) return;
  for (let x = 0; x < width; x += 8) {
    const grass = random(x, 1);
    rect(x, surface - 3, 8, 5, grass > .55 ? "#91aa5c" : "#6f9254");
    if (grass > .8) rect(x + 2, surface - 7, 2, 5, "#b6c870");
  }
}

function glow(x, y, radius, color) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, color);
  light.addColorStop(1, "transparent");
  rect(x - radius, y - radius, radius * 2, radius * 2, light);
}

function drawGallery(x, floor, direction, span, laneWidth) {
  const left = direction < 0 ? x - laneWidth / 2 - span : x + laneWidth / 2;
  const outer = direction < 0 ? left : left + span - 6;
  rect(left, floor - 21, span, 21, "#202824");
  rect(left, floor - 24, span - 2, 4, "#252d27");
  rect(left, floor - 3, span, 3, "#393c31");
  rect(outer, floor - 20, 6, 17, "#333831");
  const beam = direction < 0 ? left + span - 11 : left + 7;
  rect(beam, floor - 22, 4, 19, "#745842");
  rect(beam - 3, floor - 22, 10, 3, "#8b6c4c");
  glow(beam + 2, floor - 13, 16, "#f5ae5570");
  rect(beam + 1, floor - 15, 3, 5, "#ffdb8a");
}

function drawLane(x, depth, surface, scale, index, spacing) {
  const laneWidth = Math.min(56, spacing - 14);
  const end = surface + depth * scale;
  const left = x - laneWidth / 2;
  const opening = surface - 1;
  if (depth > 0) {
    const galleryStep = 12 * Math.max(1, Math.ceil(32 / (scale * 12)));
    const firstGallery = Math.max(galleryStep, Math.ceil((-surface - 6) / (scale * galleryStep)) * galleryStep);
    for (let level = firstGallery; level <= depth; level += galleryStep) {
      const floor = surface + level * scale;
      if (floor - 24 > height) break;
      const direction = (level / galleryStep + index) % 2 ? -1 : 1;
      const neighbor = index + direction;
      const edgeDistance = direction < 0 ? x : width - x;
      const available = neighbor >= 0 && neighbor < drawn.length
        ? spacing - laneWidth - 4 : edgeDistance - laneWidth / 2 - 4;
      const span = Math.min(available, 37 + Math.round(random(index, level) * 43));
      if (span >= 18) drawGallery(x, floor, direction, span, laneWidth);
    }

    rect(left, opening, laneWidth, end - opening + 2, "#192721");
    rect(left, opening, 5, end - opening + 2, "#32382e");
    rect(left + laneWidth - 4, opening, 4, end - opening + 2, "#121c18");
    const ladderWidth = Math.min(30, laneWidth - 12);
    const ladderLeft = x - ladderWidth / 2;
    rect(ladderLeft, opening, 2, end - opening, "#745640");
    rect(ladderLeft + ladderWidth - 2, opening, 2, end - opening, "#745640");

    const firstRung = Math.max(0, Math.floor(-opening / 13));
    for (let rung = firstRung; opening + rung * 13 < Math.min(end, height + 13); rung++) {
      const y = opening + rung * 13;
      rect(ladderLeft, y, ladderWidth, 2, "#81644a");
      if (rung % 5 === 3 && y + 8 < end) {
        const lamp = x + laneWidth / 2 - 7;
        glow(lamp + 1, y + 3, 17, "#ffb95c63");
        rect(lamp, y, 4, 6, "#d9954d");
        rect(lamp + 1, y, 2, 4, "#fbe4a0");
      }
    }
    rect(left + 4, end + 2, laneWidth - 8, 2, colors[index]);
  }

  if (surface >= -12) {
    rect(left - 4, surface - 4, laneWidth + 8, 4, "#aa885a");
    rect(left - 3, surface, 5, 8, "#77573e");
    rect(left + laneWidth - 2, surface, 5, 8, "#77573e");
  }
}

function drawMiner(x, foot, index, pose) {
  const tint = colors[index];
  const top = foot - 35;
  const lit = solo || index === player;
  glow(x + 8, top + 9, lit ? 46 : 31, lit ? "#ffdd9670" : "#ffdd963d");
  rect(x - 12, foot + 1, 24, 3, "#17231d");
  rect(x - 10, top + 3, 21, 9, "#213029");
  rect(x - 8, top, 17, 5, tint);
  rect(x - 12, top + 5, 24, 5, tint);
  rect(x - 8, top + 10, 16, 10, "#c18a65");
  rect(x - 8, top + 10, 4, 10, "#926149");
  rect(x + 3, top + 12, 3, 3, "#2b3023");
  rect(x + 5, top + 4, 5, 5, "#fff2b6");
  rect(x - 10, top + 20, 21, 9, tint);
  rect(x - 12, top + 22, 5, 9, "#baa16e");
  rect(x - 5, top + 20, 4, 9, "#435647");
  rect(x + 4, top + 20, 4, 9, "#435647");
  rect(x - 8, top + 29, 16, 5, "#3f5144");
  rect(x - 9, foot - 3, 8, 4, "#292e29");
  rect(x + 2, foot - 3, 8, 4, "#292e29");
  if (pose === 1) { // picareta erguida
    rect(x + 9, top + 11, 5, 5, "#c18a65");
    rect(x + 12, top - 5, 3, 17, "#8b694d");
    rect(x + 6, top - 7, 13, 3, "#d7dcd1");
    rect(x + 17, top - 5, 3, 4, "#a0aea5");
  } else if (pose === 2) { // golpe no chão
    rect(x + 11, top + 22, 5, 5, "#c18a65");
    rect(x + 15, top + 23, 8, 3, "#8b694d");
    rect(x + 21, top + 20, 3, 12, "#d7dcd1");
    rect(x + 23, top + 30, 3, 4, "#a0aea5");
  } else {
    rect(x + 11, top + 23, 5, 5, "#c18a65");
    rect(x + 15, top + 16, 3, 14, "#8b694d");
    rect(x + 12, top + 16, 12, 3, "#d7dcd1");
    rect(x + 22, top + 18, 3, 4, "#a0aea5");
  }
}

function spawnDebris(x, foot, from, gain, count) {
  for (let piece = 0; piece < count; piece++) {
    const { rock, ore } = stratum(from + Math.random() * gain);
    particles.push({
      x: x + (Math.random() - .5) * 26,
      y: foot - Math.random() * 8,
      vx: (Math.random() - .5) * 230,
      vy: -60 - Math.random() * 200,
      size: 3 + Math.floor(Math.random() * 3),
      color: Math.random() < .18 ? ore : rock[Math.floor(Math.random() * 3)],
      life: .55 + Math.random() * .6
    });
  }
}

function drawDebris(step) {
  particles = particles.filter(piece => (piece.life -= step) > 0 && piece.y < height + 10);
  for (const piece of particles) {
    piece.vy += 900 * step;
    piece.x += piece.vx * step;
    piece.y += piece.vy * step;
    ctx.globalAlpha = Math.min(1, piece.life * 4);
    // Sombra e brilho de 1 px destacam o pedaço sobre a rocha da mesma cor.
    rect(piece.x + 1, piece.y + 1, piece.size, piece.size, "#0000008c");
    rect(piece.x, piece.y, piece.size, piece.size, piece.color);
    rect(piece.x, piece.y, piece.size, 1, "#ffffff59");
  }
  ctx.globalAlpha = 1;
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

function drawSparks(x, foot, index) {
  const distance = targets[index] - drawn[index];
  if (motion.matches || distance <= .1) return;
  const seed = Math.floor(drawn[index] * 2);
  const tint = colors[index];
  for (let speck = 0; speck < 9; speck++) {
    const spread = (random(speck, seed) - .5) * 65;
    const y = foot + 4 - random(speck + 9, seed) * 38;
    rect(x + spread, y, speck % 3 === 0 ? 3 : 2, 2, speck % 2 ? tint : "#edbd82");
  }
}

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

function render(time) {
  frame = 0;
  const elapsed = Math.max(0, Math.min(time - previousTime, 40));
  const pace = 1 - Math.exp(-elapsed / 125);
  const step = elapsed / 1000;
  previousTime = time;
  drawn = drawn.map((value, index) => motion.matches || Math.abs(value - targets[index]) < .04
    ? targets[index] : value + (targets[index] - value) * pace);

  const near = solo ? drawn[0] : Math.min(...drawn);
  const far = solo ? drawn[0] : Math.max(...drawn);
  const cameraPlayer = solo ? 0 : player;
  // Etiquetas de resposta ficam sobre a cabeça dos mineradores: reserva espaço abaixo do HUD.
  const top = Math.min(height * .72, Math.max(height * .26, overlayBottom + (tags ? 88 : 42)));
  const bottom = height - 25;
  const anchor = Math.min(bottom, Math.max(top + 10, height * .49));
  const scale = Math.min(blockHeight, (bottom - top) / Math.max(1, far - near));
  const surface = Math.min(bottom - far * scale, Math.max(top - near * scale, anchor - drawn[cameraPlayer] * scale));
  const spacing = width / (drawn.length + 1);
  const lanes = drawn.map((_, index) => spacing * (index + 1));
  const own = solo ? 0 : player;
  const swing = motion.matches ? Infinity : time - swingAt;

  drawSky(surface);
  drawEarth(surface, scale);
  if (guides) drawRarityBands(surface, scale, targets[cameraPlayer]);
  lanes.forEach((x, index) => drawLane(x, drawn[index], surface, scale, index, spacing));
  lanes.forEach((x, index) => {
    const foot = surface + drawn[index] * scale;
    const digging = !motion.matches && targets[index] - drawn[index] > .1;
    const pose = index === own && swing < 380 ? (swing < 140 ? 1 : 2) : digging ? 1 + Math.floor(time / 110) % 2 : 0;
    drawMiner(x, foot, index, pose);
    drawSparks(x, foot, index);
    // Os detritos saem dos pés do minerador aos poucos enquanto ele desce.
    const burst = debris[index];
    if (burst?.left > 0) {
      const count = Math.ceil(burst.left / 4);
      burst.left -= count;
      spawnDebris(x, foot, burst.from, burst.gain, count);
    }
    viewport.style.setProperty(`--miner-${index}-x`, `${(x * 100 / width).toFixed(2)}%`);
    viewport.style.setProperty(`--miner-${index}-y`, `${((foot - 36) * 100 / height).toFixed(2)}%`);
  });
  if (!swingHit && swing >= 140) {
    swingHit = true;
    spawnDebris(lanes[own] + 22, surface + drawn[own] * scale, targets[own], 1, 5);
  }
  drawDebris(step);
  if (guides) drawRuler(surface, scale);
  applyShake(time, step);
  if (lanes.some((_, index) => drawn[index] !== targets[index] || debris[index]?.left > 0)
      || particles.length || trauma > 0 || swing < 380) {
    frame = requestAnimationFrame(render);
  }
}

function refresh() {
  if (frame) return;
  previousTime = performance.now();
  frame = requestAnimationFrame(render);
}

export function setMineDepths(depths, options = {}) {
  const nextSolo = options.solo ?? true;
  const nextGuides = options.guides ?? false;
  const nextTags = options.tags ?? false;
  const nextPlayer = Math.max(0, Math.min(depths.length - 1, options.player ?? 0));
  const changedSeats = depths.length !== targets.length;
  if (nextSolo === solo && nextGuides === guides && nextTags === tags && nextPlayer === player
      && !changedSeats && depths.every((depth, index) => depth === targets[index])) return;

  if (nextSolo !== solo || changedSeats || depths.some((depth, index) => depth < targets[index])) {
    drawn = [...depths];
    debris = [];
    particles = [];
  } else if (!motion.matches) {
    depths.forEach((depth, index) => {
      const gain = depth - targets[index];
      if (gain > 0) debris[index] = { from: targets[index], gain, left: Math.min(36, 6 + Math.round(gain * 1.2)) };
    });
  }
  targets = [...depths];
  solo = nextSolo;
  guides = nextGuides;
  tags = nextTags;
  player = nextPlayer;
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
  if (motion.matches || !detail.blocks) return;
  trauma = Math.min(1, trauma + (rattle[detail.rarity] ?? rattle.comum));
  refresh();
  if (detail.rarity === "lendaria") confetti((reward.hidden ? canvas : reward).getBoundingClientRect());
});
document.addEventListener("filao:finish", ({ detail }) => {
  if (detail.mode === "duel" ? detail.won && !detail.tie : detail.goal != null && detail.depth > detail.goal) confetti();
});
document.addEventListener("filao:record", () => confetti());
