/* Offline Kolshi (Yaniv) checks. Run with: node mobile/tests/kolshi.test.js */
'use strict';

const path = require('path');
const base = path.join(__dirname, '..', 'www', 'offline', 'kolshi');
const Engine = require(path.join(base, 'engine.js'));
const Bots = require(path.join(base, 'bots.js'));
const Game = require(path.join(base, 'controller.js'));

let failures = 0;
function check(ok, label) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label);
  if (!ok) failures++;
}

const RANK = { A: 1, J: 11, Q: 12, K: 13 };
/** Shorthand: 'S5' is five of spades, 'SK' king of spades, 'X1' a joker. */
function card(text) {
  const suit = text[0];
  if (suit === 'X') return { id: text, r: 0, s: 'X' };
  const rank = text.slice(1);
  const r = RANK[rank] || Number(rank);
  return { id: text, r, s: suit };
}
const cards = (list) => list.map(card);

// 1) Deck and card values match the website.
{
  const deck = Engine.buildDeck(1);
  check(deck.length === 54, 'one deck has 54 cards (52 + 2 jokers)');
  check(new Set(deck.map((x) => x.id)).size === 54, 'every card id is unique');
  check(Engine.buildDeck(2).length === 108, 'two decks have 108 cards');
  check(Engine.cardValue(card('SA')) === 1, 'an ace is worth 1');
  check(Engine.cardValue(card('S7')) === 7, 'a number card is worth its number');
  check(Engine.cardValue(card('SK')) === 10 && Engine.cardValue(card('SJ')) === 10, 'face cards are worth 10');
  check(Engine.cardValue(card('X1')) === 0, 'a joker is worth 0');
}

// 2) Valid combos: singles, sets, runs with jokers, and the rejects.
{
  check(Engine.validateCombo(cards(['S5'])) === 'single', 'one card is a single');
  check(Engine.validateCombo(cards(['S5', 'H5', 'D5'])) === 'set', 'three of a rank is a set');
  check(Engine.validateCombo(cards(['S5', 'H5', 'X1'])) === 'set', 'a joker completes a set');
  check(Engine.validateCombo(cards(['S5', 'S6', 'S7'])) === 'run', 'three in a suit in order is a run');
  check(Engine.validateCombo(cards(['S5', 'S7', 'X1'])) === 'run', 'a joker fills a gap in a run');
  check(Engine.validateCombo(cards(['S5', 'H6', 'S7'])) === false, 'mixed suits are not a run');
  check(Engine.validateCombo(cards(['S5', 'S6'])) === false, 'two cards in a suit are not a run');
  check(Engine.validateCombo(cards(['SK', 'SA', 'S2'])) === false, 'a run cannot wrap past the king');
  check(Engine.validateCombo(cards(['S5', 'H6'])) === false, 'two different cards are not a combo');
}

// 3) A new game: five cards each, and all 54 cards accounted for.
function totalCards(s) {
  const inHands = s.players.reduce((n, p) => n + p.hand.length, 0);
  return inHands + s.drawPile.length + s.discardPile.length + s.currentThrow.length + s.pendingThrow.length;
}
{
  const game = Game.createGame({ humanName: 'You', bots: [{ name: 'Bot 1', difficulty: 'easy' }, { name: 'Bot 2', difficulty: 'hard' }] });
  const s = game.state;
  check(s.players.every((p) => p.hand.length === 5), 'every player is dealt five cards');
  check(s.currentThrow.length === 1, 'one starter card is face up on the table');
  check(totalCards(s) === 54, 'a new round accounts for all 54 cards');
  check(s.roundNumber === 1 && s.status === 'playing', 'round 1 is in progress');
}

// 4) Throw then draw ends the turn, and the table pile moves on.
{
  const game = Game.createGame({ humanName: 'You', bots: [{ name: 'Bot 1', difficulty: 'easy' }] });
  const s = game.state;
  s.turnId = 'you';
  s.players[0].hand = cards(['S5', 'H5', 'D9', 'C2', 'SK']);
  s.players[1].hand = cards(['S3', 'S4', 'S8', 'H8', 'D8']);
  s.drawPile = cards(['H1', 'H2', 'H3']);
  const before = totalCards(s);
  check(!Game.humanThrow(game, ['S5', 'H6']).ok, 'two different cards are refused as a throw');
  check(s.players[0].hand.length === 5 && !s.awaitingDraw, 'a refused throw changes nothing');
  check(Game.humanThrow(game, ['D9']).ok, 'a single card can be thrown');
  check(!Game.humanThrow(game, ['S5']).ok, 'a second throw in the same turn is refused');
  check(s.players[0].hand.length === 4 && s.pendingThrow.length === 1, 'the thrown card leaves the hand and is held back');
  check(!Game.humanDraw(game, 'table', 'nope').ok, 'drawing a card no longer on the table is refused');
  check(Game.humanDraw(game, 'stock').ok, 'drawing from the stock is accepted');
  check(s.players[0].hand.length === 5, 'the drawn card joins the hand');
  check(s.currentThrow.length === 1 && s.currentThrow[0].id === 'D9', 'the thrown card becomes the table');
  check(s.turnId === 'bot1', 'the turn passes to the next player');
  check(totalCards(s) === before, 'cards are conserved after a throw and draw');
}

