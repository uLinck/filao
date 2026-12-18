// Trilha e efeitos sonoros do Filão. Ouve os eventos "filao:*" disparados por game.js.
// Tudo é sintetizado com Web Audio; o AudioContext só nasce no primeiro gesto do usuário.

export const DEFAULTS = Object.freeze({ music: true, musicVolume: 0.5, sfx: true, sfxVolume: 0.8 });
const clamp01 = value => Math.min(1, Math.max(0, value));

export function readSettings(saved) {
  const settings = { ...DEFAULTS };
  if (saved && typeof saved === "object") {
    for (const key of ["music", "sfx"]) if (typeof saved[key] === "boolean") settings[key] = saved[key];
    for (const key of ["musicVolume", "sfxVolume"]) if (Number.isFinite(saved[key])) settings[key] = clamp01(saved[key]);
  }
  return settings;
}

// Slider 0..1 vira ganho pela curva quadrática; desligado ou 0 = mudo.
export const sliderGain = (value, on = true) => on ? clamp01(value) ** 2 : 0;

// Ré dórico (as notas de dó maior). Graus contam a partir de D3.
const SCALE = [0, 2, 3, 5, 7, 9, 10];
export const scaleNote = degree => 50 + 12 * Math.floor(degree / 7) + SCALE[((degree % 7) + 7) % 7];
export const chordNotes = (degree, size = 4) => Array.from({ length: size }, (_, index) => scaleNote(degree + 2 * index));
// Tríade empilhada em oitavas: 0 fundamental, 1 terça, 2 quinta, 3 oitava…
export const triadNote = (degree, index) => scaleNote(degree + 2 * (index % 3)) + 12 * Math.floor(index / 3);
// Stingers soam sobre o acorde maior mais próximo (Rém → Fá, Lám → Dó) para nunca brigar com a trilha.
export const brightDegree = degree => [2, 3, 6].includes(((degree % 7) + 7) % 7) ? degree : degree + 2;

export const STINGERS = Object.freeze({ comum: [0], incomum: [0, 2], rara: [0, 1, 2], epica: [0, 1, 2, 3], lendaria: [0, 1, 2, 3] });
export const stingerNotes = (rarity, degree = 0) => (STINGERS[rarity] ?? []).map(index => triadNote(brightDegree(degree), index) + 24);

// Erro e tempo esgotado tocam na hora; acertos esperam a escavação (filao:dug) para o stinger.
export function resultCue({ kind, rarity } = {}) {
  if (kind === "wrong" || kind === "timeout") return kind;
  return kind === "correct" && Object.hasOwn(STINGERS, rarity) ? rarity : "neutro";
}

// Cada raridade nova alcançada durante a escavação sobe um degrau.
export const RISES = Object.freeze(["incomum", "rara", "epica", "lendaria"]);

export function finishCue({ mode, depth = 0, won, tie, goal, record } = {}) {
  if (mode === "duel") return !won ? "gentle" : tie ? "tie" : "fanfare";
  if (record) return "fanfare";
  if (goal != null) return depth >= goal ? "fanfare" : "gentle";
  return depth >= 100 ? "fanfare" : "jingle";
}

// ---------------------------------------------------------------- navegador
const STORAGE_KEY = "filao.audio";
// Teto de vozes vivas: a música cede antes dos efeitos.
const MAX_VOICES = { music: 72, sfx: 160 };
const LOOKAHEAD = 0.12;
const MOODS = {
  calm: { bpm: 76, perc: 0, cutoff: 850, level: 1.4 },
  question: { bpm: 84, perc: 1, cutoff: 1300, level: 1.25 },
  urgent: { bpm: 92, perc: 1, cutoff: 2600, level: 1.4 },
  reveal: { bpm: 76, perc: 0, cutoff: 650, level: 0.85 }
};
// Cadeia de acordes (graus): i, III, IV, v, VII.
const NEXT = { 0: [2, 3, 6, 4], 2: [3, 6, 0], 3: [0, 6, 4, 2], 4: [2, 3, 0], 6: [0, 3, 2] };
const RHYTHMS = [[0, 6, 8, 12], [0, 4, 10], [2, 8, 11, 14], [0, 3, 6, 8], [4, 8, 12], [0, 8, 10], [0, 6, 12, 14], [2, 6, 10, 12], [0, 10]];

