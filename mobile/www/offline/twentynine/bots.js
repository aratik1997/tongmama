/**
 * 29 computer players for offline play. A port of twentynine/includes/Bot.php, so each difficulty makes the
 * same kind of choices as the website bots.
 *
 *  - easy:   bids rarely and only with a strong hand; plays a random legal card.
 *  - medium: bids at the minimum when the hand looks worth it; leads its best card; wins tricks when it can,
 *            otherwise discards its lowest card.
 *  - hard:   bids in proportion to hand strength; leads from its longest suit; when a partner is winning,
 *            feeds the trick with points; doesn't overtake a winning partner needlessly.
 *
 * Bots never double, redouble or reveal trump, the same as the website bots.
 */
(function (root) {
  'use strict';

  const Engine = root.TwentyNineEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);

  const DIFFICULTIES = ['easy', 'medium', 'hard'];
  /** Thinking time before each move, in milliseconds (a 0-999 ms jitter is added). */
  const DELAY_MS = { easy: 3000, medium: 2000, hard: 1000 };

  function thinkDelay(difficulty) {
    return (DELAY_MS[difficulty] || DELAY_MS.medium) + Math.floor(Math.random() * 1000);
  }

  /** The suit with the most cards, ties broken by point value. */
  function bestSuit(hand) {
    const counts = { S: 0, H: 0, D: 0, C: 0 };
    const values = { S: 0, H: 0, D: 0, C: 0 };
    hand.forEach((card) => {
      const s = Engine.suitOf(card);
      counts[s] += 1;
      values[s] += Engine.pointValue(card);
    });
    let best = 'S';
    Engine.SUITS.forEach((s) => {
      if (counts[s] > counts[best] || (counts[s] === counts[best] && values[s] > values[best])) best = s;
    });
    return best;
  }

  /** A rough points estimate for bidding: trump cards count fully, others half. Scaled to a full hand. */
  function estimate(hand) {
    const trump = bestSuit(hand);
    let score = 0;
    hand.forEach((card) => {
      const value = Engine.pointValue(card);
      score += Engine.suitOf(card) === trump ? value + 1 : value * 0.5;
    });
    return score * 2;
  }

  function maxBy(items, score) {
    let best = items[0];
    items.forEach((item) => { if (score(item) > score(best)) best = item; });
    return best;
  }

  function minBy(items, score) {
    let best = items[0];
    items.forEach((item) => { if (score(item) < score(best)) best = item; });
    return best;
  }

  /** The bot's bid, or a pass. Returns { action: 'bid', value } or { action: 'pass' }. */
  function chooseBid(state, hand, difficulty) {
    const min = state.highestBid !== null ? state.highestBid + 1 : Engine.RULES.minBid;
    const max = Engine.RULES.maxBid;
    const est = estimate(hand);

    if (difficulty === 'easy') {
      return est >= min + 4 && min <= max ? { action: 'bid', value: min } : { action: 'pass' };
    }
    if (est < min || min > max) return { action: 'pass' };
    const value = difficulty === 'hard' ? Math.max(min, Math.min(max, Math.floor(est))) : min;
    return { action: 'bid', value };
  }

  /** The card a bot plays, from its legal cards. */
  function chooseCard(state, seat, difficulty) {
    const legal = Engine.legalCards(state, seat);
    if (difficulty === 'easy') return legal[Math.floor(Math.random() * legal.length)];

    const trump = state.trumpRevealed ? state.trumpSuit : null;
    const strength = (c) => Engine.pointValue(c) * 10 + Engine.rankStrength(c);

    // Leading: the bot opens the trick.
    if (!state.tableCards.length) {
      let pool = legal;
      if (difficulty === 'hard') {
        const longest = bestSuit(legal);
        const inSuit = legal.filter((c) => Engine.suitOf(c) === longest);
        if (inSuit.length) pool = inSuit;
      }
      return maxBy(pool, (c) => Engine.rankStrength(c));
    }

    // Following: who is winning the trick right now?
    const leadSuit = Engine.suitOf(state.tableCards[0].card);
    const winningSeat = state.tableCards[Engine.trickWinnerIndex(state.tableCards, leadSuit, trump)].seat;
    const partnerIsWinning = difficulty === 'hard'
      && Engine.teamOf(state.variant, seat) !== null
      && Engine.teamOf(state.variant, winningSeat) === Engine.teamOf(state.variant, seat)
      && winningSeat !== seat;

    if (partnerIsWinning) {
      // Safe to feed points to a partner who is already winning.
      return maxBy(legal, strength);
    }

    const winners = legal.filter((card) => {
      const table = state.tableCards.concat([{ seat, card }]);
      return table[Engine.trickWinnerIndex(table, leadSuit, trump)].seat === seat;
    });
    if (winners.length) {
      // Win as cheaply as possible.
      return minBy(winners, strength);
    }
    // Can't win the trick: discard the least valuable card.
    return minBy(legal, strength);
  }

  /**
   * The bot's next move for the phase it is in. Returns the engine's result, or null when the bot has
   * nothing to do. Bots never double, redouble or reveal trump.
   */
  function act(state, seat, difficulty) {
    const hand = state.hands[seat];
    if (state.phase === 'bidding') {
      const choice = chooseBid(state, hand, difficulty);
      return choice.action === 'bid'
        ? Engine.placeBid(state, seat, choice.value)
        : Engine.passBid(state, seat);
    }
    if (state.phase === 'trump_select') {
      if (state.trumpSuit === null) return Engine.selectTrump(state, seat, bestSuit(hand));
      return Engine.proceedToPlay(state, seat);
    }
    if (state.phase === 'playing') {
      return Engine.playCard(state, seat, chooseCard(state, seat, difficulty));
    }
    return null;
  }

  root.TwentyNineBots = { DIFFICULTIES, thinkDelay, bestSuit, estimate, chooseBid, chooseCard, act };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.TwentyNineBots;
})(typeof globalThis !== 'undefined' ? globalThis : this);
