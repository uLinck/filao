import { test } from "node:test";
import assert from "node:assert/strict";
import { dayKey, recordGame, shareText, streakOn } from "./public/stats.js";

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