let settings = { ...DEFAULTS };
let ctx = null;
let bus = null;
let noiseBuffer = null;
let voices = 0;
let mood = "calm";
let timer = 0;
let nextTime = 0;
let step = 0;
let bpm = MOODS.calm.bpm;
let chord = 0;
let barsLeft = 0;
let phrase = [];
let melody = 14;
let restore = null;
let record = false;
// Stinger do acerto esperando o fim da escavação; o timer cobre um filao:dug que não chegue.
let pending = null;
let pendingTimer = 0;
// Fim (tempo do AudioContext) do stinger/fanfarra em curso: sequência e conquistas tocam depois dele.
let after = 0;

const rand = (min, max) => min + Math.random() * (max - min);
const pick = list => list[Math.floor(Math.random() * list.length)];
const hz = midi => 440 * 2 ** ((midi - 69) / 12);
const vary = () => ({ p: 2 ** (rand(-1, 1) / 12), v: 10 ** (rand(-2, 2) / 20) });

function build() {
  ctx = new AudioContext({ latencyHint: "interactive" });
  const gain = (value, ...targets) => {
    const node = ctx.createGain();
    node.gain.value = value;
    for (const target of targets) node.connect(target);
    return node;
  };
  const limiter = ctx.createDynamicsCompressor();
  Object.entries({ threshold: -8, knee: 0, ratio: 20, attack: 0.003, release: 0.25 })
    .forEach(([name, value]) => { limiter[name].value = value; });
  limiter.connect(ctx.destination);
  const master = gain(0.9, limiter);
  const verb = ctx.createConvolver();
  verb.buffer = caveImpulse(3.2);
  verb.connect(gain(0.55, master));
  const duck = gain(1, master);
  duck.connect(gain(0.5, verb));
  const music = gain(0, duck);
  const level = gain(MOODS[mood].level, music);
  const padFilter = ctx.createBiquadFilter();
  padFilter.type = "lowpass";
  padFilter.frequency.value = MOODS[mood].cutoff;
  padFilter.Q.value = 0.6;
  padFilter.connect(level);
  const perc = gain(MOODS[mood].perc, level);
  const sfx = gain(0, master);
  sfx.connect(gain(0.22, verb));
  bus = { master, duck, music, level, padFilter, perc, sfx };
  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  noiseBuffer.getChannelData(0).forEach((_, index, data) => { data[index] = Math.random() * 2 - 1; });
}

// Impulso de caverna: ruído estéreo que escurece e decai ao longo da cauda.
function caveImpulse(seconds) {
  const length = Math.round(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let low = 0;
    for (let index = 0; index < length; index++) {
      const progress = index / length;
      low += (Math.random() * 2 - 1 - low) * (0.6 - 0.5 * progress);
      data[index] = index < ctx.sampleRate * 0.012 ? 0 : low * (1 - progress) ** 2.4;
    }
  }
  return buffer;
}

function glide(param, value, seconds = 0.05) {
  const at = ctx.currentTime;
  param.cancelScheduledValues(at);
  param.setValueAtTime(param.value, at);
  param.setTargetAtTime(value, at, seconds / 3);
}

