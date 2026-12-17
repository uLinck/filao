import assert from "node:assert/strict";
import test from "node:test";
import { handleRooms } from "./rooms.js";
import catalog from "./catalog/java-1.21.11.json" with { type: "json" };

const playerKey = seat => seat.toString(16).repeat(32);
const now = Date.UTC(2026, 11, 17, 19);

function roomStore(initialRoom) {
  let saved = { room: initialRoom, version: 0 };
  return {
    load: async () => structuredClone(saved),
    frequencies: async () => ({}),
    async save(room, version) {
      if (version !== saved.version) return false;
      saved = { room: structuredClone(room), version: version + 1 };
      return true;
    }
  };
}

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
  assert.deepEqual(started.value.answered, [false, false, false, false]);
  const { room } = await store.load();
  const rejoinSeat = await handleRooms("join", code, { key: room.players[3].key }, store, now);
  assert.equal(rejoinSeat.value.you, 3);
  assert.equal(rejoinSeat.value.deadline, started.value.deadline);
});

test("only players sharing a correct answer halve their score in a group round", async () => {
  const code = "CAVA2345";
  const saddle = catalog.prompts.findIndex(question => question.prompt.includes("achou uma sela"));
  const question = catalog.prompts[saddle];
  const wrong = catalog.categories[question.category].find(name => !Object.hasOwn(question.scores, name));
  const store = roomStore({
    code, phase: "question", mode: "duel", bank: catalog.version, round: 0, draw: [saddle, saddle],
    players: [0, 1, 2, 3].map(seat => ({ key: playerKey(seat), name: `Jogador ${seat}`, depth: 0 })),
    deadline: now + 15_000, answers: [null, null, null, null], ready: [false, false, false, false]
  });

  const reply = (seat, answer) => handleRooms("answer", code, { key: playerKey(seat), round: 0, answer }, store, now);
  await reply(0, "Cavalo");
  await reply(1, "Cavalo");
  const waiting = await reply(2, "Náutilo-Zumbi");
  assert.equal(waiting.value.phase, "question");
  assert.equal(waiting.value.results, null);

  const { value } = await reply(3, wrong);
  assert.equal(value.phase, "reveal");
  assert.deepEqual(value.results.map(result => result.kind), ["duplicate", "duplicate", "correct", "wrong"]);
  const half = Math.ceil(question.scores.Cavalo / 2);
  assert.deepEqual(value.players.map(player => player.depth), [half, half, question.scores["Náutilo-Zumbi"], 0]);

  const ready = seat => handleRooms("ready", code, { key: playerKey(seat), round: 0 }, store, now);
  await ready(0);
  await ready(1);
  assert.equal((await ready(2)).value.phase, "reveal");
  assert.equal((await ready(3)).value.round, 1);
});
