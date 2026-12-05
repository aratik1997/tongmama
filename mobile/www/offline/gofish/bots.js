/**
 * Go Fish computer players for offline play. A port of gofish/includes/Bots.php, with the same
 * choices and the same thinking times.
 *
 *  - easy:   a random fish it holds, asked of a random opponent.
 *  - medium: a random fish it holds, asked of the opponent with the most cards.
 *  - hard:   the fish it holds most copies of, asked of the opponent with the most cards.
 *
 * Bots only use what a player can see: their own hand and everyone's card counts.
 */
(function (root) {
  'use strict';

  const Engine = root.GoFishEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);

  const DIFFICULTIES = ['easy', 'medium', 'hard'];

  /** Thinking time before each move, in milliseconds, as a [min, max] range. */
  const ASK_DELAY_MS = { easy: [4000, 7000], medium: [3000, 5000], hard: [2000, 4000] };
  const RESPOND_DELAY_MS = [1000, 2000];
  const GUESS_DELAY_MS = [2000, 4000];

  function between(range) {
    return range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1));
  }

  function pickOne(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function askDelay(difficulty) {
    return between(ASK_DELAY_MS[difficulty] || ASK_DELAY_MS.medium);
  }

  function respondDelay() {
    return between(RESPOND_DELAY_MS);
  }

  function guessDelay() {
    return between(GUESS_DELAY_MS);
  }

  /**
   * Picks an ask. hand is the bot's fish keys; others is [{ id, handSize }] for every opponent.
   * Returns { targetId, fish }, or null when there is nothing legal to ask.
   */
  function chooseAsk(hand, others, difficulty) {
    if (!hand.length || !others.length) return null;

    const counts = {};
    hand.forEach((f) => { counts[f] = (counts[f] || 0) + 1; });
    let fishChoices = Object.keys(counts);
    if (difficulty === 'hard') {
      const most = Math.max(...Object.values(counts));
      fishChoices = fishChoices.filter((f) => counts[f] === most);
    }
    const fish = pickOne(fishChoices);

    let targetChoices = others;
    if (difficulty !== 'easy') {
      const most = Math.max(...others.map((o) => o.handSize));
      targetChoices = others.filter((o) => o.handSize === most);
    }
    return { targetId: pickOne(targetChoices).id, fish };
  }

  /** A tiebreak guess is a random fish, as the website bots do. */
  function chooseGuess(setCount) {
    return pickOne(Engine.activeKeys(setCount));
  }

  root.GoFishBots = { DIFFICULTIES, askDelay, respondDelay, guessDelay, chooseAsk, chooseGuess };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.GoFishBots;
})(typeof globalThis !== 'undefined' ? globalThis : this);
