import test from "node:test";
import assert from "node:assert/strict";
import { createGame } from "../game-core.js";
import { renderStatistics } from "../statistics-view.js";

function finishedGame(gameId = "view-game", names = ["Ada", "Bruno", "Cleo"]) {
  const game = createGame(names, { gameId, maxCards: 1, now: "2026-11-14T12:00:00Z" });
  game.status = "finished";
  game.finishedAt = "2026-11-14T13:00:00Z";
  game.rounds[0].phase = "complete";
  game.rounds[0].bids = Object.fromEntries(game.players.map((player) => [player.id, 0]));
  game.rounds[0].tricks = Object.fromEntries(game.players.map((player, index) => [player.id, index === game.players.length - 1 ? 1 : 0]));
  return game;
}

test("Auswertungen erklären leere Partien und ein leeres Archiv ohne erfundene Werte", () => {
  const noGame = renderStatistics({ game: null, archivedGames: [] });
  assert.match(noGame, /Noch keine Partie/);
  assert.doesNotMatch(noGame, /<svg|NaN|Infinity|undefined/);
  const active = createGame(["Ada", "Bruno", "Cleo"], { maxCards: 1 });
  const waiting = renderStatistics({ game: active, archivedGames: [] });
  assert.match(waiting, /0 von 1 Runden gewertet/);
  assert.match(waiting, /Noch keine Runde vollständig ausgewertet/);
  assert.doesNotMatch(waiting, /<svg|NaN|Infinity|undefined/);
  const overall = renderStatistics({ game: active, archivedGames: [], tab: "overall" });
  assert.match(overall, /Noch keine abgeschlossene Partie/);
  const archive = renderStatistics({ game: null, archivedGames: [], tab: "archive" });
  assert.match(archive, /Noch keine Partie abgeschlossen/);
});

test("Punkteverlauf bietet exakte Tabellenwerte und bedienbare Hervorhebung aller Spieler", () => {
  const game = finishedGame();
  const html = renderStatistics({ game, archivedGames: [], focusedPlayerId: "p2" });
  assert.match(html, /1 von 1 Runden gewertet/);
  assert.match(html, /Punkteverlauf/);
  assert.match(html, /Gesamtpunkte nach jeder gewerteten Runde/);
  assert.match(html, /<td>10<\/td><td>10<\/td><td>-2<\/td>/);
  assert.match(html, /data-player-id="p2" aria-pressed="true"/);
  assert.match(html, /data-player-id="p1" aria-pressed="false"/);
  assert.equal((html.match(/data-action="stats-player"/g) ?? []).length, 3);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
});

test("Archiv-Auswahl zeigt genau die gewählte Partie und geteilte Sieger", () => {
  const current = finishedGame("current", ["Current A", "Current B", "Current C"]);
  const selected = finishedGame("selected", ["Archive A", "Archive B", "Archive C"]);
  const html = renderStatistics({ game: current, archivedGames: [selected], archivedGameId: "selected" });
  assert.match(html, /Archivpartie/);
  assert.match(html, /Archive A/);
  assert.doesNotMatch(html, /Current A/);
  assert.match(html, /Zur aktuellen Partie/);
  const archive = renderStatistics({ game: current, archivedGames: [selected], tab: "archive" });
  assert.match(archive, /Archive A & Archive B gewinnen/);
  assert.match(archive, /data-game-id="selected"/);
  assert.match(archive, /1\. Archive A/);
  assert.match(archive, /1\. Archive B/);
  assert.match(archive, /3\. Archive C/);
});

test("Gesamtvergleich zeigt nur gewertete abgeschlossene Spiele und verständliche Quoten", () => {
  const finished = finishedGame();
  const current = createGame(["Live A", "Live B", "Live C"], { maxCards: 1 });
  const html = renderStatistics({ game: current, archivedGames: [finished], tab: "overall" });
  assert.match(html, /1 Spiele · 1 Runden · 3 Spieler/);
  assert.match(html, /Siegquote/);
  assert.match(html, /Ø Punkte \/ Runde/);
  assert.match(html, /Treffer nach Kartenanzahl/);
  assert.match(html, /Geteilte erste Plätze zählen für alle Sieger/);
  assert.doesNotMatch(html, /Live A|NaN|Infinity|undefined/);
});

test("Namen, Archivkennungen und importierte Rundentexte können kein HTML einschleusen", () => {
  const game = finishedGame('archive" onclick="alert(1)', ['<img src=x onerror="alert(1)">', 'A & B', 'C "D"']);
  game.rounds[0].number = '<img src=x onerror="alert(2)">';
  const original = structuredClone(game);
  for (const tab of ["game", "overall", "archive"]) {
    const html = renderStatistics({ game, archivedGames: [game], tab });
    assert.doesNotMatch(html, /<img|onclick="alert|onerror="alert/);
    assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
    assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  }
  assert.deepEqual(game, original, "Rendering darf keine gespeicherten Spieldaten verändern.");
});

test("Zehn Spieler bleiben vollständig in Diagramm, Legende, Details und Tabelle enthalten", () => {
  const names = Array.from({ length: 10 }, (_, index) => `Testspieler ${index + 1} mit sehr langem Namen`);
  const game = finishedGame("ten-players", names);
  const html = renderStatistics({ game, archivedGames: [] });
  assert.equal((html.match(/data-action="stats-player"/g) ?? []).length, 10);
  assert.equal((html.match(/class="analysis-player"/g) ?? []).length, 10);
  assert.equal((html.match(/<polyline /g) ?? []).length, 10);
  assert.match(html, /seitlich scrollbar/);
  assert.match(html, /Testspieler 10 mit sehr langem Namen/);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
});

