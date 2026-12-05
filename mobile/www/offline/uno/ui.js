/* Screen logic for offline UNO. The rules live in engine.js, the computer players in bots.js and the turn flow
   in controller.js. This file draws the game with the same markup and classes as the online UNO, so the
   offline version uses the online stylesheet unchanged. */
(function () {
  'use strict';

  const Game = window.UnoController;
  const Engine = window.UnoEngine;
  const Bots = window.UnoBots;
  const YOU = 'you';
  const CARD_LABELS = { skip: '⛔', reverse: '🔁', draw2: '+2', wild: '★', wild4: '+4' };
  const PLAYER_COLORS = { you: '#f4c542', bot1: '#3a6fd8', bot2: '#2a9d5c', bot3: '#e63946' };

  const $ = (id) => document.getElementById(id);
  const els = {
    home: $('screen-home'), game: $('screen-game'), start: $('start-btn'), botCount: $('bot-count'),
    difficulty: $('difficulty'), target: $('target'), targetLabel: $('target-label'),
    strip: $('opponents-strip'), discard: $('discard-pile'), drawPile: $('draw-pile'),
    colorInd: $('color-indicator'), banner: $('turn-banner'), myLabel: $('my-name-label'),
    hand: $('my-hand'), passBtn: $('btn-pass'), myScore: $('my-score'), roundNo: $('round-no'),
    colorPicker: $('color-picker'), scorePanel: $('score-panel'), scoreList: $('score-list'),
    scoreTarget: $('score-target'), roundEnd: $('round-end-overlay'), roundEndTitle: $('round-end-title'),
    roundEndBody: $('round-end-body'), nextRound: $('btn-next-round'), leaveRound: $('btn-leave-round'),
    gameOver: $('game-over-overlay'), gameOverWinner: $('game-over-winner'), gameOverScores: $('game-over-scores'),
    playAgain: $('btn-play-again'), backHome: $('btn-back-home'), toasts: $('toast-container'),
    rules: $('rules-overlay'),
  };

  let game = null;
  let botTimer = null;
  let settings = { botCount: 2, difficulty: 'medium', targetScore: 500 };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function toast(text, cls) {
    const el = document.createElement('div');
    el.className = 'toast' + (cls ? ' ' + cls : '');
    el.textContent = text;
    els.toasts.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function showScreen(which) {
    els.home.classList.toggle('active', which === 'home');
    els.game.classList.toggle('active', which === 'game');
  }

  function playerName(id) {
    const p = Game.playerById(game, id);
    return p ? p.name : '???';
  }

  function playerColor(id) {
    return PLAYER_COLORS[id] || '#a6a9c8';
  }

  function cardColorClass(card) {
    return (card.type === 'wild' || card.type === 'wild4') ? 'wild' : card.color;
  }

  function cardLabel(card) {
    return card.type === 'number' ? String(card.value) : (CARD_LABELS[card.type] || '?');
  }

  /** The same card element the online game builds. */
  function buildCardEl(card) {
    const el = document.createElement('div');
    el.className = `card ${cardColorClass(card)}`;
    el.dataset.cardId = card.id;
    const face = document.createElement('div');
    face.className = 'card-face' + (card.type === 'skip' || card.type === 'reverse' ? ' small-icon' : '');
    face.textContent = cardLabel(card);
    el.appendChild(face);
    return el;
  }

  /* ---------- Setup ---------- */

  els.start.addEventListener('click', () => {
    settings = {
      botCount: Number(els.botCount.value),
      difficulty: els.difficulty.value,
      targetScore: Number(els.target.value),
    };
    newGame();
  });

  function newGame() {
    clearTimeout(botTimer);
    const bots = [];
    for (let i = 0; i < settings.botCount; i++) bots.push({ name: 'Bot ' + (i + 1), difficulty: settings.difficulty });
    game = Game.createGame({ humanName: 'You', bots, targetScore: settings.targetScore });
    els.targetLabel.textContent = 'to ' + settings.targetScore;
    els.scoreTarget.textContent = settings.targetScore;
    els.roundEnd.classList.add('hidden');
    els.gameOver.classList.add('hidden');
    showScreen('game');
    Game.startRound(game);
    render();
    scheduleBot();
  }

  function showSetup() {
    clearTimeout(botTimer);
    game = null;
    els.roundEnd.classList.add('hidden');
    els.gameOver.classList.add('hidden');
    els.scorePanel.classList.add('hidden');
    showScreen('home');
  }

  $('btn-leave-game').addEventListener('click', showSetup);
  els.backHome.addEventListener('click', showSetup);
  els.leaveRound.addEventListener('click', showSetup);
  els.playAgain.addEventListener('click', newGame);

  $('btn-rules-home').addEventListener('click', () => els.rules.classList.remove('hidden'));
  $('btn-rules-game').addEventListener('click', () => els.rules.classList.remove('hidden'));
  $('btn-close-rules').addEventListener('click', () => els.rules.classList.add('hidden'));
  $('btn-toggle-score').addEventListener('click', () => { renderScores(); els.scorePanel.classList.toggle('hidden'); });
  $('btn-close-score').addEventListener('click', () => els.scorePanel.classList.add('hidden'));

  /* ---------- Rendering ---------- */

  function isMyTurn() {
    return !!game && game.round.roundActive && Game.currentPlayer(game) === YOU;
  }

  function render() {
    if (!game) return;
    const round = game.round;
    const current = Game.currentPlayer(game);

    // Opponents, in turn order, like the online strip
    els.strip.innerHTML = '';
    round.turnOrder.filter((id) => id !== YOU).forEach((id) => {
      const count = (round.hands[id] || []).length;
      const wrap = document.createElement('div');
      wrap.className = 'opponent-card' + (current === id ? ' active-turn' : '');
      wrap.innerHTML = `
        <span class="player-dot" style="background:${playerColor(id)}"></span>
        <div class="opponent-name">${escapeHtml(playerName(id))}</div>
        <div class="opponent-count">🂠 × ${count}</div>
        ${count === 1 ? '<div class="uno-flag">UNO!</div>' : ''}`;
      els.strip.appendChild(wrap);
    });

    // Discard pile and the color in play
    els.discard.innerHTML = '';
    const top = Engine.topCard(round);
    if (top) els.discard.appendChild(buildCardEl(top));
    els.colorInd.className = `color-indicator ${round.currentColor || ''}`;

    // Turn banner
    if (!round.roundActive) {
      els.banner.textContent = '';
    } else if (isMyTurn()) {
      els.banner.textContent = round.pendingDraw.amount > 0
        ? `Your turn — stack another +2 or draw ${round.pendingDraw.amount}!`
        : 'Your turn!';
    } else {
      els.banner.textContent = `Waiting for ${playerName(current)}…`;
    }

    // My hand
    els.hand.innerHTML = '';
    (round.hands[YOU] || []).forEach((card) => {
      const el = buildCardEl(card);
      const drawnHere = round.drawnCardPendingId === card.id;
      const playable = isMyTurn() && (drawnHere || (!round.drawnCardPendingId && Engine.isPlayable(round, YOU, card)));
      el.classList.add(playable ? 'playable' : 'unplayable');
      if (drawnHere) el.classList.add('pending-draw');
      el.addEventListener('click', () => onHandCardClick(card, playable));
      els.hand.appendChild(el);
    });

    els.drawPile.onclick = () => { if (isMyTurn() && !round.drawnCardPendingId) drawForHuman(); };
    const showPass = isMyTurn() && !!round.drawnCardPendingId;
    els.passBtn.classList.toggle('hidden', !showPass);

    els.myLabel.textContent = 'You';
    els.myScore.textContent = Game.playerById(game, YOU).score;
    els.roundNo.textContent = round.roundNumber;
    els.scoreTarget.textContent = game.targetScore;
  }

  function renderScores() {
    const rows = game.players.slice().sort((a, b) => a.score - b.score);
    els.scoreList.innerHTML = rows.map((p, i) => `
      <li class="${i === 0 ? 'rank-1' : ''}"><span><span class="rank-num">#${i + 1}</span>${escapeHtml(p.name)}</span><span>${p.score} pts</span></li>`).join('');
  }

  /* ---------- Your moves ---------- */

  function afterHumanMove(res) {
    if (!res.ok) return toast(res.error);
    if (res.unoPlayerId) toast(playerName(res.unoPlayerId) + ' says UNO!', 'uno-toast');
    if (res.roundEnded) return endRound();
    render();
    scheduleBot();
  }

  function chooseColorThen(callback) {
    els.colorPicker.classList.remove('hidden');
    const onPick = (e) => {
      const btn = e.target.closest('[data-color]');
      if (!btn) return;
      els.colorPicker.removeEventListener('click', onPick);
      els.colorPicker.classList.add('hidden');
      callback(btn.dataset.color);
    };
    els.colorPicker.addEventListener('click', onPick);
  }

  function onHandCardClick(card, playable) {
    if (!playable || !isMyTurn()) return;
    if (card.type === 'wild' || card.type === 'wild4') {
      chooseColorThen((color) => afterHumanMove(Game.play(game, YOU, card.id, color)));
    } else {
      afterHumanMove(Game.play(game, YOU, card.id, null));
    }
  }

  function drawForHuman() {
    if (!isMyTurn()) return;
    const res = Game.draw(game, YOU);
    if (!res.ok) return toast(res.error);
    if (!res.passed) {
      render();
      return; // the drawn card is playable: play it or keep it
    }
    if (res.forced) toast(`You drew ${res.drawn} cards`);
    render();
    scheduleBot();
  }

  els.passBtn.addEventListener('click', () => {
    if (!isMyTurn()) return;
    const res = Game.pass(game, YOU);
    if (!res.ok) return toast(res.error);
    render();
    scheduleBot();
  });

  /* ---------- Computer turns ---------- */

  function scheduleBot() {
    clearTimeout(botTimer);
    if (!game || !game.round.roundActive) return;
    const bot = Game.botToMove(game);
    if (!bot) return;
    botTimer = setTimeout(runBot, Bots.thinkDelay(bot.difficulty));
  }

  function runBot() {
    if (!game || !game.round.roundActive) return;
    const res = Game.botStep(game);
    if (!res) return;
    if (res.unoPlayerId) toast(playerName(res.unoPlayerId) + ' says UNO!', 'uno-toast');
    if (res.roundEnded) return endRound();
    render();
    scheduleBot();
  }

  /* ---------- Round and game over ---------- */

  function endRound() {
    clearTimeout(botTimer);
    render();
    const result = game.roundResult;
    const winner = playerName(result.winnerId);

    if (result.finished) {
      const board = game.players.slice().sort((a, b) => a.score - b.score);
      els.gameOverWinner.textContent = `${playerName(game.overallWinnerId)} wins the game!`;
      els.gameOverScores.innerHTML = board.map((p, i) => `
        <li class="${i === 0 ? 'rank-1' : ''}"><span><span class="rank-num">#${i + 1}</span>${escapeHtml(p.name)}</span><span>${p.score} pts</span></li>`).join('');
      els.gameOver.classList.remove('hidden');
      return;
    }

    els.roundEndTitle.textContent = `${winner} went out!`;
    els.roundEndBody.innerHTML = `<table><tr><th>Player</th><th>Cards left</th><th>Points</th><th>Total</th></tr>` +
      result.breakdown.map((row) => {
        const p = Game.playerById(game, row.sessionId);
        return `<tr><td>${escapeHtml(p.name)}</td><td>${row.cardsLeft}</td><td>+${row.pointsAdded}</td><td>${p.score}</td></tr>`;
      }).join('') + '</table>';
    els.roundEnd.classList.remove('hidden');
    els.nextRound.onclick = () => {
      els.roundEnd.classList.add('hidden');
      Game.startRound(game);
      render();
      scheduleBot();
    };
  }
})();
