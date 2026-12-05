/* Offline Poker Night checks. Run with: node mobile/tests/poker.test.js */
'use strict';

const path = require('path');
const base = path.join(__dirname, '..', 'www', 'offline', 'poker');
const Hand = require(path.join(base, 'hand.js'));
const Engine = require(path.join(base, 'engine.js'));
const Bots = require(path.join(base, 'bots.js'));
const Game = require(path.join(base, 'controller.js'));

let failures = 0;
function check(ok, label) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label);
  if (!ok) failures++;
}

const cards = (list) => list.slice();
const cat = (cardList) => Hand.evaluateBestHand(cards(cardList)).category;

// 1) Hand ranking matches hand_eval.php.
{
  check(cat(['TH', 'JH', 'QH', 'KH', 'AH', '2C', '3D']) === 8, 'a ten-to-ace of one suit is a straight flush');
  check(cat(['2H', '3H', '4H', '5H', '9H', 'KC', 'QD']) === 5, 'five of one suit is a flush');
  check(cat(['2H', '7H', '4D', '9C', 'JS', 'KC', 'QD']) === 0, 'no pair or run is high card');
  check(cat(['9H', '9D', '9S', '9C', 'KC', '2D', '3S']) === 7, 'four of a kind');
  check(cat(['9H', '9D', '9S', 'KC', 'KD', '2D', '3S']) === 6, 'a full house');
  check(cat(['AH', '2D', '3S', '4C', '5H', 'KC', 'QD']) === 4, 'A-2-3-4-5 is a straight (the wheel)');
  check(cat(['5H', '5D', '9S', 'KC', 'QD', '2D', '3S']) === 1, 'one pair');
  check(cat(['5H', '5D', '9S', '9C', 'QD', '2D', '3S']) === 2, 'two pair');
  const a = Hand.evaluate5(cards(['AH', 'AD', 'KS', 'KC', '2D']).map((c) => c));
  const b = Hand.evaluate5(cards(['AH', 'AD', 'QS', 'QC', '2D']).map((c) => c));
  check(Hand.compareEvaluations(a, b) > 0, 'two pair of aces and kings beats two pair of aces and queens');
  check(Hand.compareEvaluations(a, a) === 0, 'the same hand compares equal');
}

// 2) Blinds and first action. Heads up: the dealer posts the small blind and acts first.
{
  const s = Engine.newGame(['you', 'bot1']);
  check(s.pot === 30 && s.currentBet === 20, 'the blinds make a pot of 30 with a current bet of 20');
  const sb = s.players.find((p) => p.seat === 0);
  const bb = s.players.find((p) => p.seat === 1);
  check(sb.bet === 10 && bb.bet === 20, 'the small blind is 10 and the big blind is 20');
  check(s.turnSeat === 0, 'heads up, the small blind acts first');
  check(s.players.every((p) => p.hole.length === 2), 'every player is dealt two cards');
  check(s.players.reduce((n, p) => n + p.chips, 0) + s.pot === 2000, 'chips and pot add up to the starting total');
}

// 3) A short-stacked blind is all-in straight away (the website leaves this player as active).
{
  const s = Engine.newGame(['a', 'b']);
  s.players.forEach((p) => { p.chips = 1000; });
  s.players[0].chips = 5;   // the small blind is short
  s.players[1].chips = 1000;
  Engine.startHand(s);
  const sbSeat = s.players.find((p) => p.bet === 5);
  check(sbSeat && sbSeat.chips === 0 && sbSeat.status === 'allin', 'a short small blind is all-in with no chips left');
}

