/**
 * Texas Hold'em rules for offline Poker Night. A port of poker/includes/game_engine.php, so blinds,
 * betting, side pots and showdowns follow the website. No DOM code and no timers.
 *
 * Every function that changes a game takes its state as the first argument and mutates it.
 */
(function (root) {
  'use strict';

  const Hand = root.PokerHand || (typeof require !== 'undefined' ? require('./hand.js') : null);

  const RULES = { startingChips: 1000, smallBlind: 10, bigBlind: 20, minPlayers: 2 };
  const BETTING_PHASES = ['preflop', 'flop', 'turn', 'river'];

  function fail(error) { return { ok: false, error }; }

  function emit(state, event) { state.events.push(event); }

  function playerById(state, id) {
    return state.players.find((p) => p.id === id) || null;
  }

  function inHand(p) {
    return p.status === 'active' || p.status === 'allin';
  }

  /** Next seat after fromSeat, in order, who is active and still has chips. Mirrors find_next_seat_to_act(). */
  function findNextSeatToAct(state, fromSeat) {
    const seated = state.players.filter((p) => p.seat !== null);
    if (!seated.length) return null;
    const maxSeat = Math.max(...seated.map((p) => p.seat));
    const bySeat = {};
    seated.forEach((p) => { bySeat[p.seat] = p; });
    for (let i = 1; i <= maxSeat + 1; i++) {
      const seat = (((fromSeat + i) % (maxSeat + 1)) + (maxSeat + 1)) % (maxSeat + 1);
      const p = bySeat[seat];
      if (p && p.status === 'active' && p.chips > 0) return p;
    }
    return null;
  }

  function newGame(playerIds) {
    const state = {
      players: playerIds.map((id) => ({
        id, chips: RULES.startingChips, seat: null, status: 'active', hole: [],
        bet: 0, contributed: 0, hasActed: false, lastAction: null, revealed: false,
      })),
      handNumber: 0,
      dealerSeat: 0,
      phase: 'waiting',        // 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'over'
      deck: [],
      community: [],
      pot: 0,
      currentBet: 0,
      minRaise: RULES.bigBlind,
      turnSeat: null,
      lastAggressorSeat: null,
      result: null,            // what the last hand did: { type, text, ... }
      winnerId: null,
      events: [],
    };
    startHand(state);
    return state;
  }

  /** Deals a new hand: purges eliminated players, reshuffles seats, posts blinds, deals two cards each. */
  function startHand(state) {
    // Clear last hand's contributions for everyone, including anyone just eliminated, so side pots
    // never carry an old bet forward (the same fix as start_hand() on the website).
    state.players.forEach((p) => {
      p.bet = 0;
      p.contributed = 0;
      if (p.chips <= 0 && p.status !== 'eliminated') {
        p.status = 'eliminated';
        p.seat = null;
      }
    });
    const eligible = state.players.filter((p) => p.chips > 0);
    if (eligible.length < RULES.minPlayers) {
      state.phase = 'over';
      state.turnSeat = null;
      state.winnerId = eligible.length ? eligible[0].id : null;
      emit(state, { type: 'game_over', winnerId: state.winnerId });
      return;
    }

    Hand.shuffle(eligible).forEach((p, i) => {
      p.seat = i;
      p.status = 'active';
      p.hole = [];
      p.bet = 0;
      p.contributed = 0;
      p.hasActed = false;
      p.lastAction = null;
      p.revealed = false;
    });
    const n = eligible.length;
    state.deck = Hand.newShuffledDeck();
    for (let round = 0; round < 2; round++) {
      eligible.forEach((p) => { p.hole.push(state.deck.pop()); });
    }

    state.handNumber += 1;
    state.dealerSeat = 0;
    const sbSeat = n === 2 ? 0 : 1;
    const bbSeat = n === 2 ? 1 : 2;
    const firstToAct = n === 2 ? 0 : (3 % n);
    const sbPlayer = eligible.find((p) => p.seat === sbSeat);
    const bbPlayer = eligible.find((p) => p.seat === bbSeat);

    const sbAmount = postBlind(state, sbPlayer, RULES.smallBlind);
    const bbAmount = postBlind(state, bbPlayer, RULES.bigBlind);

    state.pot = sbAmount + bbAmount;
    state.community = [];
    state.currentBet = bbAmount;
    state.minRaise = RULES.bigBlind;
    state.lastAggressorSeat = bbSeat;
    state.phase = 'preflop';
    state.result = null;
    state.winnerId = null;
    emit(state, { type: 'hand_started', handNumber: state.handNumber });

    const first = findNextSeatToAct(state, firstToAct - 1);
    state.turnSeat = first ? first.seat : null;
    if (!first) advancePhase(state);
  }

  /** Takes a blind (or all the player has, if short). A player who runs out of chips is all-in. */
  function postBlind(state, p, amount) {
    const paid = Math.min(amount, p.chips);
    p.chips -= paid;
    p.bet = paid;
    p.contributed = paid;
    p.status = p.chips === 0 ? 'allin' : 'active';
    p.lastAction = p.status === 'allin' ? 'All-in' : null;
    return paid;
  }

  /** Betting round over? Everyone still able to act has acted and matched the highest bet. */
  function bettingRoundSettled(state) {
    const contenders = state.players.filter(inHand);
    const canAct = contenders.filter((p) => p.status === 'active' && p.chips > 0);
    if (canAct.length <= 1 && contenders.length > 1) {
      return canAct.every((p) => p.hasActed);
    }
    const active = contenders.filter((p) => p.status === 'active');
    if (!active.every((p) => p.hasActed)) return false;
    return new Set(active.map((p) => p.bet)).size <= 1;
  }

  /** Moves the hand on after an action: a lone player wins, a finished round advances, or the turn passes. */
  function progress(state, actingSeat) {
    if (!BETTING_PHASES.includes(state.phase)) return;
    const contenders = state.players.filter(inHand);
    if (contenders.length <= 1) {
      awardUncontested(state);
      return;
    }
    if (bettingRoundSettled(state)) {
      advancePhase(state);
      return;
    }
    const next = findNextSeatToAct(state, actingSeat === null ? state.dealerSeat : actingSeat);
    state.turnSeat = next ? next.seat : null;
    if (!next) advancePhase(state);
  }

  /** Deals the next street (or goes to showdown after the river). Runs on through any all-in streets. */
  function advancePhase(state) {
    const contenders = state.players.filter(inHand);
    if (contenders.length <= 1) {
      awardUncontested(state);
      return;
    }
    contenders.forEach((p) => { p.bet = 0; p.hasActed = false; });

    if (state.phase === 'river') {
      doShowdown(state);
      return;
    }
    state.deck.pop(); // burn
    const next = { preflop: 'flop', flop: 'turn', turn: 'river' }[state.phase];
    const count = state.phase === 'preflop' ? 3 : 1;
    for (let i = 0; i < count; i++) state.community.push(state.deck.pop());
    state.phase = next;
    state.currentBet = 0;
    state.minRaise = RULES.bigBlind;
    emit(state, { type: next, community: state.community.slice() });

    const canAct = contenders.filter((p) => p.status === 'active' && p.chips > 0);
    const first = canAct.length > 1 ? findNextSeatToAct(state, state.dealerSeat) : null;
    state.turnSeat = first ? first.seat : null;
    if (!first) advancePhase(state);
  }

  function awardUncontested(state) {
    const winner = state.players.find(inHand);
    const amount = state.pot;
    if (winner) {
      winner.chips += amount;
      state.result = { type: 'fold_win', winnerId: winner.id, amount };
      emit(state, { type: 'uncontested', winnerId: winner.id, amount });
    }
    state.pot = 0;
    state.phase = 'showdown';
    state.turnSeat = null;
  }

  /** Builds side pots from what each player put in, then gives each pot to its best eligible hand. */
  function doShowdown(state) {
    const contribs = state.players
      .filter((p) => p.contributed > 0)
      .map((p) => ({ id: p.id, amount: p.contributed, folded: !inHand(p) }));

    const pots = [];
    let remaining = contribs.slice();
    while (remaining.length > 0) {
      const min = Math.min(...remaining.map((c) => c.amount));
      const amount = min * remaining.length;
      const eligible = remaining.filter((c) => !c.folded).map((c) => c.id);
      pots.push({ amount, eligible });
      remaining = remaining.map((c) => ({ ...c, amount: c.amount - min })).filter((c) => c.amount > 0);
    }

    const evals = {};
    state.players.filter(inHand).forEach((p) => {
      evals[p.id] = Hand.evaluateBestHand(p.hole.concat(state.community));
    });

    const parts = [];
    pots.forEach((pot) => {
      const ids = pot.eligible.filter((id) => evals[id]);
      if (!ids.length) return;
      let winners = [];
      let best = null;
      ids.forEach((id) => {
        const e = evals[id];
        if (best === null || Hand.compareEvaluations(e, best) > 0) {
          best = e;
          winners = [id];
        } else if (Hand.compareEvaluations(e, best) === 0) {
          winners.push(id);
        }
      });
      const share = Math.floor(pot.amount / winners.length);
      const remainder = pot.amount % winners.length;
      winners.forEach((id, i) => {
        const amount = share + (i === 0 ? remainder : 0);
        playerById(state, id).chips += amount;
        parts.push({ id, amount, hand: best.name });
      });
    });

    state.players.filter(inHand).forEach((p) => { p.revealed = true; });
    const handNames = Object.fromEntries(Object.entries(evals).map(([id, e]) => [id, e.name]));
    state.result = { type: 'showdown', parts, handNames };
    emit(state, { type: 'showdown', parts });
    state.pot = 0;
    state.phase = 'showdown';
    state.turnSeat = null;
  }

  /**
   * Applies a bet action from a player whose turn it is. action is fold | check | call | bet | raise | allin.
   * amount is the total this player has bet in the round after the action (for bet and raise).
   */
  function applyAction(state, playerId, action, amount = 0) {
    if (!BETTING_PHASES.includes(state.phase)) return fail('No betting is happening right now');
    const p = playerById(state, playerId);
    if (!p || p.status !== 'active') return fail('You are not in this hand');
    if (state.turnSeat === null || state.turnSeat !== p.seat) return fail("It's not your turn");

    const toCall = state.currentBet - p.bet;
    if (action === 'fold') {
      p.status = 'folded';
      p.hasActed = true;
      p.lastAction = 'Fold';
    } else if (action === 'check') {
      if (toCall > 0) return fail('You cannot check. Call or fold.');
      p.hasActed = true;
      p.lastAction = 'Check';
    } else if (action === 'call') {
      const paid = Math.min(toCall, p.chips);
      p.chips -= paid;
      p.bet += paid;
      p.contributed += paid;
      p.hasActed = true;
      p.status = p.chips === 0 ? 'allin' : 'active';
      p.lastAction = p.status === 'allin' ? 'All-in' : 'Call';
      state.pot += paid;
    } else if (action === 'bet' || action === 'raise' || action === 'allin') {
      let wantTotal = action === 'allin' ? p.chips + p.bet : amount;
      wantTotal = Math.min(wantTotal, p.chips + p.bet);
      const add = wantTotal - p.bet;
      if (add <= 0 || add > p.chips) return fail('Invalid bet amount');
      const newTotal = p.bet + add;
      const isAllin = add === p.chips;
      const minAllowed = state.currentBet > 0 ? state.currentBet + state.minRaise : state.minRaise;
      if (!isAllin && newTotal < minAllowed) return fail(`The minimum bet is ${minAllowed}`);

      const label = isAllin ? 'All-in' : (state.currentBet > 0 ? `Raise to ${newTotal}` : `Bet ${newTotal}`);
      p.chips -= add;
      p.bet = newTotal;
      p.contributed += add;
      p.hasActed = true;
      p.status = isAllin ? 'allin' : 'active';
      p.lastAction = label;
      state.pot += add;

      if (newTotal > state.currentBet) {
        const raiseSize = Math.max(newTotal - state.currentBet, state.minRaise);
        state.players.forEach((o) => {
          if (o.id !== p.id && o.status === 'active') o.hasActed = false;
        });
        state.currentBet = newTotal;
        state.minRaise = raiseSize;
        state.lastAggressorSeat = p.seat;
      }
    } else {
      return fail('Unknown action');
    }

    emit(state, { type: 'action', playerId, action, amount: p.bet });
    progress(state, p.seat);
    return { ok: true };
  }

  /** Whose move it is: the player at the turn seat, or null when no one can act. */
  function currentActor(state) {
    if (!BETTING_PHASES.includes(state.phase) || state.turnSeat === null) return null;
    return state.players.find((p) => p.seat === state.turnSeat) || null;
  }

  const api = {
    RULES, BETTING_PHASES, newGame, startHand, applyAction, currentActor, playerById, findNextSeatToAct,
    showdown: doShowdown,
  };
  root.PokerEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
