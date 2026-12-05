/**
 * Go Fish rules for offline play. A port of gofish/includes/Game.php and cards.php, so offline games
 * deal, catch, refill and end the same way as the website. The engine has no DOM code and no timers.
 *
 * Every function that changes a game takes its state as the first argument and mutates it, the same
 * way the PHP engine works on the database rows.
 */
(function (root) {
  'use strict';

  // Same list and order as fish_types() in gofish/includes/cards.php.
  const FISH = [
    { key: 'shrimp', name: 'Shrimp', emoji: '🦐' },
    { key: 'whale', name: 'Whale', emoji: '🐋' },
    { key: 'crab', name: 'Crab', emoji: '🦀' },
    { key: 'octopus', name: 'Octopus', emoji: '🐙' },
    { key: 'squid', name: 'Squid', emoji: '🦑' },
    { key: 'jellyfish', name: 'Jellyfish', emoji: '🎐' },
    { key: 'pufferfish', name: 'Pufferfish', emoji: '🐡' },
    { key: 'clownfish', name: 'Clownfish', emoji: '🐠' },
    { key: 'dolphin', name: 'Dolphin', emoji: '🐬' },
    { key: 'shark', name: 'Shark', emoji: '🦈' },
    { key: 'turtle', name: 'Turtle', emoji: '🐢' },
    { key: 'seal', name: 'Seal', emoji: '🦭' },
    { key: 'lobster', name: 'Lobster', emoji: '🦞' },
    { key: 'starfish', name: 'Starfish', emoji: '⭐' },
    { key: 'otter', name: 'Otter', emoji: '🦦' },
    { key: 'frog', name: 'Frog', emoji: '🐸' },
    { key: 'duck', name: 'Duck', emoji: '🦆' },
    { key: 'swan', name: 'Swan', emoji: '🦢' },
    { key: 'penguin', name: 'Penguin', emoji: '🐧' },
    { key: 'snail', name: 'Snail', emoji: '🐌' },
    { key: 'crocodile', name: 'Crocodile', emoji: '🐊' },
  ];

  const RULES = {
    baseSetCount: 13,   // 2-6 players
    maxSetCount: 21,
    copiesPerFish: 4,
    handSize: 5,
    refillSize: 5,
  };

  function fail(error) { return { ok: false, error }; }

  /** How many fish types are in play for this many players (fish_set_count_for in cards.php). */
  function setCountFor(playerCount) {
    const extra = Math.max(0, playerCount - 6);
    return Math.min(RULES.maxSetCount, RULES.baseSetCount + extra * 2);
  }

  function activeKeys(setCount = RULES.baseSetCount) {
    const n = Math.max(RULES.baseSetCount, Math.min(RULES.maxSetCount, setCount));
    return FISH.slice(0, n).map((f) => f.key);
  }

  function isValidFish(key, setCount = RULES.baseSetCount) {
    return activeKeys(setCount).includes(key);
  }

  function fishInfo(key) {
    return FISH.find((f) => f.key === key) || { key, name: key, emoji: '?' };
  }

  function fishIndex(key) {
    return FISH.findIndex((f) => f.key === key);
  }

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** A fresh shuffled deck: four copies of each fish in play. */
  function buildDeck(setCount = RULES.baseSetCount) {
    const deck = [];
    activeKeys(setCount).forEach((key) => {
      for (let i = 0; i < RULES.copiesPerFish; i++) deck.push(key);
    });
    return shuffle(deck);
  }

  /** Takes every complete set out of a hand. Returns { hand, sets }. */
  function extractBooks(hand) {
    const counts = {};
    hand.forEach((f) => { counts[f] = (counts[f] || 0) + 1; });
    const sets = Object.keys(counts).filter((f) => counts[f] >= RULES.copiesPerFish);
    if (!sets.length) return { hand: hand.slice(), sets: [] };
    return { hand: hand.filter((f) => !sets.includes(f)), sets };
  }

  function playerById(state, id) {
    return state.players.find((p) => p.id === id) || null;
  }

  function emit(state, event) {
    state.events.push(event);
  }

  /** Deals a new game. Each player gets five cards, and any sets in that hand are banked at once. */
  function newGame(playerIds, setCount = setCountFor(playerIds.length)) {
    const state = {
      players: playerIds.map((id) => ({ id, hand: [], books: [] })),
      deck: buildDeck(setCount),
      setCount,
      status: 'playing',          // 'playing' | 'tiebreak' | 'finished'
      turnPlayerId: playerIds[0],
      turnState: 'awaiting_ask',  // 'awaiting_ask' | 'awaiting_gofish'
      pending: null,              // { askerId, targetId, fish } while a go-fish is owed
      tiebreak: null,             // { ids, deck, turnIndex } once leaders are tied
      winnerId: null,
      events: [],
    };
    state.players.forEach((p) => {
      const hand = [];
      for (let i = 0; i < RULES.handSize; i++) hand.push(state.deck.pop());
      const r = extractBooks(hand);
      p.hand = r.hand;
      p.books = r.sets;
    });
    emit(state, { type: 'game_started' });
    return state;
  }

  /** A player with an empty hand draws up to five cards from the pond. Returns how many were drawn. */
  function refillHand(state, player) {
    if (player.hand.length !== 0 || state.deck.length === 0) return 0;
    const take = Math.min(RULES.refillSize, state.deck.length);
    const hand = [];
    for (let i = 0; i < take; i++) hand.push(state.deck.pop());
    const r = extractBooks(hand);
    player.hand = r.hand;
    player.books.push(...r.sets);
    if (r.sets.length) emit(state, { type: 'set_completed', playerId: player.id, sets: r.sets });
    return take;
  }

  /**
   * Gives the turn to playerId. If their hand is empty they refill first. If the pond is also empty
   * they are skipped, and this repeats around the table until someone can act.
   */
  function startNextTurn(state, playerId) {
    const ids = state.players.map((p) => p.id);
    let idx = Math.max(0, ids.indexOf(playerId));
    let candidate = ids[idx];
    for (let i = 0; i <= ids.length; i++) {
      const p = playerById(state, ids[idx]);
      refillHand(state, p);
      candidate = p.id;
      if (p.hand.length > 0) break;
      idx = (idx + 1) % ids.length;
    }
    state.turnPlayerId = candidate;
    state.turnState = 'awaiting_ask';
    state.pending = null;
  }

  /** The seat after playerId in turn order. */
  function nextSeat(state, playerId) {
    const ids = state.players.map((p) => p.id);
    return state.players[(ids.indexOf(playerId) + 1) % ids.length];
  }

  /** Carries out an ask that has already been checked: the target hands over every copy, or the asker is sent fishing. */
  function performAsk(state, asker, target, fish) {
    const matchCount = target.hand.filter((f) => f === fish).length;

    if (matchCount > 0) {
      target.hand = target.hand.filter((f) => f !== fish);
      for (let i = 0; i < matchCount; i++) asker.hand.push(fish);
      if (target.hand.length === 0) refillHand(state, target);

      const r = extractBooks(asker.hand);
      asker.hand = r.hand;
      asker.books.push(...r.sets);

      emit(state, { type: 'caught', askerId: asker.id, targetId: target.id, fish, count: matchCount, setsFormed: r.sets });
      // The asker keeps the turn after a catch, but goes through startNextTurn so an emptied hand refills.
      startNextTurn(state, asker.id);
      checkGameEnd(state);
    } else {
      state.turnState = 'awaiting_gofish';
      state.pending = { askerId: asker.id, targetId: target.id, fish };
      emit(state, { type: 'go_fish_prompt', askerId: asker.id, targetId: target.id, fish });
    }
  }

  /** Validates and makes an ask. Only the player whose turn it is may ask, for a fish they hold. */
  function ask(state, askerId, targetId, fish) {
    if (state.status !== 'playing') return fail('The game is not in progress');
    if (state.turnState !== 'awaiting_ask') return fail('Waiting on a Go Fish response first');
    if (state.turnPlayerId !== askerId) return fail('It is not your turn');
    if (!isValidFish(fish, state.setCount)) return fail('Unknown fish type');
    if (targetId === askerId) return fail('You cannot ask yourself');
    const asker = playerById(state, askerId);
    const target = playerById(state, targetId);
    if (!asker || !target) return fail('That player is not in this game');
    if (!asker.hand.includes(fish)) return fail('You can only ask for a fish you already have at least one of');
    performAsk(state, asker, target, fish);
    return { ok: true };
  }

  /** The asked player sends the asker fishing: the asker draws one card from the pond. */
  function resolveGoFish(state) {
    const { askerId, targetId, fish } = state.pending;
    const asker = playerById(state, askerId);
    let drawn = null;
    let matched = false;
    let setsFormed = [];

    if (state.deck.length > 0) {
      drawn = state.deck.pop();
      matched = drawn === fish;
      asker.hand.push(drawn);
      const r = extractBooks(asker.hand);
      asker.hand = r.hand;
      setsFormed = r.sets;
      asker.books.push(...setsFormed);
      if (asker.hand.length === 0) refillHand(state, asker);
    }

    emit(state, {
      type: 'go_fish_result', askerId, targetId, fish, matched, setsFormed,
      pondEmpty: state.deck.length === 0 && drawn === null,
    });

    // Drawing from the pond always ends the turn, even on a match: the asker does not go again.
    startNextTurn(state, nextSeat(state, askerId).id);
    checkGameEnd(state);
  }

  function goFish(state, callerId) {
    if (state.status !== 'playing') return fail('The game is not in progress');
    if (state.turnState !== 'awaiting_gofish') return fail('No Go Fish response is pending');
    if (state.pending.targetId !== callerId) return fail('Only the asked player can send the asker fishing');
    resolveGoFish(state);
    return { ok: true };
  }

  /** Once every set is claimed, the player with the most sets wins. A tie goes to a guessing round. */
  function checkGameEnd(state) {
    if (state.status !== 'playing') return;
    let total = 0;
    let max = -1;
    let leaders = [];
    state.players.forEach((p) => {
      const n = p.books.length;
      total += n;
      if (n > max) { max = n; leaders = [p]; } else if (n === max) { leaders.push(p); }
    });
    if (total < state.setCount) return;

    if (leaders.length === 1) {
      state.status = 'finished';
      state.winnerId = leaders[0].id;
      state.pending = null;
      emit(state, { type: 'game_finished', winnerId: leaders[0].id });
    } else {
      state.status = 'tiebreak';
      state.pending = null;
      state.tiebreak = { ids: leaders.map((p) => p.id), deck: buildDeck(state.setCount), turnIndex: 0 };
      emit(state, { type: 'tiebreak_start', playerIds: state.tiebreak.ids.slice() });
    }
  }

  /** One tiebreak guess. A right guess against the next card from the pond wins the game. */
  function guess(state, playerId, fish) {
    if (state.status !== 'tiebreak') return fail('There is no tiebreak right now');
    const tb = state.tiebreak;
    if (tb.ids[tb.turnIndex] !== playerId) return fail('It is not your turn to guess');
    if (!isValidFish(fish, state.setCount)) return fail('Unknown fish type');

    if (tb.deck.length === 0) tb.deck = buildDeck(state.setCount);
    const drawn = tb.deck.pop();
    const matched = drawn === fish;
    emit(state, { type: 'tiebreak_guess', playerId, guess: fish, drawn, matched });

    if (matched) {
      state.status = 'finished';
      state.winnerId = playerId;
      emit(state, { type: 'game_finished', winnerId: playerId });
    } else {
      tb.turnIndex = (tb.turnIndex + 1) % tb.ids.length;
    }
    return { ok: true };
  }

  /** Whose move it is: { id, kind } where kind is 'ask' | 'respond' | 'guess', or null when over. */
  function currentActor(state) {
    if (state.status === 'playing') {
      if (state.turnState === 'awaiting_gofish') return { id: state.pending.targetId, kind: 'respond' };
      return { id: state.turnPlayerId, kind: 'ask' };
    }
    if (state.status === 'tiebreak') return { id: state.tiebreak.ids[state.tiebreak.turnIndex], kind: 'guess' };
    return null;
  }

  const api = {
    FISH, RULES, setCountFor, activeKeys, isValidFish, fishInfo, fishIndex, buildDeck, extractBooks,
    newGame, ask, goFish, guess, currentActor, playerById, startNextTurn,
  };
  root.GoFishEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
