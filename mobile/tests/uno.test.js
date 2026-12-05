/* Offline UNO checks. Run with: node mobile/tests/uno.test.js */
'use strict';

const assert = require('assert');
const path = require('path');
const base = path.join(__dirname, '..', 'www', 'offline', 'uno');
const Engine = require(path.join(base, 'engine.js'));
const Bots = require(path.join(base, 'bots.js'));
const Game = require(path.join(base, 'controller.js'));

const TOTAL_CARDS = 108; // 4 colours x (1 zero + 18 numbers + 6 actions) + 4 wild + 4 wild draw four

let failures = 0;
function check(ok, label) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label);
  if (!ok) failures++;
}

function cardsInPlay(round) {
  return round.drawPile.length + round.discardPile.length
    + Object.values(round.hands).reduce((n, h) => n + h.length, 0);
}

// 1) The deck matches the website: 108 cards, with the same breakdown.
{
  const deck = Engine.buildDeck();
  check(deck.length === TOTAL_CARDS, `deck has ${TOTAL_CARDS} cards (got ${deck.length})`);
  const zeros = deck.filter((c) => c.type === 'number' && c.value === 0).length;
  const wild4 = deck.filter((c) => c.type === 'wild4').length;
  check(zeros === 4 && wild4 === 4, 'deck has four 0s and four wild draw fours');
}

// 2) Card points match config/rules.xml.
{
  check(Engine.cardPoints({ type: 'number', value: 7 }) === 7, 'number card is worth its face value');
  check(Engine.cardPoints({ type: 'skip' }) === 10, 'skip is worth 10');
  check(Engine.cardPoints({ type: 'draw2' }) === 10, 'draw two is worth 10');
  check(Engine.cardPoints({ type: 'wild' }) === 50, 'wild is worth 50');
  check(Engine.cardPoints({ type: 'wild4' }) === 50, 'wild draw four is worth 50');
}

// 3) Computer choices are always legal for the hand they are given.
{
  let illegal = 0;
  for (let i = 0; i < 3000; i++) {
    const deck = Engine.shuffle(Engine.buildDeck());
    const ids = ['a', 'b'];
    const round = Engine.startRound(ids, 1);
    // Give 'a' a random hand from the deck so every combination gets exercised.
    round.hands.a = deck.slice(0, 1 + (i % 9));
    round.currentIndex = 0;
    for (const difficulty of Bots.DIFFICULTIES) {
      const choice = Bots.choose(round, 'a', difficulty);
      if (choice.action === 'play') {
        const card = round.hands.a.find((c) => c.id === choice.cardId);
        if (!card || !Engine.isPlayable(round, 'a', card)) illegal++;
        const needsColor = card && (card.type === 'wild' || card.type === 'wild4');
        if (needsColor && !Engine.RULES.colors.includes(choice.color)) illegal++;
      }
    }
  }
  check(illegal === 0, 'computer choices are always legal (3000 random hands x 3 difficulties)');
}

// 4) Full games: humans make random legal moves, bots play themselves. Cards are conserved after
// every move, every move is accepted by the rules, and each game ends with the lowest score winning.
const GAMES = 400;
let badCards = 0, badMoves = 0, stalled = 0, finished = 0, overallWrong = 0, scoreMismatch = 0;
const roundsPlayed = [];
for (let g = 0; g < GAMES; g++) {
  const botCount = 1 + (g % 3);
  const difficulties = ['easy', 'medium', 'hard'];
  const bots = [];
  for (let b = 0; b < botCount; b++) bots.push({ name: 'Bot ' + (b + 1), difficulty: difficulties[(g + b) % 3] });
  const game = Game.createGame({ humanName: 'You', bots, targetScore: 120 + (g % 4) * 60 });

  let steps = 0;
  let pointsAwarded = 0;
  let rounds = 0;
  let lastCounted = null;
  Game.startRound(game);
  rounds++;
  while (steps++ < 20000) {
    if (!game.round.roundActive) {
      // Count each finished round's points once, before deciding whether the game is over.
      if (game.roundResult && game.roundResult !== lastCounted) {
        game.roundResult.breakdown.forEach((r) => { pointsAwarded += r.pointsAdded; });
        lastCounted = game.roundResult;
      }
      if (game.finished) break;
      Game.startRound(game);
      rounds++;
      continue;
    }
    if (cardsInPlay(game.round) !== TOTAL_CARDS) badCards++;

    const sid = Game.currentPlayer(game);
    if (sid === null) { stalled++; break; }
    const bot = Game.botToMove(game);
    if (bot) {
      const res = Game.botStep(game);
      if (!res || !res.ok) badMoves++;
    } else {
      // Human: random legal play, sometimes a random draw or pass.
      const hand = game.round.hands[sid];
      const playable = hand.filter((c) => Engine.isPlayable(game.round, sid, c));
      if (game.round.drawnCardPendingId) {
        const drawn = hand.find((c) => c.id === game.round.drawnCardPendingId);
        const color = drawn && (drawn.type === 'wild' || drawn.type === 'wild4')
          ? Engine.RULES.colors[0] : null;
        const res = Math.random() < 0.5 && drawn
          ? Game.play(game, sid, drawn.id, color) : Game.pass(game, sid);
        if (!res.ok) badMoves++;
      } else if (playable.length) {
        const card = playable[Math.floor(Math.random() * playable.length)];
        const color = card.type === 'wild' || card.type === 'wild4' ? Engine.RULES.colors[0] : null;
        const res = Game.play(game, sid, card.id, color);
        if (!res.ok) badMoves++;
      } else {
        const res = Game.draw(game, sid);
        if (!res.ok) badMoves++;
      }
    }
  }

  if (game.finished) {
    finished++;
    let lowest = game.players[0];
    game.players.forEach((p) => { if (p.score < lowest.score) lowest = p; });
    if (game.overallWinnerId !== lowest.id) overallWrong++;
    const total = game.players.reduce((n, p) => n + p.score, 0);
    if (total !== pointsAwarded) scoreMismatch++;
  } else {
    stalled++;
  }
  roundsPlayed.push(rounds);
}

check(badCards === 0, `cards conserved after every move (${GAMES} games)`);
check(badMoves === 0, 'every move is accepted by the rules');
check(stalled === 0, 'every game finishes');
check(finished === GAMES, `every game reaches the target score (${finished}/${GAMES})`);
check(overallWrong === 0, 'the player with the lowest score wins the game');
check(scoreMismatch === 0, 'total player score equals the points from every round breakdown');
const avgRounds = roundsPlayed.reduce((a, b) => a + b, 0) / roundsPlayed.length;
console.log(`info  average rounds per game: ${avgRounds.toFixed(1)}`);

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
