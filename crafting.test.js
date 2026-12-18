import assert from "node:assert/strict";
import test from "node:test";
import catalog from "./catalog/crafting.json" with { type: "json" };
import { craftingRequest } from "./crafting-server.js";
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
