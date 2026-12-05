/* Offline Reflex Cricket checks. Run with: node mobile/tests/cricket.test.js */
'use strict';

const path = require('path');
const base = path.join(__dirname, '..', 'www', 'offline', 'cricket');
const Match = require(path.join(base, 'match.js'));
const WorldCup = require(path.join(base, 'worldcup.js'));
const TEAMS = require(path.join(base, 'teams.js'));

let failures = 0;
function check(ok, label) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label);
  if (!ok) failures++;
}

/** A match with a fixed toss: the human wins it and chooses to bat. */
function startHumanBatting(overs, wickets) {
  const m = Match.createMatch({ team1: TEAMS[0], team2: TEAMS[1], overs, wickets, humanTeamId: TEAMS[0].id });
  m.tossCallerId = TEAMS[0].id;
  Match.tossCall(m, 'heads');
  m.tossWinnerId = TEAMS[0].id;   // force the toss result for a deterministic test
  m.status = 'toss';
  Match.tossDecision(m, 'bat');
  return m;
}

/** Plays the human's whole match with random stopwatch values, running the computer's innings as they come. */
function playOut(m) {
  let guard = 0;
  while (m.status !== 'completed' && guard++ < 5000) {
    if (m.status === 'toss_call') { Match.tossCall(m, Math.random() < 0.5 ? 'heads' : 'tails'); continue; }
    if (m.status === 'toss') { Match.tossDecision(m, Math.random() < 0.5 ? 'bat' : 'bowl'); continue; }
    if (Match.canPlayBall(m)) Match.recordBall(m, Math.floor(Math.random() * 100));
    else Match.advanceComputer(m);
  }
  return guard < 5000;
}

// 1) The ball rule matches resolve_ball().
{
  check(Match.resolveBall(0).outcome === 'wicket', 'a units digit of 0 is a wicket');
  check(Match.resolveBall(4).outcome === 'run' && Match.resolveBall(4).runs === 4, 'a units digit of 4 is four runs');
  check(Match.resolveBall(16).runs === 6 && Match.resolveBall(99).outcome === 'dot', 'the tens digit does not matter (16 is six runs, 99 is a dot)');
  check(Match.resolveBall(8).outcome === 'dot' && Match.resolveBall(7).outcome === 'dot', '7-9 are dot balls');
}

// 2) The teams match the website's teams.xml import.
{
  check(TEAMS.length === 16, 'there are 16 teams');
  check(TEAMS.every((t) => t.players.length === 11), 'every squad has 11 players');
  check(TEAMS[0].name === 'India' && TEAMS[0].code === 'IND' && TEAMS[0].players[0] === 'Rohit Sharma', 'India is first, with Rohit Sharma at the top of the order');
}

// 3) The toss: the caller's call against the flip, then the winner bats or bowls.
{
  const m = Match.createMatch({ team1: TEAMS[0], team2: TEAMS[1], overs: 2, wickets: 2, humanTeamId: TEAMS[0].id });
  m.tossCallerId = TEAMS[1].id;     // the computer calls
  Match.tossCall(m, null);
  check(m.status === 'toss' && (m.tossCall === 'heads' || m.tossCall === 'tails'), 'the computer makes its own call');
  check(m.tossWinnerId === TEAMS[0].id || m.tossWinnerId === TEAMS[1].id, 'the toss has a winner');
  const winnerIsHuman = m.tossWinnerId === TEAMS[0].id;
  if (!winnerIsHuman) {
    Match.tossDecision(m, null);
    check(m.status === 'in_progress', 'the computer decides after winning the toss and the innings starts');
  } else {
    check(!Match.tossDecision(m, 'maybe').ok, 'a human toss winner must choose bat or bowl');
  }
}

// 4) Openers, bowler, strike rotation and the over change.
{
  const m = startHumanBatting(2, 5);
  const inn = Match.currentInnings(m);
  check(inn.striker === TEAMS[0].id + ':1' && inn.nonStriker === TEAMS[0].id + ':2', 'the top two bat first');
  check(inn.bowler === TEAMS[1].id + ':1', 'the first bowler is the top of the bowling order');
  Match.recordBall(m, 1);                         // one run: strike changes
  check(inn.striker === TEAMS[0].id + ':2', 'an odd number of runs changes the striker');
  Match.recordBall(m, 4);                         // four: no change
  check(inn.striker === TEAMS[0].id + ':2', 'an even number of runs keeps the striker');
  const firstBowler = inn.bowler;
  Match.recordBall(m, 7);
  Match.recordBall(m, 7);
  Match.recordBall(m, 7);
  Match.recordBall(m, 7);                         // six balls: over complete
  check(inn.bowler !== firstBowler, 'a new bowler starts the next over');
  check(inn.balls.length === 6 && inn.balls[5].overNo === 1, 'six balls make one over');
}

// 5) A wicket brings in the next batter in order; the innings ends at the wicket limit.
{
  const m = startHumanBatting(5, 2);
  const inn = Match.currentInnings(m);
  Match.recordBall(m, 0);                         // first wicket: the opener is out
  check(inn.dismissed[TEAMS[0].id + ':1'] === true, 'the batter who was out is recorded as dismissed');
  check(inn.striker === TEAMS[0].id + ':3', 'the next batter in order comes in');
  Match.recordBall(m, 0);                         // second wicket: limit reached
  check(inn.completed === true && m.innings.length === 2, 'reaching the wicket limit ends the innings');
  check(m.innings[1].target === inn.runs + 1, 'the chasing side needs one more than the first innings');
}

