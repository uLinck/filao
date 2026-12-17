import { questions } from "./questions.js";
import catalog from "./catalog/java-1.21.11.json" with { type: "json" };

export const ROUND_COUNT = 7;
const ANSWER_TIME = 15_000;
const REVEAL_TIME = 20_000;
const ROOM_LIFETIME = 3 * 60 * 60 * 1_000;
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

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

function drawQuestions(bank) {
  const indices = bank.map((_, index) => index);
  for (let index = indices.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [indices[index], indices[other]] = [indices[other], indices[index]];
  }
  return indices.slice(0, ROUND_COUNT);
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
  room.answers = [null, null];
  room.ready = [false, false];
}

function updatePhase(room, now) {
  if (room.phase === "question" && (now >= room.deadline || room.answers.every(Boolean))) {
    const question = questionAt(room);
    const bases = room.answers.map(answer => Object.hasOwn(question.scores, answer?.name)
      ? question.scores[answer.name]
      : 0);
    const duplicate = bases.every(Boolean) && room.answers[0].name === room.answers[1].name;
    room.results = room.players.map((player, index) => {
      const blocks = duplicate ? Math.ceil(bases[index] / 2) : bases[index];
      player.depth += blocks;
      const kind = !room.answers[index] ? "timeout" : !blocks ? "wrong" : duplicate ? "duplicate" : "correct";
      return { name: room.answers[index]?.name ?? "", blocks, kind };
    });
    room.phase = "reveal";
    room.deadline = now + REVEAL_TIME;
    return true;
  }

  if (room.phase === "reveal" && (now >= room.deadline || room.ready.every(Boolean))) {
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
  return {
    code: room.code,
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
    rareExamples: room.phase === "reveal"
      ? Object.entries(question.scores).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => name)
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

function perform(room, you, key, action, input, now) {
  if (action === "join") {
    if (you >= 0) return false;
    if (room.players[1] || room.phase !== "lobby") throw new RoomError("Essa sala já está cheia.", 409);
    room.players[1] = newPlayer(playerName(input.name), key);
    return true;
  }
  if (you < 0) throw new RoomError("Entre na sala para participar.", 403);
  if (action === "state") return false;

  if (action === "start" && you === 0 && room.players[1] && ["lobby", "finished"].includes(room.phase)) {
    room.players.forEach(player => { player.depth = 0; });
    room.round = 0;
    const previousDraw = room.draw;
    const sameBank = room.bank === catalog.version;
    room.bank = catalog.version;
    room.draw = drawQuestions(catalog.prompts);
    if (sameBank && room.draw[0] === previousDraw[0]) room.draw.push(room.draw.shift());
    openRound(room, now);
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
      const host = newPlayer(playerName(input.name), key);
      await store.expire(now);
      for (let attempt = 0; attempt < 5; attempt++) {
        const room = {
          code: roomCode(), phase: "lobby", players: [host, null], deadline: null,
          draw: [], round: 0, answers: [null, null], ready: [false, false]
        };
        if (await store.insert(room, now + ROOM_LIFETIME)) return { value: roomView(room, key, now, input.catalogVersion) };
      }
    } else {
      for (let attempt = 0; attempt < 6; attempt++) {
        const record = await store.load(code, now);
        if (!record) throw new RoomError("Essa sala não existe ou expirou. Crie outra e envie o novo link.", 404);
        const room = record.room;
        const you = room.players.findIndex(player => player?.key === key);
        const advanced = updatePhase(room, now);
        const acted = perform(room, you, key, action, input, now);
        const revealed = acted && updatePhase(room, now);
        if (advanced || acted || revealed) {
          if (!await store.save(room, record.version)) continue;
        }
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
      const result = await db.prepare(
        "UPDATE rooms SET version = version + 1, state = ? WHERE code = ? AND version = ?"
      ).bind(JSON.stringify(room), room.code, version).run();
      return result.meta.changes === 1;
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