// Uma voz = fonte → (filtro) → envelope. Desconecta tudo ao terminar; limita vozes simultâneas.
function play(make, dest, at, dur, { peak = 0.2, attack = 0.004, hold = 0, filter } = {}) {
  if (!ctx || voices >= MAX_VOICES[dest === bus.sfx ? "sfx" : "music"]) return;
  const source = make();
  const amp = ctx.createGain();
  const nodes = [source, amp];
  let head = source;
  if (filter) {
    const [type, frequency, q = 1, to] = filter;
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.setValueAtTime(frequency, at);
    if (to) node.frequency.exponentialRampToValueAtTime(to, at + dur);
    node.Q.value = q;
    head = head.connect(node);
    nodes.push(node);
  }
  head.connect(amp).connect(dest);
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(peak, at + attack);
  amp.gain.setTargetAtTime(0, at + attack + hold, Math.max(0.004, (dur - attack - hold) / 6));
  voices++;
  source.onended = () => {
    voices--;
    for (const node of nodes) node.disconnect();
  };
  source.start(at, source.buffer ? Math.random() * 0.5 : undefined);
  source.stop(at + dur);
}

function osc(dest, at, freq, dur, { type = "sine", to, detune = 0, ...envelope } = {}) {
  play(() => {
    const node = ctx.createOscillator();
    node.type = type;
    node.frequency.setValueAtTime(freq, at);
    if (to) node.frequency.exponentialRampToValueAtTime(to, at + dur);
    node.detune.value = detune;
    return node;
  }, dest, at, dur, envelope);
}

function noise(dest, at, dur, envelope) {
  play(() => {
    const node = ctx.createBufferSource();
    node.buffer = noiseBuffer;
    node.loop = true;
    return node;
  }, dest, at, dur, envelope);
}

// ---------------------------------------------------------------- trilha
function pluck(at, midi, peak, dest = bus.level) {
  const freq = hz(midi);
  osc(dest, at, freq, 1.8, { peak, attack: 0.003 });
  osc(dest, at, freq * 2, 0.5, { peak: peak * 0.28, attack: 0.002 });
  osc(dest, at, freq * 4.17, 0.14, { peak: peak * 0.12, attack: 0.001 });
}

function newChord(at, barDur) {
  chord = pick(NEXT[chord]);
  barsLeft = 2;
  for (const midi of chordNotes(chord)) {
    for (const detune of [-8, 8]) {
      osc(bus.padFilter, at, hz(midi), barDur * 2 + 2.6, {
        type: "sawtooth", detune: detune + rand(-3, 3), peak: 0.035, attack: 1.6, hold: barDur * 2 - 1.6
      });
    }
  }
  const root = scaleNote(chord) - 12;
  osc(bus.level, at, hz(root), barDur * 0.95, { peak: 0.26, attack: 0.05, hold: barDur * 0.3 });
  osc(bus.level, at, hz(root) * 2, barDur * 0.6, { peak: 0.05, attack: 0.05 });
}

function nearestChordTone(position) {
  const tones = [];
  for (let degree = position - 3; degree <= position + 3; degree++) {
    if ([0, 2, 4].includes((((degree - chord) % 7) + 7) % 7)) tones.push(degree);
  }
  tones.sort((a, b) => Math.abs(a - position) - Math.abs(b - position) || Math.random() - 0.5);
  return Math.min(20, Math.max(9, tones[0]));
}

// Frase nova a cada acorde; o 2º compasso responde ao 1º com variação, então nada se repete em loop.
function nextPhrase() {
  if (barsLeft === 1 && phrase.length) {
    return phrase.filter((_, index) => index === 0 || Math.random() > 0.25)
      .map(([beat, degree], index, list) => [beat, index === list.length - 1 ? nearestChordTone(degree + pick([-2, 2])) : degree]);
  }
  return pick(RHYTHMS).map(beat => {
    melody = beat % 8 === 0 ? nearestChordTone(melody) : Math.min(20, Math.max(9, melody + pick([-2, -1, -1, 1, 1, 2])));
    return [beat, melody];
  });
}

