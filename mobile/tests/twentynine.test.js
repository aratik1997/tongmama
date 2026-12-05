/* Offline 29 checks. Run with: node mobile/tests/twentynine.test.js */
'use strict';

const path = require('path');
const base = path.join(__dirname, '..', 'www', 'offline', 'twentynine');
const Engine = require(path.join(base, 'engine.js'));
const Bots = require(path.join(base, 'bots.js'));
const Game = require(path.join(base, 'controller.js'));

let failures = 0;
function check(ok, label) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label);
  if (!ok) failures++;
}

/** Cards in play: in hands, on the table, in tricks, or still in the pond. */
function cardsInPlay(s) {
  const inHands = Object.values(s.hands).reduce((n, h) => n + h.length, 0);
  const inTricks = s.trickHistory.reduce((n, t) => n + t.cards.length, 0);
  return inHands + s.tableCards.length + inTricks + s.deck.length;
}

// 1) Deck, points and trick winners match Cards.php.
{
  const deck = Engine.fullDeck();
  check(deck.length === 32, 'the deck has 32 cards');
  check(deck.reduce((n, c) => n + Engine.pointValue(c), 0) === 28, 'the deck is worth 28 points');
  // Lead spades, trump hearts revealed: a heart beats the spades.
  check(Engine.trickWinnerIndex([{ seat: 0, card: 'SJ' }, { seat: 1, card: 'H7' }], 'S', 'H') === 1,
    'a trump beats the led suit');
  check(Engine.trickWinnerIndex([{ seat: 0, card: 'SJ' }, { seat: 1, card: 'H7' }], 'S', null) === 0,
    'with trump hidden, an off-suit card cannot win');
  check(Engine.trickWinnerIndex([{ seat: 0, card: 'S8' }, { seat: 1, card: 'SJ' }, { seat: 2, card: 'S10' }], 'S', null) === 1,
    'the jack is the highest card in the suit');
}

// 2) Dealing: four players deal four then four; three players deal eight each from a 24-card pond.
{
  const four = Engine.startRound('4p', null);
  check(Object.values(four.hands).every((h) => h.length === 4), '4-player games deal four cards to each seat first');
  check(four.deck.length === 16 && cardsInPlay(four) === 32, 'the other 16 cards wait in the pond');
  check(four.turnSeat === 1 && four.dealerSeat === 0, 'seat 0 deals, and seat 1 bids first');
  const three = Engine.startRound('3p', null);
  check(Object.values(three.hands).every((h) => h.length === 8), '3-player games deal eight cards to each seat');
  check(three.deck.length === 0 && cardsInPlay(three) === 24, 'three players use 24 cards (8 are removed at random)');
}

// 3) Bidding: a forced bid when everyone passes, a bid that stands, and the rules around it.
{
  const s = Engine.startRound('4p', null);
  check(!Engine.passBid(s, 2).ok, 'a seat cannot act out of turn');
  check(!Engine.placeBid(s, 1, 15).ok, 'a bid below the minimum is refused');
  check(!Engine.placeBid(s, 1, 29).ok, 'a bid above the maximum is refused');
  check(Engine.placeBid(s, 1, 17).ok && s.highestBid === 17 && s.bidderSeat === 1, 'a bid of 17 is accepted');
  check(!Engine.placeBid(s, 2, 17).ok, 'a bid must beat the highest bid');
  Engine.passBid(s, 2);
  Engine.passBid(s, 3);
  Engine.passBid(s, 0);
  check(s.phase === 'trump_select' && s.bidderSeat === 1, 'when everyone else passes, the bid stands and the bidder chooses trump');

  const f = Engine.startRound('4p', null);
  ['1', '2', '3', '0'].forEach((seat) => Engine.passBid(f, Number(seat)));
  check(f.bidderSeat === f.dealerSeat && f.highestBid === 16 && f.phase === 'trump_select',
    'when everyone passes, the dealer is forced to bid 16');
}

// 4) Trump, then proceed: only the bidder can choose, and the second batch is dealt on proceed.
{
  const s = Engine.startRound('4p', null);
  Engine.placeBid(s, 1, 16);
  ['2', '3', '0'].forEach((seat) => Engine.passBid(s, Number(seat)));
  check(!Engine.selectTrump(s, 2, 'H').ok, 'only the bidder can choose trump');
  // A fixed deal where each partnership holds a heart, so the round is not voided at random.
  s.hands = { 0: ['H7', 'S7', 'S8', 'S9'], 1: ['H8', 'C7', 'C8', 'C9'], 2: ['SJ', 'DA', 'D7', 'D8'], 3: ['SK', 'DK', 'D9', 'D10'] };
  s.deck = Engine.fullDeck().filter((c) => !Object.values(s.hands).flat().includes(c));
  check(Engine.selectTrump(s, 1, 'H').ok && s.trumpSuit === 'H', 'the bidder chooses trump');
  check(!Engine.proceedToPlay(s, 2).ok, 'only the bidder can proceed');
  check(Engine.proceedToPlay(s, 1).ok, 'the bidder proceeds to play');
  check(s.phase === 'playing' && Object.values(s.hands).every((h) => h.length === 8), 'play starts with eight cards each');
  check(s.deck.length === 0 && s.trickNo === 1 && s.turnSeat === 1, 'the first trick is led by the seat after the dealer');
}

