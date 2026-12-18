import craftingCatalog from "./catalog/crafting.json" with { type: "json" };
import { MAX_ATTEMPTS, MAX_ROUNDS, createCraftingChallenge, gradeGuess, recipeLookup, secretGrid } from "./public/crafting-rules.js";
import { dayKey } from "./public/stats.js";

const findCraft = recipeLookup(craftingCatalog.recipes);
const recentCrafts = new Map();

function craftForRound(run, round) {
  if (!recentCrafts.has(run)) {
    if (recentCrafts.size === 24) recentCrafts.delete(recentCrafts.keys().next().value);
    recentCrafts.set(run, []);
  }
  const rounds = recentCrafts.get(run);
  while (rounds.length < round) {
    const excluded = new Set(rounds.map(({ recipe }) => recipe[0]));
    const seed = `${run}/${rounds.length + 1}`;
    rounds.push(createCraftingChallenge(craftingCatalog, seed, excluded));
  }
  return rounds[round - 1];
}

function craftResponse(data, status) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function craftingRequest(request, now = Date.now()) {
  const method = request.method;
  const params = new URL(request.url).searchParams;
  if (method !== "GET" && method !== "POST") return craftResponse({ error: "Método inválido." }, 405);
  const daily = `dia-${dayKey(now)}`;
  const input = method === "GET"
    ? { run: params.get("mode") === "daily" ? daily : params.get("run"), round: Number(params.get("round")), guesses: [] }
    : await request.json().catch(() => null);
  const { run, round, guesses } = input ?? {};
  if (typeof run !== "string" || (run !== daily && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(run))
      || (run === daily && round !== 1)
      || !Number.isInteger(round) || round < 1 || round > MAX_ROUNDS) {
    return craftResponse({ error: "Partida ou rodada inválida." }, 400);
  }
  const challenge = craftForRound(run, round);
  if (method === "GET") return craftResponse(run === daily ? { run, palette: challenge.palette } : { palette: challenge.palette });

  const state = craftAttempts(challenge, guesses);
  return craftResponse(state, state.status);
}

function craftAttempts(challenge, guesses, forceReveal = false) {
  const { recipe, pattern, palette } = challenge;
  const available = new Set(palette);
  if (!Array.isArray(guesses) || guesses.length > MAX_ATTEMPTS || guesses.some(cells =>
    !Array.isArray(cells) || cells.length !== 9 || cells.some(item => item !== null && !available.has(item))
  )) return { error: "Confira os itens da mesa.", status: 400 };

  const [result, count, , width] = recipe;
  const attempts = [];
  let winningGrid;
  for (const cells of guesses) {
    const preview = findCraft(cells);
    if (!preview) return { error: "Essa combinação não forma uma receita.", status: 422 };
    const { marks, won } = gradeGuess(cells, challenge);
    attempts.push({ result: won ? result : preview[0], marks });
    if (won) {
      winningGrid = cells;
      break;
    }
  }
  const won = Boolean(winningGrid);
  const finished = forceReveal || won || attempts.length === MAX_ATTEMPTS;
  return {
    attempts, won, finished,
    ...(finished && { solution: { result, count, cells: winningGrid ?? secretGrid(pattern, width) } })
  };
}

const CRAFT_DUEL_SECONDS = 180;
const CRAFT_DUEL_TTL = 3 * 60 * 60 * 1_000;

function craftDuelPlayer(key, name) {
  return { key, name, wins: 0, solvedAttempts: 0, guesses: [], done: false, won: false };
}

function openCraftDuelRound(room, now) {
  room.phase = "playing";
  room.round++;
  room.deadline = now + CRAFT_DUEL_SECONDS * 1_000;
  for (const player of room.players) Object.assign(player, { guesses: [], done: false, won: false });
}

function settleCraftDuelRound(room, now) {
  if (room.phase !== "playing" || (now < room.deadline && !room.players.every(player => player.done))) return false;
  room.phase = room.round === room.total ? "finished" : "reveal";
  for (const player of room.players) {
    if (!player.won) continue;
    player.wins++;
    player.solvedAttempts += player.guesses.length;
  }
  return true;
}