function playStep(at) {
  const beat = step % 16;
  const sixteenth = 60 / bpm / 4;
  if (beat === 0) {
    bpm = MOODS[mood].bpm;
    if (--barsLeft <= 0) newChord(at, sixteenth * 16);
    phrase = nextPhrase();
  }
  for (const [hit, degree] of phrase) {
    if (hit !== beat) continue;
    pluck(at, scaleNote(degree), (hit % 8 === 0 ? 0.24 : 0.17) * rand(0.85, 1));
    if (Math.random() < 0.12) pluck(at + sixteenth * 3, scaleNote(degree) + 12, 0.06);
  }
  if (!MOODS[mood].perc) return;
  const urgent = mood === "urgent";
  if (beat % (urgent ? 4 : 8) === 0) osc(bus.perc, at, 120, 0.3, { to: 42, peak: 0.42, attack: 0.002 });
  if (beat % 4 === 2 || (urgent && beat % 2 === 1)) {
    noise(bus.perc, at, 0.04, { peak: beat % 4 === 2 ? 0.07 : 0.04, filter: ["highpass", 7800] });
  }
  if ((beat === 6 || beat === 14) && Math.random() < 0.65) {
    noise(bus.perc, at, 0.07, { peak: 0.16, attack: 0.001, filter: ["bandpass", rand(5800, 7200), 14] });
  }
}

function schedule() {
  const now = ctx.currentTime;
  if (nextTime < now) nextTime = now + 0.05; // aba em segundo plano: retoma sem rajada de notas
  while (nextTime < now + LOOKAHEAD) {
    playStep(nextTime);
    nextTime += 60 / bpm / 4;
    step++;
  }
}

function syncMusic() {
  const on = settings.music && settings.musicVolume > 0;
  if (on && !timer) {
    step = 0;
    barsLeft = 0;
    nextTime = ctx.currentTime + 0.05;
    timer = setInterval(schedule, 25);
  } else if (!on && timer) {
    clearInterval(timer);
    timer = 0;
  }
}

function setMood(name) {
  if (mood === name) return;
  mood = name;
  if (!ctx) return;
  const target = MOODS[name];
  glide(bus.padFilter.frequency, target.cutoff, 1.2);
  glide(bus.level.gain, target.level, 1);
  glide(bus.perc.gain, target.perc, target.perc ? 1.5 : 0.6);
}

function duck(seconds) {
  const param = bus.duck.gain;
  const at = ctx.currentTime;
  param.cancelScheduledValues(at);
  param.setValueAtTime(param.value, at);
  param.setTargetAtTime(0.355, at, 0.03); // −9 dB
  param.setTargetAtTime(1, at + seconds, 0.2); // ~600 ms de release
}

// ---------------------------------------------------------------- efeitos
const sfxOn = () => ctx && settings.sfx && settings.sfxVolume > 0 && !document.hidden;

function chime(at, midi, peak) {
  const freq = hz(midi);
  osc(bus.sfx, at, freq, 1.4, { peak, attack: 0.004 });
  osc(bus.sfx, at, freq * 2, 0.7, { peak: peak * 0.35, attack: 0.003, detune: 4 });
  osc(bus.sfx, at, freq * 3, 0.3, { peak: peak * 0.12, attack: 0.002 });
}

function brass(at, midi, dur, peak) {
  for (const detune of [-7, 7]) {
    osc(bus.sfx, at, hz(midi), dur, { type: "sawtooth", detune, peak, attack: 0.03, hold: dur * 0.45, filter: ["lowpass", 700, 1, 2400] });
  }
}

function shimmer(at, degree, count = 8) {
  for (let index = 0; index < count; index++) {
    osc(bus.sfx, at + index * 0.045 + rand(0, 0.02), hz(triadNote(degree, Math.floor(rand(0, 6))) + 36), 0.6, { peak: 0.035, attack: 0.002 });
  }
}

