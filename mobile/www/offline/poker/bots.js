/**
 * Poker Night computer players for offline play. A port of poker/includes/bots.php, so each difficulty
 * bets the same way as the website bots.
 *
 * A bot rates its hand from 0 to 1: from its two hole cards before the flop, and from its best five-card
 * hand after it. Difficulty decides how it turns that rating into a bet.
 *  - easy:   calls most things, folds weak hands only some of the time, rarely raises.
 *  - medium: folds weak hands, raises strong hands, bets in proportion to the pot.
 *  - hard:   plays the pot odds, value-bets strong hands, and sometimes bluffs with a weak hand.
 *
 * A bot only ever picks an action the rules accept, so the engine never refuses one.
 */
(function (root) {
  'use strict';

  const Hand = root.PokerHand || (typeof require !== 'undefined' ? require('./hand.js') : null);
  const Engine = root.PokerEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);

  const DIFFICULTIES = ['easy', 'medium', 'hard'];

  /** Thinking time before each action, in milliseconds, as [min, max]. */
  const DELAY_MS = { easy: [2000, 4000], medium: [2000, 3000], hard: [1000, 3000] };

  function between(range) {
    return range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1));
  }

  function actionDelay(difficulty) {
    return between(DELAY_MS[difficulty] || DELAY_MS.medium);
  }

  /** Hand strength before the flop, from the two hole cards (0 to 1). */
  function preflopStrength(hole) {
    const values = hole.map(Hand.rankValue);
    const hi = Math.max(...values);
    const lo = Math.min(...values);
    if (hi === lo) return Math.min(1, 0.55 + hi / 40); // pairs: 0.6 (twos) up to 0.9 (aces)
    let s = (hi + lo) / 28;
    if (Hand.suitOf(hole[0]) === Hand.suitOf(hole[1])) s += 0.05;
    if (hi - lo <= 2) s += 0.04;   // connected, or one gap apart
    if (hi >= 12) s += 0.05;       // queen or better
    return Math.min(1, s);
  }

  /** Hand strength after the flop, from the best five cards of hole and community (0 to 1). */
  function madeStrength(hole, community) {
    const e = Hand.evaluateBestHand(hole.concat(community));
    const kicker = e.tiebreak[0] || 0; // 2..14
    return Math.min(1, 0.1 + e.category * 0.1 + kicker / 200);
  }

  /**
   * Chooses the bot's action. Returns [action, amount]: action is fold | check | call | bet | raise | allin,
   * and amount is the bot's total bet this round (for bet and raise).
   */
  function decide(state, bot, difficulty) {
    const strength = state.community.length ? madeStrength(bot.hole, state.community) : preflopStrength(bot.hole);
    const toCall = state.currentBet - bot.bet;
    const pot = state.pot;
    const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
    const roll = Math.random();

    // A raise to about this fraction of the pot, never below the legal minimum, all-in if the bot can't cover it.
    const raise = (fraction) => {
      const base = Math.max(state.minRaise, Math.round(pot * fraction));
      const total = state.currentBet + base;
      if (total >= bot.chips + bot.bet) return ['allin', 0];
      return [state.currentBet > 0 ? 'raise' : 'bet', total];
    };

    if (difficulty === 'easy') {
      if (toCall === 0) return (strength > 0.85 && roll < 0.5) ? raise(0.5) : ['check', 0];
      return (strength < 0.25 && roll < 0.6) ? ['fold', 0] : ['call', 0];
    }

    if (difficulty === 'medium') {
      if (toCall === 0) return strength > 0.6 ? raise(0.6) : ['check', 0];
      if (strength < 0.3) return ['fold', 0];
      return strength > 0.75 ? raise(0.8) : ['call', 0];
    }

    // hard
    if (toCall === 0) {
      if (strength > 0.55) return raise(0.7);
      if (strength < 0.35 && roll < 0.12) return raise(0.6); // a bluff, now and then
      return ['check', 0];
    }
    if (strength < Math.max(0.2, potOdds)) return ['fold', 0];
    return strength > 0.7 ? raise(1.0) : ['call', 0];
  }

  root.PokerBots = { DIFFICULTIES, actionDelay, preflopStrength, madeStrength, decide };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PokerBots;
})(typeof globalThis !== 'undefined' ? globalThis : this);
