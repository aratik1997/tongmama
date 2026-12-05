/**
 * Reflex Cricket match rules for offline play. A port of cricket/includes/functions.php, so the toss, the
 * ball, the bowling changes, the second-innings chase and the result follow the website. No DOM code and
 * no timers.
 *
 * A ball is decided by the units digit of a stopwatch value from 0 to 99: 1-6 scores that many runs,
 * 7-9 is a dot ball, and 0 is a wicket. The human side is team1 and is the only side that plays balls
 * by hand; the computer side bats instantly, as on the website.
 */
(function (root) {
  'use strict';

  const DEFAULT_OVERS = 5;
  const DEFAULT_WICKETS = 3;

  function fail(error) { return { ok: false, error }; }

  /** The outcome of a frozen stopwatch value. */
  function resolveBall(value) {
    const digit = value % 10;
    if (digit === 0) return { outcome: 'wicket', runs: 0 };
    if (digit <= 6) return { outcome: 'run', runs: digit };
    return { outcome: 'dot', runs: 0 };
  }

  /** A team's squad in batting order, with ids that are unique across the match. */
  function squadOf(team) {
    return team.players.map((name, i) => ({ id: team.id + ':' + (i + 1), name, order: i + 1, teamId: team.id }));
  }

  /**
   * team1 is the human side, team2 the computer. A match with humanTeamId null is played entirely by the
   * computer, as the World Cup does for fixtures the player is not in.
   */
  function createMatch(opts) {
    const team1 = opts.team1;
    const team2 = opts.team2;
    const match = {
      team1: { team: team1, squad: squadOf(team1) },
      team2: { team: team2, squad: squadOf(team2) },
      humanTeamId: opts.humanTeamId === undefined ? team1.id : opts.humanTeamId,
      overs: opts.overs || DEFAULT_OVERS,
      wickets: opts.wickets || DEFAULT_WICKETS,
      status: 'toss_call',     // 'toss_call' | 'toss' | 'in_progress' | 'completed'
      tossCallerId: null,
      tossCall: null,
      tossFlip: null,
      tossWinnerId: null,
      tossDecision: null,
      innings: [],
      winnerId: null,
      resultText: '',
      events: [],
    };
    match.tossCallerId = Math.random() < 0.5 ? team1.id : team2.id;
    return match;
  }

  function sideOf(match, teamId) {
    return match.team1.team.id === teamId ? match.team1 : match.team2;
  }

  function otherTeamId(match, teamId) {
    return teamId === match.team1.team.id ? match.team2.team.id : match.team1.team.id;
  }

  function isHuman(match, teamId) {
    return teamId === match.humanTeamId;
  }

  function emit(match, event) {
    match.events.push(event);
  }

  function currentInnings(match) {
    return match.innings[match.innings.length - 1] || null;
  }

  /** The caller's heads or tails call, then the flip. Computer calls are made automatically. */
  function tossCall(match, call) {
    if (match.status !== 'toss_call') return fail('There is no toss to call');
    if (isHuman(match, match.tossCallerId) && call !== 'heads' && call !== 'tails') return fail('Call heads or tails');
    const pick = isHuman(match, match.tossCallerId) ? call : (Math.random() < 0.5 ? 'heads' : 'tails');
    const flip = Math.random() < 0.5 ? 'heads' : 'tails';
    match.tossCall = pick;
    match.tossFlip = flip;
    match.tossWinnerId = pick === flip ? match.tossCallerId : otherTeamId(match, match.tossCallerId);
    match.status = 'toss';
    emit(match, { type: 'toss', callerId: match.tossCallerId, call: pick, flip, winnerId: match.tossWinnerId });
    return { ok: true };
  }

  /** The toss winner bats or bowls. The computer picks at random. */
  function tossDecision(match, decision) {
    if (match.status !== 'toss') return fail('There is no toss decision to make');
    if (!isHuman(match, match.tossWinnerId)) {
      decision = Math.random() < 0.5 ? 'bat' : 'bowl'; // the computer decides at random
    } else if (decision !== 'bat' && decision !== 'bowl') {
      return fail('Choose bat or bowl');
    }
    match.tossDecision = decision;
    const battingId = decision === 'bat' ? match.tossWinnerId : otherTeamId(match, match.tossWinnerId);
    startInnings(match, battingId);
    return { ok: true };
  }

  function openersAndBowler(match, battingId, bowlingId) {
    const bat = sideOf(match, battingId).squad;
    const bowl = sideOf(match, bowlingId).squad;
    return { striker: bat[0].id, nonStriker: bat[1].id, bowler: bowl[0].id };
  }

  function startInnings(match, battingId) {
    const bowlingId = otherTeamId(match, battingId);
    const players = openersAndBowler(match, battingId, bowlingId);
    match.innings.push({
      no: match.innings.length + 1,
      battingId,
      bowlingId,
      runs: 0,
      wickets: 0,
      balls: [],
      dismissed: {},
      striker: players.striker,
      nonStriker: players.nonStriker,
      bowler: players.bowler,
      manualBatsman: null,
      manualBowler: null,
      target: match.innings.length === 1 ? match.innings[0].runs + 1 : null,
      completed: false,
    });
    match.status = 'in_progress';
    emit(match, { type: 'innings_start', no: match.innings.length, battingId });
  }

  /** Scores so far and balls bowled, in a form the page can show. */
  function ballsOf(innings) {
    return innings.balls.length;
  }

  /** Who comes in next after a wicket: the chosen batter if they can, otherwise the next in batting order. */
  function nextBatsman(match, innings, nonStrikerId) {
    if (innings.manualBatsman && innings.manualBatsman !== nonStrikerId) {
      const chosen = innings.manualBatsman;
      innings.manualBatsman = null;
      return chosen;
    }
    const squad = sideOf(match, innings.battingId).squad;
    const next = squad.find((p) => p.id !== nonStrikerId && !innings.dismissed[p.id]);
    return next ? next.id : null;
  }

  /** Strike and bowling changes after a ball. Mirrors advance_innings_players(). */
  function advancePlayers(match, innings, result, newBalls) {
    let striker = innings.striker;
    let nonStriker = innings.nonStriker;
    let bowler = innings.bowler;

    if (result.outcome === 'wicket') {
      const incoming = nextBatsman(match, innings, nonStriker);
      if (incoming) striker = incoming;
    } else if (result.runs % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (newBalls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
      if (innings.manualBowler && innings.manualBowler !== bowler) {
        bowler = innings.manualBowler;
        innings.manualBowler = null;
      } else {
        const squad = sideOf(match, innings.bowlingId).squad;
        const nextOverNo = Math.floor(newBalls / 6) + 1;
        let pick = squad[(nextOverNo - 1) % squad.length].id;
        if (pick === bowler && squad.length > 1) pick = squad[nextOverNo % squad.length].id;
        bowler = pick;
      }
    }

    innings.striker = striker;
    innings.nonStriker = nonStriker;
    innings.bowler = bowler;
  }

  /** Plays one ball with the given stopwatch value. Ends the innings, or the match, when a limit is reached. */
  function recordBall(match, value) {
    const innings = currentInnings(match);
    if (!innings || innings.completed) return fail('This innings is not active');
    const result = resolveBall(value);

    const overNo = Math.floor(ballsOf(innings) / 6) + 1;
    const ballNo = (ballsOf(innings) % 6) + 1;
    innings.balls.push({
      overNo, ballNo, value, outcome: result.outcome, runs: result.runs,
      batsmanId: innings.striker, bowlerId: innings.bowler,
    });
    innings.runs += result.runs;
    if (result.outcome === 'wicket') {
      innings.wickets += 1;
      innings.dismissed[innings.striker] = true;
    }
    const newBalls = ballsOf(innings);

    const maxBalls = match.overs * 6;
    const reachedTarget = innings.no === 2 && innings.target !== null && innings.runs >= innings.target;
    const inningsEnded = innings.wickets >= match.wickets || newBalls >= maxBalls || reachedTarget;
    let matchEnded = false;

    if (inningsEnded) {
      innings.completed = true;
      if (innings.no === 1) {
        startInnings(match, innings.bowlingId);
      } else {
        finishMatch(match);
        matchEnded = true;
      }
    } else {
      advancePlayers(match, innings, result, newBalls);
    }
    emit(match, { type: 'ball', outcome: result.outcome, runs: result.runs, inningsEnded, matchEnded });
    return { outcome: result.outcome, runs: result.runs, inningsEnded, matchEnded };
  }

  /** The result: the chasing side wins by the wickets it still has, or the first side by the runs it scored. */
  function finishMatch(match) {
    const [inn1, inn2] = match.innings;
    const name1 = sideOf(match, inn1.battingId).team.name;
    const name2 = sideOf(match, inn2.battingId).team.name;
    if (inn2.runs > inn1.runs) {
      match.winnerId = inn2.battingId;
      const wicketsLeft = Math.max(0, match.wickets - inn2.wickets);
      match.resultText = `${name2} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (inn1.runs > inn2.runs) {
      match.winnerId = inn1.battingId;
      const margin = inn1.runs - inn2.runs;
      match.resultText = `${name1} won by ${margin} run${margin === 1 ? '' : 's'}`;
    } else {
      match.winnerId = null;
      match.resultText = 'Match tied';
    }
    match.status = 'completed';
    emit(match, { type: 'match_over', winnerId: match.winnerId, text: match.resultText });
  }

  /** Whether the human can play the next ball: they are batting. */
  function canPlayBall(match) {
    const innings = currentInnings(match);
    return match.status === 'in_progress' && !!innings && !innings.completed && innings.battingId === match.humanTeamId;
  }

  /** The computer's innings resolves at once with random stopwatch values, as on the website. */
  function simulateInnings(match) {
    const innings = currentInnings(match);
    if (!innings || innings.completed) return;
    for (;;) {
      const r = recordBall(match, Math.floor(Math.random() * 100));
      if (r.inningsEnded) break;
    }
  }

  /** Runs computer innings until it is the human's turn to bat, or the match is over. */
  function advanceComputer(match) {
    for (let guard = 0; guard < 4 && match.status === 'in_progress'; guard++) {
      const innings = currentInnings(match);
      if (!innings || innings.completed || innings.battingId === match.humanTeamId) break;
      simulateInnings(match);
    }
  }

  /** Plays up to maxBalls random balls for the human, as the autoplay buttons do. */
  function autoplay(match, maxBalls, allowInningsCross) {
    let played = 0;
    let startNo = null;
    for (let i = 0; i < maxBalls; i++) {
      if (match.status !== 'in_progress') break;
      const innings = currentInnings(match);
      if (!innings || innings.completed) break;
      if (startNo === null) startNo = innings.no;
      else if (!allowInningsCross && innings.no !== startNo) break;
      if (!canPlayBall(match)) break;
      const r = recordBall(match, Math.floor(Math.random() * 100));
      played++;
      if (r.matchEnded) break;
    }
    return played;
  }

  /** Batter picked to come in next on a wicket, or null for the batting order. */
  function setNextBatsman(match, playerId) {
    const innings = currentInnings(match);
    if (!innings || innings.completed) return fail('No active innings');
    if (playerId === null) {
      innings.manualBatsman = null;
      return { ok: true };
    }
    const squad = sideOf(match, innings.battingId).squad;
    if (!squad.some((p) => p.id === playerId) || innings.dismissed[playerId]) return fail('That batter cannot come in');
    if (playerId === innings.striker || playerId === innings.nonStriker) return fail('That batter is already at the crease');
    innings.manualBatsman = playerId;
    return { ok: true };
  }

  /** Bowler picked for the next over, or null for the usual rotation. */
  function setNextBowler(match, playerId) {
    const innings = currentInnings(match);
    if (!innings || innings.completed) return fail('No active innings');
    if (playerId === null) {
      innings.manualBowler = null;
      return { ok: true };
    }
    const squad = sideOf(match, innings.bowlingId).squad;
    if (!squad.some((p) => p.id === playerId)) return fail('That bowler is not in the side');
    if (playerId === innings.bowler) return fail('That bowler has just bowled');
    innings.manualBowler = playerId;
    return { ok: true };
  }

  /** Per-batter and per-bowler figures for an innings, built from its balls. */
  function scorecard(match, innings) {
    const bat = {};
    const bowl = {};
    const side = (id) => {
      const s = match.team1.squad.concat(match.team2.squad).find((p) => p.id === id);
      return s ? s.name : '';
    };
    innings.balls.forEach((b) => {
      bat[b.batsmanId] = bat[b.batsmanId] || { id: b.batsmanId, name: side(b.batsmanId), runs: 0, balls: 0, out: false };
      bat[b.batsmanId].balls += 1;
      bat[b.batsmanId].runs += b.runs;
      if (b.outcome === 'wicket') bat[b.batsmanId].out = true;
      bowl[b.bowlerId] = bowl[b.bowlerId] || { id: b.bowlerId, name: side(b.bowlerId), balls: 0, runs: 0, wickets: 0 };
      bowl[b.bowlerId].balls += 1;
      bowl[b.bowlerId].runs += b.runs;
      if (b.outcome === 'wicket') bowl[b.bowlerId].wickets += 1;
    });
    const order = sideOf(match, innings.battingId).squad.map((p) => p.id);
    return {
      batting: order.filter((id) => bat[id]).map((id) => bat[id]),
      bowling: Object.values(bowl),
    };
  }

  function oversText(balls) {
    return `${Math.floor(balls / 6)}.${balls % 6}`;
  }

  root.CricketMatch = {
    DEFAULT_OVERS, DEFAULT_WICKETS,
    resolveBall, createMatch, tossCall, tossDecision, recordBall, simulateInnings, advanceComputer,
    autoplay, canPlayBall, setNextBatsman, setNextBowler, scorecard, currentInnings, sideOf, otherTeamId,
    isHuman, oversText,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CricketMatch;
})(typeof globalThis !== 'undefined' ? globalThis : this);