function fanfare(at, degree) {
  [0, 0.13, 0.26, 0.42].forEach((offset, index) => brass(at + offset, triadNote(degree, index) + 12, index === 3 ? 1.4 : 0.16, 0.05));
  for (const index of [0, 1, 2]) brass(at + 0.42, triadNote(degree, index) + 12, 1.4, 0.032);
  shimmer(at + 0.42, degree, 10);
}

function woodblock(at, freq, peak) {
  osc(bus.sfx, at, freq, 0.07, { peak, attack: 0.001 });
  osc(bus.sfx, at, freq * 2.76, 0.025, { peak: peak * 0.25, attack: 0.001 });
  noise(bus.sfx, at, 0.015, { peak: peak * 0.4, filter: ["bandpass", freq * 2, 3] });
}

// Quebra de bloco; index sobe o tom aos poucos (tensão conforme cava), level abaixa a dos outros no duelo.
function breakBlock(at, index, level = 1) {
  const { p, v } = vary();
  const up = p * 2 ** (Math.min(index, 24) / 24);
  for (let grain = 0; grain < 3; grain++) {
    noise(bus.sfx, at + grain * 0.018 + rand(0, 0.008), 0.08, { peak: (0.26 - grain * 0.06) * v * level, filter: ["bandpass", rand(700, 1500) * up, 1.2] });
  }
  osc(bus.sfx, at, 120 * up, 0.09, { to: 60, peak: 0.16 * v * level });
}

// Stinger final do acerto, tocado quando a escavação do próprio jogador termina.
function stinger(name) {
  const at = ctx.currentTime + 0.02;
  const { v } = vary();
  const degree = brightDegree(chord);
  if (name === "neutro") {
    osc(bus.sfx, at, hz(scaleNote(degree) + 12), 0.5, { type: "triangle", peak: 0.12 * v, filter: ["lowpass", 1400] });
    after = at + 0.35;
    return duck(0.5);
  }
  const notes = stingerNotes(name, chord);
  const gap = name === "lendaria" ? 0.11 : 0.09;
  notes.forEach((midi, index) => chime(at + index * gap, midi, 0.19 * v));
  const end = at + notes.length * gap;
  after = end + (({ epica: 0.5, lendaria: 1.1 })[name] ?? 0.2);
  if (name === "epica") shimmer(end, degree);
  if (name === "lendaria") {
    fanfare(end + 0.1, degree);
    osc(bus.sfx, end + 0.52, 90, 1.4, { to: 32, peak: 0.45, attack: 0.005 });
    noise(bus.sfx, end + 0.52, 0.9, { peak: 0.22, filter: ["lowpass", 300, 0.7, 60] });
  }
  duck(end - at + ({ comum: 0.5, incomum: 0.6, rara: 0.7, epica: 1, lendaria: 2.2 })[name]);
}

function settle() {
  clearTimeout(pendingTimer);
  if (pending && sfxOn()) stinger(pending);
  pending = null;
}

