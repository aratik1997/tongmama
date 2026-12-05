/**
 * Cards and hand ranking for offline Poker Night. A port of poker/includes/deck.php and hand_eval.php, so
 * the best hand and the winner of each pot come out the same as on the website.
 *
 * Cards are two-character strings: rank then suit, e.g. 'AS' (ace of spades), 'TD' (ten of diamonds).
 */
(function (root) {
  'use strict';

  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  const SUITS = ['S', 'H', 'D', 'C'];
  const HAND_NAMES = {
    8: 'Straight Flush', 7: 'Four of a Kind', 6: 'Full House', 5: 'Flush', 4: 'Straight',
    3: 'Three of a Kind', 2: 'Two Pair', 1: 'One Pair', 0: 'High Card',
  };

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function newShuffledDeck() {
    const deck = [];
    SUITS.forEach((s) => RANKS.forEach((r) => deck.push(r + s)));
    return shuffle(deck);
  }

  function rankValue(card) {
    return RANKS.indexOf(card[0]) + 2; // 2..14
  }

  function suitOf(card) {
    return card[1];
  }

  /** All k-element combinations of items, in the same order as k_combinations() in PHP. */
  function combinations(items, k) {
    const out = [];
    const n = items.length;
    if (k > n) return out;
    const idx = [];
    for (let i = 0; i < k; i++) idx.push(i);
    for (;;) {
      out.push(idx.map((i) => items[i]));
      let i = k - 1;
      while (i >= 0 && idx[i] === i + n - k) i--;
      if (i < 0) break;
      idx[i]++;
      for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
    }
    return out;
  }

  /** Scores exactly five cards: category 0 (high card) to 8 (straight flush), plus tiebreak ranks. */
  function evaluate5(cards) {
    const ranks = cards.map(rankValue).sort((a, b) => b - a);
    const suits = cards.map(suitOf);

    const counts = {};
    ranks.forEach((r) => { counts[r] = (counts[r] || 0) + 1; });
    const groups = Object.keys(counts)
      .map((r) => [counts[r], Number(r)])
      .sort((a, b) => (b[0] - a[0]) || (b[1] - a[1]));

    const isFlush = new Set(suits).size === 1;
    const distinct = [...new Set(ranks)].sort((a, b) => b - a);
    let isStraight = false;
    let straightHigh = null;
    if (distinct.length === 5) {
      if (distinct[0] - distinct[4] === 4) {
        isStraight = true;
        straightHigh = distinct[0];
      } else if (distinct.join(',') === '14,5,4,3,2') { // the wheel, A-2-3-4-5
        isStraight = true;
        straightHigh = 5;
      }
    }

    if (isStraight && isFlush) return { category: 8, tiebreak: [straightHigh] };
    if (groups[0][0] === 4) return { category: 7, tiebreak: [groups[0][1], groups[1][1]] };
    if (groups[0][0] === 3 && groups[1][0] >= 2) return { category: 6, tiebreak: [groups[0][1], groups[1][1]] };
    if (isFlush) return { category: 5, tiebreak: ranks };
    if (isStraight) return { category: 4, tiebreak: [straightHigh] };
    if (groups[0][0] === 3) {
      return { category: 3, tiebreak: [groups[0][1], groups[1][1], groups[2][1]] };
    }
    if (groups[0][0] === 2 && groups[1][0] === 2) {
      const high = Math.max(groups[0][1], groups[1][1]);
      const low = Math.min(groups[0][1], groups[1][1]);
      return { category: 2, tiebreak: [high, low, groups[2][1]] };
    }
    if (groups[0][0] === 2) {
      return { category: 1, tiebreak: [groups[0][1], groups[1][1], groups[2][1], groups[3][1]] };
    }
    return { category: 0, tiebreak: ranks };
  }

  /** Negative if a is weaker than b, positive if stronger, 0 if equal. */
  function compareEvaluations(a, b) {
    if (a.category !== b.category) return a.category - b.category;
    const len = Math.max(a.tiebreak.length, b.tiebreak.length);
    for (let i = 0; i < len; i++) {
      const av = a.tiebreak[i] || 0;
      const bv = b.tiebreak[i] || 0;
      if (av !== bv) return av - bv;
    }
    return 0;
  }

  /** The best five-card hand out of five to seven cards. */
  function evaluateBestHand(cards) {
    let best = null;
    let bestCombo = null;
    combinations(cards, 5).forEach((combo) => {
      const e = evaluate5(combo);
      if (best === null || compareEvaluations(e, best) > 0) {
        best = e;
        bestCombo = combo;
      }
    });
    return { category: best.category, tiebreak: best.tiebreak, name: HAND_NAMES[best.category], best5: bestCombo };
  }

  root.PokerHand = {
    RANKS, SUITS, HAND_NAMES, shuffle, newShuffledDeck, rankValue, suitOf,
    combinations, evaluate5, compareEvaluations, evaluateBestHand,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PokerHand;
})(typeof globalThis !== 'undefined' ? globalThis : this);
