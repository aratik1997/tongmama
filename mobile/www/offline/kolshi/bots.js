/**
 * Kolshi computer players for offline play. A port of kolshi/api/bots.php, so each difficulty makes the
 * same kind of choices as the website bots.
 *
 *  - easy:   throws a random single card, always draws from the stock, and shows only with a very low hand.
 *  - medium: throws its highest single card, takes a table card only when it's cheap, and shows at a low hand.
 *  - hard:   throws the valid combo that sheds the most points, takes a table card when it helps, and
 *            shows as soon as its hand is very low.
 */
(function (root) {
  'use strict';

  const Engine = root.KolshiEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);

  const DIFFICULTIES = ['easy', 'medium', 'hard'];

  /** Thinking time before each step, in milliseconds, as [min, max]. */
  const DELAY_MS = { easy: [4000, 6000], medium: [2000, 4000], hard: [1000, 3000] };

  /** Show when the hand totals at or below this. */
  const SHOW_AT = { easy: 3, medium: 5, hard: 7 };

  function between(range) {
    return range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1));
  }

  function stepDelay(difficulty) {
    return between(DELAY_MS[difficulty] || DELAY_MS.medium);
  }

  /** All index combinations of `size` items out of `n`. Hands are small, so this stays cheap. */
  function combinations(n, size, start = 0, current = []) {
    if (current.length === size) return [current];
    const out = [];
    for (let i = start; i < n; i++) {
      combinations(n, size, i + 1, [...current, i]).forEach((c) => out.push(c));
    }
    return out;
  }

  /** The card ids a bot throws: a valid single, set or run. */
  function chooseThrow(hand, difficulty) {
    if (difficulty === 'easy') return [hand[Math.floor(Math.random() * hand.length)].id];

    if (difficulty === 'medium') {
      let best = hand[0];
      hand.forEach((c) => { if (Engine.cardValue(c) > Engine.cardValue(best)) best = c; });
      return [best.id];
    }

    // Hard: every valid combo of up to four cards, throwing the one that sheds the most points.
    let best = null;
    let bestShed = -1;
    const maxSize = Math.min(4, hand.length);
    for (let size = 1; size <= maxSize; size++) {
      combinations(hand.length, size).forEach((indexes) => {
        const cards = indexes.map((i) => hand[i]);
        if (Engine.validateCombo(cards) === false) return;
        const shed = Engine.handValue(cards);
        if (shed > bestShed) {
          bestShed = shed;
          best = cards.map((c) => c.id);
        }
      });
    }
    return best || [hand[0].id];
  }

  /**
   * Where a bot draws from: { source: 'stock' } or { source: 'table', cardId }. A table card is taken only
   * when it is worth less than what the bot just threw, so its hand total goes down. Without this two bots
   * could keep swapping the same cheap cards back and forth and the round would never end. Hard bots also
   * prefer a table card that matches a rank they hold.
   */
  function chooseDraw(hand, currentThrow, difficulty, thrownValue) {
    if (difficulty === 'easy' || currentThrow.length === 0) return { source: 'stock' };

    const handRanks = {};
    hand.filter((c) => c.s !== 'X').forEach((c) => { handRanks[c.r] = (handRanks[c.r] || 0) + 1; });
    let bestCard = null;
    let bestScore = null;
    currentThrow.forEach((c) => {
      const value = Engine.cardValue(c);
      if (value >= thrownValue) return;
      let score = value;
      if (difficulty === 'hard' && c.s !== 'X' && handRanks[c.r]) score -= 4;
      if (bestScore === null || score < bestScore) {
        bestCard = c;
        bestScore = score;
      }
    });

    if (bestCard) return { source: 'table', cardId: bestCard.id };
    return { source: 'stock' };
  }

  /**
   * After this many show decisions passed in a row, a called bot shows anyway. Without this a bot that
   * sits between its show threshold and 11 could keep the round going forever. Offline only: the website
   * has no such limit.
   */
  const PATIENCE = 3;

  /** Whether a called bot with this hand shows, given how many show decisions it has already passed. */
  function wantsToShow(hand, hasCalled, difficulty, passesSoFar = 0) {
    if (!hasCalled) return false;
    return Engine.handValue(hand) <= SHOW_AT[difficulty] || passesSoFar >= PATIENCE;
  }

  root.KolshiBots = { DIFFICULTIES, PATIENCE, stepDelay, chooseThrow, chooseDraw, wantsToShow };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.KolshiBots;
})(typeof globalThis !== 'undefined' ? globalThis : this);