// 4) Side pots: a folded player's chips stay in the pot, and each layer goes to its best eligible hand.
{
  const s = Engine.newGame(['a', 'b', 'c', 'd']);
  s.players.forEach((p) => { p.chips = 0; p.revealed = false; });
  s.players.find((p) => p.id === 'a').contributed = 100; s.players.find((p) => p.id === 'a').status = 'allin';
  s.players.find((p) => p.id === 'a').hole = ['AS', 'AH'];
  s.players.find((p) => p.id === 'b').contributed = 50;  s.players.find((p) => p.id === 'b').status = 'allin';
  s.players.find((p) => p.id === 'b').hole = ['QS', 'QH'];
  s.players.find((p) => p.id === 'c').contributed = 30;  s.players.find((p) => p.id === 'c').status = 'allin';
  s.players.find((p) => p.id === 'c').hole = ['9S', '9D'];
  s.players.find((p) => p.id === 'd').contributed = 20;  s.players.find((p) => p.id === 'd').status = 'folded';
  s.players.find((p) => p.id === 'd').hole = ['2S', '3S'];
  s.community = ['2C', '7D', '9H', 'JC', 'KD'];
  s.pot = 200;
  s.phase = 'river';
  Engine.showdown(s);
  const chips = (id) => s.players.find((p) => p.id === id).chips;
  // Layers: 80 (all four in, d folded, c best), 30 (a, b, c in, c best), 40 (a, b in, a best), 50 (a alone).
  check(chips('c') === 110, 'c has the best hand in the first two layers and wins 110');
  check(chips('a') === 90, 'a has the best hand of the two left and wins the last 90');
  check(chips('b') === 0, 'b wins nothing: it is second-best in every layer it is in');
  check(chips('a') + chips('b') + chips('c') + chips('d') === 200, 'every chip in the pot is paid out');
  check(s.pot === 0 && s.phase === 'showdown', 'the pot is empty and the hand is over after showdown');
}

// 5) Random hands: chips are never created or lost, every hand ends, and no one stalls.
{
  const GAMES = 300;
  const STEP_CAP = 40000; // a long game with several players can take over 15,000 steps
  let conserved = true;
  let rejected = 0;
  let stalls = 0;
  let overAll = true;
  let handsTotal = 0;
  let allins = 0;

  for (let g = 0; g < GAMES; g++) {
    const bots = [];
    const count = 1 + (g % 4);
    for (let b = 0; b < count; b++) bots.push({ name: 'Bot ' + (b + 1), difficulty: Bots.DIFFICULTIES[(g + b) % 3] });
    const game = Game.createGame({ humanName: 'You', bots });
    const s = game.state;
    const total = s.players.length * Engine.RULES.startingChips;
    let steps = 0;
    while (s.phase !== 'over' && steps < STEP_CAP) {
      steps++;
      if (s.phase === 'showdown') { Game.nextHand(game); handsTotal++; continue; }
      const actor = Engine.currentActor(s);
      if (!actor) { stalls++; break; }
      if (actor.id !== 'you') {
        const res = Game.botStep(game);
        if (!res || !res.ok) rejected++;
      } else {
        const me = Engine.playerById(s, 'you');
        const toCall = s.currentBet - me.bet;
        const lim = Game.betLimits(game, 'you');
        const options = ['fold'];
        if (toCall === 0) options.push('check'); else options.push('call');
        if (lim.max >= lim.min && lim.max > 0) options.push('raise');
        options.push('allin');
        const pick = options[Math.floor(Math.random() * options.length)];
        const amount = pick === 'raise' ? lim.min + Math.floor(Math.random() * (lim.max - lim.min + 1)) : 0;
        const res = Game.humanAct(game, pick === 'raise' ? (s.currentBet > 0 ? 'raise' : 'bet') : pick, amount);
        if (!res.ok) rejected++;
      }
      const sum = s.players.reduce((n, p) => n + p.chips, 0) + s.pot;
      if (sum !== total) conserved = false;
      if (s.players.some((p) => p.chips < 0)) conserved = false;
      if (s.players.some((p) => p.status === 'allin')) allins++;
    }
    if (s.phase !== 'over') overAll = false;
  }

  check(conserved, 'no chips are created or lost, and no stack goes negative, in any game');
  check(rejected === 0, `every move was legal and accepted (${rejected} rejected)`);
  check(stalls === 0, 'no hand ever stalls with no one to act');
  check(overAll, `all ${GAMES} games finish`);
  console.log(`      hands played: ${handsTotal}, all-in moments: ${allins}`);
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
