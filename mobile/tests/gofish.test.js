/* Offline Go Fish checks. Run with: node mobile/tests/gofish.test.js */
'use strict';

const path = require('path');
const base = path.join(__dirname, '..', 'www', 'offline', 'gofish');
const Engine = require(path.join(base, 'engine.js'));
const Bots = require(path.join(base, 'bots.js'));
const Game = require(path.join(base, 'controller.js'));

const TOTAL_CARDS = 52; // 13 fish x 4 copies in a 2-6 player game

let failures = 0;
function check(ok, label) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label);
  if (!ok) failures++;
}

/** Every card is in a hand, the pond, or a book. Nothing is lost or copied. */
function cardsAccounted(state) {
  const inHands = state.players.reduce((n, p) => n + p.hand.length, 0);
  const inBooks = state.players.reduce((n, p) => n + p.books.length * 4, 0);
  return inHands + state.deck.length + inBooks;
}

/** No player holds four of a kind in hand (those must already be books). */
function noHiddenSets(state) {
  return state.players.every((p) => {
    const counts = {};
    p.hand.forEach((f) => { counts[f] = (counts[f] || 0) + 1; });
    return Object.values(counts).every((n) => n < 4);
  });
}

// 1) The fish list and deck match the website.
{
  check(Engine.FISH.length === 21, 'there are 21 fish types');
  check(Engine.activeKeys(13).length === 13, 'a 2-6 player game uses 13 fish');
  check(Engine.setCountFor(2) === 13 && Engine.setCountFor(6) === 13, '2-6 players use 13 sets');
  check(Engine.setCountFor(7) === 15 && Engine.setCountFor(10) === 21, '7-10 players use more sets (matches fish_set_count_for)');
  const deck = Engine.buildDeck(13);
  check(deck.length === TOTAL_CARDS, `deck has ${TOTAL_CARDS} cards (got ${deck.length})`);
  check(deck.filter((f) => f === 'crab').length === 4, 'each fish has four copies');
}

// 2) extractBooks removes complete sets and nothing else.
{
  const r = Engine.extractBooks(['crab', 'crab', 'crab', 'crab', 'shark', 'shark']);
  check(r.sets.length === 1 && r.sets[0] === 'crab', 'four crabs form a book');
  check(r.hand.length === 2 && r.hand.every((f) => f === 'shark'), 'the rest of the hand is kept');
}

// 3) A deal gives five cards each, and the 52 cards are all accounted for.
{
  const game = Game.createGame({ humanName: 'You', bots: [{ name: 'Bot 1', difficulty: 'easy' }, { name: 'Bot 2', difficulty: 'hard' }] });
  const s = game.state;
  check(s.players.length === 3, 'a game has the human and two bots');
  check(s.players.every((p) => p.hand.length + p.books.length * 4 === 5), 'every player is dealt exactly five cards');
  check(cardsAccounted(s) === TOTAL_CARDS, 'a fresh deal accounts for all 52 cards');
  check(s.turnPlayerId === 'you' && s.turnState === 'awaiting_ask', 'the first player asks first');
}

// 4) A catch hands over every copy, and the asker keeps the turn.
{
  const s = Engine.newGame(['a', 'b'], 13);
  s.players[0].hand = ['crab', 'shark', 'whale', 'duck', 'frog'];
  s.players[0].books = [];
  s.players[1].hand = ['crab', 'crab', 'swan', 'otter', 'seal'];
  s.players[1].books = [];
  s.deck = ['snail', 'snail', 'snail', 'snail', 'snail', 'snail'];
  const before = cardsAccounted(s);
  const res = Engine.ask(s, 'a', 'b', 'crab');
  check(res.ok, 'a valid ask is accepted');
  check(s.players[0].hand.filter((f) => f === 'crab').length === 3, 'the asker gets both crabs from the target');
  check(s.players[1].hand.every((f) => f !== 'crab') && s.players[1].hand.length === 3, 'the target keeps the other three cards');
  check(s.turnPlayerId === 'a' && s.turnState === 'awaiting_ask', 'the asker keeps the turn after a catch');
  check(cardsAccounted(s) === before, 'cards are conserved after a catch');
}

