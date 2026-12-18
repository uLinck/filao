import assert from "node:assert/strict";
import test from "node:test";
import catalog from "./catalog/crafting.json" with { type: "json" };
import { craftingDuelRequest, craftingRequest } from "./crafting-server.js";
import { createCraftingChallenge, gradeCraft, recipeLookup, secretGrid } from "./public/crafting-rules.js";

test("shaped recipes accept offsets and mirrors, and shapeless recipes consume each ingredient once", () => {
  const find = recipeLookup([
    ["shaped", 1, [null, ["oak", "spruce"], "stick", "stick"], 2],
    ["shapeless", 1, ["paper", "paper", "leather"], 0]
  ]);
  assert.equal(find([null, null, null, null, "spruce", null, null, "stick", "stick"])[0], "shaped");
  assert.equal(find([null, "paper", "leather", null, null, null, null, "paper", null])[0], "shapeless");
  assert.equal(find([null, "paper", "leather", null, null, null, null, "leather", null]), undefined);
  assert.deepEqual(
    gradeCraft(["paper", "paper", "paper", "leather", null, null, null, null, null], ["paper", "paper", "leather"], 0),
    ["exact", "exact", "absent", "exact", null, null, null, null, null]
  );
  assert.deepEqual(
    gradeCraft(["wood", "iron", "iron", "wood", null, null, null, null, null], ["wood", "wood", null, "iron"], 2),
    ["exact", "present", "absent", "present", null, null, null, null, null]
  );
});

test("each round has a stable, solvable palette with other valid recipes", () => {
  const find = recipeLookup(catalog.recipes);
  const excluded = new Set();
  for (let round = 1; round <= 20; round++) {
    const seed = `fixture/${round}`;
    const { recipe, pattern, palette } = createCraftingChallenge(catalog, seed, excluded);
    const items = new Set(palette);
    assert.equal(items.size, 36);
    assert(!excluded.has(recipe[0]));
    assert.deepEqual(createCraftingChallenge(catalog, seed, excluded).palette, palette);
    assert(pattern.every(item => !item || items.has(item)));
    assert.equal(find(secretGrid(pattern, recipe[3]))[0], recipe[0]);
    const alternatives = catalog.recipes.filter(([out, , cells]) => out !== recipe[0] && cells.every(cell =>
      !cell || (Array.isArray(cell) ? cell.some(item => items.has(item)) : items.has(cell))
    ));
    assert(alternatives.length >= 8);
    excluded.add(recipe[0]);
  }
});

test("server rejects invalid or unavailable ingredients and stops at 10 attempts or a win", async () => {
  const run = "1b78f0b7-10f2-4b24-91ba-ef7c4fc5cd8a";
  const round = 1;
  const challenge = createCraftingChallenge(catalog, `${run}/${round}`);
  const { recipe, pattern, palette } = challenge;
  const post = guesses => craftingRequest(new Request("https://filao.test/api/crafting", {
    method: "POST", body: JSON.stringify({ run, round, guesses })
  }));
  const initial = await craftingRequest(new Request(`https://filao.test/api/crafting?run=${run}&round=${round}`));
  assert.deepEqual(await initial.json(), { palette });

  assert.equal((await post([Array(9).fill(null)])).status, 422);
  assert.equal((await post([Array(9).fill("not_in_palette")])).status, 400);
  const available = new Set(palette);
  const decoy = catalog.recipes.find(([out, , cells]) => out !== recipe[0] && cells.every(cell =>
    !cell || (Array.isArray(cell) ? cell.some(item => available.has(item)) : available.has(cell))
  ));
  const decoyGrid = secretGrid(decoy[2].map(cell => Array.isArray(cell) ? cell.find(item => available.has(item)) : cell), decoy[3]);
  const playing = await (await post([decoyGrid])).json();
  assert.equal(playing.attempts.length, 1);
  assert.equal(playing.finished, false);
  assert.equal(playing.solution, undefined);

  const loss = await (await post(Array(10).fill(decoyGrid))).json();
  assert.equal(loss.attempts.length, 10);
  assert.equal(loss.finished, true);
  assert.equal(loss.won, false);
  assert.equal(loss.solution.result, recipe[0]);

  const win = await (await post([decoyGrid, secretGrid(pattern, recipe[3])])).json();
  assert.equal(win.attempts.length, 2);
  assert.equal(win.finished, true);
  assert.equal(win.won, true);
});