function unfinishedGame(gameId = "unfinished", status = "abandoned") {
  const game = createGame(["Partial A", "Partial B", "Partial C"], { gameId, maxCards: 2 });
  game.status = status;
  game.currentRoundIndex = 1;
  game.rounds[0].phase = "complete";
  game.rounds[0].bids = { p1: 0, p2: 0, p3: 0 };
  game.rounds[0].tricks = { p1: 0, p2: 1, p3: 0 };
  game.rounds[1].phase = "playing";
  game.rounds[1].bids = { p1: 2, p2: 1, p3: 0 };
  game.rounds[1].tricks = { p1: 1, p3: 0 };
  game.rounds[1].penalties = { p1: { tooEarly: true } };
  return game;
}

test("Unfertige Rundenergebnisse bleiben sichtbar ohne vorläufige Punkte als Endstand zu zählen", () => {
  const game = unfinishedGame();
  const original = structuredClone(game);
  const html = renderStatistics({ game: null, archivedGames: [game], archivedGameId: game.gameId });
  assert.match(html, /1 von 3 Runden gewertet/);
  assert.match(html, /Unfertig/);
  assert.match(html, /zählt nicht in den Gesamtvergleich/);
  const pendingRow = html.match(/<tr class="round-incomplete">[\s\S]*?<\/tr>/)?.[0];
  assert.ok(pendingRow, "Die laufende Runde muss als unfertig erscheinen.");
  assert.match(pendingRow, /2 → 1/);
  assert.match(pendingRow, /1 → –/);
  assert.match(pendingRow, /0 → 0/);
  assert.match(pendingRow, /Strafe -2/);
  assert.doesNotMatch(pendingRow, / P\. · Σ/);
  assert.equal((pendingRow.match(/Noch nicht gewertet/g) ?? []).length, 3);
  assert.match(html, /<strong>0 → 0<\/strong><small>\+10 P\. · Σ 10<\/small>/);
  assert.match(html, /Noch offen/);
  assert.doesNotMatch(html, /gewinnt|gewinnen|NaN|Infinity|undefined/);
  assert.deepEqual(game, original);
});

test("Archiv trennt vollständige und unfertige Partien und erfindet keine Sieger für Testspiele", () => {
  const finished = finishedGame("completed");
  const abandoned = unfinishedGame("abandoned");
  const active = unfinishedGame("active", "active");
  const html = renderStatistics({ game: active, archivedGames: [abandoned, finished], tab: "archive" });
  assert.match(html, /Unfertige Partien <small>\(2\)<\/small>/);
  assert.match(html, /Abgeschlossene Partien <small>\(1\)<\/small>/);
  assert.match(html, /Läuft gerade/);
  assert.equal((html.match(/Bisheriger Zwischenstand/g) ?? []).length, 2);
  assert.equal((html.match(/Ada & Bruno gewinnen/g) ?? []).length, 1);
  const incompleteOnly = renderStatistics({ game: null, archivedGames: [abandoned], tab: "archive" });
  assert.doesNotMatch(incompleteOnly, /gewinnt|gewinnen/);
  const falselyFinished = structuredClone(abandoned);
  falselyFinished.status = "finished";
  const invalid = renderStatistics({ game: null, archivedGames: [falselyFinished], tab: "archive" });
  assert.match(invalid, /Unfertige Partien <small>\(1\)<\/small>/);
  assert.doesNotMatch(invalid, /gewinnt|gewinnen/);
  const overall = renderStatistics({ game: active, archivedGames: [abandoned, finished], tab: "overall" });
  assert.match(overall, /1 Spiele · 1 Runden · 3 Spieler/);
  assert.doesNotMatch(overall, /Partial A/);
});

test("Löschaktionen tragen die exakte Kennung der angezeigten Partie", () => {
  const active = unfinishedGame("current-exact-id", "active");
  const archived = unfinishedGame("archive-exact-id");
  const completed = finishedGame("completed-exact-id");
  const currentView = renderStatistics({ game: active, archivedGames: [archived, completed] });
  const currentDelete = currentView.match(/<button[^>]*data-action="delete-current-game"[^>]*>/)?.[0];
  assert.ok(currentDelete);
  assert.match(currentDelete, /data-game-id="current-exact-id"/);
  const archive = renderStatistics({ game: active, archivedGames: [archived, completed], tab: "archive" });
  for (const id of ["archive-exact-id", "completed-exact-id"]) {
    assert.ok(archive.match(/<button[^>]*data-action="delete-archived-game"[^>]*>/g)?.some((button) => button.includes(`data-game-id="${id}"`)));
  }
  assert.ok(archive.match(/<button[^>]*data-action="delete-current-game"[^>]*>/g)?.some((button) => button.includes('data-game-id="current-exact-id"')));
  const selectedView = renderStatistics({ game: active, archivedGames: [archived], archivedGameId: archived.gameId });
  assert.match(selectedView, /data-action="delete-archived-game" data-game-id="archive-exact-id"/);
});