const cues = {
  click() {
    const { p, v } = vary();
    const at = ctx.currentTime;
    osc(bus.sfx, at, 1500 * p, 0.05, { type: "triangle", to: 900 * p, peak: 0.09 * v, attack: 0.002 });
    noise(bus.sfx, at, 0.02, { peak: 0.04 * v, filter: ["bandpass", 4200 * p, 1.5] });
  },
  answer() {
    const { p, v } = vary();
    const at = ctx.currentTime;
    for (const [ratio, peak, dur] of [[1, 0.11, 0.35], [1.47, 0.06, 0.25], [2.61, 0.045, 0.18]]) {
      osc(bus.sfx, at + 0.004, 2300 * ratio * p, dur, { peak: peak * v, attack: 0.001 });
    }
    noise(bus.sfx, at, 0.04, { peak: 0.18 * v, filter: ["bandpass", 6000 * p, 4] });
    noise(bus.sfx, at, 0.16, { peak: 0.32 * v, filter: ["lowpass", 700 * p, 1, 200] });
    osc(bus.sfx, at, 150 * p, 0.14, { to: 55, peak: 0.28 * v, attack: 0.002 });
  },
  result(detail) {
    const name = resultCue(detail);
    const at = ctx.currentTime + 0.02;
    const { p, v } = vary();
    if (name === "wrong") {
      osc(bus.sfx, at, 196 * p, 0.32, { type: "triangle", to: 82 * p, peak: 0.26 * v, attack: 0.003 });
      noise(bus.sfx, at, 0.12, { peak: 0.2 * v, filter: ["lowpass", 500 * p] });
      osc(bus.sfx, at + 0.13, 147 * p, 0.38, { type: "triangle", to: 62 * p, peak: 0.18 * v });
      return duck(0.6);
    }
    if (name === "timeout") {
      for (const offset of [0, 0.24]) {
        for (const detune of [0, 14]) {
          osc(bus.sfx, at + offset, 104 * p, 0.17, { type: "sawtooth", detune, peak: 0.11 * v, attack: 0.01, hold: 0.1, filter: ["lowpass", 420, 2] });
        }
      }
      return duck(0.7);
    }
    if (!detail.blocks) return;
    pending = name;
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(settle, 2500 + detail.blocks * 450);
  },
  dig({ self, gained }) {
    breakBlock(ctx.currentTime, self ? gained - 1 : 0, self ? 1 : 0.35);
  },
  dug({ self }) {
    if (self) settle();
  },
  rarity({ rarity }) {
    const step = RISES.indexOf(rarity) + 1;
    if (!step) return;
    const at = ctx.currentTime;
    const note = triadNote(brightDegree(chord), step + 1) + 24;
    chime(at, note, 0.12);
    if (step >= 3) chime(at + 0.07, note + 12, 0.07);
    duck(0.5);
  },
  layer({ self }) {
    if (!self) return;
    const degree = brightDegree(chord);
    const at = ctx.currentTime;
    [2, 3, 4].forEach((index, order) => chime(at + order * 0.1, triadNote(degree, index) + 12, 0.1));
    shimmer(at + 0.3, degree, 5);
    duck(1);
  },
  drop({ self, ore }) {
    if (!self || !ore) return;
    const { p, v } = vary();
    osc(bus.sfx, ctx.currentTime, 700 * p, 0.07, { to: 1500 * p, peak: 0.1 * v, attack: 0.002 });
  },
  combo({ count }) {
    if (count < 2) return;
    const at = Math.max(ctx.currentTime, after);
    const note = triadNote(brightDegree(chord), Math.min(7, count + 1)) + 24;
    chime(at, note, 0.08);
    chime(at + 0.06, note + 7, 0.05);
    after = at + 0.25;
  },
  achievement() {
    const degree = brightDegree(chord);
    const at = Math.max(ctx.currentTime + 0.05, after);
    [0, 2, 4, 5].forEach((index, order) => chime(at + order * 0.08, triadNote(degree, index) + 24, 0.13));
    shimmer(at + 0.32, degree, 7);
    duck(at - ctx.currentTime + 1.4);
    after = at + 0.7;
  },
  reaction() {
    const { p, v } = vary();
    const at = ctx.currentTime;
    osc(bus.sfx, at, 520 * p, 0.06, { to: 900 * p, peak: 0.07 * v, attack: 0.002 });
    osc(bus.sfx, at + 0.06, 780 * p, 0.07, { to: 1300 * p, peak: 0.06 * v, attack: 0.002 });
  },
  tick({ seconds }) {
    const at = ctx.currentTime;
    if (seconds >= 1 && seconds <= 5) woodblock(at, seconds <= 2 ? 1250 : 940, seconds <= 2 ? 0.2 : 0.15);
    if (seconds === 0) {
      woodblock(at, 1250, 0.2);
      woodblock(at + 0.09, 620, 0.22);
    }
  },
  question() {
    const { v } = vary();
    const at = ctx.currentTime;
    noise(bus.sfx, at, 0.4, { peak: 0.08 * v, attack: 0.25, filter: ["bandpass", 500, 1.2, 3500] });
    chime(at + 0.22, triadNote(brightDegree(chord), 2) + 24, 0.06 * v);
  },
  join() {
    const degree = brightDegree(chord);
    const at = ctx.currentTime;
    chime(at, triadNote(degree, 2) + 24, 0.11);
    chime(at + 0.12, triadNote(degree, 3) + 24, 0.11);
  },
  finish(detail) {
    const at = ctx.currentTime + 0.05;
    const cue = finishCue(detail);
    if (cue === "fanfare") fanfare(at, 3);
    if (cue === "jingle") {
      [10, 12, 14, 17].forEach((degree, index) => chime(at + index * 0.12, scaleNote(degree), 0.15));
      shimmer(at + 0.5, 3, 6);
    }
    if (cue === "tie") {
      [[4, 0, 0.7], [3, 0.55, 1.4]].forEach(([degree, offset, dur]) => {
        for (const index of [0, 1, 2]) osc(bus.sfx, at + offset, hz(triadNote(degree, index) + 12), dur, { type: "triangle", peak: 0.06, attack: 0.03, hold: dur * 0.4 });
      });
    }
    if (cue === "gentle") [14, 13, 11, 9, 7].forEach((degree, index) => pluck(at + index * 0.22, scaleNote(degree), 0.2 - index * 0.025, bus.sfx));
    duck(cue === "fanfare" ? 2.2 : 1.5);
    after = at + (cue === "fanfare" ? 1.1 : 0.9);
  }
};

