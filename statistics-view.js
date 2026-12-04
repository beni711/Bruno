import { penaltyPointsForRound } from "./game-core.js?v=1.9.0";
import { gameStatistics, aggregateStatistics } from "./statistics.js?v=1.9.0";

const COLORS = ["#173a33", "#ad6615", "#4d65a8", "#a63d3d", "#79518f", "#007b83", "#7a7227", "#b34574", "#506b47", "#755845"];
const escape = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const number = (value) => value == null ? "–" : value.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const percent = (value) => value == null ? "–" : `${number(value)} %`;
const signed = (value) => value > 0 ? `+${number(value)}` : number(value);
const date = (value) => Number.isNaN(new Date(value).getTime()) ? "ohne Datum" : new Intl.DateTimeFormat("de-DE", { dateStyle: "medium" }).format(new Date(value));
const metric = (label, value, detail = "") => `<div class="analysis-metric"><dt>${label}</dt><dd>${value}</dd>${detail ? `<small>${detail}</small>` : ""}</div>`;

function roundRecord(round) {
  return round ? `${signed(round.points)} <small>Runde ${round.round} · ${round.cards} ${round.cards === 1 ? "Karte" : "Karten"}</small>` : "–";
}

function playerDetails(player, aggregate = false) {
  const cards = player.byCards.map((entry) => `<div class="card-performance-row">
    <span>${entry.cards} ${entry.cards === 1 ? "Karte" : "Karten"}</span>
    <span class="hit-track" aria-hidden="true"><i style="width:${entry.hitRate}%"></i></span>
    <strong>${percent(entry.hitRate)}</strong><small>${entry.exactRounds}/${entry.rounds}</small>
  </div>`).join("");
  return `<details class="analysis-player">
    <summary><span class="analysis-player-name">${escape(player.name)}<small>${player.exactRounds} von ${player.rounds} Ansagen getroffen</small></span><span class="analysis-player-rate">${percent(player.hitRate)}</span></summary>
    <div class="analysis-player-body">
      <dl class="analysis-metrics">
        ${aggregate ? metric("Siege", `${player.wins} / ${player.games}`, `Siegquote ${percent(player.winRate)}`) + metric("Bestes Spiel", number(player.bestScore), `Ø ${number(player.averageScore)} Punkte / Spiel`) : ""}
        ${metric("Angesagte Stiche", number(player.totalBids))}
        ${metric("Gemachte Stiche", number(player.totalTricks))}
        ${metric("Stiche zu viel", number(player.overTricks))}
        ${metric("Stiche zu wenig", number(player.underTricks))}
        ${metric("Nullansagen getroffen", `${player.zeroHits} / ${player.zeroBids}`)}
        ${metric("Beste Treffer-Serie", number(player.bestStreak), "Runden hintereinander")}
        ${metric("Beste Runde", roundRecord(player.bestRound))}
        ${metric("Schlechteste Runde", roundRecord(player.worstRound))}
        ${metric("Ø Punkte / Runde", number(player.averagePoints))}
        ${metric("Strafpunkte", player.penaltyPoints ? `−${number(player.penaltyPoints)}` : "0", `${player.penaltyCount} Strafen`)}
      </dl>
      <h4>Treffer nach Kartenanzahl</h4>
      <p class="analysis-note">Exakte Ansagen / gewertete Runden</p>
      <div class="card-performance">${cards || '<p class="analysis-note">Noch keine gewertete Runde.</p>'}</div>
    </div>
  </details>`;
}

