/**
 * 29 rules for offline play. A port of twentynine/includes/GameEngine.php and Cards.php, so bidding, trump,
 * doubling, tricks, marriages and marks scoring follow the website. No DOM code and no timers.
 *
 * Seats run 0..n-1. 4-player games are partnerships: seats 0 and 2 against 1 and 3. 3-player games have no
 * partners. Cards are a suit letter then a rank: 'SJ' (jack of spades), 'H10', 'CA'.
 *
 * Each function returns { ok: true } or { ok: false, error } and only changes the state when it succeeds.
 */
(function (root) {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANKS = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const RANK_ORDER = { '7': 0, '8': 1, Q: 2, K: 3, '10': 4, A: 5, '9': 6, J: 7 };
  const RANK_VALUE = { J: 3, '9': 2, A: 1, '10': 1, K: 0, Q: 0, '8': 0, '7': 0 };
  const TRICKS_PER_ROUND = 8;

  const RULES = {
    minBid: 16,
    maxBid: 28,
    targetMarks: 6,      // a 4-player match is first to 6 marks
    allowDouble: true,
    allowRedouble: true,
  };

  function fail(error) { return { ok: false, error }; }

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function fullDeck() {
    const deck = [];
    SUITS.forEach((s) => RANKS.forEach((r) => deck.push(s + r)));
    return deck;
  }

  const suitOf = (card) => card[0];
  const rankOf = (card) => card.slice(1);
  const pointValue = (card) => RANK_VALUE[rankOf(card)];
  const rankStrength = (card) => RANK_ORDER[rankOf(card)];
  const label = (card) => rankOf(card) + SUIT_SYMBOL[suitOf(card)];

  /** Which entry of the trick wins. Trump beats the led suit, and a higher rank beats a lower one. */
  function trickWinnerIndex(entries, leadSuit, trump) {
    let best = null;
    let bestIdx = 0;
    entries.forEach((entry, i) => {
      const suit = suitOf(entry.card);
      const isTrump = trump !== null && suit === trump;
      const isLead = suit === leadSuit;
      if (!isTrump && !isLead) return; // an off-suit discard can't win
      if (best === null) {
        best = entry;
        bestIdx = i;
        return;
      }
      const bestIsTrump = trump !== null && suitOf(best.card) === trump;
      if (isTrump && !bestIsTrump) {
        best = entry;
        bestIdx = i;
      } else if (isTrump === bestIsTrump && rankStrength(entry.card) > rankStrength(best.card)) {
        best = entry;
        bestIdx = i;
      }
    });
    return bestIdx;
  }

  function numSeatsOf(variant) {
    return variant === '3p' ? 3 : 4;
  }

  /** Team of a seat in a 4-player game (0 or 1). Null in a 3-player game. */
  function teamOf(variant, seat) {
    return variant === '3p' ? null : seat % 2;
  }

  function nextSeat(seat, numSeats) {
    return (seat + 1) % numSeats;
  }

  /**
   * Deals a new round. Scores carry over from the previous round. opts can fix the round number and dealer,
   * which a redeal after a void needs.
   */
  function startRound(variant, prev, opts = {}) {
    const numSeats = numSeatsOf(variant);
    const roundNo = opts.roundNo !== undefined ? opts.roundNo : (prev ? prev.roundNo + 1 : 1);
    const dealerSeat = opts.dealerSeat !== undefined ? opts.dealerSeat : (prev ? nextSeat(prev.dealerSeat, numSeats) : 0);

    const deck = shuffle(fullDeck());
    if (variant === '3p') {
      // Three players deal eight each, so eight cards are taken out at random first.
      for (let i = 0; i < 8; i++) deck.splice(Math.floor(Math.random() * deck.length), 1);
    }
    const dealStyle = variant === '3p' ? 'full' : 'phased';
    const firstDeal = dealStyle === 'full' ? 8 : 4;
    const hands = {};
    const points = {};
    for (let seat = 0; seat < numSeats; seat++) {
      hands[seat] = deck.splice(0, firstDeal);
      points[seat] = 0;
    }

    return {
      variant,
      numSeats,
      roundNo,
      dealerSeat,
      turnSeat: nextSeat(dealerSeat, numSeats),
      phase: 'bidding',        // 'bidding' | 'trump_select' | 'playing' | 'round_end' | 'match_over'
      bidHistory: [],
      highestBid: null,
      bidderSeat: null,
      doubledBy: null,
      redoubledBy: null,
      trumpSuit: null,
      trumpRevealed: false,
      hands,
      deck,
      tableCards: [],
      trickNo: 0,
      trickHistory: [],
      points,
      marriageSeat: null,
      marriageStatus: 'none',  // 'none' | 'half' | 'full'
      scores: prev ? prev.scores.slice() : Array(numSeats).fill(0),
      lastResult: prev ? prev.lastResult : null,
      winnerTeam: null,        // 4-player matches: 0 or 1
      winnerSeat: null,        // 3-player matches at the round limit
      events: prev ? prev.events : [],
    };
  }

  function emit(state, event) { state.events.push(event); }

  function setTurn(state, seat) {
    state.turnSeat = seat;
  }

  /** Seats that have passed in this round's bidding. */
  function passedSeats(state) {
    const passed = {};
    state.bidHistory.forEach((e) => { if (e.action === 'pass') passed[e.seat] = true; });
    return passed;
  }

  function checkBidTurn(state, seat) {
    if (state.phase !== 'bidding') return fail('Not in the bidding');
    if (state.turnSeat !== seat) return fail("It's not your turn");
    return null;
  }

  /** A bid must beat the highest so far and sit between the minimum and maximum. */
  function placeBid(state, seat, value) {
    const bad = checkBidTurn(state, seat);
    if (bad) return bad;
    const min = state.highestBid !== null ? state.highestBid + 1 : RULES.minBid;
    if (value < min || value > RULES.maxBid) return fail(`Bid must be between ${min} and ${RULES.maxBid}`);
    state.bidHistory.push({ seat, action: 'bid', value });
    state.highestBid = value;
    state.bidderSeat = seat;
    advanceBidding(state, seat);
    return { ok: true };
  }

  function passBid(state, seat) {
    const bad = checkBidTurn(state, seat);
    if (bad) return bad;
    state.bidHistory.push({ seat, action: 'pass', value: null });
    advanceBidding(state, seat);
    return { ok: true };
  }

  function advanceBidding(state, justActed) {
    const passed = passedSeats(state);
    const stillIn = [];
    for (let s = 0; s < state.numSeats; s++) if (!passed[s]) stillIn.push(s);

    if (state.highestBid === null && Object.keys(passed).length === state.numSeats) {
      // Everyone passed: the dealer is forced to bid the minimum.
      state.highestBid = RULES.minBid;
      state.bidderSeat = state.dealerSeat;
      state.bidHistory.push({ seat: state.dealerSeat, action: 'forced_bid', value: RULES.minBid });
      endBidding(state);
      return;
    }
    if (state.highestBid !== null && stillIn.length <= 1) {
      endBidding(state);
      return;
    }
    let next = nextSeat(justActed, state.numSeats);
    for (let guard = 0; passed[next] && guard < state.numSeats * 2; guard++) {
      next = nextSeat(next, state.numSeats);
    }
    setTurn(state, next);
  }

  function endBidding(state) {
    state.phase = 'trump_select';
    setTurn(state, state.bidderSeat);
    emit(state, { type: 'bid_won', seat: state.bidderSeat, value: state.highestBid });
  }

  /** The bidder picks trump. The second batch of cards waits until they proceed to play. */
  function selectTrump(state, seat, suit) {
    if (state.phase !== 'trump_select') return fail('Not choosing trump');
    if (seat !== state.bidderSeat) return fail('Only the bidder selects trump');
    if (state.trumpSuit !== null) return fail('Trump has already been selected');
    if (!SUITS.includes(suit)) return fail('Invalid suit');
    state.trumpSuit = suit;
    emit(state, { type: 'trump_chosen', suit });
    return { ok: true };
  }

  /**
   * The bidder moves on to play: the second batch of four cards is dealt and the first trick is led. In
   * a 4-player game, a partnership with no trump at all voids the deal, and the round is dealt again.
   */
  function proceedToPlay(state, seat) {
    if (state.phase !== 'trump_select') return fail('Not choosing trump');
    if (seat !== state.bidderSeat) return fail('Only the bidder can proceed to play');
    if (state.trumpSuit === null) return fail('Select trump first');
    state.phase = 'playing';
    dealSecondBatch(state);
    if (teamMissingTrump(state) !== null) {
      voidRound(state);
    }
    return { ok: true };
  }

  function dealSecondBatch(state) {
    if (state.deck.length) {
      for (let seat = 0; seat < state.numSeats; seat++) {
        state.hands[seat] = state.hands[seat].concat(state.deck.splice(0, 4));
      }
    }
    state.trickNo = 1;
    setTurn(state, nextSeat(state.dealerSeat, state.numSeats));
    state.tableCards = [];
  }

  /** The team (0 or 1) that holds no trump between its two players, or null. 4-player games only. */
  function teamMissingTrump(state) {
    if (state.variant !== '4p' || state.trumpSuit === null) return null;
    for (const team of [0, 1]) {
      let hasTrump = false;
      for (let seat = 0; seat < state.numSeats; seat++) {
        if (teamOf(state.variant, seat) !== team) continue;
        if (state.hands[seat].some((c) => suitOf(c) === state.trumpSuit)) hasTrump = true;
      }
      if (!hasTrump) return team;
    }
    return null;
  }

  /** Redeals the same round from scratch, with the same dealer and no scoring. */
  function voidRound(state) {
    const redone = startRound(state.variant, state, { roundNo: state.roundNo, dealerSeat: state.dealerSeat });
    const events = state.events;
    Object.assign(state, redone);
    state.events = events;
    emit(state, { type: 'void_no_trump' });
  }

  /** Any seated player may reveal trump, once, mid-play. Revealing locks in a marriage if one is held. */
  function revealTrump(state) {
    if (state.phase !== 'playing') return fail('Trump can only be revealed during play');
    if (state.trumpRevealed) return fail('Trump is already revealed');
    state.trumpRevealed = true;
    const king = state.trumpSuit + 'K';
    const queen = state.trumpSuit + 'Q';
    for (let seat = 0; seat < state.numSeats; seat++) {
      const hand = state.hands[seat];
      if (hand.includes(king) && hand.includes(queen)) {
        state.marriageSeat = seat;
        break;
      }
    }
    emit(state, { type: 'trump_revealed' });
    return { ok: true };
  }

  /** Opponents of the bidder may double the bid while trump is being chosen. */
  function callDouble(state, seat) {
    if (!RULES.allowDouble) return fail('Double is not allowed');
    if (state.phase !== 'trump_select') return fail('Double can only be called before play starts');
    if (teamOf(state.variant, seat) === teamOf(state.variant, state.bidderSeat)) return fail('Only the other side may double');
    if (state.doubledBy !== null) return fail('Already doubled');
    state.doubledBy = seat;
    emit(state, { type: 'doubled', seat });
    return { ok: true };
  }

  /** The bidder's side may redouble after a double. */
  function callRedouble(state, seat) {
    if (!RULES.allowRedouble) return fail('Redouble is not allowed');
    if (state.phase !== 'trump_select') return fail('Redouble can only be called before play starts');
    if (state.doubledBy === null) return fail('Nothing to redouble');
    if (teamOf(state.variant, seat) !== teamOf(state.variant, state.bidderSeat)) return fail("Only the bidder's side may redouble");
    if (state.redoubledBy !== null) return fail('Already redoubled');
    state.redoubledBy = seat;
    emit(state, { type: 'redoubled', seat });
    return { ok: true };
  }

  /** The cards a seat may play: any card when leading, otherwise the led suit if the seat has it. */
  function legalCards(state, seat) {
    const hand = state.hands[seat];
    if (!state.tableCards.length) return hand.slice();
    const leadSuit = suitOf(state.tableCards[0].card);
    const followers = hand.filter((c) => suitOf(c) === leadSuit);
    return followers.length ? followers : hand.slice();
  }

  function playCard(state, seat, card) {
    if (state.phase !== 'playing') return fail('Not playing');
    if (state.turnSeat !== seat) return fail("It's not your turn");
    if (!state.hands[seat].includes(card)) return fail('You do not hold that card');
    if (!legalCards(state, seat).includes(card)) return fail('You must follow suit');

    state.hands[seat] = state.hands[seat].filter((c) => c !== card);
    state.tableCards.push({ seat, card });

    if (state.marriageSeat === seat && state.marriageStatus !== 'full' && state.trumpSuit !== null
        && suitOf(card) === state.trumpSuit && (rankOf(card) === 'K' || rankOf(card) === 'Q')) {
      state.marriageStatus = state.marriageStatus === 'none' ? 'half' : 'full';
    }

    if (state.tableCards.length === state.numSeats) {
      resolveTrick(state);
    } else {
      setTurn(state, nextSeat(seat, state.numSeats));
    }
    return { ok: true };
  }

  function resolveTrick(state) {
    const leadSuit = suitOf(state.tableCards[0].card);
    const trump = state.trumpRevealed ? state.trumpSuit : null;
    const winnerSeat = state.tableCards[trickWinnerIndex(state.tableCards, leadSuit, trump)].seat;
    const trickPoints = state.tableCards.reduce((n, e) => n + pointValue(e.card), 0);

    state.points[winnerSeat] += trickPoints;
    state.trickHistory.push({ trickNo: state.trickNo, cards: state.tableCards.slice(), winner: winnerSeat, points: trickPoints });
    state.tableCards = [];
    state.trickNo += 1;
    setTurn(state, winnerSeat);
    emit(state, { type: 'trick_won', seat: winnerSeat, points: trickPoints });

    if (state.trickHistory.length === TRICKS_PER_ROUND) finishRound(state);
  }

  /**
   * Scores the round in marks. The bidder's side scores +1 for making its bid, or -1 for missing it, times
   * any double or redouble. A marriage held by the bidder's side lowers the bid by 4 (not below 16), and one
   * held by the other side raises it by 4 (not above 28).
   */
  function finishRound(state) {
    const bidderSeat = state.bidderSeat;
    const rawBid = state.highestBid;
    const mult = state.redoubledBy !== null ? 4 : (state.doubledBy !== null ? 2 : 1);

    let bidValue = rawBid;
    let marriageSide = null;
    if (state.marriageStatus === 'full' && state.marriageSeat !== null) {
      const onBiddingSide = state.variant === '3p'
        ? state.marriageSeat === bidderSeat
        : teamOf(state.variant, state.marriageSeat) === teamOf(state.variant, bidderSeat);
      marriageSide = onBiddingSide ? 'bidder' : 'opponent';
      bidValue = onBiddingSide ? Math.max(16, rawBid - 4) : Math.min(28, rawBid + 4);
    }

    const delta = Array(state.numSeats).fill(0);
    let success;
    let teamPoints = null;
    if (state.variant === '4p') {
      const bidderTeam = teamOf(state.variant, bidderSeat);
      teamPoints = [0, 0];
      for (let s = 0; s < state.numSeats; s++) teamPoints[teamOf(state.variant, s)] += state.points[s];
      success = teamPoints[bidderTeam] >= bidValue;
      const d = success ? mult : -mult;
      for (let s = 0; s < state.numSeats; s++) {
        if (teamOf(state.variant, s) === bidderTeam) delta[s] = d;
      }
    } else {
      success = state.points[bidderSeat] >= bidValue;
      delta[bidderSeat] = success ? mult : -mult;
    }

    for (let s = 0; s < state.numSeats; s++) state.scores[s] += delta[s];
    state.lastResult = {
      bidderSeat, bidValue, rawBid, marriageSeat: state.marriageSeat, marriageSide,
      points: state.points, teamPoints, success, multiplier: mult, scoreDelta: delta,
      ranking: Object.keys(state.points).map(Number).sort((a, b) => state.points[b] - state.points[a]),
    };
    state.phase = 'round_end';
    emit(state, { type: 'round_end', success });

    const matchWinner = matchWinnerOf(state);
    if (matchWinner !== null) {
      state.phase = 'match_over';
      state.winnerTeam = matchWinner;
      emit(state, { type: 'match_over', winnerTeam: matchWinner });
    }
  }

  /**
   * In a 4-player game, the first team to the target marks wins (or the other team, if the first reaches
   * minus the target). A 3-player game has no target; it ends at the round limit chosen when the game starts.
   */
  function matchWinnerOf(state) {
    if (state.variant !== '4p') return null;
    const team = [state.scores[0], state.scores[1]];
    const target = RULES.targetMarks;
    if (team[0] >= target) return 0;
    if (team[1] >= target) return 1;
    if (team[0] <= -target) return 1;
    if (team[1] <= -target) return 0;
    return null;
  }

  /** Whose move it is: { seat, kind } where kind is 'bid' | 'trump' | 'proceed' | 'play', or null. */
  function currentActor(state) {
    if (state.phase === 'bidding') return { seat: state.turnSeat, kind: 'bid' };
    if (state.phase === 'trump_select') return { seat: state.turnSeat, kind: state.trumpSuit === null ? 'trump' : 'proceed' };
    if (state.phase === 'playing') return { seat: state.turnSeat, kind: 'play' };
    return null;
  }

  const api = {
    SUITS, SUIT_SYMBOL, RANKS, RULES, TRICKS_PER_ROUND,
    fullDeck, suitOf, rankOf, pointValue, rankStrength, label, trickWinnerIndex,
    teamOf, startRound, placeBid, passBid, selectTrump, proceedToPlay, revealTrump,
    callDouble, callRedouble, legalCards, playCard, currentActor,
  };
  root.TwentyNineEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