// 5) Asking without the fish, out of turn, or for yourself is refused.
{
  const s = Engine.newGame(['a', 'b'], 13);
  s.players[0].hand = ['crab', 'shark', 'whale', 'duck', 'frog'];
  s.players[1].hand = ['swan', 'otter', 'seal', 'lobster', 'starfish'];
  s.deck = [];
  check(!Engine.ask(s, 'a', 'b', 'swan').ok, 'you cannot ask for a fish you do not hold');
  check(!Engine.ask(s, 'b', 'a', 'swan').ok, 'you cannot ask out of turn');
  check(!Engine.ask(s, 'a', 'a', 'crab').ok, 'you cannot ask yourself');
  check(!Engine.ask(s, 'a', 'b', 'nope').ok, 'an unknown fish is refused');
}

// 6) A miss sends the asker fishing: the target confirms it, and the asker draws one card.
{
  const s = Engine.newGame(['a', 'b', 'c'], 13);
  s.players[0].hand = ['crab', 'shark', 'whale', 'duck', 'frog'];
  s.players[0].books = [];
  s.players[1].hand = ['swan', 'otter', 'seal', 'lobster', 'starfish'];
  s.players[1].books = [];
  s.players[2].hand = ['penguin', 'snail', 'crocodile', 'octopus', 'squid'];
  s.players[2].books = [];
  s.deck = ['snail', 'snail', 'snail', 'snail', 'snail', 'snail'];
  const before = cardsAccounted(s);
  Engine.ask(s, 'a', 'b', 'crab');
  check(s.turnState === 'awaiting_gofish', 'a miss waits for the target to send the asker fishing');
  check(!Engine.goFish(s, 'c').ok, 'someone other than the target cannot send the asker fishing');
  check(Engine.goFish(s, 'b').ok, 'the target sends the asker fishing');
  check(s.players[0].hand.length === 6, 'the asker draws one card from the pond');
  check(s.turnPlayerId === 'b' && s.turnState === 'awaiting_ask', 'the turn passes to the next seat after a go-fish');
  check(cardsAccounted(s) === before, 'cards are conserved after a go fish');
}

// 7) An empty hand refills from the pond; with an empty pond the player is skipped.
{
  const s = Engine.newGame(['a', 'b'], 13);
  s.players[0].hand = [];
  s.players[0].books = ['crab', 'shark', 'whale', 'duck', 'frog', 'swan', 'otter'];
  s.players[1].hand = ['seal'];
  s.players[1].books = [];
  s.deck = ['snail', 'crab', 'shark', 'whale', 'duck', 'frog', 'swan'];
  Engine.startNextTurn(s, 'a');
  check(s.players[0].hand.length === 5 && s.deck.length === 2, 'an empty hand refills five cards from the pond');

  const t = Engine.newGame(['a', 'b'], 13);
  t.players[0].hand = [];
  t.players[1].hand = ['seal'];
  t.deck = [];
  Engine.startNextTurn(t, 'a');
  check(t.turnPlayerId === 'b', 'with an empty pond, the player with cards gets the turn');
}

// 8) A tiebreak: leaders take turns guessing, a wrong guess passes the turn, and a right one wins.
{
  const s = Engine.newGame(['a', 'b'], 13);
  s.status = 'tiebreak';
  // Pops come off the end, so the cards are drawn: lobster, crab, shrimp, whale, snail.
  s.tiebreak = { ids: ['a', 'b'], deck: ['snail', 'whale', 'shrimp', 'crab', 'lobster'], turnIndex: 0 };
  check(!Engine.guess(s, 'b', 'lobster').ok, 'the second leader cannot guess first');
  check(Engine.guess(s, 'a', 'crab').ok, 'the first leader guesses');
  check(s.status === 'tiebreak' && s.tiebreak.turnIndex === 1, 'a wrong guess passes the turn to the next leader');
  Engine.guess(s, 'b', 'shark'); // drawn: crab, wrong
  check(s.status === 'tiebreak' && s.tiebreak.turnIndex === 0, 'the turn comes back round');
  Engine.guess(s, 'a', 'whale'); // drawn: shrimp, wrong
  check(s.status === 'tiebreak' && s.tiebreak.turnIndex === 1, 'the turn moves on again');
  Engine.guess(s, 'b', 'whale'); // drawn: whale, right
  check(s.status === 'finished' && s.winnerId === 'b', 'a right guess wins the tiebreak');
}