function cue(name, detail) {
  if (sfxOn()) cues[name](detail);
}

// ---------------------------------------------------------------- estado, gesto e interface
function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* Vale só para esta aba. */ }
}

function apply() {
  const silent = !(settings.music && settings.musicVolume > 0) && !(settings.sfx && settings.sfxVolume > 0);
  document.querySelector(".sound-button")?.toggleAttribute("data-muted", silent);
  if (!ctx) return;
  glide(bus.music.gain, sliderGain(settings.musicVolume, settings.music), 0.15);
  glide(bus.sfx.gain, sliderGain(settings.sfxVolume, settings.sfx), 0.08);
  syncMusic();
}

function unlock() {
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  if (!ctx) {
    build();
    apply();
  }
  if (ctx.state === "suspended" && !document.hidden) ctx.resume();
}

function controls() {
  const help = document.querySelector("#help");
  if (!help) return;
  const wrapper = document.createElement("div");
  wrapper.className = "sound-control";
  wrapper.innerHTML = `
    <button type="button" class="outline-button sound-button" popovertarget="sound-panel" title="Som (atalho: M)">
      <svg class="sound-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path class="speaker" d="M4 9h4l5-4v14l-5-4H4z"/>
        <path class="waves" d="M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.6 7.6 0 0 1 0 10.8"/>
        <path class="cross" d="M16.5 9.5l5 5m0-5l-5 5"/>
      </svg>
      <span class="sound-label">Som</span>
    </button>
    <div id="sound-panel" class="sound-panel" popover role="dialog" aria-labelledby="sound-title">
      <h2 id="sound-title">Som</h2>
      ${["music:Música", "sfx:Efeitos"].map(entry => {
        const [key, label] = entry.split(":");
        return `<div class="sound-row">
          <label class="toggle"><input type="checkbox" data-sound="${key}"><span class="check" aria-hidden="true"></span><span>${label}</span></label>
          <input type="range" min="0" max="1" step="0.05" data-sound="${key}Volume" aria-label="Volume: ${label.toLowerCase()}">
        </div>`;
      }).join("")}
      <p class="sound-hint">Atalho: <kbd>M</kbd> liga ou desliga todo o som.</p>
    </div>
    <span class="sr-only" role="status" data-sound-status></span>`;
  help.before(wrapper);
  const button = wrapper.querySelector(".sound-button");
  const panel = wrapper.querySelector(".sound-panel");
  const inputs = wrapper.querySelectorAll("input[data-sound]");
  const show = () => {
    for (const input of inputs) {
      const value = settings[input.dataset.sound];
      if (input.type === "checkbox") input.checked = value;
      else {
        input.value = value;
        input.setAttribute("aria-valuetext", `${Math.round(value * 100)}%`);
      }
    }
  };
  for (const input of inputs) {
    input.addEventListener("input", () => {
      settings[input.dataset.sound] = input.type === "checkbox" ? input.checked : clamp01(Number(input.value));
      show();
      save();
      apply();
    });
  }
  const place = () => {
    const box = button.getBoundingClientRect();
    panel.style.top = `${box.bottom + scrollY + 8}px`;
    const width = document.documentElement.clientWidth;
    panel.style.right = `${Math.max(8, Math.min(width - box.right, width - Math.min(290, width - 16) - 8))}px`;
  };
  panel.addEventListener("beforetoggle", event => { if (event.newState === "open") place(); });
  addEventListener("resize", () => { if (panel.matches(":popover-open")) place(); });
  show();
  apply();
  return { show, status: wrapper.querySelector("[data-sound-status]") };
}

