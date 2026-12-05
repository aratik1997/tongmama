/* Screen logic for offline Go Fish. The rules live in engine.js, the computer players in bots.js and the turn
   flow in controller.js. This file draws the same layout and classes as the online pond, so the offline game
   uses the online stylesheet unchanged. */
(function () {
  'use strict';

  const Game = window.GoFishController;
  const Engine = window.GoFishEngine;
  const Bots = window.GoFishBots;
  const YOU = 'you';

  const $ = (id) => document.getElementById(id);
  const els = {
    setup: $('setup'), game: $('game'), start: $('start-btn'), botCount: $('bot-count'),
    difficulty: $('difficulty'), sets: $('sets-label'), banner: $('turn-banner'), ring: $('table-ring'),
    seats: $('seats-layer'), deck: $('deck-count'), handCards: $('hand-cards'), myBooks: $('my-books'),
    askHint: $('ask-hint'), goFish: $('go-fish-btn'), toast: $('toast'), winner: $('winner-overlay'),
    winnerTitle: $('winner-title'), winnerName: $('winner-name'), winnerBooks: $('winner-books'),
    playAgain: $('play-again-btn'), backHome: $('back-home-btn'), scoreboard: $('scoreboard-overlay'),
    scoreList: $('scoreboard-list'), rules: $('rules-overlay'), tiebreak: $('tiebreak-overlay'),
    tiebreakGrid: $('tiebreak-fish-grid'), tiebreakMsg: $('tiebreak-turn-msg'),
  };

  let game = null;
  let botTimer = null;
  let toastTimer = null;
  let selectedFish = null;
  let shownEvents = 0;
  let settings = { botCount: 2, difficulty: 'medium' };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function showToast(text) {
    els.toast.textContent = text;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
  }

  function label(id) {
    return id === YOU ? 'You' : Game.nameOf(game, id);
  }

  function verb(id, youForm, themForm) {
    return id === YOU ? youForm : themForm;
  }

  function fishName(key) {
    return Engine.fishInfo(key).name;
  }

  function fishEmoji(key) {
    return Engine.fishInfo(key).emoji;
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
    selectedFish = null;
    shownEvents = 0;
    els.sets.textContent = Engine.activeKeys(game.state.setCount).length + ' sets';
    els.winner.style.display = 'none';
    els.tiebreak.style.display = 'none';
    show('game');
    render();
    announce();
    scheduleBot();
  }

  function showSetup() {
    clearTimeout(botTimer);
    game = null;
    selectedFish = null;
    els.winner.style.display = 'none';
    els.tiebreak.style.display = 'none';
    els.scoreboard.style.display = 'none';
    show('setup');
  }

  $('leave-btn').addEventListener('click', showSetup);
  els.backHome.addEventListener('click', showSetup);
  els.playAgain.addEventListener('click', newGame);
  $('rules-home-btn').addEventListener('click', () => { els.rules.style.display = 'flex'; });
  $('rules-btn').addEventListener('click', () => { els.rules.style.display = 'flex'; });
  $('rules-close-btn').addEventListener('click', () => { els.rules.style.display = 'none'; });
  $('scoreboard-btn').addEventListener('click', () => { renderScoreboard(); els.scoreboard.style.display = 'flex'; });
  $('scoreboard-close-btn').addEventListener('click', () => { els.scoreboard.style.display = 'none'; });

  /* ---------- Messages ---------- */

  function describe(ev) {
    switch (ev.type) {
      case 'caught':
        return `${label(ev.askerId)} ${verb(ev.askerId, 'take', 'takes')} ${ev.count} ${fishName(ev.fish)} from ${label(ev.targetId)}`;
      case 'go_fish_prompt':
        return `${label(ev.askerId)} ${verb(ev.askerId, 'ask', 'asks')} ${label(ev.targetId)} for ${fishName(ev.fish)}. Go fish!`;
      case 'go_fish_result':
        return ev.matched
          ? `${label(ev.askerId)} ${verb(ev.askerId, 'draw', 'draws')} the ${fishName(ev.fish)}!`
          : `${label(ev.askerId)} ${verb(ev.askerId, 'draw', 'draws')} from the pond`;
      case 'set_completed':
        return `${label(ev.playerId)} ${verb(ev.playerId, 'make', 'makes')} a book`;
      case 'tiebreak_start':
        return 'Tied for most books! Guess a fish. The first right guess wins.';
      case 'tiebreak_guess':
        return ev.matched ? `${label(ev.playerId)} guessed right!` : `${label(ev.playerId)} guessed wrong`;
      case 'game_finished':
        return `${label(ev.winnerId)} ${verb(ev.winnerId, 'win', 'wins')}!`;
      default:
        return null;
    }
  }

  function announce() {
    const events = game.state.events;
    const lines = events.slice(shownEvents).map(describe).filter(Boolean);
    shownEvents = events.length;
    if (lines.length) showToast(lines.slice(-2).join(' · '));
  }

  /* ---------- Rendering ---------- */

  function renderSeats(actor, s) {
    els.seats.innerHTML = '';
    const players = game.players;
    const n = players.length;
    players.forEach((p, i) => {
      // You sit at the bottom of the ring; the others follow round it.
      const angle = (Math.PI / 2) + (i * 2 * Math.PI) / n;
      const x = 50 + 42 * Math.cos(angle);
      const y = 50 + 42 * Math.sin(angle);
      const st = Engine.playerById(s, p.id);
      const seat = document.createElement('div');
      seat.className = 'seat' + (p.id === YOU ? ' me' : '')
        + (actor && actor.id === p.id ? ' current-turn' : '')
        + (isAskable(p) ? ' askable' : '');
      seat.style.left = x + '%';
      seat.style.top = y + '%';
      seat.dataset.id = p.id;
      seat.innerHTML = `
        <div class="seat-avatar">${escapeHtml((p.name || '?').trim().charAt(0).toUpperCase())}</div>
        <div class="seat-name">${escapeHtml(p.name)}</div>
        <div class="seat-hand-count">🃏 ${st.hand.length}</div>
        <div class="seat-books">${st.books.map((k) => `<div class="book-chip" title="${escapeHtml(fishName(k))}">${fishEmoji(k)}</div>`).join('')}</div>`;
      els.seats.appendChild(seat);
    });
  }

  function isAskable(p) {
    const actor = Engine.currentActor(game.state);
    return !!selectedFish && p.id !== YOU && !!actor && actor.id === YOU && actor.kind === 'ask';
  }

  function render() {
    if (!game) return;
    const s = game.state;
    const actor = Engine.currentActor(s);
    const me = Engine.playerById(s, YOU);
    const myAsk = !!actor && actor.id === YOU && actor.kind === 'ask';
    const myRespond = !!actor && actor.id === YOU && actor.kind === 'respond';
    const myGuess = !!actor && actor.id === YOU && actor.kind === 'guess';

    // Turn banner, like the online game
    let text = '';
    if (s.status === 'finished') text = 'Game over';
    else if (myGuess) text = 'Tiebreak: your guess!';
    else if (s.status === 'tiebreak') text = `Tiebreak: ${label(actor.id)} is guessing…`;
    else if (myRespond) text = `${label(s.pending.askerId)} asked you for ${fishName(s.pending.fish)}`;
    else if (actor && actor.kind === 'respond') text = `Waiting for ${label(s.pending.targetId)} to respond…`;
    else if (myAsk) text = 'Your turn! Pick a fish, then ask a fisher.';
    else if (actor) text = `${label(actor.id)} is fishing…`;
    els.banner.textContent = text;
    els.banner.classList.toggle('mine', myAsk || myRespond || myGuess);

    renderSeats(actor, s);
    els.deck.textContent = s.deck.length;

    // Hand: sorted so the same fish sit together, as the online hand does
    els.myBooks.innerHTML = me.books.map((k) => `<div class="book-chip" title="${escapeHtml(fishName(k))}">${fishEmoji(k)}</div>`).join('');
    els.handCards.innerHTML = '';
    if (myGuess) {
      els.askHint.style.display = 'none';
      els.handCards.innerHTML = Engine.activeKeys(s.setCount).map((key) => `
        <div class="play-card" data-guess="${escapeHtml(key)}">
          <div class="pc-emoji">${fishEmoji(key)}</div>
          <div class="pc-name">${escapeHtml(fishName(key))}</div>
        </div>`).join('');
    } else {
      els.askHint.style.display = myAsk ? 'block' : 'none';
      const counts = {};
      me.hand.forEach((f) => { counts[f] = (counts[f] || 0) + 1; });
      Object.keys(counts).sort((a, b) => Engine.fishIndex(a) - Engine.fishIndex(b)).forEach((key) => {
        const card = document.createElement('div');
        card.className = 'play-card' + (myAsk ? '' : ' disabled-ask') + (selectedFish === key ? ' selected' : '');
        card.dataset.fish = key;
        card.innerHTML = `
          <div class="pc-number">${counts[key]}</div>
          <div class="pc-emoji">${fishEmoji(key)}</div>
          <div class="pc-name">${escapeHtml(fishName(key))}</div>`;
        els.handCards.appendChild(card);
      });
    }

    els.goFish.style.display = myRespond ? 'flex' : 'none';
    els.tiebreak.style.display = myGuess ? 'flex' : 'none';
    if (myGuess) renderTiebreak(s);
  }

  function renderTiebreak(s) {
    const tb = s.tiebreak;
    els.tiebreakMsg.textContent = 'Your guess! Pick a fish:';
    els.tiebreakGrid.innerHTML = Engine.activeKeys(s.setCount).map((key) =>
      `<button type="button" data-guess="${escapeHtml(key)}"><span class="fg-emoji">${fishEmoji(key)}</span>${escapeHtml(fishName(key))}</button>`).join('');
  }

  function renderScoreboard() {
    const rows = game.players.map((p) => ({ name: p.name, books: Engine.playerById(game.state, p.id).books.length }))
      .sort((a, b) => b.books - a.books);
    els.scoreList.innerHTML = rows.map((r, i) => `
      <li><span class="scoreboard-rank">#${i + 1}</span><span class="scoreboard-name">${escapeHtml(r.name)}</span><span class="scoreboard-count">${r.books} 📚</span></li>`).join('');
  }

  /* ---------- Your moves ---------- */

  function afterHumanMove(res) {
    if (!res.ok) return showToast(res.error);
    selectedFish = null;
    announce();
    if (game.state.status === 'finished') return showWinner();
    render();
    scheduleBot();
  }

  els.handCards.addEventListener('click', (e) => {
    const guess = e.target.closest('[data-guess]');
    if (guess) return afterHumanMove(Game.humanGuess(game, guess.dataset.guess));
    const card = e.target.closest('[data-fish]');
    if (!card || card.classList.contains('disabled-ask')) return;
    selectedFish = selectedFish === card.dataset.fish ? null : card.dataset.fish;
    render();
  });

  els.tiebreakGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-guess]');
    if (!btn) return;
    afterHumanMove(Game.humanGuess(game, btn.dataset.guess));
  });

  els.seats.addEventListener('click', (e) => {
    const seat = e.target.closest('.seat');
    if (!seat || !isAskable({ id: seat.dataset.id })) return;
    const fish = selectedFish;
    afterHumanMove(Game.humanAsk(game, seat.dataset.id, fish));
  });

  els.goFish.addEventListener('click', () => afterHumanMove(Game.humanGoFish(game)));

  /* ---------- Computer turns ---------- */

  function scheduleBot() {
    clearTimeout(botTimer);
    if (!game) return;
    const bot = Game.botToMove(game);
    if (!bot) return;
    let delay;
    if (bot.kind === 'ask') delay = Bots.askDelay(bot.difficulty);
    else if (bot.kind === 'respond') delay = Bots.respondDelay();
    else delay = Bots.guessDelay();
    botTimer = setTimeout(runBot, delay);
  }

  function runBot() {
    if (!game) return;
    const res = Game.botStep(game);
    if (!res) return;
    if (!res.ok) return showToast(res.error);
    announce();
    if (game.state.status === 'finished') return showWinner();
    render();
    scheduleBot();
  }

  /* ---------- Winner ---------- */

  function showWinner() {
    clearTimeout(botTimer);
    render();
    const s = game.state;
    els.winnerTitle.textContent = s.winnerId === YOU ? '🏆 You win!' : '🏆 We have a winner!';
    els.winnerName.textContent = label(s.winnerId);
    els.winnerBooks.innerHTML = game.players.slice()
      .sort((a, b) => Engine.playerById(s, b.id).books.length - Engine.playerById(s, a.id).books.length)
      .map((p) => {
        const books = Engine.playerById(s, p.id).books;
        return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px;margin:0 6px;">
          <div style="font-size:12px;font-weight:700;">${escapeHtml(p.name)} (${books.length})</div>
          <div class="seat-books">${books.map((k) => `<div class="book-chip">${fishEmoji(k)}</div>`).join('')}</div>
        </div>`;
      }).join('');
    els.winner.style.display = 'flex';
  }
})();
