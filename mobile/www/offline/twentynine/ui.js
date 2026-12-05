/* Screen logic for offline 29. The rules live in engine.js, the computer players in bots.js and the turn flow in
   controller.js. This file draws the same table and classes as the online game, so the offline version uses the
   online stylesheet unchanged. */
(function () {
  'use strict';

  const Game = window.TwentyNineController;
  const Engine = window.TwentyNineEngine;
  const Bots = window.TwentyNineBots;
  const SUIT_SYMBOL = Engine.SUIT_SYMBOL;
  const SUIT_NAME = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
  const TRICK_PAUSE_MS = 1500;
  const YOU_SEAT = 0;

  const $ = (id) => document.getElementById(id);
  const els = {
    setup: $('setup'), game: $('game'), start: $('start-btn'), variant: null, difficulty: $('difficulty'),
    roundLimit: $('round-limit'), roundLimitField: $('round-limit-field'), turnBanner: $('turnBanner'),
    oval: $('tableOval'), trick: $('trickArea'), centerInfo: $('centerInfo'), tray: $('handTray'),
    status: $('statusBar'), panel: $('actionPanel'), scoreHead: $('scoreTable').querySelector('thead'),
    scoreBody: $('scoreTable').querySelector('tbody'), bidLog: $('bidHistoryList'), rulesRoot: $('rulesModalRoot'),
  };

  let game = null;
  let botTimer = null;
  let pauseUntil = 0;
  let lastTrickCount = 0;
  let settings = { variant: '4p', difficulty: 'medium', roundLimit: 8 };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function cardRank(card) { return card.slice(1); }
  function cardSuit(card) { return card.slice(0, 1); }
  function isRed(card) { return cardSuit(card) === 'H' || cardSuit(card) === 'D'; }

  /** The same playing card the online table draws. */
  function cardEl(card, opts) {
    opts = opts || {};
    const div = document.createElement('div');
    div.className = 'pcard' + (opts.faceDown ? ' back' : '') + (!opts.faceDown && isRed(card) ? ' red' : '') + (opts.small ? ' mini' : '');
    if (!opts.faceDown) {
      div.innerHTML = `<span class="rank">${cardRank(card)}${SUIT_SYMBOL[cardSuit(card)]}</span>
        <span class="suit-big">${SUIT_SYMBOL[cardSuit(card)]}</span>
        <span class="rank bottom">${cardRank(card)}${SUIT_SYMBOL[cardSuit(card)]}</span>`;
    }
    return div;
  }

  function posClassFor(numSeats, rel) {
    if (numSeats === 4) return ['pos-bottom', 'pos-left', 'pos-top', 'pos-right'][rel];
    return ['pos-bottom', 'pos-topright', 'pos-topleft'][rel];
  }

  function seatName(seat) {
    const p = game.players.find((x) => x.seat === seat);
    return p ? p.name : `Seat ${seat + 1}`;
  }

  /** In 4 players, partners share a pile of tricks. In 3 players, each seat has its own. */
  function pileGroupFor(seat) {
    return game.variant === '4p' ? seat % 2 : seat;
  }

  function show(which) {
    els.setup.style.display = which === 'setup' ? '' : 'none';
    els.game.style.display = which === 'game' ? '' : 'none';
  }

  /* ---------- Setup ---------- */

  document.querySelectorAll('input[name=variant]').forEach((r) => r.addEventListener('change', () => {
    els.roundLimitField.style.display = document.querySelector('input[name=variant]:checked').value === '3p' ? '' : 'none';
  }));

  els.start.addEventListener('click', () => {
    settings = {
      variant: document.querySelector('input[name=variant]:checked').value,
      difficulty: els.difficulty.value,
      roundLimit: Number(els.roundLimit.value),
    };
    newGame();
  });

  function newGame() {
    clearTimeout(botTimer);
    const numBots = settings.variant === '3p' ? 2 : 3;
    const bots = [];
    for (let i = 0; i < numBots; i++) bots.push({ name: 'Bot ' + (i + 1), difficulty: settings.difficulty });
    game = Game.createGame({ humanName: 'You', bots, variant: settings.variant, roundLimit: settings.variant === '3p' ? settings.roundLimit : 0 });
    lastTrickCount = 0;
    pauseUntil = 0;
    show('game');
    render();
    scheduleBot();
  }

  function showSetup() {
    clearTimeout(botTimer);
    game = null;
    show('setup');
  }

  $('leaveBtn').addEventListener('click', showSetup);
  $('rulesBtn').addEventListener('click', openRules);
  $('rules-home-btn').addEventListener('click', openRules);

  function openRules() {
    els.rulesRoot.innerHTML = `<div class="modal-backdrop"><div class="modal-box">
      <button class="btn secondary small modal-close">✕ Close</button>
      <h2 class="gold-text">Game Rules</h2>
      <p><b>Bidding.</b> Bid the number of points your side will win (16 to 28). Pass if you don't want to bid.</p>
      <p><b>Trump.</b> The highest bidder chooses a trump suit. Then the rest of the cards are dealt.</p>
      <p><b>Play.</b> Follow the led suit if you can. The highest card of the led suit wins, unless a trump is played. Jack and Nine are worth the most points: Jack 3, Nine 2, Ace and Ten 1 each.</p>
      <p><b>Marriage.</b> King and Queen of trump in one hand is a marriage. It lowers the bid by 4 for the bidder's side, or raises it by 4 for the other side.</p>
      <p><b>Double.</b> The other side can double the bid before play starts, and the bidder's side can redouble.</p>
      <p><b>Scoring.</b> Make your bid and your side scores a mark. Miss it and your side loses one. The first side to 6 marks wins. Three-player games end at the round limit.</p>
      </div></div>`;
    els.rulesRoot.querySelector('.modal-close').addEventListener('click', () => { els.rulesRoot.innerHTML = ''; });
    els.rulesRoot.querySelector('.modal-backdrop').addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-backdrop')) els.rulesRoot.innerHTML = '';
    });
  }

  /* ---------- Rendering ---------- */

  function render() {
    if (!game) return;
    const s = game.state;
    const n = s.numSeats;
    const actor = Engine.currentActor(s);
    const myTurn = !!actor && actor.seat === YOU_SEAT;

    renderSeats(s, n);
    renderCenter(s);
    renderTray(s, myTurn);
    renderPanel(s, myTurn, actor);
    renderScore(s);

    // Turn banner, as the online game shows it
    let banner = '—';
    if (s.phase === 'match_over') banner = 'Match over';
    else if (s.phase === 'round_end') banner = 'Round over';
    else if (myTurn) banner = 'Your turn!';
    else if (actor) banner = `Waiting for ${seatName(actor.seat)}…`;
    els.turnBanner.textContent = banner;
    els.status.textContent = statusLine(s);
  }

  function statusLine(s) {
    if (s.phase === 'bidding') return `Bidding · high ${s.highestBid ?? '—'}`;
    if (s.phase === 'trump_select') return s.trumpSuit ? `Trump: ${SUIT_SYMBOL[s.trumpSuit]} ${SUIT_NAME[s.trumpSuit]}` : 'Choosing trump';
    if (s.phase === 'playing') return `Trick ${Math.min(s.trickNo, 8)} of 8 · ${s.trumpRevealed ? 'trump revealed' : 'trump hidden'}`;
    if (s.phase === 'round_end') return `Round ${s.roundNo} finished`;
    return 'Match over';
  }

  function renderSeats(s, n) {
    els.oval.querySelectorAll('.seat-pos').forEach((el) => el.remove());
    for (let seat = 0; seat < n; seat++) {
      const rel = (seat - YOU_SEAT + n) % n;
      const isMe = seat === YOU_SEAT;
      const isTurn = s.turnSeat === seat && ['bidding', 'trump_select', 'playing'].includes(s.phase);
      const isDealer = s.dealerSeat === seat;
      const cardsLeft = (s.hands[seat] || []).length;
      const group = pileGroupFor(seat);
      const groupTricks = s.trickHistory.filter((t) => pileGroupFor(t.winner) === group);
      const tricksWon = groupTricks.length;
      const pilePoints = groupTricks.reduce((sum, t) => sum + t.points, 0);
      const showTally = tricksWon > 0 && ['playing', 'round_end'].includes(s.phase);
      const hasMarriage = s.marriageStatus !== 'none' && s.marriageSeat === seat;

      const div = document.createElement('div');
      div.className = 'seat-pos ' + posClassFor(n, rel);
      div.innerHTML = `
        <div class="seat-badge${isTurn ? ' my-turn' : ''}">
          <div class="name">${isMe ? '' : '🤖 '}${escapeHtml(seatName(seat))}
            ${s.variant === '4p' ? `<span class="team-dot team-${seat % 2}"></span>` : ''}
            ${isDealer ? '<span title="Dealer">🃏D</span>' : ''}
            ${hasMarriage ? `<span title="Marriage">💍</span>` : ''}
          </div>
          <div class="sub">${isMe ? 'You' : cardsLeft + ' cards'}</div>
          ${showTally ? `<div class="trick-tally">🂠 ${tricksWon} · ${pilePoints} pt${pilePoints === 1 ? '' : 's'}</div>` : ''}
        </div>
        ${isMe ? '' : `<div class="hand-back">${'<div class="mini-card-back"></div>'.repeat(Math.min(cardsLeft, 8))}</div>`}`;
      els.oval.appendChild(div);
    }

    // Cards on the table, each by the player who played it
    els.trick.innerHTML = '';
    s.tableCards.forEach((entry) => {
      const rel = (entry.seat - YOU_SEAT + n) % n;
      const slot = document.createElement('div');
      slot.className = 'trick-card-slot ' + posClassFor(n, rel);
      const label = document.createElement('div');
      label.className = 'trick-card-label';
      label.textContent = entry.seat === YOU_SEAT ? 'You' : seatName(entry.seat);
      slot.appendChild(label);
      slot.appendChild(cardEl(entry.card));
      els.trick.appendChild(slot);
    });
  }

  function renderCenter(s) {
    const info = els.centerInfo;
    if (!s || s.phase === 'bidding' && s.bidHistory.length === 0) {
      info.innerHTML = '';
      return;
    }
    const trump = s.trumpSuit ? `Trump: ${SUIT_SYMBOL[s.trumpSuit]} ${SUIT_NAME[s.trumpSuit]}${s.trumpRevealed ? '' : ' (hidden)'}` : 'Trump: —';
    let points;
    if (s.variant === '4p') {
      const t0 = s.points[0] + s.points[2];
      const t1 = s.points[1] + s.points[3];
      points = `Your side: ${t0} pts · Other side: ${t1} pts`;
    } else {
      points = game.players.slice().sort((a, b) => a.seat - b.seat)
        .map((p) => `${escapeHtml(p.name)}: ${s.points[p.seat] || 0}`).join(' · ') + ' pts';
    }
    info.innerHTML = `Round ${s.roundNo} · Trick ${Math.min(s.trickNo, 8)}/8<br>${trump}<br>${points}`;
  }

  function renderTray(s, myTurn) {
    els.tray.innerHTML = '';
    const hand = s.hands[YOU_SEAT] || [];
    const canPlay = s.phase === 'playing' && myTurn;
    const legal = canPlay ? new Set(Engine.legalCards(s, YOU_SEAT)) : new Set();
    hand.forEach((card) => {
      const el = cardEl(card);
      el.dataset.card = card;
      if (canPlay) {
        const ok = legal.has(card);
        el.classList.add(ok ? 'playable' : 'illegal');
        if (ok) el.addEventListener('click', () => afterHumanMove(Game.human.play(game, card)));
      }
      els.tray.appendChild(el);
    });
  }

  /** The action panel: bidding, trump, double, play, and the round result. */
  function renderPanel(s, myTurn, actor) {
    const panel = els.panel;
    const iAmBidder = s.bidderSeat === YOU_SEAT;

    if (s.phase === 'bidding') {
      if (!myTurn) {
        panel.innerHTML = `<p>Bidding in progress…</p><p class="muted">Waiting on <b>${escapeHtml(seatName(actor.seat))}</b>.</p>`;
        return;
      }
      const min = s.highestBid !== null ? s.highestBid + 1 : Engine.RULES.minBid;
      const max = Engine.RULES.maxBid;
      panel.innerHTML = `
        <div class="bid-controls">
          <p>Your bid (current high: ${s.highestBid ?? '—'})</p>
          <div class="bid-stepper">
            <button class="btn small secondary" id="bidDown">−</button>
            <span class="value" id="bidValue">${min}</span>
            <button class="btn small secondary" id="bidUp">+</button>
          </div>
          <button class="btn block" id="bidSubmit">Bid</button>
          <button class="btn secondary block" id="bidPass">Pass</button>
        </div>`;
      let val = min;
      const show = () => { $('bidValue').textContent = val; };
      $('bidDown').onclick = () => { val = Math.max(min, val - 1); show(); };
      $('bidUp').onclick = () => { val = Math.min(max, val + 1); show(); };
      $('bidSubmit').onclick = () => afterHumanMove(Game.human.bid(game, val));
      $('bidPass').onclick = () => afterHumanMove(Game.human.pass(game));
      return;
    }

    if (s.phase === 'trump_select') {
      const myTeam = s.variant === '4p' ? YOU_SEAT % 2 : null;
      const bidderTeam = s.variant === '4p' ? s.bidderSeat % 2 : null;
      const canDouble = Engine.RULES.allowDouble && s.doubledBy === null && s.variant === '4p' && myTeam !== bidderTeam;
      const canRedouble = Engine.RULES.allowRedouble && s.doubledBy !== null && s.redoubledBy === null && myTeam === bidderTeam;
      let extra = '';
      if (canDouble) extra += '<button class="btn small secondary" id="doubleBtn">📣 Double</button>';
      if (canRedouble) extra += '<button class="btn small secondary" id="redoubleBtn">📣 Re-Double</button>';
      const statusLine2 = (s.doubledBy !== null || s.redoubledBy !== null)
        ? `<p>${s.doubledBy !== null ? '<b>Doubled</b>' : ''}${s.redoubledBy !== null ? ' · <b>Redoubled</b>' : ''}</p>` : '';

      if (!iAmBidder) {
        panel.innerHTML = `<p><b>${escapeHtml(seatName(s.bidderSeat))}</b> won the bid at ${s.highestBid} and is choosing trump…</p>${statusLine2}<div class="row wrap">${extra}</div>`;
      } else if (s.trumpSuit === null) {
        panel.innerHTML = `
          <p>You won the bid at <b>${s.highestBid}</b>. Choose trump (kept secret until revealed in play):</p>
          <div class="trump-pick">
            ${Engine.SUITS.map((x) => `<button data-suit="${x}" class="${x === 'H' || x === 'D' ? 'suit-red' : ''}">${SUIT_SYMBOL[x]}</button>`).join('')}
          </div>`;
        panel.querySelectorAll('.trump-pick button').forEach((b) => b.addEventListener('click', () => {
          afterHumanMove(Game.human.trump(game, b.dataset.suit));
        }));
      } else {
        panel.innerHTML = `
          <p>Trump selected. You can still take the Double and Redouble window before play starts.</p>
          ${statusLine2}<div class="row wrap">${extra}</div>
          <button class="btn block mt-1" id="proceedBtn">▶ Deal Remaining Cards &amp; Play</button>`;
        $('proceedBtn').onclick = () => afterHumanMove(Game.human.proceed(game));
      }
      if ($('doubleBtn')) $('doubleBtn').onclick = () => afterHumanMove(Game.human.double(game));
      if ($('redoubleBtn')) $('redoubleBtn').onclick = () => afterHumanMove(Game.human.redouble(game));
      return;
    }

    if (s.phase === 'playing') {
      const revealBtn = s.trumpRevealed ? '' : '<button class="btn small secondary" id="revealTrumpBtn">👁 Reveal Trump</button>';
      panel.innerHTML = `
        <p>Bid: <b>${s.highestBid}</b> by ${escapeHtml(seatName(s.bidderSeat))}
          ${s.doubledBy !== null ? ' · <b>Doubled</b>' : ''}${s.redoubledBy !== null ? ' · <b>Redoubled</b>' : ''}</p>
        <p class="muted">${myTurn ? 'Your turn — play a card.' : 'Waiting on ' + escapeHtml(seatName(actor.seat)) + '…'}</p>
        <div class="row wrap">${revealBtn}</div>`;
      if ($('revealTrumpBtn')) $('revealTrumpBtn').onclick = () => afterHumanMove(Game.human.reveal(game));
      return;
    }

    if (s.phase === 'round_end' || s.phase === 'match_over') {
      const r = s.lastResult;
      let html = `<h3 class="gold-text">Round ${s.roundNo} Result</h3>`;
      html += `<p>Taking call: <b>${escapeHtml(seatName(r.bidderSeat))}</b> with <b>${r.rawBid}</b></p>`;
      if (r.marriageSide) {
        const who = r.marriageSeat === YOU_SEAT ? 'You' : escapeHtml(seatName(r.marriageSeat));
        const sign = r.marriageSide === 'bidder' ? '−4' : '+4';
        html += `<p>💍 Marriage: ${who} (${r.marriageSide === 'bidder' ? "bidder's side" : "opponent's side"}) → call ${sign} = <b>${r.bidValue}</b></p>`;
      }
      html += `<p>Call: <b>${r.bidValue}</b> — <b>${r.success ? 'Success ✅' : 'Failed ❌'}</b>${r.multiplier > 1 ? ' (x' + r.multiplier + ')' : ''}</p>`;
      if (s.variant === '4p') html += `<p>Your side: ${r.teamPoints[0]} pts · Other side: ${r.teamPoints[1]} pts</p>`;
      else html += '<p>' + game.players.slice().sort((a, b) => a.seat - b.seat).map((p) => `${escapeHtml(p.name)}: ${r.points[p.seat] || 0}`).join(' · ') + ' pts</p>';

      if (s.phase === 'match_over') {
        html += `<h3 class="gold-text">${matchHeadline(s)}</h3>
          <button class="btn block mt-1" id="againBtn">Play Again</button>`;
      } else {
        html += '<button class="btn block mt-1" id="nextRoundBtn">▶ Deal Next Round</button>';
      }
      panel.innerHTML = html;
      if ($('nextRoundBtn')) $('nextRoundBtn').onclick = nextRound;
      if ($('againBtn')) $('againBtn').onclick = newGame;
      return;
    }
  }

  function matchHeadline(s) {
    if (s.variant === '4p') return s.winnerTeam === 0 ? 'Your side wins the match!' : 'The other side wins the match!';
    if (s.winnerSeat === null) return 'The match is a tie.';
    return `${escapeHtml(seatName(s.winnerSeat))} wins the match!`;
  }

  function renderScore(s) {
    if (s.variant === '4p') {
      els.scoreHead.innerHTML = '<tr><th>#</th><th>Side</th><th>Marks</th></tr>';
      els.scoreBody.innerHTML = [
        `<tr><td>1</td><td>Your side</td><td>${s.scores[0]}</td></tr>`,
        `<tr><td>2</td><td>Other side</td><td>${s.scores[1]}</td></tr>`,
      ].join('');
    } else {
      els.scoreHead.innerHTML = '<tr><th>#</th><th>Player</th><th>Marks</th></tr>';
      els.scoreBody.innerHTML = game.players.slice().sort((a, b) => s.scores[b.seat] - s.scores[a.seat])
        .map((p, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(p.name)}</td><td>${s.scores[p.seat]}</td></tr>`).join('');
    }
    els.bidLog.innerHTML = s.bidHistory.map((b) => {
      const who = escapeHtml(seatName(b.seat));
      if (b.action === 'bid') return `<div>${who} bid <b>${b.value}</b></div>`;
      if (b.action === 'forced_bid') return `<div>${who} was forced to bid <b>${b.value}</b></div>`;
      return `<div class="muted">${who} passed</div>`;
    }).join('');
  }

  /* ---------- Your moves ---------- */

  function afterHumanMove(res) {
    if (!res || !res.ok) return showToast(res && res.error);
    render();
    scheduleBot();
  }

  function showToast(text) {
    els.status.textContent = text;
  }

  function nextRound() {
    Game.nextRound(game);
    render();
    scheduleBot();
  }

  /* ---------- Computer turns ---------- */

  function scheduleBot() {
    clearTimeout(botTimer);
    if (!game) return;
    const bot = Game.botToMove(game);
    if (!bot) return;
    // Pause after a finished trick so the player can see it before the next card is played.
    const pause = game.state.trickHistory.length !== lastTrickCount ? TRICK_PAUSE_MS : 0;
    lastTrickCount = game.state.trickHistory.length;
    botTimer = setTimeout(runBot, Bots.thinkDelay(bot.difficulty) + pause);
  }

  function runBot() {
    if (!game) return;
    const res = Game.botStep(game);
    if (!res) return;
    if (!res.ok) return showToast(res.error);
    render();
    if (game.state.phase === 'round_end' || game.state.phase === 'match_over') return;
    scheduleBot();
  }
})();
