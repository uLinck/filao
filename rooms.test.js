import assert from "node:assert/strict";
import test from "node:test";
import { handleRooms, normalizeSettings, rarity } from "./rooms.js";
import catalog from "./catalog/catalog.json" with { type: "json" };

const playerKey = seat => seat.toString(16).repeat(32);
const now = Date.UTC(2026, 11, 17, 19);

function roomStore(initialRoom, counts = {}) {
  let saved = { room: initialRoom, version: 0 };
  return {
    load: async () => saved.room && structuredClone(saved),
    frequencies: async () => counts,
    expire: async () => {},
    async insert(room) {
      saved = { room: structuredClone(room), version: 0 };
      return true;
    },
    async save(room, version) {
      if (version !== saved.version) return false;
      saved = { room: structuredClone(room), version: version + 1 };
      return true;
    }
  };
}

const byTier = question => tier => Object.keys(question.answers).find(name => question.answers[name] === tier);
const sample = catalog.prompts.findIndex(question => {
  const tiers = Object.values(question.answers);
  return tiers.includes(1) && tiers.some(tier => tier >= 4)
    && catalog.categories[question.category].some(name => !Object.hasOwn(question.answers, name));
});

function groupRound(settings) {
  const question = catalog.prompts[sample];
  return {
    code: "CAVA2345", phase: "question", mode: "duel", bank: catalog.version, round: 0, draw: [sample, sample],
    players: [0, 1, 2, 3].map(seat => ({ key: playerKey(seat), name: `Jogador ${seat}`, depth: 0 })),
    deadline: now + 30_000, answers: [null, null, null, null], ready: [false, false, false, false],
    history: [], settings: normalizeSettings(settings), question
  };
}

test("settings fall back to defaults and clamp what players send", () => {
  assert.deepEqual(normalizeSettings("nada"), {
    rounds: 7, seconds: 30, level: "facil", categories: Object.keys(catalog.categories),
    hints: true, split: true, reveal: 30
  });
  const custom = normalizeSettings({ rounds: 99, seconds: 17, level: "dificil", categories: ["Comidas", "Inexistente"], hints: false, split: false, reveal: 60 });
  assert.deepEqual(custom, { rounds: 15, seconds: 30, level: "dificil", categories: ["Comidas"], hints: false, split: false, reveal: 60 });
});

test("an older lobby can fill up to four seats during simultaneous joins", async () => {
  const code = "CAVA2345";
  const store = roomStore({
    code, phase: "lobby", players: [{ key: playerKey(0), name: "Anfitrião", depth: 0 }, null],
    deadline: null, draw: [], round: 0, answers: [null, null], ready: [false, false]
  });

  const attempt = seat => handleRooms("join", code, { key: playerKey(seat), name: `Jogador ${seat}` }, store, now);
  const results = await Promise.all([1, 2, 3, 4].map(attempt));
  const admitted = results.filter(result => result.value);
  assert.equal(admitted.length, 3);
  assert.deepEqual(admitted.map(result => result.value.you).sort(), [1, 2, 3]);
  assert.equal(results.find(result => !result.value).status, 409);

  const started = await handleRooms("start", code, { key: playerKey(0) }, store, now);
  assert.equal(started.value.phase, "question");
  assert.equal(started.value.capacity, 4);
  assert.equal(started.value.deadline, now + 30_000);
  assert.deepEqual(started.value.answered, [false, false, false, false]);
  const { room } = await store.load();
  const rejoinSeat = await handleRooms("join", code, { key: room.players[3].key }, store, now);
  assert.equal(rejoinSeat.value.you, 3);
  assert.equal(rejoinSeat.value.deadline, started.value.deadline);
});

test("everyone sees every answer, and only shared correct answers are halved", async () => {
  const { question, ...initial } = groupRound();
  const store = roomStore(initial);
  const obvious = byTier(question)(1);
  const rare = Object.keys(question.answers).find(name => question.answers[name] >= 4);
  const wrong = catalog.categories[question.category].find(name => !Object.hasOwn(question.answers, name));

  const reply = (seat, answer) => handleRooms("answer", initial.code, { key: playerKey(seat), round: 0, answer }, store, now);
  await reply(0, obvious);
  await reply(1, obvious);
  assert.equal((await reply(2, rare)).value.results, null);
  const { value } = await reply(3, wrong);

  assert.equal(value.phase, "reveal");
  assert.deepEqual(value.results.map(result => result.kind), ["duplicate", "duplicate", "correct", "wrong"]);
  assert.deepEqual(value.results.map(result => result.name), [obvious, obvious, rare, wrong]);
  const blocks = rarity(question, {}).answers;
  const half = Math.ceil(blocks.get(obvious).blocks / 2);
  assert.deepEqual(value.players.map(player => player.depth), [half, half, blocks.get(rare).blocks, 0]);
  assert.deepEqual(value.history, [{ category: question.category, prompt: question.prompt, results: value.results.map(({ percent, ...result }) => result) }]);
  assert.equal(value.deadline, now + 30_000);
});