function craftDuelView(room, you, now) {
  const player = room.players[you];
  const reveal = room.phase === "reveal" || room.phase === "finished";
  const state = {
    code: room.code.slice(6), you, phase: room.phase, round: room.round, total: room.total,
    seconds: Math.max(0, Math.ceil((room.deadline - now) / 1_000)),
    players: room.players.map(({ name, wins, solvedAttempts, done, won }) => ({
      name, wins, solvedAttempts, done, ...(reveal && { won })
    }))
  };
  if (!room.round) return state;
  const challenge = craftForRound(room.run, room.round);
  const { solution, ...progress } = craftAttempts(challenge, player.guesses, reveal);
  return {
    ...state, palette: challenge.palette, guesses: player.guesses, progress,
    ...(reveal && { solution, timedOut: !player.done })
  };
}

export async function craftingDuelRequest(request, store, now = Date.now()) {
  if (request.method !== "POST") return craftResponse({ error: "Método inválido." }, 405);
  const input = await request.json().catch(() => null);
  const { action, code, key, name, total } = input ?? {};
  if (typeof key !== "string" || !/^[a-f0-9]{32}$/.test(key)) return craftResponse({ error: "Sessão inválida." }, 403);
  const nick = typeof name === "string" ? name.trim().replace(/\s+/g, " ").slice(0, 20) : "";

  if (action === "create") {
    if (!nick || !Number.isInteger(total) || total < 1 || total > MAX_ROUNDS) {
      return craftResponse({ error: "Informe o apelido e o número de rodadas." }, 400);
    }
    await store.expire(now);
    for (let attempt = 0; attempt < 5; attempt++) {
      const room = {
        code: "craft:" + crypto.randomUUID().slice(0, 8).toUpperCase(), run: crypto.randomUUID(),
        phase: "lobby", total, round: 0, deadline: now, players: [craftDuelPlayer(key, nick)]
      };
      if (await store.insert(room, now + CRAFT_DUEL_TTL)) return craftResponse(craftDuelView(room, 0, now));
    }
  } else if (typeof code === "string" && /^[A-F0-9]{8}$/.test(code)) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const record = await store.load("craft:" + code, now);
      if (!record) return craftResponse({ error: "Essa sala não existe ou expirou." }, 404);
      const { room, version } = record;
      let you = room.players.findIndex(player => player.key === key);
      let changed = false;
      if (you < 0) {
        if (action !== "join" || !nick) return craftResponse({ error: "Entre na sala com seu apelido." }, 403);
        if (room.phase !== "lobby" || room.players.length >= 4) return craftResponse({ error: "A sala está cheia ou já começou." }, 409);
        you = room.players.push(craftDuelPlayer(key, nick)) - 1;
        changed = true;
      }
      if (settleCraftDuelRound(room, now)) changed = true;
      if (action === "start" && room.phase === "lobby") {
        if (you !== 0 || room.players.length < 2) return craftResponse({ error: "O anfitrião pode começar com pelo menos dois jogadores." }, 409);
        openCraftDuelRound(room, now);
        changed = true;
      } else if (action === "next" && room.phase === "reveal" && input.round === room.round) {
        openCraftDuelRound(room, now);
        changed = true;
      } else if (action === "guess" && room.phase === "playing" && input.round === room.round) {
        const player = room.players[you];
        if (!player.done && input.attempt === player.guesses.length) {
          const guesses = [...player.guesses, input.cells];
          const state = craftAttempts(craftForRound(room.run, room.round), guesses);
          if (state.error) return craftResponse({ error: state.error }, state.status);
          Object.assign(player, { guesses, done: state.finished, won: state.won });
          settleCraftDuelRound(room, now);
          changed = true;
        }
      }
      if (changed && !await store.save(room, version)) continue;
      return craftResponse(craftDuelView(room, you, now));
    }
  } else {
    return craftResponse({ error: "Confira o código da sala." }, 400);
  }
  return craftResponse({ error: "Não foi possível atualizar a sala. Tente novamente." }, 503);
}
