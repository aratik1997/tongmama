/* Screen logic for offline Kolshi. The rules live in engine.js, the computer players in bots.js and the turn flow
   in controller.js. This file draws the same layout and classes as the online table, so the offline game uses
   the online stylesheet unchanged. */
(function () {
  'use strict';

  const Game = window.KolshiController;
  const Engine = window.KolshiEngine;
  const Bots = window.KolshiBots;
  const YOU = 'you';
  const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RED_SUITS = { H: 1, D: 1 };
  const RANK_LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };

  const $ = (id) => document.getElementById(id);
  const els = {
    setup: $('setup'), game: $('game'), start: $('start-btn'), botCount: $('bot-count'),
    difficulty: $('difficulty'), targetLabel: $('target-label'), opponents: $('opponents-row'),
    table: $('table-area'), handRow: $('hand-row'), yourTotal: $('your-total'), roundEnd: $('round-end-overlay'),
    roundEndTitle: $('round-end-title'), roundEndTable: $('round-end-table'), roundEndControls: $('round-end-controls'),
    finished: $('finished-overlay'), finishedTitle: $('finished-title'), finishedTable: $('finished-table'),
    backHome: $('back-home-btn'), callToast: $('call-toast'), turnToast: $('turn-toast'),
  };

  let game = null;
  let botTimer = null;
  let toastTimer = null;
  let selected = new Set();
  let shownEvents = 0;
  let settings = { botCount: 2, difficulty: 'medium' };
  let lastYourTurn = false;

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function rankLabel(r) {
    return RANK_LABEL[r] || String(r);
  }

  function suitClass(card) {
    if (card.s === 'X') return 'joker';
    return RED_SUITS[card.s] ? 'red' : 'black';
  }

  /** The same playing card the online table draws. */
  function buildCardEl(card, opts) {
    opts = opts || {};
    const el = document.createElement('div');
    el.className = 'playing-card ' + suitClass(card) + (opts.extraClass ? ' ' + opts.extraClass : '');
    if (card.s === 'X') {
      el.innerHTML = '<div class="corner">★</div><div class="center-suit">🃏</div><div class="corner bottom">★</div>';
    } else {
      const label = rankLabel(card.r) + SUIT_SYMBOL[card.s];
      el.innerHTML = `<div class="corner">${label}</div><div class="center-suit">${SUIT_SYMBOL[card.s]}</div><div class="corner bottom">${label}</div>`;
    }
    if (opts.onClick) el.addEventListener('click', opts.onClick);
    return el;
  }

  function buildMiniCard(card) {
    const el = document.createElement('div');
    el.className = 'mini-card ' + suitClass(card);
    el.textContent = card.s === 'X' ? '🃏' : rankLabel(card.r) + SUIT_SYMBOL[card.s];
    return el;
  }

  function buildBackCard(extraClass) {
    const el = document.createElement('div');
    el.className = 'playing-card back' + (extraClass ? ' ' + extraClass : '');
    return el;
  }

  function label(id) {
    return id === YOU ? 'You' : Game.nameOf(game, id);
  }

  function verb(id, youForm, themForm) {
    return id === YOU ? youForm : themForm;
  }

  function showToast(el, text) {
    el.textContent = text;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 2000);
  }

  function toast(text) {
    clearTimeout(toastTimer);
    showToast(els.callToast, text);
  }

  function show(which) {
    els.setup.style.display = which === 'setup' ? '' : 'none';
    els.game.style.display = which === 'game' ? 'flex' : 'none';
  }

  /* ---------- Setup ---------- */

  els.start.addEventListener('click', () => {
    settings = { botCount: Number(els.botCount.value), difficulty: els.difficulty.value };
    newGame();
  });

  function newGame() {
    clearTimeout(botTimer);
    const bots = [];
    for (let i = 0; i < settings.botCount; i++) bots.push({ name: 'Bot ' + (i + 1), difficulty: settings.difficulty });
    game = Game.createGame({ humanName: 'You', bots });
    selected = new Set();
    shownEvents = 0;
    lastYourTurn = false;
    els.targetLabel.textContent = Engine.RULES.eliminationScore;
    els.roundEnd.classList.add('hidden');
    els.finished.classList.add('hidden');
    show('game');
    render();
    announce();
    scheduleBot();
  }

  function showSetup() {
    clearTimeout(botTimer);
    game = null;
    els.roundEnd.classList.add('hidden');
    els.finished.classList.add('hidden');
    show('setup');
  }

  $('leave-btn').addEventListener('click', showSetup);
  els.backHome.addEventListener('click', showSetup);

  /* ---------- Messages ---------- */

  function describe(ev) {
    switch (ev.type) {
      case 'round_started':
        return `Round ${ev.roundNumber} dealt`;
      case 'threw':
        return ev.count === 1
          ? `${label(ev.playerId)} ${verb(ev.playerId, 'throw', 'throws')} a card`
          : `${label(ev.playerId)} ${verb(ev.playerId, 'throw', 'throws')} a ${ev.combo} of ${ev.count}`;
      case 'drew':
        if (ev.source === 'none') return `${label(ev.playerId)} ${verb(ev.playerId, 'have', 'has')} nothing to draw`;
        return `${label(ev.playerId)} ${verb(ev.playerId, 'draw', 'draws')} from ${ev.source === 'stock' ? 'the deck' : 'the table'}`;
      case 'called':
        return `${label(ev.playerId)} ${verb(ev.playerId, 'call', 'calls')}! (hand ${ev.total})`;
      case 'call_off':
        return `${label(ev.playerId)}'s call is off`;
      case 'stayed_called':
        return `${label(ev.playerId)} ${verb(ev.playerId, 'stay', 'stays')} called and keeps playing`;
      case 'show':
        return ev.asaf
          ? `${label(ev.callerId)} showed, but someone had a lower hand: ASAF!`
          : `${label(ev.callerId)} ${verb(ev.callerId, 'show', 'shows')} and ${verb(ev.callerId, 'win', 'wins')} the round`;
      case 'game_finished':
        return `${label(ev.winnerId)} ${verb(ev.winnerId, 'win', 'wins')} the game!`;
      default:
        return null;
    }
  }

  function announce() {
    const events = game.state.events;
    const lines = events.slice(shownEvents).map(describe).filter(Boolean);
    shownEvents = events.length;
    if (lines.length) toast(lines.slice(-2).join(' · '));
  }

  /* ---------- Rendering ---------- */

  function render() {
    if (!game) return;
    const s = game.state;
    const actor = Engine.currentActor(s);
    const me = Engine.playerById(s, YOU);
    const myTurn = !!actor && actor.id === YOU;
    const myThrow = myTurn && actor.kind === 'throw';
    const myDraw = myTurn && actor.kind === 'draw';
    const myDecide = myTurn && actor.kind === 'decide';
    const myTotal = Engine.handValue(me.hand);

    // Opponent pods, in seat order, with yourself last (as in the online room)
    els.opponents.innerHTML = '';
    game.players.filter((p) => p.id !== YOU).concat(game.players.filter((p) => p.id === YOU)).forEach((p) => {
      const st = Engine.playerById(s, p.id);
      const pod = document.createElement('div');
      pod.className = 'player-pod';
      if (p.id === YOU) pod.classList.add('you');
      if (actor && actor.id === p.id) pod.classList.add('active-turn');
      if (st.eliminated) pod.classList.add('eliminated');
      if (actor && actor.id === p.id) {
        const flag = document.createElement('div');
        flag.className = 'turn-flag';
        flag.textContent = 'TURN';
        pod.appendChild(flag);
      }
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      avatar.textContent = (p.name || '?').trim().charAt(0).toUpperCase();
      pod.appendChild(avatar);
      const pname = document.createElement('div');
      pname.className = 'pname';
      pname.innerHTML = `${escapeHtml(p.name)}${p.id === YOU ? ' <span class="you-badge">YOU</span>' : ''}${st.hasCalled ? ' <span class="called-badge">CALLED</span>' : ''}`;
      pod.appendChild(pname);
      const pmeta = document.createElement('div');
      pmeta.className = 'pmeta';
      pmeta.textContent = st.eliminated ? 'out' : `${st.hand.length} card${st.hand.length === 1 ? '' : 's'} · ${st.score} pts`;
      pod.appendChild(pmeta);
      els.opponents.appendChild(pod);
    });

    // Table: deck, table throw, just played, centre status, discard
    els.table.innerHTML = '';

    const stockPile = document.createElement('div');
    stockPile.className = 'pile';
    stockPile.innerHTML = '<div class="pile-label">Deck</div>';
    const stockStack = document.createElement('div');
    stockStack.className = 'stock-stack' + (myDraw ? ' pickable-deck' : '');
    stockStack.appendChild(buildBackCard());
    const stockCount = document.createElement('div');
    stockCount.className = 'stock-count';
    stockCount.textContent = s.drawPile.length;
    stockStack.appendChild(stockCount);
    if (myDraw) stockStack.addEventListener('click', () => drawFromHuman('stock', null));
    stockPile.appendChild(stockStack);
    els.table.appendChild(stockPile);

    const throwPile = document.createElement('div');
    throwPile.className = 'pile';
    throwPile.innerHTML = '<div class="pile-label">Table</div>';
    const throwCards = document.createElement('div');
    throwCards.className = 'pile-cards throw-pile';
    if (!s.currentThrow.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-slot';
      throwCards.appendChild(empty);
    } else {
      s.currentThrow.forEach((c) => {
        throwCards.appendChild(buildCardEl(c, {
          extraClass: myDraw ? 'pickable' : '',
          onClick: myDraw ? () => drawFromHuman('table', c.id) : null,
        }));
      });
    }
    throwPile.appendChild(throwCards);
    els.table.appendChild(throwPile);

    if (s.pendingThrow.length) {
      const justWrap = document.createElement('div');
      justWrap.className = 'pile';
      justWrap.innerHTML = '<div class="pile-label">Just Played</div>';
      const justCards = document.createElement('div');
      justCards.className = 'pile-cards';
      s.pendingThrow.forEach((c) => justCards.appendChild(buildCardEl(c)));
      justWrap.appendChild(justCards);
      els.table.appendChild(justWrap);
    }

    // Centre status and the actions for whose turn it is
    const center = document.createElement('div');
    center.className = 'center-status';
    const turnMsg = document.createElement('div');
    turnMsg.className = 'turn-msg';
    turnMsg.textContent = myTurn ? 'Your turn!' : `Waiting for ${label(actor ? actor.id : null)}…`;
    center.appendChild(turnMsg);
    const roundTag = document.createElement('div');
    roundTag.className = 'round-tag';
    roundTag.textContent = `Round ${s.roundNumber}`;
    center.appendChild(roundTag);

    const actionRow = document.createElement('div');
    actionRow.className = 'action-row';
    const hint = document.createElement('div');
    hint.className = 'pickup-hint';
    if (myDecide) {
      hint.textContent = `Your hand is ${myTotal} — you can show, or stay called and continue:`;
      const showBtn = document.createElement('button');
      showBtn.className = 'btn-primary';
      showBtn.textContent = 'Show!';
      showBtn.disabled = !(me.hasCalled && myTotal < Engine.RULES.callThreshold);
      showBtn.addEventListener('click', () => afterHumanMove(Game.humanShow(game)));
      actionRow.appendChild(showBtn);
      const continueBtn = document.createElement('button');
      continueBtn.className = 'btn-secondary';
      continueBtn.textContent = "Don't Show";
      continueBtn.addEventListener('click', () => afterHumanMove(Game.humanPassShow(game)));
      actionRow.appendChild(continueBtn);
    } else if (myThrow) {
      hint.textContent = me.hasCalled
        ? `Called — hand is ${myTotal}, need under 11 to show (next turn). Throw a card:`
        : `Hand is ${myTotal}${myTotal < Engine.RULES.callThreshold ? " — you'll be called after this turn." : '.'} Throw a card:`;
      const throwBtn = document.createElement('button');
      throwBtn.className = 'btn-secondary';
      throwBtn.textContent = `Throw Selected (${selected.size})`;
      throwBtn.disabled = selected.size === 0;
      throwBtn.addEventListener('click', () => {
        const ids = Array.from(selected);
        selected = new Set();
        afterHumanMove(Game.humanThrow(game, ids));
      });
      actionRow.appendChild(throwBtn);
    } else if (myDraw) {
      hint.textContent = 'Click the deck, or any card on the table pile, to draw:';
    } else {
      hint.textContent = actor && actor.kind === 'decide'
        ? `${label(actor.id)} is deciding whether to show…`
        : (actor && actor.kind === 'draw' ? 'They are drawing a card…' : 'Sit tight — not your turn.');
    }
    center.appendChild(hint);
    center.appendChild(actionRow);
    els.table.appendChild(center);

    const discardPile = document.createElement('div');
    discardPile.className = 'pile';
    discardPile.innerHTML = '<div class="pile-label">Discard</div>';
    const discardCards = document.createElement('div');
    discardCards.className = 'pile-cards';
    const top = s.discardPile[s.discardPile.length - 1];
    if (top) discardCards.appendChild(buildCardEl(top));
    discardPile.appendChild(discardCards);
    els.table.appendChild(discardPile);

    // My hand (click to select cards to throw)
    els.handRow.innerHTML = '';
    const canSelect = myThrow;
    me.hand.forEach((card) => {
      const isSel = selected.has(card.id);
      els.handRow.appendChild(buildCardEl(card, {
        extraClass: isSel ? 'selected' : '',
        onClick: canSelect ? () => {
          if (selected.has(card.id)) selected.delete(card.id); else selected.add(card.id);
          render();
        } : null,
      }));
    });
    els.yourTotal.textContent = `Hand total: ${myTotal}` + (me.hasCalled ? ' — Called!' : '');
    els.yourTotal.classList.toggle('low', me.hasCalled);

    if (myTurn && !lastYourTurn) showToast(els.turnToast, "It's your turn!");
    lastYourTurn = myTurn;
  }

  /* ---------- Your moves ---------- */

  function afterHumanMove(res) {
    if (!res.ok) return toast(res.error);
    announce();
    if (game.state.status !== 'playing') return endRound();
    render();
    scheduleBot();
  }

  function drawFromHuman(source, cardId) {
    afterHumanMove(source === 'stock' ? Game.humanDraw(game, 'stock') : Game.humanDraw(game, 'table', cardId));
  }

  /* ---------- Computer turns ---------- */

  function scheduleBot() {
    clearTimeout(botTimer);
    if (!game) return;
    const bot = Game.botToMove(game);
    if (!bot) return;
    botTimer = setTimeout(runBot, Bots.stepDelay(bot.difficulty));
  }

  function runBot() {
    if (!game) return;
    const res = Game.botStep(game);
    if (!res) return;
    if (!res.ok) return toast(res.error);
    announce();
    if (game.state.status !== 'playing') return endRound();
    render();
    scheduleBot();
  }

  /* ---------- Round and game over ---------- */

  function resultsTable(table, results) {
    table.innerHTML = '<tr><th>#</th><th>Player</th><th>Hand</th><th>Total</th><th>Points</th><th>Score</th></tr>';
    results.slice().sort((a, b) => a.points - b.points).forEach((r, i) => {
      const tr = document.createElement('tr');
      if (r.isWinner) tr.className = 'winner-row';
      const handTd = document.createElement('td');
      handTd.className = 'mini-hand';
      r.hand.forEach((c) => handTd.appendChild(buildMiniCard(c)));
      let tags = '';
      if (r.isWinner) tags += '<span class="tag-winner">🏆 WINNER</span>';
      if (r.isCaller) tags += '<span class="tag-caller">SHOWED</span>';
      if (r.eliminated) tags += '<span class="tag-out">OUT</span>';
      tr.innerHTML = `<td>${i + 1}</td><td>${escapeHtml(label(r.id))}${tags}</td>`;
      tr.appendChild(handTd);
      tr.insertAdjacentHTML('beforeend', `<td>${r.total}</td><td>${r.points > 0 ? '+' + r.points : r.points}</td><td>${r.newScore}</td>`);
      table.appendChild(tr);
    });
  }

  function endRound() {
    clearTimeout(botTimer);
    render();
    const s = game.state;
    const r = s.lastResult;
    if (s.status === 'finished') {
      els.finishedTitle.textContent = `${label(s.winnerId)} ${verb(s.winnerId, 'win', 'wins')} the game!`;
      resultsTable(els.finishedTable, r.results);
      els.finished.classList.remove('hidden');
      return;
    }
    els.roundEndTitle.textContent = r.asaf
      ? `${label(r.callerId)} showed — ASAF!`
      : `${label(r.callerId)} ${verb(r.callerId, 'showed', 'showed')} — round over`;
    resultsTable(els.roundEndTable, r.results);
    els.roundEndControls.innerHTML = '<button class="btn-primary" id="next-round-btn">Next Round</button>';
    $('next-round-btn').addEventListener('click', () => {
      els.roundEnd.classList.add('hidden');
      Game.nextRound(game);
      announce();
      render();
      scheduleBot();
    });
    els.roundEnd.classList.remove('hidden');
  }
})();
