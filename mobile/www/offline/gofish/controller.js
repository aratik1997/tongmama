/**
 * Game flow for offline Go Fish: the human's moves and the computer's turns, with no DOM code, so the
 * page and the tests drive the same logic. The human is 'you'; computer players are 'bot1'..'botN'.
 */
(function (root) {
  'use strict';

  const Engine = root.GoFishEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);
  const Bots = root.GoFishBots || (typeof require !== 'undefined' ? require('./bots.js') : null);

  /**
   * @param {{ humanName: string, bots: Array<{name: string, difficulty: string}> }} opts
   */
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

  /** Whose move it is, as { id, kind, difficulty } when a computer player owes it, or null. */
  function botToMove(game) {
    const actor = Engine.currentActor(game.state);
    if (!actor) return null;
    const p = playerInfo(game, actor.id);
    return p && p.isBot ? { id: actor.id, kind: actor.kind, difficulty: p.difficulty } : null;
  }

  /**
   * Plays exactly one computer move. Returns the engine's result, or null when it is not a computer's
   * turn. The events it caused are in game.state.events.
   */
  function botStep(game) {
    const bot = botToMove(game);
    if (!bot) return null;
    const s = game.state;

    if (bot.kind === 'ask') {
      const me = Engine.playerById(s, bot.id);
      const others = s.players
        .filter((p) => p.id !== bot.id)
        .map((p) => ({ id: p.id, handSize: p.hand.length }));
      const choice = Bots.chooseAsk(me.hand, others, bot.difficulty);
      if (!choice) return { ok: false, error: 'No legal ask' };
      return Engine.ask(s, bot.id, choice.targetId, choice.fish);
    }
    if (bot.kind === 'respond') return Engine.goFish(s, bot.id);
    return Engine.guess(s, bot.id, Bots.chooseGuess(s.setCount));
  }

  function humanAsk(game, targetId, fish) {
    return Engine.ask(game.state, 'you', targetId, fish);
  }

  function humanGoFish(game) {
    return Engine.goFish(game.state, 'you');
  }

  function humanGuess(game, fish) {
    return Engine.guess(game.state, 'you', fish);
  }

  root.GoFishController = {
    createGame, playerInfo, nameOf, botToMove, botStep, humanAsk, humanGoFish, humanGuess,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.GoFishController;
})(typeof globalThis !== 'undefined' ? globalThis : this);