// 9) Tied leaders start a tiebreak. Three players: 5 + 5 + 3 books, with the last set taken by a catch.
{
  const s = Engine.newGame(['a', 'b', 'c'], 13);
  s.players[0].books = ['shrimp', 'octopus', 'squid', 'jellyfish'];
  s.players[0].hand = ['crab', 'crab', 'crab'];
  s.players[1].books = ['pufferfish', 'clownfish', 'dolphin', 'turtle', 'seal'];
  s.players[1].hand = ['crab'];
  s.players[2].books = ['lobster', 'starfish', 'penguin'];
  s.players[2].hand = [];
  s.deck = [];
  const res = Engine.ask(s, 'a', 'b', 'crab');
  check(res.ok, 'the ask that takes the last set is accepted');
  check(s.status === 'tiebreak', 'tied leaders start a tiebreak');
  check(s.events.some((e) => e.type === 'tiebreak_start'), 'a tiebreak_start event is recorded');
  check(s.tiebreak.ids.join(',') === 'a,b', 'the two leaders are the tiebreak players');
}

// 10) Random games with the real bot code: invariants hold after every move and every game ends.
{
  const GAMES = 300;
  const STEP_CAP = 4000;
  let stalled = 0;
  let rejected = 0;
  let movesTotal = 0;
  let tiebreaks = 0;
  let conserved = true;
  let hiddenSet = true;
  let finishedAll = true;
  let winnerHasMost = true;

  for (let g = 0; g < GAMES; g++) {
    const bots = [
      { name: 'Bot 1', difficulty: Bots.DIFFICULTIES[g % 3] },
      { name: 'Bot 2', difficulty: Bots.DIFFICULTIES[(g + 1) % 3] },
    ];
    if (g % 2 === 0) bots.push({ name: 'Bot 3', difficulty: Bots.DIFFICULTIES[(g + 2) % 3] });
    const game = Game.createGame({ humanName: 'You', bots });
    const s = game.state;

    let steps = 0;
    let sawTiebreak = false;
    while (s.status !== 'finished' && steps < STEP_CAP) {
      steps++;
      if (s.status === 'tiebreak') sawTiebreak = true;
      const actor = Engine.currentActor(s);
      if (!actor) break;

      if (actor.id !== 'you') {
        // A computer player: the controller plays its move the same way the page does.
        const res = Game.botStep(game);
        if (!res || !res.ok) rejected++;
      } else if (actor.kind === 'ask') {
        // The human: a random fish from their hand, asked of a random opponent.
        const me = Engine.playerById(s, 'you');
        if (me.hand.length === 0) { stalled++; break; }
        const fish = me.hand[Math.floor(Math.random() * me.hand.length)];
        const others = s.players.filter((p) => p.id !== 'you');
        const target = others[Math.floor(Math.random() * others.length)];
        const res = Game.humanAsk(game, target.id, fish);
        if (!res.ok) rejected++;
      } else if (actor.kind === 'respond') {
        const res = Game.humanGoFish(game);
        if (!res.ok) rejected++;
      } else {
        const res = Game.humanGuess(game, Bots.chooseGuess(s.setCount));
        if (!res.ok) rejected++;
      }
      movesTotal++;

      if (cardsAccounted(s) !== TOTAL_CARDS) conserved = false;
      if (!noHiddenSets(s)) hiddenSet = false;
    }

    if (s.status !== 'finished') { finishedAll = false; continue; }
    if (sawTiebreak) tiebreaks++;
    else {
      const winner = Engine.playerById(s, s.winnerId);
      const most = Math.max(...s.players.map((p) => p.books.length));
      if (winner.books.length !== most) winnerHasMost = false;
    }
  }

  check(conserved, 'every card is accounted for after every move in every game');
  check(hiddenSet, 'no hand ever holds a complete set');
  check(rejected === 0, `every move was legal and accepted (${rejected} rejected)`);
  check(stalled === 0, 'no player is ever stuck with no cards and an empty pond');
  check(finishedAll, `all ${GAMES} games finish`);
  check(winnerHasMost, 'a player who wins without a tiebreak has the most books');
  check(tiebreaks > 0, `tiebreaks happen and finish (${tiebreaks} of ${GAMES} games)`);
  console.log(`      average moves per game: ${(movesTotal / GAMES).toFixed(1)}`);
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
