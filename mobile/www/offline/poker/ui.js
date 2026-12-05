/* Screen logic for offline Poker Night. The rules live in engine.js, the hand ranking in hand.js, the computer
   players in bots.js and the turn flow in controller.js. This file draws the same layout and classes as the
   online table, so the offline game uses the online stylesheet unchanged. */
(function () {
  'use strict';

  const Game = window.PokerController;
  const Engine = window.PokerEngine;
  const Bots = window.PokerBots;
  const YOU = 'you';
  const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK_LABEL = { T: '10' };
  const PHASE_LABELS = { waiting: 'Waiting for players', preflop: 'Pre-Flop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown', over: 'Game over' };
  const NEXT_HAND_MS = 6000;

  const $ = (id) => document.getElementById(id);
  const els = {
    home: $('screen-home'), game: $('screen-game'), start: $('btn-start'), botCount: $('bot-count'),
    difficulty: $('difficulty'), gameCode: $('game-code'), banner: $('turn-banner'), pot: $('pot-display'),
    phase: $('phase-display'), community: $('community-cards'), table: $('poker-table'), bar: $('action-bar'),
    scores: $('scoreboard-list'), nextRow: $('next-hand-row'), nextBtn: $('btn-next-hand'), rules: $('modal-rules'),
  };

  let game = null;
  let botTimer = null;
  let nextTimer = null;
  let shownEvents = 0;
  let wasYourTurn = false;
  let settings = { botCount: 2, difficulty: 'medium' };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  /** The same card markup the online table draws. */
  function cardHTML(card, big) {
    if (!card) return `<div class="card back${big ? ' big' : ''}"></div>`;
    const rank = RANK_LABEL[card[0]] || card[0];
    const suit = card[1];
    const color = (suit === 'H' || suit === 'D') ? 'red' : 'black';
    return `<div class="card ${color}${big ? ' big' : ''}">${rank}${SUIT_SYMBOL[suit]}</div>`;
  }

  function showScreen(name) {
    document.querySelectorAll('.screen').forEach((el) => el.classList.remove('visible'));
    (name === 'game' ? els.game : els.home).classList.add('visible');
  }

  function label(id) {
    return id === YOU ? 'You' : Game.nameOf(game, id);
  }

  function verb(id, youForm, themForm) {
    return id === YOU ? youForm : themForm;
  }

  function toast(text) {
    document.getElementById('event-line').textContent = text;
  }

  /* ---------- Setup ---------- */

  els.start.addEventListener('click', () => {
    settings = { botCount: Number(els.botCount.value), difficulty: els.difficulty.value };
    newGame();
  });

  function newGame() {
    clearTimeout(botTimer);
    clearTimeout(nextTimer);
    const bots = [];
    for (let i = 0; i < settings.botCount; i++) bots.push({ name: 'Bot ' + (i + 1), difficulty: settings.difficulty });
    game = Game.createGame({ humanName: 'You', bots });
    shownEvents = 0;
    wasYourTurn = false;
    els.gameCode.textContent = 'Offline';
    els.nextRow.style.display = 'none';
    showScreen('game');
    render();
    announce();
    scheduleBot();
  }

  function showSetup() {
    clearTimeout(botTimer);
    clearTimeout(nextTimer);
    game = null;
    showScreen('home');
  }

  $('btn-leave-game').addEventListener('click', showSetup);
  $('btn-open-rules').addEventListener('click', () => els.rules.classList.add('visible'));
  $('btn-open-rules-game').addEventListener('click', () => els.rules.classList.add('visible'));
  $('btn-close-rules').addEventListener('click', () => els.rules.classList.remove('visible'));
  els.nextBtn.addEventListener('click', dealNext);

  /* ---------- Messages ---------- */

  function describe(ev) {
    switch (ev.type) {
      case 'hand_started':
        return `Hand ${ev.handNumber} dealt`;
      case 'action': {
        const youVerb = { fold: 'fold', check: 'check', call: 'call', bet: 'bet', raise: 'raise', allin: 'go all-in' };
        const themVerb = { fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises', allin: 'goes all-in' };
        const forms = ev.playerId === YOU ? youVerb : themVerb;
        return `${label(ev.playerId)} ${forms[ev.action] || ev.action}`;
      }
      case 'flop':
        return 'The flop';
      case 'turn':
        return 'The turn';
      case 'river':
        return 'The river';
      case 'uncontested':
        return `${label(ev.winnerId)} ${verb(ev.winnerId, 'win', 'wins')} ${ev.amount}. Everyone else folded.`;
      case 'showdown':
        return showdownText(ev.parts);
      case 'game_over':
        return ev.winnerId ? `${label(ev.winnerId)} ${verb(ev.winnerId, 'win', 'wins')} the game!` : 'The game is over';
      default:
        return null;
    }
  }

  function showdownText(parts) {
    return parts.map((p) => `${label(p.id)} ${verb(p.id, 'win', 'wins')} ${p.amount} with ${p.hand}`).join('; ');
  }

  function resultText(result) {
    if (result.type === 'fold_win') {
      return `${label(result.winnerId)} ${verb(result.winnerId, 'win', 'wins')} ${result.amount}. Everyone else folded.`;
    }
    return showdownText(result.parts);
  }

  function announce() {
    const events = game.state.events;
    const lines = events.slice(shownEvents).map(describe).filter(Boolean);
    shownEvents = events.length;
    if (lines.length) toast(lines.slice(-2).join(' · '));
  }

  function showBanner(text) {
    els.banner.textContent = text;
  }

  /* ---------- Rendering ---------- */

  function render() {
    if (!game) return;
    const s = game.state;
    const me = Engine.playerById(s, YOU);
    const actor = Engine.currentActor(s);
    const myTurn = !!actor && actor.id === YOU;
    const betting = Engine.BETTING_PHASES.includes(s.phase);
    const showdown = s.phase === 'showdown';
    const toCall = s.currentBet - me.bet;

    // Community cards, pot and phase
    els.community.innerHTML = [0, 1, 2, 3, 4].map((i) => (s.community[i] ? cardHTML(s.community[i], true) : '')).join('');
    els.pot.textContent = 'Pot: ' + s.pot;
    els.phase.textContent = PHASE_LABELS[s.phase] || s.phase;

    renderSeats(s, actor, showdown);
    renderScoreboard(s);
    renderActionBar(s, me, myTurn, betting, toCall);

    // Turn banner, like the online game
    let text = '';
    if (showdown && s.result) text = resultText(s.result);
    else if (s.phase === 'over') text = 'Game over';
    else if (me.status === 'folded') text = 'You folded this hand.';
    else if (myTurn) text = 'Your turn!';
    else if (actor) text = `Waiting for ${label(actor.id)}...`;
    showBanner(text);
  }

  function statusText(p) {
    if (p.status === 'eliminated') return 'Out';
    if (p.status === 'folded') return 'Folded';
    if (p.status === 'allin') return 'All-in';
    return p.lastAction || '';
  }

  function renderSeats(s, actor, showdown) {
    els.table.querySelectorAll('.seat').forEach((el) => el.remove());
    const seated = s.players.filter((p) => p.seat !== null).sort((a, b) => a.seat - b.seat);
    if (!seated.length) return;

    // You sit at the bottom; the others follow round the table
    let meIndex = seated.findIndex((p) => p.id === YOU);
    if (meIndex < 0) meIndex = 0;
    const ordered = seated.slice(meIndex).concat(seated.slice(0, meIndex));
    const n = ordered.length;

    ordered.forEach((p, i) => {
      const angle = (90 + (360 / n) * i) * Math.PI / 180;
      const left = 50 + 45 * Math.cos(angle);
      const top = 50 + 40 * Math.sin(angle);
      const seatDiv = document.createElement('div');
      seatDiv.className = 'seat' + (actor && actor.seat === p.seat ? ' turn' : '')
        + (p.status === 'folded' ? ' folded' : '') + (p.id === YOU ? ' me' : '');
      seatDiv.style.left = left + '%';
      seatDiv.style.top = top + '%';

      let cardsHtml = '';
      if (p.id === YOU) cardsHtml = p.hole.map((c) => cardHTML(c)).join('');
      else if (showdown && p.revealed && p.hole.length) cardsHtml = p.hole.map((c) => cardHTML(c)).join('');
      else if (p.status !== 'folded' && p.status !== 'eliminated') cardsHtml = cardHTML(null) + cardHTML(null);

      seatDiv.innerHTML = `
        <div class="seat-box">
          ${p.seat === s.dealerSeat ? '<div class="dealer-chip">D</div>' : ''}
          <div class="seat-name">${escapeHtml(label(p.id))}${p.id === YOU ? ' (you)' : ''}</div>
          <div class="seat-chips">${p.chips} chips</div>
          <div class="seat-action">${escapeHtml(statusText(p))}</div>
          <div class="seat-cards">${cardsHtml}</div>
          ${p.bet > 0 ? `<div class="seat-bet">${p.bet}</div>` : ''}
        </div>`;
      els.table.appendChild(seatDiv);
    });
  }

  function renderScoreboard(s) {
    const rows = s.players.slice().sort((a, b) => b.chips - a.chips);
    els.scores.innerHTML = rows.map((p, i) => `
      <li><span><span class="rank">#${i + 1}</span>${escapeHtml(label(p.id))}</span><span>${p.chips}</span></li>`).join('');
  }

  function renderActionBar(s, me, myTurn, betting, toCall) {
    els.bar.innerHTML = '';
    if (!myTurn || !betting) {
      wasYourTurn = false;
      return;
    }
    wasYourTurn = true;
    const lim = Game.betLimits(game, YOU);

    const foldBtn = document.createElement('button');
    foldBtn.className = 'btn-secondary';
    foldBtn.textContent = 'Fold';
    foldBtn.onclick = () => sendAction('fold');
    els.bar.appendChild(foldBtn);

    const callBtn = document.createElement('button');
    callBtn.className = 'btn-primary';
    if (toCall === 0) {
      callBtn.textContent = 'Check';
      callBtn.onclick = () => sendAction('check');
    } else {
      callBtn.textContent = `Call ${Math.min(toCall, me.chips)}`;
      callBtn.onclick = () => sendAction('call');
    }
    els.bar.appendChild(callBtn);

    if (me.chips > toCall) {
      const wrap = document.createElement('div');
      wrap.className = 'bet-input-wrap';
      const input = document.createElement('input');
      input.type = 'number';
      input.min = 1;
      input.max = lim.max;
      input.value = lim.min;
      wrap.appendChild(input);
      const betBtn = document.createElement('button');
      betBtn.className = 'btn-primary';
      betBtn.textContent = s.currentBet > 0 ? 'Raise to' : 'Bet';
      betBtn.onclick = () => {
        const total = parseInt(input.value, 10) || 0;
        sendAction(s.currentBet > 0 ? 'raise' : 'bet', total);
      };
      wrap.appendChild(betBtn);
      els.bar.appendChild(wrap);
    }

    const allinBtn = document.createElement('button');
    allinBtn.className = 'btn-danger';
    allinBtn.textContent = 'All-In';
    allinBtn.onclick = () => sendAction('allin');
    els.bar.appendChild(allinBtn);
  }

  /* ---------- Your moves ---------- */

  function afterHumanMove(res) {
    if (!res.ok) return toast(res.error);
    announce();
    render();
    if (game.state.phase === 'showdown' || game.state.phase === 'over') return afterHand();
    scheduleBot();
  }

  function sendAction(action, amount) {
    afterHumanMove(Game.humanAct(game, action, amount || 0));
  }

  /* ---------- Computer turns ---------- */

  function scheduleBot() {
    clearTimeout(botTimer);
    if (!game) return;
    const bot = Game.botToMove(game);
    if (!bot) return;
    botTimer = setTimeout(runBot, Bots.actionDelay(bot.difficulty));
  }

  function runBot() {
    if (!game) return;
    const res = Game.botStep(game);
    if (!res) return;
    if (!res.ok) return toast(res.error);
    announce();
    render();
    if (game.state.phase === 'showdown' || game.state.phase === 'over') return afterHand();
    scheduleBot();
  }

  /* ---------- Hand end ---------- */

  /** A hand is over: show the cards for a moment, then deal the next one. A game over shows the result. */
  function afterHand() {
    clearTimeout(botTimer);
    render();
    if (game.state.phase === 'over') {
      announce();
      els.nextRow.style.display = 'none';
      return;
    }
    els.nextRow.style.display = '';
    clearTimeout(nextTimer);
    nextTimer = setTimeout(dealNext, NEXT_HAND_MS);
  }

  function dealNext() {
    clearTimeout(nextTimer);
    if (!game) return;
    const res = Game.nextHand(game);
    if (!res.ok) return;
    els.nextRow.style.display = 'none';
    announce();
    render();
    if (game.state.phase === 'over') return afterHand();
    scheduleBot();
  }
})();
