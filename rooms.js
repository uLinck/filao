import catalog from "./catalog/catalog.json" with { type: "json" };

const ROOM_CAPACITY = 4;
const ROOM_LIFETIME = 3 * 60 * 60 * 1_000;
const CATEGORIES = Object.keys(catalog.categories);
const LEVELS = ["facil", "misto", "dificil"];
const SECONDS = [15, 20, 30, 45, 60, 90, 120];
const REVEAL_SECONDS = [10, 20, 30, 60];
// Mesma lista e ordem de public/reactions.js. A picareta aceita o U+FE0F opcional.
const REACTIONS = ["👏", "😂", "😱", "🔥", "😭", "🤯", "💎", "\u26CF\uFE0F"];
const REACTION_GAP = 700;
const REACTION_LIFETIME = 5_000;
// The estimated rarity counts as this many answers until real answers outweigh it.
const PRIOR_VOTES = 12;
const PERCENT_SAMPLE = 10;
const TIER_BLOCKS = [0, 3, 7, 12, 18, 24];
const COMMON_SHARE = Math.log(0.3);
const RARE_SHARE = Math.log(0.005);
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const brazilDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
});
const challengePattern = /^(?:dia-\d{8}|livre-[A-Z2-9]{8})$/;

class RoomError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function roomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => alphabet[byte % 32]).join("");
}

function newPlayer(name, key) {
  return { name, key, depth: 0 };
}

