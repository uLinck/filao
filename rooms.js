import { questions } from "./questions.js";
import catalog from "./catalog/java-1.21.11.json" with { type: "json" };

export const ROUND_COUNT = 7;
const ROOM_CAPACITY = 4;
const ANSWER_TIME = 15_000;
const REVEAL_TIME = 20_000;
const ROOM_LIFETIME = 3 * 60 * 60 * 1_000;
const MINIMUM_SAMPLE = 8;
const COMMON_SHARE = 0.25;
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

function drawQuestions(bank, random) {
  const indices = bank.map((_, index) => index);
  for (let index = indices.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [indices[index], indices[other]] = [indices[other], indices[index]];
  }
  return indices.slice(0, ROUND_COUNT);
}

function solo(room) {
  return (room.mode ?? "duel") !== "duel";
}

function questionAt(room) {
  return (room.bank === catalog.version ? catalog.prompts : questions)[room.draw[room.round]];
}

function optionsFor(question) {
  return question.options ?? catalog.categories[question.category];
}

function openRound(room, now) {
  room.phase = "question";
  room.deadline = now + ANSWER_TIME;
  room.answers = room.players.map(() => null);
  room.ready = room.players.map(() => false);
}

function startGame(room, now) {
  room.players = room.players.filter(Boolean);
  room.players.forEach(player => { player.depth = 0; });
  room.round = 0;
  room.history = [];
  const previousFirst = room.bank === catalog.version ? room.draw[0] : undefined;
  room.bank = catalog.version;
  if (room.mode === "daily") room.challenge = `dia-${dayKey(now)}`;
  if (room.mode === "random") room.challenge = `livre-${roomCode()}`;
  const isSolo = solo(room);
  room.draw = drawQuestions(catalog.prompts, isSolo ? randomFor(room.challenge) : Math.random);
  if (!isSolo && room.draw[0] === previousFirst) room.draw.push(room.draw.shift());
  openRound(room, now);
}

async function measureRarity(day, question, store) {
  const counts = await store.frequencies(day, question.prompt);
  const answers = Object.entries(question.scores);
  const sampled = answers.reduce((total, [name]) => total + (counts[name] ?? 0), 0);
  if (sampled < MINIMUM_SAMPLE) {
    return {
      scores: question.scores,
      sampled,
      estimated: true,
      common: [...answers].sort((a, b) => a[1] - b[1]).slice(0, 3).map(([name]) => ({ name })),
      rare: [...answers].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => ({ name }))
    };
  }
  const byFrequency = answers.map(([name]) => ({ name, votes: counts[name] ?? 0 }))
    .sort((a, b) => b.votes - a.votes);
  const commonVotes = sampled * COMMON_SHARE;
  const scores = Object.fromEntries(byFrequency.map(({ name, votes }) =>
    [name, 25 - Math.round(23 * Math.min(1, votes / commonVotes))]));
  const withPercent = ({ name, votes }) => ({ name, percent: Math.round(votes * 100 / sampled) });
  return {
    scores,
    sampled,
    estimated: false,
    common: byFrequency.filter(answer => answer.votes > 0).slice(0, 3).map(withPercent),
    rare: byFrequency.slice(-3).reverse().map(withPercent)
  };
}