// 5) Following suit: a player who has the led suit must play it.
{
  const s = Engine.startRound('4p', null);
  s.phase = 'playing';
  s.trumpSuit = 'H';
  s.trickNo = 1;
  s.turnSeat = 1;
  s.hands = { 0: ['SA', 'C8', 'D7', 'H9'], 1: ['S7', 'C9', 'D8', 'H10'], 2: ['SK', 'C7', 'D9', 'H7'], 3: ['S8', 'C10', 'D10', 'H8'] };
  s.deck = [];
  s.tableCards = [];
  check(Engine.playCard(s, 1, 'S7').ok, 'the leader plays a spade');
  check(!Engine.playCard(s, 2, 'H7').ok, 'a follower holding spades must play a spade, not a heart');
  check(!Engine.playCard(s, 2, 'C7').ok, 'a follower with spades cannot play a club instead');
  check(Engine.playCard(s, 2, 'SK').ok, 'the follower plays a spade');
  check(Engine.playCard(s, 3, 'S8').ok, 'the next follower plays a spade');
  check(!Engine.playCard(s, 0, 'C8').ok, 'seat 0 has a spade, so a club is refused');
  check(Engine.playCard(s, 0, 'SA').ok, 'seat 0 plays the ace of spades');
  check(s.trickHistory.length === 1 && s.trickHistory[0].winner === 0 && s.trickHistory[0].points === 1,
    'the ace of spades wins the trick and collects its one point');
  check(s.turnSeat === 0, 'the trick winner leads the next trick');
}

// 6) Marks scoring: a made bid scores +1 to each partner, a missed bid -1.
{
  const s = Engine.startRound('4p', null);
  s.phase = 'playing';
  s.bidderSeat = 1;
  s.highestBid = 16;
  s.trumpSuit = 'S';
  s.trumpRevealed = true;
  s.points = { 0: 2, 1: 20, 2: 3, 3: 3 };
  s.tableCards = [];
  s.trickHistory = [];
  s.hands = { 0: [], 1: [], 2: [], 3: [] };
  s.trickNo = 8;
  s.trickHistory = Array.from({ length: 7 }, (_, i) => ({ trickNo: i + 1, cards: [], winner: 0, points: 0 }));
  s.hands = { 0: ['C7'], 1: ['C8'], 2: ['C9'], 3: ['D7'] };
  s.turnSeat = 0;
  Engine.playCard(s, 0, 'C7');
  Engine.playCard(s, 1, 'C8');
  Engine.playCard(s, 2, 'C9');
  Engine.playCard(s, 3, 'D7');
  check(s.phase === 'round_end' || s.phase === 'match_over', 'the last trick ends the round');
  check(s.lastResult.success === true && s.scores[1] === 1 && s.scores[3] === 1, 'the bidding team that made 16 scores one mark each');
  check(s.scores[0] === 0 && s.scores[2] === 0, 'the other team scores nothing');
}

// 7) Random matches with the real bot code: cards are never lost, points add to 28 each round, and every match ends.
/** Checks a finished round against the rules: 28 points, and a made bid matches the success flag. */
function auditRound(s, variant, stats) {
  stats.rounds++;
  const pts = Object.values(s.points).reduce((a, b) => a + b, 0);
  if (pts !== 28) stats.points = false;
  const bidder = s.bidderSeat;
  let got;
  if (variant === '4p') {
    got = [0, 1].map((t) => Object.keys(s.points).filter((x) => Engine.teamOf('4p', Number(x)) === t)
      .reduce((n, x) => n + s.points[x], 0))[Engine.teamOf('4p', bidder)];
  } else {
    got = s.points[bidder];
  }
  if ((got >= s.lastResult.bidValue) !== s.lastResult.success) stats.result = false;
}

