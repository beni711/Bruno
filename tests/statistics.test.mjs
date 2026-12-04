import test from "node:test";
import assert from "node:assert/strict";
import { createGame } from "../game-core.js";
import { aggregateStatistics, gameStatistics } from "../statistics.js";

function fixture(gameId = "stats-test") {
  const game = createGame(["Anna", "Ben", "Cem"], { gameId, maxCards: 3 });
  const results = [
    // Five valid rounds with Anna's scores 10, 12, -4, 10, -4.
    [[0, 0, 0], [0, 1, 0]],
    [[1, 0, 0], [1, 1, 0]],
    [[2, 0, 0], [0, 2, 1]],
    [[0, 0, 1], [0, 1, 1]],
    [[0, 0, 0], [1, 0, 0]],
  ];
  game.rounds.forEach((round, index) => {
    round.phase = index === 4 ? "result" : "complete";
    round.bids = Object.fromEntries(game.players.map((player, seat) => [player.id, results[index][0][seat]]));
    round.tricks = Object.fromEntries(game.players.map((player, seat) => [player.id, results[index][1][seat]]));
  });
  game.rounds[4].penalties = { p1: { tooEarly: true } };
  return game;
}

test("Auswertung zählt Treffer, Stiche, Serien, Nullansagen und Strafpunkte korrekt", () => {
  const game = fixture();
  const original = structuredClone(game);
  const statistics = gameStatistics(game);
  const anna = statistics.players[0];
  assert.equal(statistics.completedRounds, 5);
  assert.equal(anna.rounds, 5);
  assert.equal(anna.points, 24);
  assert.equal(anna.exactRounds, 3);
  assert.equal(anna.hitRate, 60);
  assert.equal(anna.averagePoints, 4.8);
  assert.equal(anna.totalBids, 3);
  assert.equal(anna.totalTricks, 2);
  assert.equal(anna.overTricks, 1);
  assert.equal(anna.underTricks, 2);
  assert.equal(anna.zeroBids, 3);
  assert.equal(anna.zeroHits, 2);
  assert.equal(anna.bestStreak, 2);
  assert.equal(anna.penaltyCount, 1);
  assert.equal(anna.penaltyPoints, 2);
  assert.deepEqual(anna.bestRound, { round: 2, cards: 2, points: 12 });
  assert.deepEqual(anna.worstRound, { round: 3, cards: 3, points: -4 });
  assert.deepEqual(anna.progression.map((entry) => entry.total), [10, 22, 18, 28, 24]);
  assert.deepEqual(anna.byCards, [
    { cards: 1, rounds: 2, exactRounds: 1, points: 6, hitRate: 50 },
    { cards: 2, rounds: 2, exactRounds: 2, points: 22, hitRate: 100 },
    { cards: 3, rounds: 1, exactRounds: 0, points: -4, hitRate: 0 },
  ]);
  assert.deepEqual(game, original, "Der Spielstand darf durch die Auswertung nicht verändert werden.");
});

test("Unvollständige oder noch laufende Runden ändern keine Statistik", () => {
  const game = fixture();
  delete game.rounds[1].tricks.p3;
  game.rounds[2].phase = "playing";
  game.rounds[3].tricks.p1 = 2; // Too many tricks distributed.
  game.rounds[4].bids.p1 = 1; // Forbidden bid total equals card count.
  const stats = gameStatistics(game);
  assert.equal(stats.completedRounds, 1);
  assert.deepEqual(stats.players.map((player) => player.rounds), [1, 1, 1]);
  assert.equal(stats.players[0].points, 10);
  assert.equal(stats.players[0].penaltyPoints, 0);
});

test("Leere Spiele und fehlende Firebase-Felder ergeben keine erfundenen Quoten", () => {
  const game = createGame(["Anna", "Ben", "Cem"], { maxCards: 1 });
  delete game.rounds[0].tricks;
  delete game.rounds[0].bids;
  delete game.rounds[0].penalties;
  const stats = gameStatistics(game);
  assert.equal(stats.completedRounds, 0);
  assert.equal(stats.players[0].hitRate, null);
  assert.equal(stats.players[0].averagePoints, null);
  assert.equal(stats.players[0].bestRound, null);
  assert.equal(stats.players[0].worstRound, null);
  assert.deepEqual(stats.players[0].progression, []);
  assert.deepEqual(stats.players[0].byCards, []);
  assert.deepEqual(gameStatistics(null), { completedRounds: 0, players: [] });
});