// 5) Calling: a hand under 11 calls, and a later draw that keeps it under 11 lets the player show.
{
  const game = Game.createGame({ humanName: 'You', bots: [{ name: 'Bot 1', difficulty: 'easy' }] });
  const s = game.state;
  s.turnId = 'you';
  s.players[0].hand = cards(['S2', 'H2']);      // total 4 after a throw of one card and a draw
  s.players[0].hasCalled = false;
  s.players[1].hand = cards(['S9', 'H9', 'D9', 'C9']);
  s.drawPile = cards(['S3']);
  Game.humanThrow(game, ['S2']);
  Game.humanDraw(game, 'stock');
  check(s.players[0].hasCalled === true, 'a hand under 11 calls');
  check(s.turnId === 'bot1' && !s.awaitingShow, 'the turn passes when the call is made');

  s.turnId = 'you';
  s.players[0].hand = cards(['S2', 'H2']);
  s.players[0].hasCalled = true;
  s.drawPile = cards(['S3']);
  Game.humanThrow(game, ['S2']);
  Game.humanDraw(game, 'stock');
  check(s.awaitingShow === true, 'a called player under 11 is asked whether to show');
}

// 6) Showing: the lowest hand wins; the caller who is not lowest takes the Asaf penalty.
{
  const game = Game.createGame({ humanName: 'You', bots: [{ name: 'Bot 1', difficulty: 'easy' }, { name: 'Bot 2', difficulty: 'easy' }] });
  const s = game.state;
  s.players[0].hand = cards(['S2', 'H2']);           // 4, called
  s.players[0].hasCalled = true;
  s.players[1].hand = cards(['S7']);                 // 7, higher than the caller's 4
  s.players[2].hand = cards(['S9', 'H8']);           // 17
  s.players.forEach((p) => { p.score = 0; });
  s.turnId = 'you';
  s.awaitingShow = true;
  Engine.show(s, 'you');
  check(s.players[0].score === 0 && s.status === 'round_end', 'a clean show: the caller scores nothing and the round ends');
  check(s.players[1].score === 7 && s.players[2].score === 17, 'the other hands score their totals');

  const asaf = Game.createGame({ humanName: 'You', bots: [{ name: 'Bot 1', difficulty: 'easy' }, { name: 'Bot 2', difficulty: 'easy' }] }).state;
  asaf.players[0].hand = cards(['S4', 'H5']);        // 9, called
  asaf.players[0].hasCalled = true;
  asaf.players[1].hand = cards(['S3']);              // 3, lower than the caller
  asaf.players[2].hand = cards(['S9', 'H8']);
  asaf.players.forEach((p) => { p.score = 0; });
  asaf.turnId = 'you';
  asaf.awaitingShow = true;
  Engine.show(asaf, 'you');
  check(asaf.players[0].score === 9 + 30, 'an Asaf: the caller takes their hand total plus 30');
  check(asaf.lastResult.asaf === true, 'the result is marked as an Asaf');
}

// 6b) A called bot above its show threshold passes a few times, then shows so the round can end.
{
  const game = Game.createGame({ humanName: 'You', bots: [{ name: 'Bot 1', difficulty: 'medium' }, { name: 'Bot 2', difficulty: 'easy' }] });
  const s = game.state;
  const bot = Engine.playerById(s, 'bot1');
  bot.hand = cards(['S5', 'H4']);                    // 9: called, but above the medium bot's show threshold of 5
  bot.hasCalled = true;
  s.players.find((p) => p.id === 'you').hand = cards(['S9', 'H8', 'D7', 'C6', 'SK']);
  s.players[2].hand = cards(['S3', 'H3', 'D3', 'C3', 'S2']);
  // Each pass ends that decision, so set the same decision up again for the bot.
  let passes = 0;
  for (let i = 0; i < Bots.PATIENCE + 1; i++) {
    s.turnId = 'bot1';
    s.awaitingShow = true;
    Game.botStep(game);
    if (s.status === 'round_end') break;
    passes++;
  }
  check(passes === Bots.PATIENCE, `the bot passes ${Bots.PATIENCE} times before it shows (passed ${passes})`);
  check(s.status === 'round_end' && s.lastResult.callerId === 'bot1', 'then it shows, so the round can end');
}

