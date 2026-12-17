import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS, STINGERS, chordNotes, finishCue, readSettings, resultCue, sliderGain, stingerNotes } from "./public/audio.js";

test("volume e preferências", () => {
  assert.equal(sliderGain(0.5), 0.25);
  assert.equal(sliderGain(0), 0);
  assert.equal(sliderGain(0.8, false), 0);
  assert.equal(sliderGain(3), 1);
  assert.deepEqual(readSettings(null), DEFAULTS);
  assert.deepEqual(readSettings({ music: false, musicVolume: 2, sfx: "sim", sfxVolume: Number.NaN }),
    { ...DEFAULTS, music: false, musicVolume: 1 });
});

test("harmonia e stingers ficam na escala e sobem", () => {
  assert.deepEqual(chordNotes(0), [50, 53, 57, 60]); // Rém7
  assert.deepEqual(chordNotes(3), [55, 59, 62, 65]); // Sol7
  const dorian = new Set([0, 2, 4, 5, 7, 9, 11]); // notas de dó maior
  for (const rarity of Object.keys(STINGERS)) {
    for (const degree of [0, 2, 3, 4, 6]) {
      const notes = stingerNotes(rarity, degree);
      assert.equal(notes.length, STINGERS[rarity].length);
      assert.ok(notes.every((note, index) => dorian.has(note % 12) && (index === 0 || note > notes[index - 1])), `${rarity}/${degree}`);
    }
  }
  assert.deepEqual(Object.values(STINGERS).map(notes => notes.length), [1, 2, 3, 4, 4]);
});

test("resultado e fim escolhem o som certo", () => {
  assert.deepEqual(resultCue({ kind: "correct", blocks: 25, rarity: "lendaria" }), { breaks: 8, stinger: "lendaria" });
  assert.deepEqual(resultCue({ kind: "correct", blocks: 4, rarity: "comum" }), { breaks: 2, stinger: "comum" });
  assert.deepEqual(resultCue({ kind: "duplicate", blocks: 6, rarity: "comum" }), { breaks: 2, stinger: "neutro" });
  assert.deepEqual(resultCue({ kind: "wrong", blocks: 0, rarity: "nenhuma" }), { breaks: 0, stinger: "wrong" });
  assert.deepEqual(resultCue({ kind: "timeout", blocks: 0, rarity: "nenhuma" }), { breaks: 0, stinger: "timeout" });
  assert.equal(finishCue({ mode: "duel", won: true, tie: false }), "fanfare");
  assert.equal(finishCue({ mode: "duel", won: true, tie: true }), "tie");
  assert.equal(finishCue({ mode: "duel", won: false, tie: true }), "gentle");
  assert.equal(finishCue({ mode: "random", depth: 40, won: true, goal: 30 }), "fanfare");
  assert.equal(finishCue({ mode: "daily", depth: 20, won: true, goal: 30 }), "gentle");
  assert.equal(finishCue({ mode: "random", depth: 120, won: true, goal: null }), "fanfare");
  assert.equal(finishCue({ mode: "random", depth: 60, won: true, goal: null }), "jingle");
  assert.equal(finishCue({ mode: "random", depth: 60, won: true, goal: null, record: true }), "fanfare");
});
