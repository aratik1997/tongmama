/**
 * Game flow for offline 29: the human's moves, the computer's moves and the start of each round. No DOM code,
 * so the page and the tests drive the same logic.
 *
 * The human sits in seat 0 and is called 'you'. Bots take the other seats: 'bot1', 'bot2', 'bot3'. In a
 * 4-player game seats 0 and 2 are partners. A 3-player game has no target: it ends after the round limit.
 */
(function (root) {
  'use strict';

  const Engine = root.TwentyNineEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);
  const Bots = root.TwentyNineBots || (typeof require !== 'undefined' ? require('./bots.js') : null);

  /**
   * @param {{ humanName: string, bots: Array<{name: string, difficulty: string}>, variant: '4p'|'3p', roundLimit?: number }} opts
   */
  function createGame(opts) {
    const players = [{ id: 'you', seat: 0, name: opts.humanName || 'You', isBot: false, difficulty: null }];
    (opts.bots || []).forEach((b, i) => {
      players.push({ id: 'bot' + (i + 1), seat: i + 1, name: b.name, isBot: true, difficulty: b.difficulty });
    });
    const variant = opts.variant === '3p' ? '3p' : '4p';
    const state = Engine.startRound(variant, null);
    return { players, variant, roundLimit: opts.roundLimit || 0, state };
  }

  function playerBySeat(game, seat) {
    return game.players.find((p) => p.seat === seat) || null;
  }

  function playerInfo(game, id) {
    return game.players.find((p) => p.id === id) || null;
  }

  function nameOf(game, id) {
    const p = playerInfo(game, id);
    return p ? p.name : '???';
  }

  function nameOfSeat(game, seat) {
    const p = playerBySeat(game, seat);
    return p ? p.name : '???';
  }

  /** The computer whose move is due, as { seat, kind, difficulty }, or null. */
  function botToMove(game) {
    const actor = Engine.currentActor(game.state);
    if (!actor) return null;
    const p = playerBySeat(game, actor.seat);
    return p && p.isBot ? { seat: actor.seat, kind: actor.kind, difficulty: p.difficulty } : null;
  }

  /**
   * A finished round ends a 3-player match once the round limit is reached: the leader wins, or nobody on
   * a tie. A 4-player match is decided by the engine's marks target.
   */
  function checkRoundLimit(game) {
    const s = game.state;
    if (s.phase !== 'round_end' || !game.roundLimit || s.roundNo < game.roundLimit) return;
    s.phase = 'match_over';
    const top = Math.max(...s.scores);
    const leaders = s.scores.map((v, seat) => (v === top ? seat : -1)).filter((seat) => seat >= 0);
    s.winnerSeat = leaders.length === 1 ? leaders[0] : null;
    s.events.push({ type: 'match_over', winnerSeat: s.winnerSeat });
  }

  /** Every move goes through here, so a round that ends at the round limit ends the match at once. */
  function settle(game, res) {
    checkRoundLimit(game);
    return res;
  }

  /** One computer move. Returns the engine's result, or null when it is not a computer's turn. */
  function botStep(game) {
    const bot = botToMove(game);
    if (!bot) return null;
    return settle(game, Bots.act(game.state, bot.seat, bot.difficulty));
  }

  function nextRound(game) {
    if (game.state.phase !== 'round_end') return { ok: false, error: 'The round has not ended' };
    game.state = Engine.startRound(game.variant, game.state);
    return { ok: true };
  }

  const human = {
    bid: (game, value) => settle(game, Engine.placeBid(game.state, 0, value)),
    pass: (game) => settle(game, Engine.passBid(game.state, 0)),
    trump: (game, suit) => settle(game, Engine.selectTrump(game.state, 0, suit)),
    proceed: (game) => settle(game, Engine.proceedToPlay(game.state, 0)),
    play: (game, card) => settle(game, Engine.playCard(game.state, 0, card)),
    double: (game) => settle(game, Engine.callDouble(game.state, 0)),
    redouble: (game) => settle(game, Engine.callRedouble(game.state, 0)),
    reveal: (game) => settle(game, Engine.revealTrump(game.state)),
  };

  root.TwentyNineController = {
    createGame, playerBySeat, playerInfo, nameOf, nameOfSeat, botToMove, botStep,
    nextRound, human,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.TwentyNineController;
})(typeof globalThis !== 'undefined' ? globalThis : this);