// 6) Manual picks: the chosen batter comes in after a wicket, and the chosen bowler starts the next over.
{
  const m = startHumanBatting(3, 5);
  const inn = Match.currentInnings(m);
  check(!Match.setNextBatsman(m, TEAMS[0].id + ':2').ok, 'a batter already at the crease cannot be picked');
  check(Match.setNextBatsman(m, TEAMS[0].id + ':5').ok, 'a batter in the squad can be picked');
  Match.recordBall(m, 0);
  check(inn.striker === TEAMS[0].id + ':5', 'the picked batter comes in after the wicket');
  check(!Match.setNextBowler(m, inn.bowler).ok, 'the bowler who has just bowled cannot be picked again');
  Match.setNextBowler(m, TEAMS[1].id + ':7');
  for (let i = 0; i < 5; i++) Match.recordBall(m, 9);
  check(inn.bowler === TEAMS[1].id + ':7', 'the picked bowler starts the next over');
}

// 7) Autoplay stops at the over, and does not carry into the next innings unless asked.
{
  const m = startHumanBatting(2, 10);
  const played = Match.autoplay(m, 6, false);
  check(played === 6 && Match.currentInnings(m).balls.length === 6, 'autoplay plays one over');
  const m2 = startHumanBatting(1, 10);
  const played2 = Match.autoplay(m2, 100, false);
  check(played2 === 6 && m2.innings[0].completed && m2.innings[1].balls.length === 0,
    'autoplay stops at the end of the innings when not allowed to cross (the next innings has not started playing)');
}

// 8) Random matches: runs and balls add up, limits hold, dismissed batters never come back, and a result is set.
{
  const stats = { matches: 0, complete: 0, runsOk: true, limitsOk: true, dismissedOk: true, resultOk: true, moves: 0 };
  for (let i = 0; i < 300; i++) {
    const overs = 1 + (i % 5);
    const wickets = 1 + (i % 4);
    const m = Match.createMatch({ team1: TEAMS[i % 16], team2: TEAMS[(i + 5) % 16], overs, wickets, humanTeamId: TEAMS[i % 16].id });
    if (playOut(m)) stats.complete++;
    stats.matches++;
    m.innings.forEach((inn) => {
      const sumRuns = inn.balls.reduce((n, b) => n + b.runs, 0);
      if (sumRuns !== inn.runs) stats.runsOk = false;
      if (inn.balls.length > overs * 6) stats.limitsOk = false;
      if (inn.wickets > wickets) stats.limitsOk = false;
      const seen = {};
      inn.balls.forEach((b) => {
        if (seen[b.batsmanId]) stats.dismissedOk = false; // a batter who was out must not face another ball
        if (b.outcome === 'wicket') seen[b.batsmanId] = true;
      });
      stats.moves += inn.balls.length;
    });
    if (m.status === 'completed') {
      const [a, b] = m.innings;
      const expected = a.runs > b.runs ? a.battingId : (b.runs > a.runs ? b.battingId : null);
      if (m.winnerId !== expected) stats.resultOk = false;
      if (!m.resultText) stats.resultOk = false;
    }
  }
  check(stats.complete === 300, `all 300 random matches finish (${stats.complete} finished)`);
  check(stats.runsOk, 'every innings total equals the runs on its balls');
  check(stats.limitsOk, 'no innings goes over its overs or wickets');
  check(stats.dismissedOk, 'a batter who is out never faces another ball');
  check(stats.resultOk, 'the winner matches the scores, including ties');
  console.log(`      balls bowled across matches: ${stats.moves}`);
}

// 9) World Cups: every size finishes, the fixtures are right, and a champion is named.
{
  const sizes = [6, 8, 9, 12, 16];
  const results = {};
  sizes.forEach((n) => {
    results[n] = { done: 0, champion: 0, fixtures: 0, groups: 0, pending: 0, stalls: 0 };
    for (let rep = 0; rep < 20; rep++) {
      const user = TEAMS[rep % 16].id;
      const wc = WorldCup.createWorldCup({ teams: TEAMS, userTeamId: user, numTeams: n, overs: 1, wickets: 2 });
      let guard = 0;
      while (wc.stage !== 'done' && guard++ < 200) {
        const fx = WorldCup.blockingFixture(wc);
        if (!fx) { results[n].stalls++; break; }
        const m = WorldCup.userMatchFor(wc, fx);
        playOut(m);
        WorldCup.completeFixture(wc, fx, m);
        WorldCup.progress(wc);
      }
      if (wc.stage === 'done') results[n].done++;
      if (wc.championId !== null && Object.keys(wc.standings).includes(String(wc.championId))) results[n].champion++;
      results[n].fixtures = wc.fixtures.filter((f) => f.status === 'completed').length;
      results[n].groups = wc.fixtures.filter((f) => f.round === 'group').length;
      results[n].pending = wc.fixtures.filter((f) => f.status === 'pending').length;
    }
  });
  sizes.forEach((n) => {
    const r = results[n];
    check(r.done === 20 && r.stalls === 0, `a ${n}-team World Cup runs to the end (${r.done}/20 done, ${r.stalls} stalls)`);
    check(r.champion === 20 && r.pending === 0, `a ${n}-team World Cup names a champion with no fixture left pending`);
  });
  check(results[16].groups === 24, '16 teams play 24 group matches (four groups of four)');
  check(results[8].groups === 0, '8 teams go straight to the knockout');
  console.log(`      completed matches per size: ${sizes.map((n) => `${n}:${results[n].fixtures}`).join(' ')}`);
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
