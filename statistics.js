import {
  penaltyPointsForRound,
  roundPoints,
  validateBids,
  validateTricks,
} from "./game-core.js?v=1.9.1";

function profileIdFor(player) {
  return player.profileId || `name:${String(player.name).trim().toLocaleLowerCase("de-DE")}`;
}

function emptyPlayer(player) {
  return {
    id: player.id,
    profileId: profileIdFor(player),
    name: player.name,
    rounds: 0,
    points: 0,
    exactRounds: 0,
    hitRate: null,
    totalBids: 0,
    totalTricks: 0,
    overTricks: 0,
    underTricks: 0,
    zeroBids: 0,
    zeroHits: 0,
    bestStreak: 0,
    bestRound: null,
    worstRound: null,
    penaltyPoints: 0,
    penaltyCount: 0,
    averagePoints: null,
    progression: [],
    byCards: [],
  };
}

function isScoredRound(round, playerIds) {
  return (round?.phase === "complete" || round?.phase === "result")
    && Number.isInteger(round.cards)
    && round.cards > 0
    && validateBids(round.bids, playerIds, round.cards).valid
    && validateTricks(round.tricks, playerIds, round.cards).valid;
}

function addCardStats(byCards, entry) {
  if (!byCards.has(entry.cards)) {
    byCards.set(entry.cards, { cards: entry.cards, rounds: 0, exactRounds: 0, points: 0 });
  }
  const total = byCards.get(entry.cards);
  total.rounds += entry.rounds;
  total.exactRounds += entry.exactRounds;
  total.points += entry.points;
}

function finishCardStats(byCards) {
  return [...byCards.values()]
    .sort((a, b) => a.cards - b.cards)
    .map((entry) => ({ ...entry, hitRate: 100 * entry.exactRounds / entry.rounds }));
}

/** Read-only statistics. A round counts once every player's result is valid. */
export function gameStatistics(game) {
  const players = Array.isArray(game?.players) ? game.players : [];
  const rounds = Array.isArray(game?.rounds) ? game.rounds : [];
  const playerIds = players.map((player) => player.id);
  const scored = rounds.map((round) => players.length > 0 && isScoredRound(round, playerIds));

  return {
    completedRounds: scored.filter(Boolean).length,
    players: players.map((player) => {
      const stats = emptyPlayer(player);
      const byCards = new Map();
      let streak = 0;

      rounds.forEach((round, index) => {
        if (!scored[index]) {
          streak = 0;
          return;
        }
        const bid = round.bids[player.id];
        const tricks = round.tricks[player.id];
        const exact = bid === tricks;
        const points = roundPoints(round, player.id);
        const penalties = round.penalties?.[player.id] ?? {};
        const roundResult = { round: index + 1, cards: round.cards, points };

        stats.rounds += 1;
        stats.points += points;
        stats.exactRounds += Number(exact);
        stats.totalBids += bid;
        stats.totalTricks += tricks;
        stats.overTricks += Math.max(0, tricks - bid);
        stats.underTricks += Math.max(0, bid - tricks);
        stats.zeroBids += Number(bid === 0);
        stats.zeroHits += Number(bid === 0 && exact);
        stats.penaltyPoints -= penaltyPointsForRound(round, player.id);
        stats.penaltyCount += Number(Boolean(penalties.notTrump)) + Number(Boolean(penalties.tooEarly));
        streak = exact ? streak + 1 : 0;
        stats.bestStreak = Math.max(stats.bestStreak, streak);
        if (!stats.bestRound || points > stats.bestRound.points) stats.bestRound = roundResult;
        if (!stats.worstRound || points < stats.worstRound.points) stats.worstRound = roundResult;
        stats.progression.push({ ...roundResult, total: stats.points });
        addCardStats(byCards, { cards: round.cards, rounds: 1, exactRounds: Number(exact), points });
      });

      stats.hitRate = stats.rounds ? 100 * stats.exactRounds / stats.rounds : null;
      stats.averagePoints = stats.rounds ? stats.points / stats.rounds : null;
      stats.byCards = finishCardStats(byCards);
      return stats;
    }),
  };
}

const SUM_FIELDS = [
  "rounds", "points", "exactRounds", "totalBids", "totalTricks", "overTricks", "underTricks",
  "zeroBids", "zeroHits", "penaltyPoints", "penaltyCount",
];

/** Finished, fully scored games only; a shared first place counts as a win for each winner. */
export function aggregateStatistics(games = []) {
  const uniqueGames = new Map();
  for (const game of games) {
    if (game?.status !== "finished") continue;
    const stats = gameStatistics(game);
    if (!stats.completedRounds || stats.completedRounds !== game.rounds.length) continue;
    // Legacy games without an ID remain distinct objects instead of collapsing into one game.
    const key = game.gameId || game;
    const previous = uniqueGames.get(key);
    const updatedAt = Date.parse(game.updatedAt ?? game.finishedAt ?? game.createdAt) || 0;
    if (!previous || updatedAt > previous.updatedAt) uniqueGames.set(key, { game, stats, updatedAt });
  }

  const byProfile = new Map();
  const cardMaps = new Map();
  let totalRounds = 0;

  for (const { game, stats: gameStats } of uniqueGames.values()) {
    totalRounds += gameStats.completedRounds;
    const bestScore = Math.max(...gameStats.players.map((player) => player.points));
    for (const player of gameStats.players) {
      if (!byProfile.has(player.profileId)) {
        const { progression, ...base } = emptyPlayer(player);
        byProfile.set(player.profileId, {
          ...base, games: 0, wins: 0, winRate: null, bestScore: null, averageScore: null,
        });
        cardMaps.set(player.profileId, new Map());
      }
      const total = byProfile.get(player.profileId);
      total.games += 1;
      total.wins += Number(player.points === bestScore);
      for (const field of SUM_FIELDS) total[field] += player[field];
      total.bestStreak = Math.max(total.bestStreak, player.bestStreak);
      total.bestScore = total.bestScore === null ? player.points : Math.max(total.bestScore, player.points);
      if (!total.bestRound || player.bestRound.points > total.bestRound.points) {
        total.bestRound = { ...player.bestRound, gameId: game.gameId };
      }
      if (!total.worstRound || player.worstRound.points < total.worstRound.points) {
        total.worstRound = { ...player.worstRound, gameId: game.gameId };
      }
      for (const entry of player.byCards) addCardStats(cardMaps.get(player.profileId), entry);
    }
  }

  return {
    games: uniqueGames.size,
    totalRounds,
    players: [...byProfile.values()].map((player) => ({
      ...player,
      hitRate: player.rounds ? 100 * player.exactRounds / player.rounds : null,
      averagePoints: player.rounds ? player.points / player.rounds : null,
      averageScore: player.games ? player.points / player.games : null,
      winRate: player.games ? 100 * player.wins / player.games : null,
      byCards: finishCardStats(cardMaps.get(player.profileId)),
    })),
  };
}