// 7) Score 100 resets to 50, and 200 resets to 100 (as on the website); above 200 is out.
{
  const s = Engine.newGame(['a', 'b']);
  s.players[0].score = 90;
  s.players[0].hand = cards(['S2', 'H2']);      // 4, called, clean show scores 0
  s.players[0].hasCalled = true;
  s.players[1].hand = cards(['S5', 'H5']);      // 10 points -> 100 total, resets to 50
  s.players[1].score = 90;
  s.turnId = 'a';
  s.awaitingShow = true;
  Engine.show(s, 'a');
  check(s.players[1].score === 50, 'a score of exactly 100 resets to 50');
  check(s.players[0].score === 90, 'the caller keeps their score on a clean show');
}
{
  const s = Engine.newGame(['a', 'b']);
  s.players[0].score = 190;
  s.players[0].hand = cards(['S2', 'H2']);
  s.players[0].hasCalled = true;
  s.players[1].hand = cards(['S5', 'H5', 'D5']);  // 15
  s.players[1].score = 190;
  s.turnId = 'a';
  s.awaitingShow = true;
  Engine.show(s, 'a');
  check(s.players[1].eliminated === true && s.status === 'finished' && s.winnerId === 'a', 'going over 200 eliminates, and the last player standing wins');
}

// 8) Random games with the real bot code: cards are never lost and every game finishes.
{
  const GAMES = 300;
  const STEP_CAP = 20000; // games can run long: nothing forces a show, the same as on the website
  let conserved = true;
  let rejected = 0;
  let stalled = 0;
  let finished = 0;
  let steps = 0;
  let rounds = 0;

  for (let g = 0; g < GAMES; g++) {
    const bots = [];
    for (let b = 0; b < 1 + (g % 3); b++) bots.push({ name: 'Bot ' + (b + 1), difficulty: Bots.DIFFICULTIES[(g + b) % 3] });
    const game = Game.createGame({ humanName: 'You', bots });
    const s = game.state;
    let n = 0;
    while (s.status !== 'finished' && n < STEP_CAP) {
      n++;
      steps++;
      if (s.status === 'round_end') {
        Game.nextRound(game);
        rounds++;
        continue;
      }
      const actor = Engine.currentActor(s);
      if (!actor) break;
      if (actor.id !== 'you') {
        const res = Game.botStep(game);
        if (!res || !res.ok) rejected++;
      } else if (actor.kind === 'decide') {
        // The human shows whenever the rules allow it.
        const me = Engine.playerById(s, 'you');
        const res = me.hasCalled && Engine.handValue(me.hand) < 11
          ? Game.humanShow(game) : Game.humanPassShow(game);
        if (!res.ok) rejected++;
      } else if (actor.kind === 'draw') {
        // The human takes the table card when it is cheap, otherwise from the stock.
        const pick = s.currentThrow.slice().sort((a, b) => Engine.cardValue(a) - Engine.cardValue(b))[0];
        const res = pick && Engine.cardValue(pick) <= 3
          ? Game.humanDraw(game, 'table', pick.id) : Game.humanDraw(game, 'stock');
        if (!res.ok) rejected++;
      } else {
        // The human throws the highest single card, shedding the most points.
        const me = Engine.playerById(s, 'you');
        if (me.hand.length === 0) { stalled++; break; }
        const high = me.hand.reduce((b, c) => (Engine.cardValue(c) > Engine.cardValue(b) ? c : b));
        const res = Game.humanThrow(game, [high.id]);
        if (!res.ok) rejected++;
      }
      if (totalCards(s) !== 54 && s.status === 'playing') conserved = false;
    }
    if (s.status === 'finished') finished++;
  }

  check(conserved, 'all 54 cards are accounted for after every move in every game');
  check(rejected === 0, `every move was legal and accepted (${rejected} rejected)`);
  check(stalled === 0, 'no player is ever stuck with no cards to throw');
  check(finished === GAMES, `all ${GAMES} games finish (${finished} finished)`);
  console.log(`      average steps per game: ${(steps / GAMES).toFixed(1)}, rounds played: ${rounds}`);
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