function randomFor(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  state ||= 2166136261;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function dayKey(now) {
  const { year, month, day } = Object.fromEntries(
    brazilDay.formatToParts(now).map(({ type, value }) => [type, value])
  );
  return `${year}${month}${day}`;
}

export function normalizeSettings(input) {
  const raw = input && typeof input === "object" ? input : {};
  const choose = (value, options, fallback) => options.includes(value) ? value : fallback;
  const categories = Array.isArray(raw.categories) ? CATEGORIES.filter(name => raw.categories.includes(name)) : [];
  return {
    rounds: Number.isInteger(raw.rounds) ? Math.min(15, Math.max(3, raw.rounds)) : 7,
    seconds: choose(raw.seconds, SECONDS, 30),
    level: choose(raw.level, LEVELS, "facil"),
    categories: categories.length ? categories : CATEGORIES,
    hints: raw.hints !== false,
    split: raw.split !== false,
    reveal: choose(raw.reveal, REVEAL_SECONDS, 30)
  };
}

function poolFor({ level, categories }) {
  const matching = keep => catalog.prompts.flatMap((question, index) => keep(question) ? [index] : []);
  const pool = matching(question => categories.includes(question.category)
    && (level === "misto" || question.level === level));
  if (pool.length) return pool;
  const anyLevel = matching(question => categories.includes(question.category));
  return anyLevel.length ? anyLevel : matching(() => true);
}

// Deals one question per category in turn, so a match never repeats a theme back to back.
function drawQuestions(pool, count, random) {
  const shuffle = list => {
    for (let index = list.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [list[index], list[other]] = [list[other], list[index]];
    }
    return list;
  };
  const byCategory = new Map();
  for (const index of pool) {
    const category = catalog.prompts[index].category;
    byCategory.set(category, [...byCategory.get(category) ?? [], index]);
  }
  const queues = shuffle([...byCategory.values()].map(shuffle));
  const draw = [];
  while (draw.length < count && queues.some(queue => queue.length)) {
    for (const queue of queues) if (queue.length && draw.length < count) draw.push(queue.pop());
  }
  return draw;
}

function solo(room) {
  return (room.mode ?? "duel") !== "duel";
}

function questionAt(room) {
  return catalog.prompts[room.draw[room.round]];
}

function openRound(room, now) {
  room.phase = "question";
  room.deadline = now + room.settings.seconds * 1_000;
  room.answers = room.players.map(() => null);
  room.ready = room.players.map(() => false);
}

function startGame(room, now) {
  room.players = room.players.filter(Boolean);
  room.players.forEach(player => { player.depth = 0; });
  room.round = 0;
  room.history = [];
  if (room.mode === "daily") room.challenge = `dia-${dayKey(now)}`;
  if (room.mode === "random") room.challenge = `livre-${roomCode()}`;
  const isSolo = solo(room);
  let pool = poolFor(room.settings);
  const unseen = pool.filter(index => !room.draw.includes(index));
  if (!isSolo && room.bank === catalog.version && unseen.length >= room.settings.rounds) pool = unseen;
  room.bank = catalog.version;
  room.draw = drawQuestions(pool, room.settings.rounds, isSolo ? randomFor(room.challenge) : Math.random);
  openRound(room, now);
}

function reopen(room) {
  room.phase = "lobby";
  room.round = 0;
  room.deadline = null;
  room.history = [];
  room.players.forEach(player => { player.depth = 0; });
  room.answers = room.players.map(() => null);
  room.ready = room.players.map(() => false);
}

const priorShare = blocks => Math.exp(RARE_SHARE + (25 - blocks) / 23 * (COMMON_SHARE - RARE_SHARE));
const blocksForShare = share => Math.round(25 - 23 * Math.min(1, Math.max(0,
  (Math.log(share) - RARE_SHARE) / (COMMON_SHARE - RARE_SHARE))));

// Blends each answer's estimated tier with how often real players gave it (last 30 days).
export function rarity(question, counts) {
  const answers = Object.entries(question.answers).map(([name, tier]) => ({ name, tier, votes: counts[name] ?? 0 }));
  const sampled = answers.reduce((total, answer) => total + answer.votes, 0);
  for (const answer of answers) {
    answer.share = (PRIOR_VOTES * priorShare(TIER_BLOCKS[answer.tier]) + answer.votes) / (PRIOR_VOTES + sampled);
    answer.blocks = blocksForShare(answer.share);
    answer.percent = sampled >= PERCENT_SAMPLE ? Math.round(answer.votes * 100 / sampled) : null;
    answer.order = randomFor(question.id + answer.name)();
  }
  const estimated = sampled < PRIOR_VOTES;
  const ranked = [...answers].sort((a, b) => b.share - a.share || a.tier - b.tier || a.order - b.order);
  const common = (estimated ? ranked : ranked.filter(answer => answer.votes > 0)).slice(0, 3);
  const others = ranked.filter(answer => !common.includes(answer));
  const recognizable = others.filter(answer => answer.tier <= 4);
  const rare = (recognizable.length >= 3 ? recognizable : others).slice(-3).reverse();
  const summary = ({ name, percent }) => ({ name, percent });
  return {
    answers: new Map(answers.map(answer => [answer.name, answer])),
    insights: { estimated, sampled, common: common.map(summary), rare: rare.map(summary) }
  };
}

async function updatePhase(room, now, store) {
  if (room.phase === "question" && (now >= room.deadline || room.answers.every(Boolean))) {
    const question = questionAt(room);
    const { answers, insights } = rarity(question, await store.frequencies(question.id));
    const bases = room.answers.map(answer => answers.get(answer?.name)?.blocks ?? 0);
    const repeats = new Map();
    room.answers.forEach((answer, index) => {
      if (bases[index]) repeats.set(answer.name, (repeats.get(answer.name) ?? 0) + 1);
    });
    room.results = room.players.map((player, index) => {
      const name = room.answers[index]?.name ?? "";
      const duplicate = bases[index] > 0 && repeats.get(name) > 1;
      const blocks = duplicate && room.settings.split ? Math.ceil(bases[index] / 2) : bases[index];
      player.depth += blocks;
      const kind = !room.answers[index] ? "timeout" : !bases[index] ? "wrong" : duplicate ? "duplicate" : "correct";
      return { name, kind, blocks, percent: answers.get(name)?.percent ?? null };
    });
    room.insights = insights;
    room.history.push({
      category: question.category,
      prompt: question.prompt,
      results: room.results.map(({ name, kind, blocks }) => ({ name, kind, blocks }))
    });
    room.vote = { day: dayKey(now), question: question.id };
    room.phase = "reveal";
    room.deadline = solo(room) ? null : now + room.settings.reveal * 1_000;
    return true;
  }

  if (room.phase === "reveal" && ((room.deadline != null && now >= room.deadline) || room.ready.every(Boolean))) {
    if (room.round + 1 < room.draw.length) {
      room.round++;
      openRound(room, now);
    } else {
      room.phase = "finished";
      room.deadline = null;
    }
    return true;
  }

  return false;
}

function roomView(room, key, now, catalogVersion) {
  const you = room.players.findIndex(player => player?.key === key);
  const question = room.phase === "question" || room.phase === "reveal" ? questionAt(room) : null;
  const reveal = room.phase === "reveal";
  return {
    code: room.code,
    mode: room.mode ?? "duel",
    capacity: solo(room) ? 1 : ROOM_CAPACITY,
    challenge: room.challenge ?? null,
    you,
    phase: room.phase,
    round: room.round,
    rounds: room.phase === "lobby"
      ? Math.min(room.settings.rounds, poolFor(room.settings).length)
      : room.draw.length,
    deadline: room.deadline,
    serverTime: now,
    settings: room.settings,
    players: room.players.map(player => player && { name: player.name, depth: player.depth }),
    question: question && {
      category: question.category,
      level: question.level,
      prompt: question.prompt,
      options: catalogVersion !== catalog.version ? catalog.categories[question.category] : undefined
    },
    answered: room.answers.map(Boolean),
    ready: room.ready,
    results: reveal ? room.results : null,
    insights: reveal ? room.insights ?? null : null,
    history: room.history ?? [],
    reactions: room.players.map((_, seat) => {
      const reaction = room.reactions?.[seat];
      return reaction && now - reaction.at < REACTION_LIFETIME ? reaction : null;
    })
  };
}

function react(room, you, emoji, now) {
  if (solo(room)) throw new RoomError("Reações só existem no duelo.", 409);
  const plain = typeof emoji === "string" ? emoji.replaceAll("\uFE0F", "") : null;
  const choice = REACTIONS.find(option => option.replaceAll("\uFE0F", "") === plain);
  if (!choice) throw new RoomError("Escolha uma das reações.");
  room.reactions ??= [];
  if (now - (room.reactions[you]?.at ?? -Infinity) < REACTION_GAP) throw new RoomError("Calma! Uma reação por vez.", 429);
  room.reactions[you] = { emoji: choice, at: now };
}

function playerName(name) {
  const cleaned = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  if (cleaned.length < 1 || cleaned.length > 20) {
    throw new RoomError("Use um apelido de 1 a 20 caracteres.");
  }
  return cleaned;
}

function perform(room, you, action, input, now) {
  if (action === "configure") {
    if (you !== 0 || solo(room)) throw new RoomError("Só quem criou a sala pode mudar as regras.", 403);
    if (!["lobby", "finished"].includes(room.phase)) throw new RoomError("As regras só mudam entre as partidas.", 409);
    room.settings = normalizeSettings(input.settings);
    if (room.phase === "finished") reopen(room);
    return true;
  }

  if (action === "start" && you === 0 && (solo(room) || room.players[1]) && ["lobby", "finished"].includes(room.phase)) {
    startGame(room, now);
    return true;
  }

  if (input.round !== room.round) return false;
  if (action === "ready" && room.phase === "reveal" && !room.ready[you]) {
    room.ready[you] = true;
    return true;
  }
  if (action === "answer" && room.phase === "question" && !room.answers[you]) {
    const question = questionAt(room);
    if (!catalog.categories[question.category].includes(input.answer)) throw new RoomError("Escolha uma opção do filtro.");
    room.answers[you] = { name: input.answer };
    return true;
  }
  return false;
}

export async function handleRooms(action, code, input, store, now = Date.now()) {
  try {
    const key = input?.key;
    if (typeof key !== "string" || !/^[a-f0-9]{32}$/.test(key)) {
      throw new RoomError("Sua sessão é inválida. Abra o convite de novo.", 403);
    }

    if (action === "create") {
      const mode = input.mode ?? "duel";
      if (!["daily", "random", "challenge", "duel"].includes(mode)) throw new RoomError("Escolha um modo de jogo.");
      if (mode === "challenge" && (typeof input.challenge !== "string" || !challengePattern.test(input.challenge))) {
        throw new RoomError("Este link de desafio é inválido.");
      }
      const daily = mode === "daily" || (mode === "challenge" && input.challenge.startsWith("dia-"));
      const host = newPlayer(mode === "duel" ? playerName(input.name) : "Você", key);
      await store.expire(now);
      for (let attempt = 0; attempt < 5; attempt++) {
        const room = {
          code: roomCode(), phase: "lobby", players: [host], deadline: null,
          draw: [], round: 0, answers: [null], ready: [false], mode, history: [],
          challenge: mode === "challenge" ? input.challenge : null,
          settings: normalizeSettings(daily ? null : input.settings)
        };
        if (solo(room)) {
          startGame(room, now);
        }
        if (await store.insert(room, now + ROOM_LIFETIME)) return { value: roomView(room, key, now, input.catalogVersion) };
      }
    } else {
      for (let attempt = 0; attempt < 6; attempt++) {
        const record = await store.load(code, now);
        if (!record) throw new RoomError("Essa sala não existe ou expirou. Crie outra e envie o novo link.", 404);
        const room = record.room;
        room.settings ??= normalizeSettings();
        let changed = false;
        // A match drawn from an older question bank cannot continue with the current one.
        if (room.bank !== catalog.version && room.phase !== "lobby") {
          Object.assign(room, { phase: "finished", deadline: null, history: [], bank: catalog.version });
          changed = true;
        }
        const you = room.players.findIndex(player => player?.key === key);
        if (you < 0) {
          if (action !== "join") throw new RoomError("Entre na sala para participar.", 403);
          const players = room.players.filter(Boolean);
          if (solo(room) || players.length >= ROOM_CAPACITY) {
            throw new RoomError("Essa sala já está cheia.", 409);
          }
          if (room.phase !== "lobby") throw new RoomError("A partida já começou.", 409);
          room.players = [...players, newPlayer(playerName(input.name), key)];
          changed = true;
        } else if (action === "react") {
          react(room, you, input.emoji, now);
          await updatePhase(room, now, store);
          changed = true;
        } else if (await updatePhase(room, now, store)) {
          changed = true;
        } else if (perform(room, you, action, input, now)) {
          await updatePhase(room, now, store);
          changed = true;
        }
        if (changed && !await store.save(room, record.version)) continue;
        return { value: roomView(room, key, now, input.catalogVersion) };
      }
    }
    throw new RoomError("A sala está ocupada. Tente novamente.", 503);
  } catch (error) {
    if (error instanceof RoomError) return { error: error.message, status: error.status };
    throw error;
  }
}

export function databaseStore(db) {
  return {
    async expire(now) {
      await db.prepare("DELETE FROM rooms WHERE expires_at <= ?").bind(now).run();
      await db.prepare("DELETE FROM answer_frequency WHERE day < ?").bind(dayKey(now - 30 * 86_400_000)).run();
    },
    async frequencies(question) {
      const result = await db.prepare(
        "SELECT answer, SUM(votes) AS votes FROM answer_frequency WHERE question = ? GROUP BY answer"
      ).bind(question).all();
      return Object.fromEntries(result.results.map(row => [row.answer, row.votes]));
    },
    async insert(room, expiresAt) {
      const result = await db.prepare(
        "INSERT OR IGNORE INTO rooms (code, version, expires_at, state) VALUES (?, 0, ?, ?)"
      ).bind(room.code, expiresAt, JSON.stringify(room)).run();
      return result.meta.changes === 1;
    },
    async load(code, now) {
      const row = await db.prepare(
        "SELECT version, state FROM rooms WHERE code = ? AND expires_at > ?"
      ).bind(code, now).first();
      return row && { room: JSON.parse(row.state), version: row.version };
    },
    async save(room, version) {
      const row = await db.prepare(
        "UPDATE rooms SET version = version + 1, state = ? WHERE code = ? AND version = ? RETURNING version"
      ).bind(JSON.stringify(room), room.code, version).first();
      return Boolean(row);
    }
  };
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function readInput(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new TypeError("Missing request body");
  const decoder = new TextDecoder();
  let size = 0;
  let contents = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 2_048) {
      await reader.cancel();
      throw new RangeError("Request body too large");
    }
    contents += decoder.decode(value, { stream: true });
  }
  return JSON.parse(contents + decoder.decode());
}

export async function roomRequest(request, store) {
  const path = new URL(request.url).pathname;
  const match = /^\/api\/salas\/([A-Z2-9]{8})\/(join|state|start|answer|ready|configure|react)$/.exec(path);
  if (request.method !== "POST" || (!match && path !== "/api/salas")) {
    return json({ error: "Endereço inválido." }, 404);
  }
  let input;
  try {
    input = await readInput(request);
  } catch {
    return json({ error: "Pedido inválido." }, 400);
  }
  try {
    const result = await handleRooms(match?.[2] ?? "create", match?.[1], input, store);
    return result.error ? json({ error: result.error }, result.status) : json(result.value);
  } catch (error) {
    console.error(error);
    return json({ error: "Falha de conexão com a sala. Tente de novo." }, 503);
  }
}