function progressionChart(stats, focusedPlayerId) {
  if (!stats.completedRounds) return "";
  const w = 600, h = 260, left = 44, right = 18, top = 20, bottom = 32;
  const totals = stats.players.flatMap((p) => p.progression.map((r) => r.total));
  const low = Math.min(0, ...totals), high = Math.max(10, ...totals);
  const minimum = Math.floor(low / 10) * 10, maximum = Math.ceil(high / 10) * 10;
  const x = (i) => left + i * (w - left - right) / stats.completedRounds;
  const y = (value) => h - bottom - (value - minimum) * (h - top - bottom) / (maximum - minimum);
  const grid = Array.from({ length: 5 }, (_, i) => {
    const value = minimum + (maximum - minimum) * i / 4;
    return `<line x1="${left}" x2="${w - right}" y1="${y(value)}" y2="${y(value)}" class="chart-grid"/><text x="${left - 8}" y="${y(value) + 4}" text-anchor="end">${number(value)}</text>`;
  }).join("");
  const lines = stats.players.map((player, index) => {
    const selected = !focusedPlayerId || focusedPlayerId === player.id;
    const points = [[x(0), y(0)], ...player.progression.map((r, i) => [x(i + 1), y(r.total)])].map((p) => p.join(",")).join(" ");
    const last = player.progression.at(-1);
    return `<g opacity="${selected ? 1 : 0.14}"><polyline points="${points}" fill="none" stroke="${COLORS[index % COLORS.length]}" stroke-width="${selected && focusedPlayerId ? 4 : 2.5}" stroke-linejoin="round"/><circle cx="${x(stats.completedRounds)}" cy="${y(last.total)}" r="4" fill="${COLORS[index % COLORS.length]}"><title>${escape(player.name)}: ${last.total} Punkte</title></circle></g>`;
  }).join("");
  const labels = [0, ...stats.players[0].progression.map((r) => r.round)].map((round, i) => {
    if (i !== 0 && i !== stats.completedRounds && i % Math.max(1, Math.ceil(stats.completedRounds / 6)) !== 0) return "";
    return `<text x="${x(i)}" y="${h - 10}" text-anchor="middle">${round}</text>`;
  }).join("");
  return `<section class="analysis-section"><h3>Punkteverlauf</h3><p class="analysis-note">Gesamtpunkte nach jeder Runde, inklusive Strafen. Namen antippen zum Hervorheben.</p>
    <div class="analysis-chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Punkteverlauf aller Spieler. Genaue Werte stehen in der Tabelle darunter.">${grid}<line x1="${left}" x2="${w-right}" y1="${y(0)}" y2="${y(0)}" class="chart-zero"/>${lines}${labels}</svg></div>
    <div class="chart-legend">${stats.players.map((p, i) => `<button type="button" data-action="stats-player" data-player-id="${escape(p.id)}" aria-pressed="${focusedPlayerId === p.id}" style="--player-color:${COLORS[i % COLORS.length]}"><i aria-hidden="true"></i>${escape(p.name)}</button>`).join("")}</div>
    <p class="analysis-axis-label">Waagerecht: Runde · Senkrecht: Punkte</p>
    <details class="analysis-table-details"><summary>Punkte je Runde anzeigen</summary><div class="stats-table-wrap" tabindex="0" role="region" aria-label="Punkte je Runde, seitlich scrollbar"><table class="stats-table"><caption>Gesamtpunkte nach jeder gewerteten Runde</caption><thead><tr><th scope="col">Runde</th>${stats.players.map((p) => `<th scope="col">${escape(p.name)}</th>`).join("")}</tr></thead><tbody>${stats.players[0].progression.map((round, i) => `<tr><th scope="row">${round.round} · ${round.cards} K.</th>${stats.players.map((p) => `<td>${p.progression[i].total}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>
  </section>`;
}

function allRoundResults(game, stats) {
  const scoredRounds = new Set(stats.players[0]?.progression.map((entry) => entry.round) ?? []);
  return `<section class="analysis-section"><h3>Alle Rundenergebnisse</h3>
    <p class="analysis-note">Ansage → gemachte Stiche. Darunter: Rundenpunkte und Gesamtstand (Σ). Unfertige Runden sind markiert und zählen noch nicht zum Punktestand.</p>
    <div class="stats-table-wrap round-results-wrap" tabindex="0" role="region" aria-label="Alle Rundenergebnisse, seitlich scrollbar"><table class="stats-table round-results-table"><caption>Auch offene und unvollständige Eingaben bleiben sichtbar.</caption><thead><tr><th scope="col">Runde</th>${game.players.map((player) => `<th scope="col">${escape(player.name)}</th>`).join("")}</tr></thead><tbody>${game.rounds.map((round, index) => {
      const scored = scoredRounds.has(index + 1);
      const started = ["bids", "tricks", "penalties"].some((key) => Object.keys(round[key] ?? {}).length) || ["complete", "result", "playing"].includes(round.phase);
      return `<tr class="${scored ? "round-scored" : started ? "round-incomplete" : "round-unstarted"}"><th scope="row">${index + 1}<small>${escape(round.cards)} ${round.cards === 1 ? "Karte" : "Karten"}</small><span class="round-status">${scored ? "Gewertet" : started ? "Unfertig" : "Noch offen"}</span></th>${game.players.map((player) => {
        const bid = Number.isInteger(round.bids?.[player.id]) ? round.bids[player.id] : "–";
        const tricks = Number.isInteger(round.tricks?.[player.id]) ? round.tricks[player.id] : "–";
        const result = stats.players.find((entry) => entry.id === player.id)?.progression.find((entry) => entry.round === index + 1);
        const penalty = penaltyPointsForRound(round, player.id);
        return `<td><strong>${bid} → ${tricks}</strong><small>${result ? `${signed(result.points)} P. · Σ ${number(result.total)}` : "Noch nicht gewertet"}</small>${penalty ? `<small class="result-penalty">Strafe ${signed(penalty)}</small>` : ""}</td>`;
      }).join("")}</tr>`;
    }).join("")}</tbody></table></div><p class="scroll-hint">Seitlich wischen für alle Spieler. Strafpunkte sind in gewerteten Punkten bereits enthalten.</p>
  </section>`;
}

function gameView(game, archived, focusedPlayerId) {
  if (!game) return '<div class="analysis-empty"><h3>Noch keine Partie</h3><p>Starte eine Partie oder öffne ein vergangenes Spiel im Archiv.</p></div>';
  const stats = gameStatistics(game);
  const complete = game.status === "finished" && stats.completedRounds === game.rounds.length;
  const hits = stats.players.reduce((sum, p) => sum + p.exactRounds, 0);
  const ranking = stats.players.slice().sort((a, b) => b.points - a.points);
  const roundsLabel = `${stats.completedRounds} von ${game.rounds.length} Runden gewertet`;
  return `<div class="analysis-heading"><span class="game-status-badge ${complete ? "status-complete" : "status-unfinished"}">${complete ? "Abgeschlossen" : "Unfertig"}</span><h3>${archived ? `Spiel vom ${date(game.finishedAt ?? game.abandonedAt ?? game.updatedAt)}` : "Diese Partie"}</h3><p>${roundsLabel}${game.status === "active" ? " · läuft gerade" : ""}</p>${complete ? "" : '<p class="unfinished-explanation">Diese Partie zählt nicht in den Gesamtvergleich. Bisherige Ergebnisse bleiben hier sichtbar.</p>'}</div>
    ${stats.completedRounds ? `<dl class="analysis-summary">${metric("Bester Punktestand", number(ranking[0].points))}${metric("Trefferquote gesamt", percent(hits / (stats.completedRounds * stats.players.length) * 100))}${metric("Stiche verteilt", number(stats.players.reduce((sum, p) => sum + p.totalTricks, 0)))}</dl>` : '<div class="analysis-empty"><p>Noch keine Runde vollständig ausgewertet. Alle bisherigen Eingaben stehen unten in der Ergebnisübersicht.</p></div>'}
    ${progressionChart(stats, focusedPlayerId)}
    ${allRoundResults(game, stats)}
    <section class="analysis-section"><h3>Spieler im Detail</h3><p class="analysis-note">Spieler antippen für Stiche, Serien, Strafen und Kartenstatistik.</p><div class="analysis-player-list">${ranking.map((p) => playerDetails(p)).join("")}</div></section>
    <p class="analysis-note analysis-footnote">Kennzahlen zählen nur vollständig ausgewertete Runden. Korrekturen werden beim erneuten Öffnen berücksichtigt.</p>
    <section class="analysis-delete-section"><h3>${complete ? "Partie entfernen" : "Nur eine Testpartie?"}</h3><p>Du kannst diese Partie mit allen gespeicherten Ergebnissen löschen. Das gilt für die gemeinsame Sitzung auf allen Geräten.</p><button class="secondary-button analysis-delete-button" type="button" data-action="${archived || complete ? "delete-archived-game" : "delete-current-game"}" data-game-id="${escape(game.gameId)}">${complete ? "Partie löschen" : "Unfertige Partie löschen"}</button></section>`;
}

function overallView(archivedGames) {
  const stats = aggregateStatistics(archivedGames);
  if (!stats.games) return '<div class="analysis-empty"><h3>Noch keine abgeschlossene Partie</h3><p>Sobald eine Partie vollständig beendet ist, erscheinen hier Siege, Vergleiche und persönliche Bestwerte. Die laufende Partie findest du unter „Partie“.</p></div>';
  const players = stats.players.slice().sort((a, b) => b.wins - a.wins || b.hitRate - a.hitRate || a.name.localeCompare(b.name, "de"));
  return `<div class="analysis-heading"><span class="eyebrow">Alle abgeschlossenen Partien</span><h3>Euer Gesamtvergleich</h3><p>${stats.games} Spiele · ${stats.totalRounds} Runden · ${players.length} Spieler</p><p class="analysis-note">Unfertige und gelöschte Partien sind ausgeschlossen.</p></div>
    <div class="stats-table-wrap" tabindex="0" role="region" aria-label="Gesamtvergleich, seitlich scrollbar"><table class="stats-table analysis-overall-table"><caption>Sortiert nach Siegen, danach Trefferquote</caption><thead><tr><th scope="col">Spieler</th><th scope="col">Spiele</th><th scope="col">Siege</th><th scope="col">Siegquote</th><th scope="col">Trefferquote</th><th scope="col">Ø Punkte / Runde</th><th scope="col">Ø Punkte / Spiel</th><th scope="col">Punkte gesamt</th></tr></thead><tbody>${players.map((p) => `<tr><th scope="row">${escape(p.name)}</th><td>${p.games}</td><td>${p.wins}</td><td>${percent(p.winRate)}</td><td>${percent(p.hitRate)}</td><td>${number(p.averagePoints)}</td><td>${number(p.averageScore)}</td><td>${p.points}</td></tr>`).join("")}</tbody></table></div>
    <p class="scroll-hint">Tabelle seitlich wischen. Geteilte erste Plätze zählen für alle Sieger.</p>
    <section class="analysis-section"><h3>Persönliche Auswertungen</h3><p class="analysis-note">Trefferquote = exakt getroffene Ansagen. Serien gelten innerhalb einer Partie; Punkte enthalten Strafen. Bei verschieden langen Spielen hilft der Vergleich pro Runde.</p><div class="analysis-player-list">${players.map((p) => playerDetails(p, true)).join("")}</div></section>`;
}

function archiveView(archivedGames, currentGame) {
  const entries = archivedGames.map((game) => ({ game, current: false, stats: gameStatistics(game) }));
  if (currentGame?.status === "active" && !entries.some((entry) => entry.game.gameId === currentGame.gameId)) {
    entries.unshift({ game: currentGame, current: true, stats: gameStatistics(currentGame) });
  }
  const complete = entries.filter(({ game, stats }) => game.status === "finished" && stats.completedRounds === game.rounds.length);
  const unfinished = entries.filter((entry) => !complete.includes(entry));
  const list = (items) => `<ol class="archive-list">${items.map(({ game, current, stats }) => {
    const ranking = stats.players.slice().sort((a, b) => b.points - a.points);
    const done = game.status === "finished" && stats.completedRounds === game.rounds.length;
    const best = ranking[0]?.points;
    const winners = ranking.filter((p) => p.points === best).map((p) => escape(p.name)).join(" & ");
    return `<li class="archive-game ${done ? "" : "archive-unfinished"}"><div class="archive-game-head"><span class="game-status-badge ${done ? "status-complete" : "status-unfinished"}">${done ? "Abgeschlossen" : current ? "Läuft gerade" : "Unfertig"}</span><small>${date(game.finishedAt ?? game.abandonedAt ?? game.updatedAt)}</small></div><strong class="archive-winner">${done ? `${winners} ${ranking.filter((p) => p.points === best).length === 1 ? "gewinnt" : "gewinnen"}` : "Bisheriger Zwischenstand"}</strong><small class="archive-game-meta">${game.players.length} Spieler · ${stats.completedRounds} von ${game.rounds.length} Runden gewertet</small><ol class="archive-ranking">${ranking.map((p) => `<li class="archive-ranking-row"><span>${ranking.findIndex((entry) => entry.points === p.points) + 1}. ${escape(p.name)}</span><strong>${p.points} Punkte</strong></li>`).join("")}</ol><div class="archive-game-actions"><button class="secondary-button" type="button" data-action="${current ? "stats-current" : "stats-archive-game"}" ${current ? "" : `data-game-id="${escape(game.gameId)}"`}>Alle Ergebnisse</button><button class="text-button analysis-delete-button" type="button" data-action="${current ? "delete-current-game" : "delete-archived-game"}" data-game-id="${escape(game.gameId)}">Löschen</button></div></li>`;
  }).join("")}</ol>`;
  return `<div class="analysis-heading"><span class="eyebrow">Vergangene Spiele & Testpartien</span><h3>Spielarchiv</h3><p>Vollständige und unfertige Partien bleiben getrennt. Öffne eine Partie für sämtliche Rundenergebnisse.</p></div><section class="archive-section"><h3>Unfertige Partien <small>(${unfinished.length})</small></h3><p class="analysis-note">Zählen nicht in die Gesamtstatistik.</p>${unfinished.length ? list(unfinished) : '<p class="analysis-note">Keine unfertige Partie gespeichert.</p>'}</section><section class="analysis-section"><h3>Abgeschlossene Partien <small>(${complete.length})</small></h3>${complete.length ? list(complete) : '<div class="analysis-empty"><p>Noch keine Partie abgeschlossen.</p></div>'}</section>`;
}

export function renderStatistics({ game, archivedGames, tab = "game", archivedGameId = null, focusedPlayerId = null }) {
  const selectedGame = archivedGameId ? archivedGames.find((entry) => entry.gameId === archivedGameId) : game;
  const tabs = [["game", archivedGameId ? "Archivpartie" : "Partie"], ["overall", "Gesamt"], ["archive", "Archiv"]];
  return `<div class="dialog-shell"><div class="dialog-head"><div><span class="eyebrow">Bruno im Detail</span><h2 id="stats-title" tabindex="-1">Auswertungen</h2></div><button class="icon-button" type="button" data-action="close-stats" aria-label="Auswertungen schließen">×</button></div>
    <nav class="analysis-tabs" aria-label="Auswertung wählen">${tabs.map(([value,label]) => `<button type="button" data-action="stats-tab" data-tab="${value}" aria-pressed="${tab === value}">${label}</button>`).join("")}</nav>
    <div class="dialog-content analysis-content">${tab === "game" ? `${archivedGameId && game ? '<button class="text-button analysis-current-link" type="button" data-action="stats-current">Zur aktuellen Partie</button>' : ""}${gameView(selectedGame, Boolean(archivedGameId), focusedPlayerId)}` : tab === "overall" ? overallView(archivedGames) : archiveView(archivedGames, game)}</div>
    <div class="dialog-footer"><button class="ghost-button" type="button" data-action="close-stats">Schließen</button><button class="primary-button" type="button" data-action="export-backup">Gesamtsicherung</button></div></div>`;
}
