/**
 * Game flow for offline UNO: rounds, scores, the game-over check and computer turns. It has no DOM
 * code, so the page and the tests drive the same logic. Mirrors uno/includes/actions.php and
 * apply_round_scores() in uno/includes/db_helpers.php.
 */
(function (root) {
  'use strict';

  const Engine = root.UnoEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);
  const Bots = root.UnoBots || (typeof require !== 'undefined' ? require('./bots.js') : null);

  /**
   * @param {{ humanName: string, bots: Array<{name: string, difficulty: string}>, targetScore?: number }} opts
   */
  function createGame(opts) {
    const players = [{ id: 'you', name: opts.humanName || 'You', isBot: false, difficulty: null, score: 0 }];
    (opts.bots || []).forEach((b, i) => {
      players.push({ id: 'bot' + (i + 1), name: b.name, isBot: true, difficulty: b.difficulty, score: 0 });
    });
    return {
      players,
      targetScore: opts.targetScore || Engine.RULES.defaultTargetScore,
      roundNumber: 0,
      round: null,
      roundResult: null, // set when a round ends: { winnerId, breakdown, finished }
      finished: false,
      overallWinnerId: null,
    };
  }

  function playerById(game, id) {
    return game.players.find((p) => p.id === id) || null;
  }

  /** Deals a new round. The turn order is shuffled every round, as on the website. */
  function startRound(game) {
    const order = Engine.shuffle(game.players.map((p) => p.id));
    game.roundNumber += 1;
    game.round = Engine.startRound(order, game.roundNumber);
    game.roundResult = null;
    return game.round;
  }

  function currentPlayer(game) {
    return game.round && game.round.roundActive ? Engine.currentPlayer(game.round) : null;
  }

  /** Records a finished round: adds points, checks the target, and sets the overall winner. */
  function finishRound(game, winnerId, breakdown) {
    breakdown.forEach((row) => {
      const p = playerById(game, row.sessionId);
      if (p && row.pointsAdded > 0) p.score += row.pointsAdded;
    });

    const finished = game.players.some((p) => p.score >= game.targetScore);
    if (finished) {
      let lowest = null;
      game.players.forEach((p) => { if (lowest === null || p.score < lowest.score) lowest = p; });
      game.finished = true;
      game.overallWinnerId = lowest.id;
    }
    game.roundResult = { winnerId, breakdown, finished };
  }

  /** @returns {{ok: boolean, error?: string, roundEnded?: boolean}} */
  function play(game, sid, cardId, color) {
    const res = Engine.playCard(game.round, sid, cardId, color);
    if (!res.ok) return res;
    if (res.roundEnded) {
      const breakdown = Engine.endRound(game.round, res.winnerId);
      finishRound(game, res.winnerId, breakdown);
    }
    return { ok: true, roundEnded: !!res.roundEnded, unoPlayerId: res.unoPlayerId || null };
  }

  function draw(game, sid) {
    return Engine.drawCard(game.round, sid);
  }

  function pass(game, sid) {
    return Engine.passTurn(game.round, sid);
  }

  /** Whether a bot is the one to move right now. */
  function botToMove(game) {
    const sid = currentPlayer(game);
    if (!sid) return null;
    const p = playerById(game, sid);
    return p && p.isBot ? p : null;
  }

  /**
   * Plays exactly one computer move for the player whose turn it is. Returns what happened so the
   * page can show it, or null when the turn is not a computer's.
   */
  function botStep(game) {
    const bot = botToMove(game);
    if (!bot) return null;
    const choice = Bots.choose(game.round, bot.id, bot.difficulty);

    if (choice.action === 'play') {
      const res = play(game, bot.id, choice.cardId, choice.color);
      return {
        sid: bot.id, action: 'play', cardId: choice.cardId, color: choice.color,
        ok: res.ok, roundEnded: res.roundEnded, unoPlayerId: res.unoPlayerId,
      };
    }
    if (choice.action === 'draw') {
      const res = draw(game, bot.id);
      return { sid: bot.id, action: 'draw', ok: res.ok, drawn: res.drawn, passed: res.passed };
    }
    const res = pass(game, bot.id);
    return { sid: bot.id, action: 'pass', ok: res.ok };
  }

  root.UnoController = { createGame, startRound, currentPlayer, play, draw, pass, botToMove, botStep, playerById };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.UnoController;
})(typeof globalThis !== 'undefined' ? globalThis : this);