test("daily Crafting shares a single recipe and changes at midnight in Brasília", async () => {
  const request = new Request("https://filao.test/api/crafting?mode=daily&round=1");
  const evening = Date.parse("2026-12-18T02:59:59Z");
  const first = await (await craftingRequest(request, evening)).json();
  const same = await (await craftingRequest(request, evening - 5000)).json();
  const next = await (await craftingRequest(request, evening + 1000)).json();
  assert.equal(first.run, "dia-20261217");
  assert.deepEqual(first, same);
  assert.equal(next.run, "dia-20261218");
  assert.notDeepEqual(first.palette, next.palette);
  const secondRound = new Request("https://filao.test/api/crafting?mode=daily&round=2");
  assert.equal((await craftingRequest(secondRound, evening)).status, 400);
});

test("duel shares palettes, hides the answer, and scores each round once", async () => {
  const records = new Map();
  const store = {
    async expire() {},
    async insert(room) {
      if (records.has(room.code)) return false;
      records.set(room.code, { room: structuredClone(room), version: 0 });
      return true;
    },
    async load(code) { return structuredClone(records.get(code)); },
    async save(room, version) {
      if (records.get(room.code).version !== version) return false;
      records.set(room.code, { room: structuredClone(room), version: version + 1 });
      return true;
    }
  };
  const host = "a".repeat(32);
  const guest = "b".repeat(32);
  const now = 10_000;
  const send = (body, time = now) => craftingDuelRequest(new Request("https://filao.test/api/crafting/duel", {
    method: "POST", body: JSON.stringify(body)
  }), store, time);
  const created = await (await send({ action: "create", key: host, name: "Ana", total: 2 })).json();
  const { code } = created;
  assert.equal(created.phase, "lobby");
  assert.equal((await send({ action: "start", code, key: host })).status, 409);
  await send({ action: "join", code, key: guest, name: "Beto" });
  assert.equal((await send({ action: "start", code, key: guest })).status, 409);
  const first = await (await send({ action: "start", code, key: host })).json();
  const peer = await (await send({ action: "state", code, key: guest })).json();
  assert.deepEqual(first.palette, peer.palette);
  assert.equal(first.seconds, 180);
  const { run } = records.get("craft:" + code).room;
  const challenge = createCraftingChallenge(catalog, `${run}/1`);
  const cells = secretGrid(challenge.pattern, challenge.recipe[3]);
  const guess = { action: "guess", code, key: host, round: 1, attempt: 0, cells };
  const waiting = await (await send(guess)).json();
  assert.equal(waiting.progress.won, true);
  assert.equal(waiting.solution, undefined);
  assert.equal((await (await send(guess)).json()).guesses.length, 1);
  const reveal = await (await send({ ...guess, key: guest })).json();
  assert.equal(reveal.phase, "reveal");
  assert.equal(reveal.solution.result, challenge.recipe[0]);
  assert.deepEqual(reveal.players.map(player => player.wins), [1, 1]);
  const second = await (await send({ action: "next", code, key: guest, round: 1 })).json();
  assert.equal(second.round, 2);
  assert.notDeepEqual(second.palette, first.palette);
  assert.equal(second.solution, undefined);
  const finished = await (await send({ action: "state", code, key: guest }, now + 180_000)).json();
  assert.equal(finished.phase, "finished");
  assert.equal(finished.timedOut, true);
  assert.deepEqual(finished.players.map(player => player.wins), [1, 1]);
});