function init() {
  try { settings = readSettings(JSON.parse(localStorage.getItem(STORAGE_KEY))); } catch { settings = { ...DEFAULTS }; }
  const ui = controls();
  for (const type of ["pointerdown", "pointerup", "keydown", "touchstart", "touchend", "click"]) {
    addEventListener(type, unlock, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", () => {
    if (ctx) document.hidden ? ctx.suspend() : ctx.resume();
  });
  document.addEventListener("keydown", event => {
    if (event.key?.toLowerCase() !== "m" || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.target.closest?.("textarea, select, [contenteditable], input:not([type=checkbox], [type=radio], [type=range], [type=button])")) return;
    const silent = !settings.music && !settings.sfx;
    if (silent) Object.assign(settings, restore ?? { music: true, sfx: true });
    else {
      restore = { music: settings.music, sfx: settings.sfx };
      settings.music = settings.sfx = false;
    }
    save();
    apply();
    if (ui) {
      ui.show();
      ui.status.textContent = silent ? "Som ligado" : "Som desligado";
    }
  });
  document.addEventListener("click", event => {
    const target = event.target.closest?.("button, summary, .suggestion");
    if (target && !target.disabled && target.id !== "dig") cue("click");
  }, true);
  document.addEventListener("filao:screen", ({ detail }) => {
    pending = null;
    clearTimeout(pendingTimer);
    setMood(detail.phase === "question" ? "question" : detail.phase === "reveal" ? "reveal" : "calm");
    if (detail.phase === "question") cue("question");
  });
  document.addEventListener("filao:tick", ({ detail }) => {
    if (mood === "question" && detail.seconds <= 10) setMood("urgent");
    cue("tick", detail);
  });
  // dig/dug/layer/drop vêm de mine.js; rarity/combo/achievement de game.js; reaction de reactions.js.
  for (const name of ["answer", "result", "join", "dig", "dug", "rarity", "layer", "drop", "reaction"]) {
    document.addEventListener(`filao:${name}`, ({ detail }) => cue(name, detail));
  }
  // game.js dispara combo/achievement antes de dug/finish chegarem aqui: adia um tique para tocar depois do stinger.
  for (const name of ["combo", "achievement"]) {
    document.addEventListener(`filao:${name}`, ({ detail }) => setTimeout(cue, 0, name, detail));
  }
  // game.js dispara "record" logo antes de "finish": recorde pessoal ganha fanfarra.
  document.addEventListener("filao:record", () => { record = true; });
  document.addEventListener("filao:finish", ({ detail }) => {
    cue("finish", { ...detail, record });
    record = false;
  });
}

if (typeof document !== "undefined") init();