test("Strafen ändern Punkte, aber nicht die Treffergenauigkeit", () => {
  const game = fixture();
  game.rounds[0].penalties = { p1: { notTrump: true, tooEarly: true } };
  const anna = gameStatistics(game).players[0];
  assert.equal(anna.points, 2);
  assert.equal(anna.exactRounds, 3);
  assert.equal(anna.penaltyCount, 3);
  assert.equal(anna.penaltyPoints, 24);
  assert.deepEqual(anna.worstRound, { round: 1, cards: 1, points: -12 });
});

test("Gesamtstatistik verbindet Profile und gewichtet Treffer nach gespielten Runden", () => {
  const first = fixture("first");
  first.status = "finished";
  const second = createGame(["Anna", "Ben", "Cem"], { gameId: "second", maxCards: 1 });
  second.status = "finished";
  second.rounds[0].phase = "complete";
  second.rounds[0].bids = { p1: 0, p2: 0, p3: 0 };
  second.rounds[0].tricks = { p1: 0, p2: 0, p3: 1 };
  const stats = aggregateStatistics([first, second]);
  const anna = stats.players.find((player) => player.name === "Anna");
  assert.equal(stats.games, 2);
  assert.equal(stats.totalRounds, 6);
  assert.equal(stats.players.length, 3);
  assert.equal(anna.games, 2);
  assert.equal(anna.points, 34);
  assert.equal(anna.rounds, 6);
  assert.equal(anna.exactRounds, 4);
  assert.equal(anna.hitRate, 100 * 4 / 6);
  assert.equal(anna.averagePoints, 34 / 6);
  assert.equal(anna.averageScore, 17);
  assert.equal(anna.bestScore, 24);
  assert.equal(anna.wins, 1); // Cem won first; Anna and Ben share second.
  assert.equal(anna.winRate, 50);
  assert.equal(stats.players.find((player) => player.name === "Ben").wins, 1);
  assert.equal(anna.bestStreak, 2);
  assert.deepEqual(anna.byCards[0], { cards: 1, rounds: 3, exactRounds: 2, points: 16, hitRate: 100 * 2 / 3 });
});

test("Doppelte Archivstände zählen einmal, laufende oder beschädigte Partien gar nicht", () => {
  const game = fixture("duplicate");
  game.status = "finished";
  game.updatedAt = "2026-01-01T00:00:00Z";
  const newer = structuredClone(game);
  newer.updatedAt = "2026-01-02T00:00:00Z";
  newer.rounds[0].penalties = { p1: { tooEarly: true } };
  const active = fixture("active");
  const incomplete = fixture("incomplete");
  incomplete.status = "finished";
  delete incomplete.rounds[0].tricks.p1;
  const stats = aggregateStatistics([game, newer, game, active, incomplete]);
  assert.equal(stats.games, 1);
  assert.equal(stats.totalRounds, 5);
  assert.equal(stats.players[0].games, 1);
  assert.equal(stats.players[0].points, 22);
});

test("Trefferserien beginnen pro Partie neu und alte Namen werden normalisiert", () => {
  const games = ["one", "two"].map((gameId) => {
    const game = createGame(["Anna", "Ben", "Cem"], { gameId, maxCards: 1 });
    game.status = "finished";
    game.players.forEach((player) => delete player.profileId);
    game.rounds[0].phase = "complete";
    game.rounds[0].bids = { p1: 0, p2: 0, p3: 0 };
    game.rounds[0].tricks = { p1: 0, p2: 0, p3: 1 };
    return game;
  });
  games[1].players[0].name = " anna ";
  const stats = aggregateStatistics(games);
  assert.equal(stats.players.length, 3);
  assert.equal(stats.players[0].games, 2);
  assert.equal(stats.players[0].bestStreak, 1);
  assert.equal(stats.players[0].wins, 2);
});
