/**
 * Reflex Cricket World Cup for offline play. A port of the World Cup code in cricket/includes/functions.php:
 * the draw, the groups or knockout bracket, the standings, the byes, and the progression from one round to
 * the next. Fixtures the player is not in are played out at once by the computer, as on the website.
 *
 * Under 9 teams the tournament is a straight knockout (top seeds get byes). From 9 teams it has groups of
 * about four, and the top two from each group go into an 8-team knockout.
 */
(function (root) {
  'use strict';

  const Match = root.CricketMatch || (typeof require !== 'undefined' ? require('./match.js') : null);

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** Classic 8-slot seeding order: slot index holds the seed number (1 = strongest). */
  function bracketSlots(seeds) {
    const seedOrder = [1, 8, 4, 5, 2, 7, 3, 6];
    return seedOrder.map((seedNum) => seeds[seedNum - 1] || null);
  }

  function createWorldCup(opts) {
    const teamsById = {};
    opts.teams.forEach((t) => { teamsById[t.id] = t; });
    const others = shuffle(opts.teams.map((t) => t.id).filter((id) => id !== opts.userTeamId));
    const selected = others.slice(0, opts.numTeams - 1).concat([opts.userTeamId]);

    const wc = {
      teamsById,
      userTeamId: opts.userTeamId,
      numTeams: opts.numTeams,
      overs: opts.overs,
      wickets: opts.wickets,
      stage: 'group',
      standings: {},
      fixtures: [],
      matches: {},
      championId: null,
      nextFixtureId: 1,
    };
    selected.forEach((id) => {
      wc.standings[id] = { id, groupNo: null, played: 0, won: 0, lost: 0, runsFor: 0, runsAgainst: 0, eliminated: false };
    });

    if (selected.length <= 8) {
      const seeds = [opts.userTeamId].concat(shuffle(selected.filter((id) => id !== opts.userTeamId)));
      generateKnockoutRound(wc, 'QF', bracketSlots(seeds), 1000);
      wc.stage = 'knockout';
    } else {
      assignGroupsAndFixtures(wc, selected);
      wc.stage = 'group';
    }
    progress(wc);
    return wc;
  }

  function insertFixture(wc, round, t1, t2, status, winnerId, order) {
    const fx = {
      id: wc.nextFixtureId++,
      round, team1: t1, team2: t2, status, winnerId, order,
      score1: null, score2: null, matchId: null,
      involvesUser: t1 === wc.userTeamId || t2 === wc.userTeamId,
    };
    wc.fixtures.push(fx);
    return fx;
  }

  function roundFixtures(wc, round) {
    return wc.fixtures.filter((f) => f.round === round).sort((a, b) => a.order - b.order);
  }

  function hasRound(wc, round) {
    return wc.fixtures.some((f) => f.round === round);
  }

  function roundResolved(wc, round) {
    return wc.fixtures.filter((f) => f.round === round).every((f) => f.status !== 'pending');
  }

  /** Builds a knockout round from 8 slots. A null slot is a bye for the other team. */
  function generateKnockoutRound(wc, round, slots, sortBase) {
    const pairs = [[0, 1], [2, 3], [4, 5], [6, 7]];
    let order = sortBase;
    pairs.forEach(([a, b]) => {
      const t1 = slots[a];
      const t2 = slots[b];
      order += 1;
      if (t1 === null && t2 === null) return;
      if (t1 === null || t2 === null) {
        insertFixture(wc, round, t1, t2, 'bye', t1 === null ? t2 : t1, order);
      } else {
        insertFixture(wc, round, t1, t2, 'pending', null, order);
      }
    });
  }

  /** Pairs up the winners of one knockout round into the next. */
  function generateNextKnockoutRound(wc, fromRound, toRound, sortBase) {
    const winners = roundFixtures(wc, fromRound).map((f) => f.winnerId);
    let order = sortBase;
    for (let i = 0; i < winners.length; i += 2) {
      order += 1;
      const t1 = winners[i];
      const t2 = winners[i + 1] === undefined ? null : winners[i + 1];
      if (t2 === null) insertFixture(wc, toRound, t1, null, 'bye', t1, order);
      else insertFixture(wc, toRound, t1, t2, 'pending', null, order);
    }
  }

  function assignGroupsAndFixtures(wc, teamIds) {
    const others = shuffle(teamIds.filter((id) => id !== wc.userTeamId));
    const ordered = [wc.userTeamId].concat(others);
    const groups = [[], [], [], []];
    ordered.forEach((id, i) => groups[i % 4].push(id));

    groups.forEach((members, gIndex) => {
      const groupNo = gIndex + 1;
      members.forEach((id) => { wc.standings[id].groupNo = groupNo; });
      let order = groupNo * 100;
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          order += 1;
          insertFixture(wc, 'group', members[i], members[j], 'pending', null, order);
        }
      }
    });
  }

  /** Standings order: most wins first, then the best runs difference. */
  function groupStandings(wc, groupNo) {
    return Object.values(wc.standings)
      .filter((s) => s.groupNo === groupNo)
      .sort((a, b) => (b.won - a.won) || ((b.runsFor - b.runsAgainst) - (a.runsFor - a.runsAgainst)));
  }

  function groupNumbers(wc) {
    return [...new Set(Object.values(wc.standings).map((s) => s.groupNo).filter((g) => g !== null))].sort((a, b) => a - b);
  }

  function generateKnockoutFromGroups(wc) {
    const firsts = [];
    const seconds = [];
    groupNumbers(wc).forEach((g) => {
      const table = groupStandings(wc, g);
      firsts.push(table[0].id);
      seconds.push(table[1].id);
    });
    generateKnockoutRound(wc, 'QF', bracketSlots(firsts.concat(seconds)), 2000);
  }

  function updateStandings(wc, round, t1, t2, s1, s2, winnerId) {
    const loserId = winnerId === t1 ? t2 : t1;
    const winnerFor = winnerId === t1 ? s1 : s2;
    const winnerAgainst = winnerId === t1 ? s2 : s1;
    const loserFor = loserId === t1 ? s1 : s2;
    const loserAgainst = loserId === t1 ? s2 : s1;

    const w = wc.standings[winnerId];
    w.played += 1;
    w.won += 1;
    w.runsFor += winnerFor;
    w.runsAgainst += winnerAgainst;

    const l = wc.standings[loserId];
    l.played += 1;
    l.lost += 1;
    l.runsFor += loserFor;
    l.runsAgainst += loserAgainst;
    if (round !== 'group') l.eliminated = true;
  }

  /** Records a finished match against its fixture. A tied match is settled by a coin flip. */
  function completeFixture(wc, fx, match) {
    const scoreBy = {};
    match.innings.forEach((inn) => { scoreBy[inn.battingId] = inn.runs; });
    const s1 = scoreBy[fx.team1] || 0;
    const s2 = scoreBy[fx.team2] || 0;
    const winnerId = match.winnerId !== null ? match.winnerId : (Math.random() < 0.5 ? fx.team1 : fx.team2);

    fx.status = 'completed';
    fx.score1 = s1;
    fx.score2 = s2;
    fx.winnerId = winnerId;
    updateStandings(wc, fx.round, fx.team1, fx.team2, s1, s2, winnerId);
  }

  /** Plays out a fixture the player is not in, with the computer on both sides. */
  function simulateFixture(wc, fx) {
    const match = Match.createMatch({
      team1: wc.teamsById[fx.team1], team2: wc.teamsById[fx.team2],
      humanTeamId: null, overs: wc.overs, wickets: wc.wickets,
    });
    Match.tossCall(match, null);
    Match.tossDecision(match, null);
    Match.advanceComputer(match);
    completeFixture(wc, fx, match);
  }

  /** The match for a fixture the player is in. It is created once and played on the match screen. */
  function userMatchFor(wc, fx) {
    if (fx.matchId === null) {
      const opponent = fx.team1 === wc.userTeamId ? fx.team2 : fx.team1;
      const match = Match.createMatch({
        team1: wc.teamsById[wc.userTeamId], team2: wc.teamsById[opponent],
        humanTeamId: wc.userTeamId, overs: wc.overs, wickets: wc.wickets,
      });
      wc.nextMatchId = (wc.nextMatchId || 0) + 1;
      fx.matchId = wc.nextMatchId;
      wc.matches[fx.matchId] = match;
    }
    return wc.matches[fx.matchId];
  }

  /** Simulates every pending fixture the player is not in, and opens the player's fixtures for play. */
  function resolvePending(wc) {
    roundFixtures(wc, 'group').concat(roundFixtures(wc, 'QF'), roundFixtures(wc, 'SF'), roundFixtures(wc, 'F'))
      .filter((f) => f.status === 'pending')
      .forEach((fx) => {
        if (!fx.involvesUser) {
          simulateFixture(wc, fx);
          return;
        }
        const match = userMatchFor(wc, fx);
        if (match.status === 'completed') completeFixture(wc, fx, match);
      });
  }

  /** The player's next fixture that is waiting to be played, or null. */
  function blockingFixture(wc) {
    return roundFixtures(wc, 'group').concat(roundFixtures(wc, 'QF'), roundFixtures(wc, 'SF'), roundFixtures(wc, 'F'))
      .find((f) => f.involvesUser && f.status === 'pending') || null;
  }

  /** Advances the tournament as far as it can go without the player. Safe to call after every match. */
  function progress(wc) {
    if (wc.stage === 'done') return;
    resolvePending(wc);

    if (hasRound(wc, 'group') && roundResolved(wc, 'group') && !hasRound(wc, 'QF')) {
      generateKnockoutFromGroups(wc);
      resolvePending(wc);
    }
    if (hasRound(wc, 'QF') && roundResolved(wc, 'QF') && !hasRound(wc, 'SF')) {
      generateNextKnockoutRound(wc, 'QF', 'SF', 3000);
      resolvePending(wc);
    }
    if (hasRound(wc, 'SF') && roundResolved(wc, 'SF') && !hasRound(wc, 'F')) {
      generateNextKnockoutRound(wc, 'SF', 'F', 4000);
      resolvePending(wc);
    }

    if (hasRound(wc, 'F') && roundResolved(wc, 'F')) {
      wc.championId = roundFixtures(wc, 'F')[0].winnerId;
      wc.stage = 'done';
    } else {
      wc.stage = hasRound(wc, 'QF') ? 'knockout' : 'group';
    }
  }

  root.CricketWorldCup = { createWorldCup, progress, blockingFixture, completeFixture, userMatchFor, roundFixtures, groupStandings, groupNumbers };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CricketWorldCup;
})(typeof globalThis !== 'undefined' ? globalThis : this);
