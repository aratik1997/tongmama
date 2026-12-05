/**
 * Game flow for offline Poker Night: the human's moves, the computer's moves and the start of each hand.
 * No DOM code, so the page and the tests drive the same logic. The human is 'you'; bots are 'bot1'..'botN'.
 */
(function (root) {
  'use strict';

  const Engine = root.PokerEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);
  const Bots = root.PokerBots || (typeof require !== 'undefined' ? require('./bots.js') : null);

  /** @param {{ humanName: string, bots: Array<{name: string, difficulty: string}> }} opts */
  function createGame(opts) {
    const players = [{ id: 'you', name: opts.humanName || 'You', isBot: false, difficulty: null }];
    (opts.bots || []).forEach((b, i) => {
      players.push({ id: 'bot' + (i + 1), name: b.name, isBot: true, difficulty: b.difficulty });
    });
    return { players, state: Engine.newGame(players.map((p) => p.id)) };
  }

  function playerInfo(game, id) {
    return game.players.find((p) => p.id === id) || null;
  }

  function nameOf(game, id) {
    const p = playerInfo(game, id);
    return p ? p.name : '???';
  }

  /** The computer whose move is due, as { id, difficulty }, or null when it is not a computer's turn. */
  function botToMove(game) {
    const actor = Engine.currentActor(game.state);
    if (!actor) return null;
    const info = playerInfo(game, actor.id);
    return info && info.isBot ? { id: actor.id, difficulty: info.difficulty } : null;
  }

  /** One computer action. Returns the engine's result, or null when it is not a computer's turn. */
  function botStep(game) {
    const bot = botToMove(game);
    if (!bot) return null;
    const s = game.state;
    const me = Engine.playerById(s, bot.id);
    const [action, amount] = Bots.decide(s, me, bot.difficulty);
    return Engine.applyAction(s, bot.id, action, amount);
  }

  function humanAct(game, action, amount) {
    return Engine.applyAction(game.state, 'you', action, amount);
  }

  /** Deals the next hand once the table has shown the last one. */
  function nextHand(game) {
    if (game.state.phase !== 'showdown') return { ok: false, error: 'The hand is still in progress' };
    Engine.startHand(game.state);
    return { ok: true };
  }

  /** The least a player may bet or raise to, and the most (all their chips), as { min, max }. */
  function betLimits(game, id) {
    const s = game.state;
    const me = Engine.playerById(s, id);
    const minAllowed = s.currentBet > 0 ? s.currentBet + s.minRaise : s.minRaise;
    return { min: Math.min(minAllowed, me.chips + me.bet), max: me.chips + me.bet };
  }

  root.PokerController = {
    createGame, playerInfo, nameOf, botToMove, botStep, humanAct, nextHand, betLimits,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PokerController;
})(typeof globalThis !== 'undefined' ? globalThis : this);