test("without split, repeated answers keep their full blocks", async () => {
  const { question, ...initial } = groupRound({ split: false });
  const store = roomStore(initial);
  const obvious = byTier(question)(1);
  let value;
  for (const seat of [0, 1, 2, 3]) {
    ({ value } = await handleRooms("answer", initial.code, { key: playerKey(seat), round: 0, answer: obvious }, store, now));
  }
  const full = rarity(question, {}).answers.get(obvious).blocks;
  assert.deepEqual(value.players.map(player => player.depth), [full, full, full, full]);
  assert.ok(value.results.every(result => result.kind === "duplicate"));
});

test("real answers pull an estimated rarity toward what players actually pick", () => {
  const question = catalog.prompts[sample];
  const pick = byTier(question);
  const obvious = pick(1);
  const obscure = Object.keys(question.answers).find(name => question.answers[name] >= 4);
  const estimate = rarity(question, {});
  assert.equal(estimate.answers.get(obvious).blocks, 3);
  assert.equal(estimate.insights.estimated, true);
  assert.equal(estimate.insights.common[0].percent, null);

  const measured = rarity(question, { [obscure]: 30 });
  assert.ok(measured.answers.get(obscure).blocks <= 3, "the answer everyone gave is now common");
  assert.ok(measured.answers.get(obvious).blocks >= 9, "the answer nobody gave became valuable");
  assert.equal(measured.answers.get(obscure).percent, 100);
  assert.equal(measured.insights.estimated, false);
  assert.deepEqual(measured.insights.common, [{ name: obscure, percent: 100 }], "only answers someone gave count as most picked");
});

test("only the host changes the rules, and a finished duel reopens its lobby", async () => {
  const code = "CAVA2345";
  const store = roomStore({
    code, phase: "finished", mode: "duel", bank: catalog.version, round: 6, draw: [0, 1, 2, 3, 4, 5, 6],
    players: [0, 1].map(seat => ({ key: playerKey(seat), name: `Jogador ${seat}`, depth: 20 })),
    deadline: null, answers: [null, null], ready: [true, true], history: [], settings: normalizeSettings()
  });
  const settings = { rounds: 3, seconds: 90, level: "misto", categories: ["Criaturas", "Biomas"], reveal: 10 };

  const denied = await handleRooms("configure", code, { key: playerKey(1), settings }, store, now);
  assert.equal(denied.status, 403);

  const lobby = await handleRooms("configure", code, { key: playerKey(0), settings }, store, now);
  assert.equal(lobby.value.phase, "lobby");
  assert.deepEqual(lobby.value.players.map(player => player.depth), [0, 0]);
  assert.equal(lobby.value.settings.seconds, 90);
  assert.equal((await handleRooms("join", code, { key: playerKey(2), name: "Novata" }, store, now)).value.you, 2);

  const started = await handleRooms("start", code, { key: playerKey(0) }, store, now);
  assert.equal(started.value.rounds, 3);
  assert.equal(started.value.deadline, now + 90_000);
  const { room } = await store.load();
  assert.ok(room.draw.every(index => ["Criaturas", "Biomas"].includes(catalog.prompts[index].category)));
  assert.equal(new Set(room.draw.slice(0, 2).map(index => catalog.prompts[index].category)).size, 2);
});

test("the daily match is the same for everyone and ignores custom rules", async () => {
  const create = async settings => {
    const store = roomStore(null);
    const { value } = await handleRooms("create", null, { key: playerKey(1), mode: "daily", settings }, store, now);
    return { value, room: (await store.load()).room };
  };
  const first = await create();
  const second = await create({ rounds: 3, seconds: 120, level: "dificil" });
  assert.deepEqual(first.room.draw, second.room.draw);
  assert.equal(second.value.rounds, 7);
  assert.equal(second.value.settings.seconds, 30);
  assert.ok(first.room.draw.every(index => catalog.prompts[index].level === "facil"));

  const store = roomStore(null);
  const custom = { rounds: 3, seconds: 45, categories: ["Biomas"] };
  const { value } = await handleRooms("create", null, { key: playerKey(1), mode: "random", settings: custom }, store, now);
  const replay = roomStore(null);
  const challenge = await handleRooms("create", null, { key: playerKey(2), mode: "challenge", challenge: value.challenge, settings: custom }, replay, now);
  assert.deepEqual((await replay.load()).room.draw, (await store.load()).room.draw);
  assert.equal(challenge.value.deadline, now + 45_000);
});
