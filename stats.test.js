import { test } from "node:test";
import assert from "node:assert/strict";
import { achievements, dayKey, recordGame, shareText, streakOn, unlock, untilNextDay } from "./public/stats.js";

test("o dia segue o horário de Brasília, como o id dia-AAAAMMDD do servidor", () => {
  assert.equal(dayKey(new Date("2026-12-18T02:59:00Z")), "20261217");
  assert.equal(dayKey(new Date("2026-12-18T03:00:00Z")), "20261218");
});

test("sequência, recordes e partidas jogadas", () => {
  let { stats, record } = recordGame({}, { mode: "daily", day: "20261231", blocks: 40 });
  assert.deepEqual([stats.streak, stats.played, stats.best.daily, record], [1, 1, 40, false]);
  ({ stats, record } = recordGame(stats, { mode: "daily", day: "20270101", blocks: 55 }));
  assert.deepEqual([stats.streak, stats.best.daily, record], [2, 55, true]);
  ({ stats, record } = recordGame(stats, { mode: "daily", day: "20270101", blocks: 30 }));
  assert.deepEqual([stats.streak, stats.best.daily, record, stats.played], [2, 55, false, 3]);
  assert.equal(streakOn(stats, "20270102"), 2);
  assert.equal(streakOn(stats, "20270103"), 0);
  ({ stats } = recordGame(stats, { mode: "daily", day: "20270104", blocks: 10 }));
  assert.equal(stats.streak, 1);

  ({ stats, record } = recordGame(stats, { mode: "random", blocks: 20 }));
  assert.deepEqual([stats.best.random, record], [20, false]);
  ({ stats, record } = recordGame(stats, { mode: "random", blocks: 21 }));
  assert.deepEqual([stats.best.random, stats.best.daily, record], [21, 55, true]);
  ({ stats, record } = recordGame(stats, { mode: "duel", blocks: 99 }));
  assert.deepEqual([stats.played, stats.best.duel, record], [7, undefined, false]);
});

test("texto de compartilhamento com um quadrado por rodada", () => {
  const results = [0, 3, 8, 12, 16, 25].map(blocks => ({ blocks }));
  assert.equal(shareText({ challenge: "dia-20261217", blocks: 64, results, url: "https://x/?desafio=dia-20261217" }),
    "Filão · 17/12 · 64 blocos\n⬛🟫🟩🟦🟪🟨\nhttps://x/?desafio=dia-20261217");
  assert.equal(shareText({ challenge: "livre-ABCDEFGH", blocks: 1, results: [{ blocks: 1 }], url: "u" }), "Filão · Livre · 1 bloco\n🟫\nu");
});

test("o desafio novo sai à meia-noite de Brasília", () => {
  assert.equal(untilNextDay(Date.parse("2026-12-18T02:59:59Z")), 1_000);
  assert.equal(untilNextDay(Date.parse("2026-12-18T03:00:00Z")), 86_400_000);
  assert.equal(untilNextDay(Date.parse("2026-12-17T15:00:00Z")), 12 * 3_600_000);
});

test("conquistas desbloqueiam uma vez, com os fatos do momento", () => {
  const ids = ({ unlocked }) => unlocked.map(({ id }) => id);
  const round = blocks => ({ kind: blocks ? "correct" : "wrong", blocks });
  let step = unlock({}, { results: [round(0)] });
  assert.deepEqual(ids(step), []);
  step = unlock(step.stats, { results: [round(0), round(25), round(12)], depth: 37 });
  assert.deepEqual(ids(step), ["primeira-escavacao", "primeira-lendaria"]);
  step = unlock(step.stats, { results: [round(25), round(12), round(25)], depth: 120 });
  assert.deepEqual(ids(step), ["tres-raras", "cem-blocos", "magma"]);
  assert.deepEqual(ids(unlock(step.stats, { results: [round(25)], depth: 130 })), []);
  assert.deepEqual(step.stats.achievements.length, 5);

  const perfect = [3, 7, 8, 9, 2].map(round);
  assert.deepEqual(ids(unlock({}, { results: perfect, depth: 29 })), ["primeira-escavacao"]);
  assert.ok(ids(unlock({}, { results: perfect, depth: 29, finished: true })).includes("sem-erros"));
  assert.ok(!ids(unlock({}, { results: [...perfect, round(0)], finished: true })).includes("sem-erros"));

  assert.deepEqual(ids(unlock({ achievements: ["primeira-escavacao"] }, { streak: 7 })), ["tres-dias", "sete-dias"]);
  const duel = { finished: true, mode: "duel", players: 4 };
  assert.deepEqual(ids(unlock({}, { ...duel, won: true, tie: false })), ["duelo", "sala-cheia"]);
  assert.deepEqual(ids(unlock({}, { ...duel, won: true, tie: true, players: 2 })), []);
  assert.deepEqual(ids(unlock({}, { diamond: true })), ["diamante"]);
  assert.equal(new Set(achievements.map(({ id }) => id)).size, achievements.length);
});
