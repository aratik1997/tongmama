/**
 * UNO computer players for offline play. A port of uno/includes/bots.php, so each difficulty makes
 * the same kind of choices as the website bots.
 *
 *  - easy:   plays a random legal card, and sometimes keeps a card it just drew instead of playing it.
 *  - medium: sheds its highest-value number cards first, keeps action and wild cards for later.
 *  - hard:   also weighs the colour it holds most of, and uses skip/reverse/draw-two aggressively
 *            when the next player is nearly out of cards.
 */
(function (root) {
  'use strict';

  const Engine = root.UnoEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);

  const DIFFICULTIES = ['easy', 'medium', 'hard'];

  /** How long a bot "thinks" before each move, in milliseconds. A 0-999ms jitter is added on top. */
  const DELAY_MS = { easy: 3000, medium: 2000, hard: 1000 };

  function thinkDelay(difficulty) {
    return (DELAY_MS[difficulty] || DELAY_MS.medium) + Math.floor(Math.random() * 1000);
  }

  /** Colour a wild card should name: the colour the bot holds most of (ties broken at random). */
  function chooseColor(hand, difficulty) {
    const colors = Engine.RULES.colors;
    if (difficulty === 'easy') return colors[Math.floor(Math.random() * colors.length)];

    const counts = {};
    colors.forEach((c) => { counts[c] = 0; });
    hand.forEach((c) => { if (counts[c.color] !== undefined) counts[c.color] += 1; });
    const most = Math.max(...Object.values(counts));
    const best = colors.filter((c) => counts[c] === most);
    return best[Math.floor(Math.random() * best.length)];
  }

  function colorFor(card, hand, difficulty) {
    if (card.type !== 'wild' && card.type !== 'wild4') return null;
    return chooseColor(hand, difficulty);
  }

  /** Medium and hard pick by score: shed points first, save wild cards for when nothing else works. */
  function bestCard(playable, hand, round, sid, difficulty) {
    const n = round.turnOrder.length;
    const nextSid = round.turnOrder[(((round.currentIndex + round.direction) % n) + n) % n] || null;
    const nextIsNearlyOut = nextSid !== null && (round.hands[nextSid] || []).length <= 2;

    const colorCounts = {};
    hand.filter((c) => c.type === 'number').forEach((c) => { colorCounts[c.color] = (colorCounts[c.color] || 0) + 1; });

    const score = (c) => {
      if (c.type === 'number') {
        let s = 10 + Number(c.value);
        if (difficulty === 'hard') s += (colorCounts[c.color] || 0) * 0.5;
        return s;
      }
      if (c.type === 'wild4') return 2;
      if (c.type === 'wild') return 1;
      let s = c.type === 'draw2' ? 9 : 8; // skip, reverse, draw two
      if (difficulty === 'hard' && nextIsNearlyOut) s += 6;
      return s;
    };

    let best = playable[0];
    playable.forEach((c) => { if (score(c) > score(best)) best = c; });
    return best;
  }

  /**
   * Decides a bot's move. Returns { action: 'play', cardId, color } | { action: 'draw' } | { action: 'pass' }.
   */
  function choose(round, sid, difficulty) {
    const hand = round.hands[sid] || [];

    // It just drew a card it can play: play it (easy sometimes keeps it instead).
    if (round.drawnCardPendingId) {
      if (difficulty === 'easy' && Math.random() < 0.5) return { action: 'pass' };
      const drawn = hand.find((c) => c.id === round.drawnCardPendingId);
      if (!drawn) return { action: 'pass' };
      return { action: 'play', cardId: drawn.id, color: colorFor(drawn, hand, difficulty) };
    }

    const playable = hand.filter((c) => Engine.isPlayable(round, sid, c));
    if (!playable.length) return { action: 'draw' };

    const card = difficulty === 'easy'
      ? playable[Math.floor(Math.random() * playable.length)]
      : bestCard(playable, hand, round, sid, difficulty);

    return { action: 'play', cardId: card.id, color: colorFor(card, hand, difficulty) };
  }

  root.UnoBots = { DIFFICULTIES, DELAY_MS, thinkDelay, choose, chooseColor };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.UnoBots;
})(typeof globalThis !== 'undefined' ? globalThis : this);
