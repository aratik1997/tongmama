/**
 * Game flow for offline Kolshi: the human's moves, the computer's steps and the round/game transitions.
 * No DOM code, so the page and the tests drive the same logic. The human is 'you'; bots are 'bot1'..'botN'.
 */
(function (root) {
  'use strict';

  const Engine = root.KolshiEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);
  const Bots = root.KolshiBots || (typeof require !== 'undefined' ? require('./bots.js') : null);

  /** @param {{ humanName: string, bots: Array<{name: string, difficulty: string}> }} opts */
  function createGame(opts) {
    const players = [{ id: 'you', name: opts.humanName || 'You', isBot: false, difficulty: null }];
    (opts.bots || []).forEach((b, i) => {
      players.push({ id: 'bot' + (i + 1), name: b.name, isBot: true, difficulty: b.difficulty });
    });
    return { players, state: Engine.newGame(players.map((p) => p.id)), passes: {} };
  }

  function playerInfo(game, id) {
    return game.players.find((p) => p.id === id) || null;
  }

  function nameOf(game, id) {
    const p = playerInfo(game, id);
    return p ? p.name : '???';
  }

  /** The computer whose step is due, as { id, kind, difficulty }, or null. */
  function botToMove(game) {
    const actor = Engine.currentActor(game.state);
    if (!actor) return null;
    const info = playerInfo(game, actor.id);
    return info && info.isBot ? { id: actor.id, kind: actor.kind, difficulty: info.difficulty } : null;
  }

  /**
   * One computer step: a decision after a call, a draw after a throw, or a throw. Throws and draws take
   * place in separate steps so each one is visible to the player.
   */
  function botStep(game) {
    const bot = botToMove(game);
    if (!bot) return null;
    const s = game.state;
    const me = Engine.playerById(s, bot.id);

    if (bot.kind === 'decide') {
      const passes = game.passes[bot.id] || 0;
      if (Bots.wantsToShow(me.hand, me.hasCalled, bot.difficulty, passes)) {
        game.passes[bot.id] = 0;
        return Engine.show(s, bot.id);
      }
      game.passes[bot.id] = passes + 1;
      return Engine.passShow(s, bot.id);
    }
    if (bot.kind === 'draw') {
      const choice = Bots.chooseDraw(me.hand, s.currentThrow, bot.difficulty, Engine.handValue(s.pendingThrow));
      return Engine.drawCard(s, bot.id, choice.source, choice.cardId);
    }
    if (me.hand.length === 0) return { ok: false, error: 'Nothing to throw' };
    return Engine.throwCards(s, bot.id, Bots.chooseThrow(me.hand, bot.difficulty));
  }

  function humanThrow(game, cardIds) {
    return Engine.throwCards(game.state, 'you', cardIds);
  }

  function humanDraw(game, source, cardId) {
    return Engine.drawCard(game.state, 'you', source, cardId);
  }

  function humanShow(game) {
    return Engine.show(game.state, 'you');
  }

  function humanPassShow(game) {
    return Engine.passShow(game.state, 'you');
  }

  function nextRound(game) {
    if (game.state.status !== 'round_end') return { ok: false, error: 'The round has not ended' };
    Engine.startRound(game.state);
    return { ok: true };
  }

  root.KolshiController = {
    createGame, playerInfo, nameOf, botToMove, botStep,
    humanThrow, humanDraw, humanShow, humanPassShow, nextRound,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.KolshiController;
})(typeof globalThis !== 'undefined' ? globalThis : this);