function playMatch(variant, roundLimit, stats) {
  const bots = variant === '3p'
    ? [{ name: 'Bot 1', difficulty: 'easy' }, { name: 'Bot 2', difficulty: 'hard' }]
    : [{ name: 'Bot 1', difficulty: Bots.DIFFICULTIES[stats.n % 3] }, { name: 'Bot 2', difficulty: Bots.DIFFICULTIES[(stats.n + 1) % 3] }, { name: 'Bot 3', difficulty: Bots.DIFFICULTIES[(stats.n + 2) % 3] }];
  const game = Game.createGame({ humanName: 'You', bots, variant, roundLimit });
  const total = variant === '3p' ? 24 : 32;
  let steps = 0;
  let audited = null;
  while (steps < 20000) {
    steps++;
    const s = game.state; // a new round replaces the state object, so read it each time
    if ((s.phase === 'round_end' || s.phase === 'match_over') && audited !== s) {
      audited = s;
      auditRound(s, variant, stats);
      if (s.phase === 'match_over') break;
      Game.nextRound(game);
      continue;
    }
    const actor = Engine.currentActor(s);
    if (!actor) { stats.stalls++; break; }
    const seat = actor.seat;
    const player = Game.playerBySeat(game, seat);
    let res;
    if (player.isBot) {
      res = Game.botStep(game);
    } else if (actor.kind === 'bid') {
      const min = s.highestBid !== null ? s.highestBid + 1 : Engine.RULES.minBid;
      res = Math.random() < 0.7 && min <= Engine.RULES.maxBid
        ? Game.human.bid(game, min + Math.floor(Math.random() * Math.min(4, Engine.RULES.maxBid - min + 1)))
        : Game.human.pass(game);
    } else if (actor.kind === 'trump') {
      res = Game.human.trump(game, Engine.SUITS[Math.floor(Math.random() * 4)]);
    } else if (actor.kind === 'proceed') {
      if (Math.random() < 0.2 && s.trumpRevealed === false) Game.human.reveal(game);
      res = Game.human.proceed(game);
    } else {
      if (Math.random() < 0.05 && !s.trumpRevealed) Game.human.reveal(game);
      const legal = Engine.legalCards(s, 0);
      res = Game.human.play(game, legal[Math.floor(Math.random() * legal.length)]);
    }
    if (res && !res.ok) stats.rejected++;
    if (s.phase === 'playing' && cardsInPlay(s) !== total) stats.conserved = false;
    stats.moves++;
  }
  const fin = game.state;
  if (fin.phase === 'match_over') stats.finished++;
  if (variant === '4p' && fin.phase === 'match_over') {
    // The winning team has reached the target, or the other team has fallen to minus the target.
    const t = fin.winnerTeam;
    const won = fin.scores[t] >= Engine.RULES.targetMarks || fin.scores[1 - t] <= -Engine.RULES.targetMarks;
    if (!won) stats.winner = false;
  }
  if (variant === '3p' && fin.phase === 'match_over') {
    const top = Math.max(...fin.scores);
    const leaders = fin.scores.filter((v) => v === top).length;
    if (leaders === 1 && fin.scores[fin.winnerSeat] !== top) stats.winner = false;
    if (leaders > 1 && fin.winnerSeat !== null) stats.winner = false;
  }
}

{
  const stats = { n: 0, finished: 0, rejected: 0, stalls: 0, moves: 0, rounds: 0, conserved: true, points: true, result: true, winner: true };
  for (let i = 0; i < 300; i++) { stats.n = i; playMatch('4p', 0, stats); }
  check(stats.finished === 300, `all 300 four-player matches finish (${stats.finished} finished)`);
  check(stats.rejected === 0 && stats.stalls === 0, `every move was legal and nothing stalled (${stats.rejected} rejected, ${stats.stalls} stalls)`);
  check(stats.conserved, 'every card is accounted for during play');
  check(stats.points, 'every round scores exactly 28 card points');
  check(stats.result, 'a bid is made when the partnership reaches the bid, and missed otherwise');
  check(stats.winner, 'the first team to the target marks wins the match');
  console.log(`      four-player: ${stats.moves} moves, ${stats.rounds} rounds`);
}
{
  const stats = { n: 0, finished: 0, rejected: 0, stalls: 0, moves: 0, rounds: 0, conserved: true, points: true, result: true, winner: true };
  for (let i = 0; i < 100; i++) { stats.n = i; playMatch('3p', 4, stats); }
  check(stats.finished === 100, `all 100 three-player matches finish at the round limit (${stats.finished} finished)`);
  check(stats.rejected === 0 && stats.stalls === 0, `three-player moves are legal and nothing stalls (${stats.rejected} rejected, ${stats.stalls} stalls)`);
  check(stats.conserved, 'three-player cards are all accounted for during play');
  check(stats.winner, 'the leader on points wins a limited match');
  console.log(`      three-player: ${stats.moves} moves, ${stats.rounds} rounds`);
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
