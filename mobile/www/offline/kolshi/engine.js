/**
 * Kolshi (Yaniv) rules for offline play. A port of kolshi/api/helpers.php and kolshi/api/actions.php,
 * so offline rounds deal, throw, draw, call, show and score the same way as the website. No DOM code and
 * no timers: each function changes the state it is given.
 *
 * Cards are { id, r, s }: rank 1-13, suit S/H/D/C, and jokers as s 'X'.
 */
(function (root) {
  'use strict';

  const RULES = {
    startingHandSize: 5,
    callThreshold: 11,      // a hand under this calls; showing needs the same bar
    eliminationScore: 200,
    maxSingleDeckPlayers: 6,
  };

  const SUITS = ['S', 'H', 'D', 'C'];

  function fail(error) { return { ok: false, error }; }

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** 54 cards (52 + 2 jokers), or two decks shuffled together for bigger tables. Same ids as the website. */
  function buildDeck(numDecks = 1) {
    const deck = [];
    for (let d = 0; d < numDecks; d++) {
      const suffix = d === 0 ? '' : '_b';
      SUITS.forEach((s) => {
        for (let r = 1; r <= 13; r++) deck.push({ id: s + r + suffix, r, s });
      });
      deck.push({ id: 'X1' + suffix, r: 0, s: 'X' });
      deck.push({ id: 'X2' + suffix, r: 0, s: 'X' });
    }
    return deck;
  }

  function cardValue(c) {
    if (c.s === 'X') return 0;
    if (c.r === 1) return 1;
    if (c.r >= 11) return 10;
    return c.r;
  }

  function handValue(hand) {
    return hand.reduce((total, c) => total + cardValue(c), 0);
  }

  /** A valid single, set (same rank, jokers wild) or run (one suit, no wrap past A/K). Otherwise false. */
  function validateCombo(cards) {
    const n = cards.length;
    if (n < 1) return false;
    if (n === 1) return 'single';

    const jCount = cards.filter((c) => c.s === 'X').length;
    const normal = cards.filter((c) => c.s !== 'X');
    const ranks = [...new Set(normal.map((c) => c.r))];
    if (ranks.length <= 1) return 'set';

    const suits = [...new Set(normal.map((c) => c.s))];
    if (n >= 3 && suits.length === 1 && normal.length === ranks.length) {
      const sorted = ranks.slice().sort((a, b) => a - b);
      const min = sorted[0];
      const max = sorted[sorted.length - 1];
      const internalGaps = (max - min + 1) - sorted.length;
      if (internalGaps <= jCount) {
        const leftover = jCount - internalGaps;
        const room = (min - 1) + (13 - max);
        if (leftover <= room) return 'run';
      }
    }
    return false;
  }

  function playerById(state, id) {
    return state.players.find((p) => p.id === id) || null;
  }

  function emit(state, event) {
    state.events.push(event);
  }

  /** The next player after fromId in seat order who is still in the game. */
  function nextActiveId(state, fromId) {
    const order = state.order;
    let idx = order.indexOf(fromId);
    for (let i = 1; i <= order.length; i++) {
      const id = order[(idx + i + order.length) % order.length];
      const p = playerById(state, id);
      if (p && !p.eliminated) return id;
    }
    return fromId;
  }

  /** A new game: scores at zero, round 1 dealt. Players are the human and the bots, in seat order. */
  function newGame(playerIds) {
    const state = {
      players: playerIds.map((id) => ({ id, hand: [], score: 0, eliminated: false, hasCalled: false })),
      order: playerIds.slice(),
      roundNumber: 0,
      status: 'playing',         // 'playing' | 'round_end' | 'finished'
      turnId: null,
      drawPile: [],
      discardPile: [],
      currentThrow: [],          // the table: the previous player's throw
      pendingThrow: [],          // this turn's throw, hidden until the player draws
      awaitingDraw: false,
      awaitingShow: false,
      lastResult: null,
      winnerId: null,
      history: [],
      events: [],
    };
    startRound(state);
    return state;
  }

  /** Deals a fresh round. Seats are reshuffled among the players still in the game. */
  function startRound(state) {
    const active = state.order.filter((id) => !playerById(state, id).eliminated);
    const eliminated = state.order.filter((id) => playerById(state, id).eliminated);
    state.order = shuffle(active).concat(eliminated);
    state.roundNumber += 1;

    const deck = shuffle(buildDeck(active.length > RULES.maxSingleDeckPlayers ? 2 : 1));
    active.forEach((id) => {
      playerById(state, id).hand = deck.splice(0, RULES.startingHandSize);
    });
    state.players.forEach((p) => {
      p.hasCalled = false;
      if (p.eliminated) p.hand = [];
    });

    state.currentThrow = deck.splice(0, 1);  // the starter card on the table
    state.drawPile = deck;
    state.discardPile = [];
    state.pendingThrow = [];
    state.awaitingDraw = false;
    state.awaitingShow = false;
    state.lastResult = null;
    state.status = 'playing';
    state.turnId = active[0];
    emit(state, { type: 'round_started', roundNumber: state.roundNumber });
  }

  /** Throws the given cards as one combo. They are staged until the player draws. */
  function throwCards(state, playerId, cardIds) {
    if (state.status !== 'playing') return fail('The game is not in progress');
    if (state.turnId !== playerId) return fail("It's not your turn");
    if (state.awaitingShow) return fail('Decide whether to show first');
    if (state.awaitingDraw) return fail('You already threw. Draw a card to finish your turn');

    const player = playerById(state, playerId);
    const byId = {};
    player.hand.forEach((c) => { byId[c.id] = c; });
    if (new Set(cardIds).size !== cardIds.length) return fail('Duplicate card in selection');
    const thrown = [];
    for (const id of cardIds) {
      if (!byId[id]) return fail('Invalid card selection');
      thrown.push(byId[id]);
    }
    const combo = validateCombo(thrown);
    if (combo === false) return fail('That is not a valid single, set, or run');

    const gone = new Set(cardIds);
    player.hand = player.hand.filter((c) => !gone.has(c.id));
    state.pendingThrow = thrown;
    state.awaitingDraw = true;
    emit(state, { type: 'threw', playerId, combo, count: thrown.length });
    return { ok: true, combo };
  }

  /**
   * Draws from the stock ('stock') or from the table ('table', a card id from the previous throw), then
   * ends the turn. A player who has called and is still under the bar is asked to show first.
   */
  function drawCard(state, playerId, source, cardId) {
    if (state.status !== 'playing') return fail('The game is not in progress');
    if (state.turnId !== playerId) return fail("It's not your turn");
    if (state.awaitingShow) return fail('Decide whether to show first');
    if (!state.awaitingDraw) return fail('Throw a card (or combo) first');

    let drawn = null;
    if (source === 'stock') {
      if (state.drawPile.length === 0 && state.discardPile.length > 0) {
        state.drawPile = shuffle(state.discardPile);
        state.discardPile = [];
      }
      drawn = state.drawPile.pop() || null;
    } else if (source === 'table') {
      const idx = state.currentThrow.findIndex((c) => c.id === cardId);
      if (idx < 0) return fail('That card is no longer on the table');
      drawn = state.currentThrow.splice(idx, 1)[0];
    } else {
      return fail('Unknown draw source');
    }

    const player = playerById(state, playerId);
    if (drawn) player.hand.push(drawn);

    // The old table becomes history, and this player's throw is revealed for the next player.
    state.discardPile.push(...state.currentThrow);
    state.currentThrow = state.pendingThrow;
    state.pendingThrow = [];
    state.awaitingDraw = false;
    emit(state, { type: 'drew', playerId, source: drawn ? source : 'none' });

    const total = handValue(player.hand);
    let showPending = false;
    if (player.hasCalled) {
      if (total >= RULES.callThreshold) {
        player.hasCalled = false;
        emit(state, { type: 'call_off', playerId, total });
      } else {
        showPending = true;
      }
    } else if (total < RULES.callThreshold) {
      player.hasCalled = true;
      emit(state, { type: 'called', playerId, total });
    }

    if (showPending) {
      state.awaitingShow = true;
    } else {
      state.turnId = nextActiveId(state, playerId);
    }
    return { ok: true, showPending };
  }

  /** The caller keeps playing instead of showing. */
  function passShow(state, playerId) {
    if (state.status !== 'playing') return fail('The game is not in progress');
    if (state.turnId !== playerId) return fail("It's not your turn");
    if (!state.awaitingShow) return fail('There is no show decision pending');
    state.awaitingShow = false;
    state.awaitingDraw = false;
    state.turnId = nextActiveId(state, playerId);
    emit(state, { type: 'stayed_called', playerId });
    return { ok: true };
  }

  /** The caller shows: every hand is totalled and scored, and the round or game ends. */
  function show(state, callerId) {
    if (state.status !== 'playing') return fail('The game is not in progress');
    if (state.turnId !== callerId) return fail("It's not your turn");
    if (!state.awaitingShow) return fail('You cannot show right now');

    const caller = playerById(state, callerId);
    const callerTotal = handValue(caller.hand);
    if (!caller.hasCalled || callerTotal >= RULES.callThreshold) return fail('You cannot show right now');

    const active = state.players.filter((p) => !p.eliminated);
    const totals = {};
    active.forEach((p) => { totals[p.id] = handValue(p.hand); });
    const others = active.filter((p) => p.id !== callerId).map((p) => totals[p.id]);
    const minOther = Math.min(...others);
    const asaf = callerTotal >= minOther;

    const result = active.map((p) => {
      const isCaller = p.id === callerId;
      const points = isCaller ? (asaf ? callerTotal + 30 : 0) : totals[p.id];
      let newScore = p.score + points;
      if (newScore === 100) newScore = 50;
      else if (newScore === 200) newScore = 100;
      p.score = newScore;
      p.eliminated = newScore > RULES.eliminationScore;
      return {
        id: p.id, hand: p.hand.slice(), total: totals[p.id], points, newScore,
        isCaller, eliminated: p.eliminated,
      };
    });

    const minPoints = Math.min(...result.map((r) => r.points));
    result.forEach((r) => { r.isWinner = r.points === minPoints; });
    state.history.push({ roundNumber: state.roundNumber, results: result.map((r) => ({ id: r.id, points: r.points })) });
    state.lastResult = { callerId, asaf, results: result };

    const remaining = active.filter((p) => !p.eliminated);
    state.awaitingShow = false;
    state.awaitingDraw = false;
    if (remaining.length <= 1) {
      state.status = 'finished';
      state.winnerId = remaining.length === 1 ? remaining[0].id : result[0].id;
      emit(state, { type: 'game_finished', winnerId: state.winnerId });
    } else {
      state.status = 'round_end';
      emit(state, { type: 'show', callerId, asaf });
    }
    return { ok: true };
  }

  /** Whose move it is: { id, kind } where kind is 'throw' | 'draw' | 'decide', or null when nothing is owed. */
  function currentActor(state) {
    if (state.status !== 'playing') return null;
    if (state.awaitingShow) return { id: state.turnId, kind: 'decide' };
    if (state.awaitingDraw) return { id: state.turnId, kind: 'draw' };
    return { id: state.turnId, kind: 'throw' };
  }

  const api = {
    RULES, buildDeck, cardValue, handValue, validateCombo, newGame, startRound,
    throwCards, drawCard, passShow, show, currentActor, playerById, nextActiveId,
  };
  root.KolshiEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