async function updatePhase(room, now, store) {
  if (room.phase === "question" && (now >= room.deadline || room.answers.every(Boolean))) {
    const question = questionAt(room);
    const day = dayKey(now);
    const { scores, ...insights } = await measureRarity(day, question, store);
    const bases = room.answers.map(answer => Object.hasOwn(scores, answer?.name)
      ? scores[answer.name]
      : 0);
    const repeats = new Map();
    for (const [index, answer] of room.answers.entries()) {
      if (bases[index]) repeats.set(answer.name, (repeats.get(answer.name) ?? 0) + 1);
    }
    room.results = room.players.map((player, index) => {
      const name = room.answers[index]?.name ?? "";
      const duplicate = bases[index] > 0 && repeats.get(name) > 1;
      const blocks = duplicate ? Math.ceil(bases[index] / 2) : bases[index];
      player.depth += blocks;
      const kind = !room.answers[index] ? "timeout" : !blocks ? "wrong" : duplicate ? "duplicate" : "correct";
      return { name, blocks, kind };
    });
    room.insights = insights;
    room.history ??= [];
    room.history.push(room.results.map(result => result.blocks));
    room.vote = { day, question: question.prompt };
    room.phase = "reveal";
    room.deadline = solo(room) ? null : now + REVEAL_TIME;
    return true;
  }

  if (room.phase === "reveal" && ((room.deadline != null && now >= room.deadline) || room.ready.every(Boolean))) {
    if (room.round + 1 < ROUND_COUNT) {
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
  const question = room.phase === "question" || room.phase === "reveal"
    ? questionAt(room)
    : null;
  const sendOptions = question && (question.options || catalogVersion !== catalog.version);
  const insights = room.phase === "reveal" ? room.insights ?? null : null;
  return {
    code: room.code,
    mode: room.mode ?? "duel",
    capacity: solo(room) ? 1 : ROOM_CAPACITY,
    challenge: room.challenge ?? null,
    you,
    phase: room.phase,
    round: room.round,
    rounds: ROUND_COUNT,
    deadline: room.deadline,
    serverTime: now,
    players: room.players.map(player => player && { name: player.name, depth: player.depth }),
    question: question && {
      category: question.category,
      prompt: question.prompt,
      options: sendOptions ? optionsFor(question) : undefined
    },
    answered: room.answers.map(Boolean),
    ready: room.ready,
    results: room.phase === "reveal" ? room.results : null,
    insights,
    history: room.history ?? [],
    rareExamples: room.phase === "reveal"
      ? insights?.rare.slice(0, 2).map(({ name }) => name)
        ?? Object.entries(question.scores).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => name)
      : []
  };
}

function playerName(name) {
  const cleaned = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  if (cleaned.length < 1 || cleaned.length > 20) {
    throw new RoomError("Use um apelido de 1 a 20 caracteres.");
  }
  return cleaned;
}

function perform(room, you, action, input, now) {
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
    if (!optionsFor(question).includes(input.answer)) throw new RoomError("Escolha uma opção do filtro.");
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
      const host = newPlayer(mode === "duel" ? playerName(input.name) : "Você", key);
      await store.expire(now);
      for (let attempt = 0; attempt < 5; attempt++) {
        const room = {
          code: roomCode(), phase: "lobby", players: [host], deadline: null,
          draw: [], round: 0, answers: [null], ready: [false], mode,
          challenge: mode === "challenge" ? input.challenge : null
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
        const you = room.players.findIndex(player => player?.key === key);
        let changed;
        if (you < 0) {
          if (action !== "join") throw new RoomError("Entre na sala para participar.", 403);
          const players = room.players.filter(Boolean);
          if (solo(room) || players.length >= ROOM_CAPACITY) {
            throw new RoomError("Essa sala já está cheia.", 409);
          }
          if (room.phase !== "lobby") throw new RoomError("A partida já começou.", 409);
          room.players = [...players, newPlayer(playerName(input.name), key)];
          changed = true;
        } else {
          changed = await updatePhase(room, now, store);
          if (!changed && perform(room, you, action, input, now)) {
            await updatePhase(room, now, store);
            changed = true;
          }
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
    async frequencies(day, question) {
      const result = await db.prepare(
        "SELECT answer, votes FROM answer_frequency WHERE day = ? AND question = ?"
      ).bind(day, question).all();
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
    if (size > 1_024) {
      await reader.cancel();
      throw new RangeError("Request body too large");
    }
    contents += decoder.decode(value, { stream: true });
  }
  return JSON.parse(contents + decoder.decode());
}

export async function roomRequest(request, store) {
  const path = new URL(request.url).pathname;
  const match = /^\/api\/salas\/([A-Z2-9]{8})\/(join|state|start|answer|ready)$/.exec(path);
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
