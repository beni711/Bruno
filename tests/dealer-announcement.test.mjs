import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { createGame } from "../game-core.js";

const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");

function functionSource(name) {
  const start = appSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Die App muss ${name} definieren.`);
  const end = appSource.indexOf("\n}", start);
  assert.notEqual(end, -1, `Das Funktionsende von ${name} fehlt.`);
  return appSource.slice(start, end + 2);
}

function speechHarness(game, { missingSynthesis = false, missingUtterance = false } = {}) {
  const spoken = [];
  const events = [];
  class Utterance {
    constructor(text) { this.text = text; }
  }
  const window = {};
  if (!missingUtterance) window.SpeechSynthesisUtterance = Utterance;
  if (!missingSynthesis) window.speechSynthesis = {
    cancel() { events.push("cancel"); },
    speak(utterance) { events.push("speak"); spoken.push(utterance); },
  };
  const context = vm.createContext({ game, window, activeRoundAnnouncement: null });
  vm.runInContext([
    functionSource("currentRound"),
    functionSource("spokenPlayerName"),
    functionSource("announceCurrentDealer"),
  ].join("\n"), context);
  return {
    context,
    spoken,
    events,
    announce() { return vm.runInContext("announceCurrentDealer()", context); },
  };
}

test("Sprachausgabe nennt den rotierenden Mischer dreimal, auch bei anderem Startmischer", () => {
  const game = createGame(["Ada", "Ben", "Cleo", "Dora"], {
    gameId: "dealer-rotation", maxCards: 3, startingDealerIndex: 2,
  });
  const speech = speechHarness(game);
  const expectedDealers = ["Cleo", "Dora", "Ada", "Ben", "Cleo"];
  game.rounds.forEach((round, index) => {
    game.currentRoundIndex = index;
    speech.announce();
    const utterance = speech.spoken.at(-1);
    assert.equal(utterance.text, `${expectedDealers[index]}. ${expectedDealers[index]}. ${expectedDealers[index]}`);
    assert.equal(utterance.lang, "de-DE");
    assert.equal(speech.context.activeRoundAnnouncement, utterance);
  });
  assert.equal(speech.spoken.length, 5);
  assert.deepEqual(speech.events, Array.from({ length: 5 }, () => ["cancel", "speak"]).flat());
});

test("Gespeicherter dealerIndex der aktuellen Runde bestimmt den gesprochenen Namen", () => {
  const game = createGame(["Ada", "Ben", "Cleo", "Dora"], {
    gameId: "persisted-dealer", maxCards: 2, startingDealerIndex: 2,
  });
  // An imported round may carry a dealer different from a freshly calculated schedule.
  game.currentRoundIndex = 1;
  game.rounds[1].dealerIndex = 0;
  const speech = speechHarness(game);
  speech.announce();
  assert.equal(speech.spoken[0].text, "Ada. Ada. Ada");
});

test("Kevins bestehender Sprachname bleibt erhalten, Keven bleibt unverändert", () => {
  const game = createGame(["Kevin", "Keven", "Michi"], { maxCards: 2 });
  const speech = speechHarness(game);
  speech.announce();
  assert.equal(speech.spoken[0].text, "Migräne. Migräne. Migräne");
  game.currentRoundIndex = 1;
  speech.announce();
  assert.equal(speech.spoken[1].text, "Keven. Keven. Keven");
  assert.equal(vm.runInContext('spokenPlayerName("  KEVIN  ")', speech.context), "Migräne");
});

test("Ohne aktive Partie oder Sprach-API wird nichts vorgelesen oder abgebrochen", () => {
  const active = createGame(["Ada", "Ben", "Cleo"], { maxCards: 1 });
  const finished = { ...active, status: "finished" };
  const abandoned = { ...active, status: "abandoned" };
  for (const [game, options] of [
    [null, {}],
    [finished, {}],
    [abandoned, {}],
    [active, { missingSynthesis: true }],
    [active, { missingUtterance: true }],
  ]) {
    const speech = speechHarness(game, options);
    assert.doesNotThrow(() => speech.announce());
    assert.equal(speech.spoken.length, 0);
    assert.deepEqual(speech.events, []);
    assert.equal(speech.context.activeRoundAnnouncement, null);
  }
});

test("Fehlende Runde oder unbekannter Mischer löst keine falsche Namensansage aus", () => {
  for (const alter of [
    (game) => { game.currentRoundIndex = game.rounds.length; },
    (game) => { game.rounds[0].dealerIndex = 99; },
  ]) {
    const game = createGame(["Ada", "Ben", "Cleo"], { maxCards: 1 });
    alter(game);
    const speech = speechHarness(game);
    assert.doesNotThrow(() => speech.announce());
    assert.equal(speech.spoken.length, 0);
    assert.deepEqual(speech.events, []);
  }
});

test("Ein verspätetes Sprachende kann die neuere Rundenansage nicht löschen", () => {
  const game = createGame(["Ada", "Ben", "Cleo"], { maxCards: 2 });
  const speech = speechHarness(game);
  speech.announce();
  const first = speech.spoken[0];
  game.currentRoundIndex = 1;
  speech.announce();
  const second = speech.spoken[1];
  first.onend();
  assert.equal(speech.context.activeRoundAnnouncement, second);
  second.onerror();
  assert.equal(speech.context.activeRoundAnnouncement, null);
  speech.announce();
  speech.spoken[2].onend();
  assert.equal(speech.context.activeRoundAnnouncement, null);
});
