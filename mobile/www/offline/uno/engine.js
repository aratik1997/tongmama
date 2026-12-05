/**
 * UNO rules for offline play. A direct port of uno/includes/game_engine.php, deck.php and
 * rules.php (config/rules.xml), so offline games use the same rules and scores as the website.
 *
 * Every function that changes a round takes it as the first argument and mutates it, the same way
 * the PHP engine does with its $state array.
 */
(function (root) {
  'use strict';

  const RULES = {
    colors: ['red', 'yellow', 'green', 'blue'],
    startingHandSize: 7,
    wildCount: 4,
    wildDrawFourCount: 4,
    wildDrawFourRequiresNoMatchingColor: true,
    scoreActionCard: 10, // skip, reverse, draw two
    scoreWildCard: 50,   // wild, wild draw four
    roundWinnerPoints: 0,
    defaultTargetScore: 500,
  };

  let cardSeq = 0;

  function makeCard(color, type, value) {
    cardSeq += 1;
    return { id: 'c' + cardSeq + '_' + Math.random().toString(36).slice(2, 10), color, type, value: value === undefined ? null : value };
  }

  function buildDeck() {
    const deck = [];
    RULES.colors.forEach((color) => {
      deck.push(makeCard(color, 'number', 0));
      for (let v = 1; v <= 9; v++) {
        deck.push(makeCard(color, 'number', v));
        deck.push(makeCard(color, 'number', v));
      }
      for (let i = 0; i < 2; i++) {
        deck.push(makeCard(color, 'skip'));
        deck.push(makeCard(color, 'reverse'));
        deck.push(makeCard(color, 'draw2'));
      }
    });
    for (let i = 0; i < RULES.wildCount; i++) deck.push(makeCard('wild', 'wild'));
    for (let i = 0; i < RULES.wildDrawFourCount; i++) deck.push(makeCard('wild', 'wild4'));
    return deck;
  }

  function shuffle(cards) {
    const a = cards.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function cardPoints(card) {
    if (card.type === 'number') return Number(card.value);
    if (card.type === 'wild' || card.type === 'wild4') return RULES.scoreWildCard;
    return RULES.scoreActionCard;
  }

  function currentPlayer(round) {
    if (!round.turnOrder.length) return null;
    return round.turnOrder[round.currentIndex] || null;
  }

  function topCard(round) {
    return round.discardPile.length ? round.discardPile[round.discardPile.length - 1] : null;
  }

  function reshuffleIfNeeded(round, minCards) {
    while (round.drawPile.length < minCards) {
      if (round.discardPile.length <= 1) break;
      const top = round.discardPile.pop();
      round.drawPile = round.drawPile.concat(shuffle(round.discardPile));
      round.discardPile = [top];
    }
  }

  function drawFromPile(round, count) {
    const drawn = [];
    for (let i = 0; i < count; i++) {
      reshuffleIfNeeded(round, 1);
      const card = round.drawPile.pop();
      if (!card) break;
      drawn.push(card);
    }
    return drawn;
  }

  function hasColor(hand, color) {
    return hand.some((c) => c.color === color);
  }

  function advanceTurn(round, steps) {
    const n = round.turnOrder.length;
    if (n === 0) return;
    round.currentIndex = (((round.currentIndex + round.direction * steps) % n) + n) % n;
  }

  /** Starts a fresh round for the given player ids (already in the order they should play). */
  function startRound(playerIds, roundNumber) {
    const round = {
      roundActive: true,
      roundNumber,
      turnOrder: playerIds.slice(),
      currentIndex: 0,
      direction: 1,
      currentColor: null,
      pendingDraw: { amount: 0, type: null },
      drawPile: shuffle(buildDeck()),
      discardPile: [],
      hands: {},
      drawnCardPendingId: null,
      turnStartedAt: Date.now(),
    };

    round.turnOrder.forEach((sid) => {
      round.hands[sid] = drawFromPile(round, RULES.startingHandSize);
    });

    let first = round.drawPile.pop();
    while (first && first.type === 'wild4') {
      round.drawPile.unshift(first);
      round.drawPile = shuffle(round.drawPile);
      first = round.drawPile.pop();
    }
    round.discardPile.push(first);

    if (first.type === 'wild') {
      round.currentColor = RULES.colors[Math.floor(Math.random() * RULES.colors.length)];
    } else {
      round.currentColor = first.color;
    }

    if (first.type === 'skip') {
      advanceTurn(round, 1);
    } else if (first.type === 'reverse') {
      round.direction *= -1;
      if (round.turnOrder.length === 2) advanceTurn(round, 1);
    } else if (first.type === 'draw2') {
      round.pendingDraw = { amount: 2, type: 'draw2' };
    }
    return round;
  }

  function isPlayable(round, sid, card) {
    const hand = round.hands[sid] || [];
    const top = topCard(round);

    if (round.pendingDraw.amount > 0) {
      if (round.pendingDraw.type === 'draw2') return card.type === 'draw2';
      return false; // a wild draw four penalty cannot be answered with another card
    }
    if (card.type === 'wild') return true;
    if (card.type === 'wild4') {
      if (!RULES.wildDrawFourRequiresNoMatchingColor) return true;
      return !hasColor(hand, round.currentColor);
    }
    if (card.color === round.currentColor) return true;
    if (top && top.type === 'number' && card.type === 'number') return card.value === top.value;
    if (top && card.type === top.type && card.type !== 'number') return true;
    return false;
  }

  /** Returns { ok, error?, roundEnded?, winnerId?, unoPlayerId? }. */
  function playCard(round, sid, cardId, chosenColor) {
    if (!round.roundActive) return { ok: false, error: 'Round is not active.' };
    if (currentPlayer(round) !== sid) return { ok: false, error: 'Not your turn.' };

    const hand = round.hands[sid] || [];
    const index = hand.findIndex((c) => c.id === cardId);
    if (index < 0) return { ok: false, error: 'Card not in hand.' };
    const card = hand[index];

    if (!isPlayable(round, sid, card)) return { ok: false, error: 'Card is not playable right now.' };

    const isWild = card.type === 'wild' || card.type === 'wild4';
    if (isWild && !RULES.colors.includes(chosenColor)) {
      return { ok: false, error: 'A color must be chosen for wild cards.' };
    }

    hand.splice(index, 1);
    round.discardPile.push(card);
    round.drawnCardPendingId = null;
    round.currentColor = isWild ? chosenColor : card.color;

    const unoPlayerId = hand.length === 1 ? sid : null;

    if (hand.length === 0) {
      round.roundActive = false;
      return { ok: true, roundEnded: true, winnerId: sid, unoPlayerId };
    }

    switch (card.type) {
      case 'skip':
        advanceTurn(round, 2);
        break;
      case 'reverse':
        round.direction *= -1;
        advanceTurn(round, round.turnOrder.length === 2 ? 2 : 1);
        break;
      case 'draw2':
        round.pendingDraw = {
          amount: round.pendingDraw.amount > 0 ? round.pendingDraw.amount + 2 : 2,
          type: 'draw2',
        };
        advanceTurn(round, 1);
        break;
      case 'wild4':
        round.pendingDraw = { amount: 4, type: 'wild4' };
        advanceTurn(round, 1);
        break;
      default:
        advanceTurn(round, 1);
    }

    round.turnStartedAt = Date.now();
    return { ok: true, roundEnded: false, unoPlayerId };
  }

  /** Returns { ok, error?, drawn?, passed?, playableCardId?, forced? }. */
  function drawCard(round, sid) {
    if (!round.roundActive) return { ok: false, error: 'Round is not active.' };
    if (currentPlayer(round) !== sid) return { ok: false, error: 'Not your turn.' };

    if (round.pendingDraw.amount > 0) {
      const drawn = drawFromPile(round, round.pendingDraw.amount);
      round.hands[sid] = (round.hands[sid] || []).concat(drawn);
      round.pendingDraw = { amount: 0, type: null };
      advanceTurn(round, 1);
      round.turnStartedAt = Date.now();
      return { ok: true, drawn: drawn.length, forced: true, passed: true };
    }

    const drawn = drawFromPile(round, 1);
    if (!drawn.length) {
      advanceTurn(round, 1);
      round.turnStartedAt = Date.now();
      return { ok: true, drawn: 0, passed: true };
    }

    const card = drawn[0];
    (round.hands[sid] = round.hands[sid] || []).push(card);

    if (isPlayable(round, sid, card)) {
      round.drawnCardPendingId = card.id;
      return { ok: true, drawn: 1, passed: false, playableCardId: card.id };
    }

    advanceTurn(round, 1);
    round.turnStartedAt = Date.now();
    return { ok: true, drawn: 1, passed: true };
  }

  /** Returns { ok, error? }. Used when a drawn card is kept, or the player has nothing to play. */
  function passTurn(round, sid) {
    if (!round.roundActive) return { ok: false, error: 'Round is not active.' };
    if (currentPlayer(round) !== sid) return { ok: false, error: 'Not your turn.' };
    round.drawnCardPendingId = null;
    advanceTurn(round, 1);
    round.turnStartedAt = Date.now();
    return { ok: true };
  }

  /**
   * Ends a round. Everyone except the winner adds their hand's points to their own running score.
   * Returns [{ sessionId, cardsLeft, pointsAdded }] with the winner last.
   */
  function endRound(round, winnerId) {
    const breakdown = [];
    round.turnOrder.forEach((sid) => {
      if (sid === winnerId) return;
      const hand = round.hands[sid] || [];
      const points = hand.reduce((sum, c) => sum + cardPoints(c), 0);
      breakdown.push({ sessionId: sid, cardsLeft: hand.length, pointsAdded: points });
    });
    breakdown.push({ sessionId: winnerId, cardsLeft: 0, pointsAdded: RULES.roundWinnerPoints });
    round.roundActive = false;
    return breakdown;
  }

  root.UnoEngine = {
    RULES, buildDeck, shuffle, cardPoints, currentPlayer, topCard,
    startRound, isPlayable, playCard, drawCard, passTurn, endRound,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.UnoEngine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
