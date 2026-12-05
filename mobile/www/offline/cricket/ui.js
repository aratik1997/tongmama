/* Screen logic for offline Reflex Cricket. The rules live in match.js, the World Cup in worldcup.js and the
   squads in teams.js. This file only reads the game and draws it. */
(function () {
  'use strict';

  const M = window.CricketMatch;
  const WC = window.CricketWorldCup;
  const TEAMS = window.CricketTeams;
  const HUMAN = 'you';
  const TICK_MS = 9; // the same stopwatch speed as the website

  const $ = (id) => document.getElementById(id);
  const screens = ['home', 'single-setup', 'wc-setup', 'toss', 'play', 'wc'];
  const els = {
    toast: $('toast'),
    singleTeam: $('single-team'), singleOpp: $('single-opp'), singleOvers: $('single-overs'),
    singleWickets: $('single-wickets'), singleStart: $('single-start'),
    wcTeam: $('wc-team'), wcSize: $('wc-size'), wcOvers: $('wc-overs'), wcWickets: $('wc-wickets'), wcStart: $('wc-start'),
    tossText: $('toss-text'), tossCallBtns: $('toss-call-buttons'), tossDecisionBtns: $('toss-decision-buttons'),
    tossNext: $('toss-next'),
    scoreboard: $('scoreboard'), status: $('status'), stopwatch: $('stopwatch'), hitBtn: $('hit-btn'),
    hitResult: $('hit-result'), hitZone: $('hit-zone'), autoplayRow: $('autoplay-row'), pickers: $('pickers'),
    pickBatsman: $('pick-batsman'), pickBowler: $('pick-bowler'), statsBtn: $('stats-btn'),
    statsModal: $('stats-modal'), statsBody: $('stats-body'), statsClose: $('stats-close'),
    overModal: $('over-modal'), overTitle: $('over-title'), overBody: $('over-body'), overActions: $('over-actions'),
    wcTitle: $('wc-title'), wcBody: $('wc-body'), wcAction: $('wc-action'),
  };

  let match = null;        // the match on the play screen
  let wc = null;           // the World Cup, when playing one
  let wcFixture = null;    // the fixture being played in a World Cup
  let tickValue = 0;
  let tickStart = 0;
  let rafId = null;
  let stopped = false;
  let toastTimer = null;

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function toast(text) {
    els.toast.textContent = text;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2600);
  }

  function show(name) {
    screens.forEach((s) => { $(s).hidden = s !== name; });
  }

  function teamName(id) {
    const t = TEAMS.find((x) => x.id === id);
    return t ? t.name : '???';
  }

  function teamCode(id) {
    const t = TEAMS.find((x) => x.id === id);
    return t ? t.code : '???';
  }

  function playerName(id) {
    const all = match ? match.team1.squad.concat(match.team2.squad) : [];
    const p = all.find((x) => x.id === id);
    return p ? p.name : '';
  }

  function options(list, selectedId) {
    return list.map((t) => `<option value="${t.id}"${t.id === selectedId ? ' selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.code)})</option>`).join('');
  }

  /* ---------- Home and setup ---------- */

  function showHome() {
    stopClock();
    match = null;
    wc = null;
    wcFixture = null;
    show('home');
  }

  function showSingleSetup() {
    const top10 = TEAMS.filter((t) => t.tier === 'top10').sort((a, b) => a.name.localeCompare(b.name));
    els.singleTeam.innerHTML = options(top10, null);
    els.singleOpp.innerHTML = options(top10, null);
    els.singleOpp.selectedIndex = Math.min(1, top10.length - 1);
    show('single-setup');
  }

  function showWcSetup() {
    const all = TEAMS.slice().sort((a, b) => (a.tier === b.tier ? a.name.localeCompare(b.name) : (a.tier === 'top10' ? -1 : 1)));
    els.wcTeam.innerHTML = options(all, null);
    show('wc-setup');
  }

  els.singleStart.addEventListener('click', () => {
    const teamId = Number(els.singleTeam.value);
    const oppId = Number(els.singleOpp.value);
    if (teamId === oppId) return toast('Pick two different teams');
    const overs = Math.max(1, Math.min(20, Number(els.singleOvers.value) || 5));
    const wickets = Math.max(1, Math.min(10, Number(els.singleWickets.value) || 3));
    match = M.createMatch({ team1: TEAMS.find((t) => t.id === teamId), team2: TEAMS.find((t) => t.id === oppId), overs, wickets, humanTeamId: teamId });
    wc = null;
    startToss();
  });

  els.wcStart.addEventListener('click', () => {
    const teamId = Number(els.wcTeam.value);
    const size = Math.max(6, Math.min(16, Number(els.wcSize.value) || 8));
    const overs = Math.max(1, Math.min(20, Number(els.wcOvers.value) || 5));
    const wickets = Math.max(1, Math.min(10, Number(els.wcWickets.value) || 3));
    wc = WC.createWorldCup({ teams: TEAMS, userTeamId: teamId, numTeams: size, overs, wickets });
    showWorldCup();
  });

  /* ---------- Toss ---------- */

  function startToss() {
    show('toss');
    renderToss();
  }

  function renderToss() {
    const m = match;
    els.tossCallBtns.hidden = true;
    els.tossDecisionBtns.hidden = true;
    els.tossNext.hidden = true;

    if (m.status === 'toss_call') {
      if (M.isHuman(m, m.tossCallerId)) {
        els.tossText.textContent = `You call the toss. Heads or tails?`;
        els.tossCallBtns.hidden = false;
      } else {
        els.tossText.textContent = `${teamName(m.tossCallerId)} call the toss...`;
        els.tossNext.hidden = false;
        els.tossNext.textContent = 'Flip the coin';
        els.tossNext.onclick = () => { M.tossCall(m, null); renderToss(); };
      }
      return;
    }

    if (m.status === 'toss') {
      const callerTxt = `${teamName(m.tossCallerId)} called ${m.tossCall}`;
      const flipTxt = `the coin landed ${m.tossFlip}`;
      if (M.isHuman(m, m.tossWinnerId)) {
        els.tossText.textContent = `${callerTxt} and ${flipTxt}. You won the toss. Bat or bowl?`;
        els.tossDecisionBtns.hidden = false;
      } else {
        els.tossText.textContent = `${callerTxt} and ${flipTxt}. ${teamName(m.tossWinnerId)} won the toss...`;
        els.tossNext.hidden = false;
        els.tossNext.textContent = 'Continue';
        els.tossNext.onclick = () => { M.tossDecision(m, null); afterComputerTurns(); };
      }
    }
  }

  els.tossCallBtns.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-call]');
    if (!btn) return;
    M.tossCall(match, btn.dataset.call);
    renderToss();
  });

  els.tossDecisionBtns.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-decision]');
    if (!btn) return;
    M.tossDecision(match, btn.dataset.decision);
    afterComputerTurns();
  });

  /* ---------- Play ---------- */

  /** Runs the computer's innings if it is batting, then shows the play screen (or the result). */
  function afterComputerTurns() {
    M.advanceComputer(match);
    if (match.status === 'completed') return showResult();
    showPlay();
  }

  function showPlay() {
    show('play');
    renderScoreboard();
    const inn = M.currentInnings(match);
    const mine = inn && M.isHuman(match, inn.battingId);
    els.hitZone.hidden = !mine;
    els.autoplayRow.hidden = !mine;
    els.pickers.hidden = !mine;
    els.hitResult.textContent = '';
    if (mine) {
      renderPickers();
      startClock();
    } else {
      stopClock();
      els.status.textContent = `${teamName(inn.battingId)} are batting. Your side is bowling.`;
    }
    renderStatus();
  }

  function renderScoreboard() {
    const m = match;
    const inn = M.currentInnings(m);
    const lines = m.innings.map((i) => `<div class="innings-line${!i.completed ? ' active' : ''}">
        <strong>${escapeHtml(teamCode(i.battingId))}</strong> ${i.runs}/${i.wickets}
        <span class="muted">(${M.oversText(i.balls.length)} ov)</span>
        ${i.target !== null ? `<span class="target">target ${i.target}</span>` : ''}
      </div>`).join('');
    const overNo = inn ? Math.floor(inn.balls.length / 6) + 1 : 0;
    const overBalls = inn ? inn.balls.filter((b) => b.overNo === overNo) : [];
    const chips = overBalls.map((b) => `<span class="ball-chip ball-${b.outcome}">${b.outcome === 'wicket' ? 'W' : (b.outcome === 'dot' ? '.' : b.runs)}</span>`).join('');
    const strike = inn ? playerName(inn.striker) : '';
    const bowl = inn ? playerName(inn.bowler) : '';
    let chase = '';
    if (inn && inn.target !== null && !inn.completed) {
      const need = inn.target - inn.runs;
      const ballsLeft = m.overs * 6 - inn.balls.length;
      chase = `<p class="lead-line">Need <strong>${need}</strong> from <strong>${ballsLeft}</strong> ball${ballsLeft === 1 ? '' : 's'}</p>`;
    }
    els.scoreboard.innerHTML = `
      <h2>${escapeHtml(teamName(m.team1.team.id))} vs ${escapeHtml(teamName(m.team2.team.id))}</h2>
      <p class="muted small">${m.overs} overs · ${m.wickets} wicket${m.wickets === 1 ? '' : 's'} to lose${wc ? ' · World Cup' : ''}</p>
      ${m.tossCall ? `<p class="small">${escapeHtml(teamName(m.tossCallerId))} called ${m.tossCall}, the coin landed ${m.tossFlip}. ${escapeHtml(teamName(m.tossWinnerId))} chose to ${escapeHtml(m.tossDecision || '')}.</p>` : ''}
      <div class="innings-summary">${lines}</div>
      ${chase}
      <div class="this-over"><span class="label">This over:</span> ${chips || '<span class="muted small">no balls yet</span>'}</div>
      ${inn ? `<p class="on-strike-line">${strike ? `🏏 <strong>${escapeHtml(strike)}</strong> on strike` : ''}${bowl ? ` · 🎯 <strong>${escapeHtml(bowl)}</strong> bowling` : ''}</p>` : ''}`;
  }

  function renderStatus() {
    const inn = M.currentInnings(match);
    if (!inn || match.status === 'completed') return;
    if (M.isHuman(match, inn.battingId)) {
      els.status.textContent = `Your turn to bat. Stop the stopwatch on a good number.`;
    }
  }

  function renderPickers() {
    const inn = M.currentInnings(match);
    const squadBat = match.team1.squad.filter((p) => p.id !== inn.striker && p.id !== inn.nonStriker && !inn.dismissed[p.id]);
    els.pickBatsman.innerHTML = '<option value="">Auto (next in order)</option>' + squadBat.map((p) =>
      `<option value="${escapeHtml(p.id)}"${inn.manualBatsman === p.id ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
    const squadBowl = match.team2.squad.filter((p) => p.id !== inn.bowler);
    els.pickBowler.innerHTML = '<option value="">Auto (rotation)</option>' + squadBowl.map((p) =>
      `<option value="${escapeHtml(p.id)}"${inn.manualBowler === p.id ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
  }

  els.pickBatsman.addEventListener('change', () => {
    const res = M.setNextBatsman(match, els.pickBatsman.value || null);
    if (!res.ok) toast(res.error);
  });
  els.pickBowler.addEventListener('change', () => {
    const res = M.setNextBowler(match, els.pickBowler.value || null);
    if (!res.ok) toast(res.error);
  });

  /* ---------- The stopwatch ---------- */

  function startClock() {
    stopClock();
    stopped = false;
    els.hitBtn.disabled = false;
    els.stopwatch.classList.remove('frozen');
    tickValue = 0;
    tickStart = performance.now();
    const loop = (now) => {
      if (stopped) return;
      if (now - tickStart >= TICK_MS) {
        tickValue = (tickValue + 1) % 100;
        els.stopwatch.textContent = String(tickValue).padStart(2, '0');
        tickStart = now;
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }

  function stopClock() {
    stopped = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
  }

  els.hitBtn.addEventListener('click', () => {
    if (stopped) return;
    stopClock();
    els.hitBtn.disabled = true;
    els.stopwatch.classList.add('frozen');
    els.stopwatch.textContent = String(tickValue).padStart(2, '0');
    const value = tickValue;
    const res = M.recordBall(match, value);
    const word = res.outcome === 'wicket' ? 'WICKET' : (res.outcome === 'dot' ? 'dot ball' : `${res.runs} run${res.runs === 1 ? '' : 's'}`);
    els.hitResult.textContent = word;
    afterBall(res);
  });

  function afterBall(res) {
    if (res.matchEnded) return showResult();
    if (res.inningsEnded) {
      const done = match.innings[match.innings.length - 2];
      toast(`Innings over: ${teamCode(done.battingId)} ${done.runs}/${done.wickets}`);
    }
    afterComputerTurns();
  }

  els.autoplayRow.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-auto]');
    if (!btn) return;
    const inn = M.currentInnings(match);
    const overs = Math.max(1, Math.min(20, Number($('autoplay-overs').value) || 1));
    const mode = btn.dataset.auto;
    let maxBalls;
    let cross = false;
    if (mode === 'over') maxBalls = 6 - (inn.balls.length % 6);
    else if (mode === 'half') maxBalls = Math.max(1, Math.ceil(match.overs / 2)) * 6;
    else if (mode === 'full') { maxBalls = 20 * 6 * 2; cross = true; }
    else maxBalls = overs * 6;
    stopClock();
    const played = M.autoplay(match, maxBalls, cross);
    toast(`Autoplay: ${played} ball${played === 1 ? '' : 's'}`);
    if (match.status === 'completed') return showResult();
    afterComputerTurns();
  });

  els.statsBtn.addEventListener('click', () => {
    const cards = match.innings.map((inn) => {
      const card = M.scorecard(match, inn);
      const bat = card.batting.map((b) => `<tr><td>${escapeHtml(b.name)}</td><td>${b.runs}</td><td>${b.balls}</td><td>${b.out ? 'out' : 'not out'}</td></tr>`).join('');
      const bowl = card.bowling.map((b) => `<tr><td>${escapeHtml(b.name)}</td><td>${M.oversText(b.balls)}</td><td>${b.runs}</td><td>${b.wickets}</td></tr>`).join('');
      return `<h3>${escapeHtml(teamName(inn.battingId))} ${inn.runs}/${inn.wickets}</h3>
        <table class="stats-table"><tr><th>Batter</th><th>R</th><th>B</th><th></th></tr>${bat}</table>
        <table class="stats-table"><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th></tr>${bowl}</table>`;
    }).join('');
    els.statsBody.innerHTML = cards || '<p class="muted">No balls yet.</p>';
    els.statsModal.hidden = false;
  });
  els.statsClose.addEventListener('click', () => { els.statsModal.hidden = true; });

  /* ---------- Result ---------- */

  function showResult() {
    stopClock();
    const m = match;
    const title = m.winnerId === null ? 'Match tied' : `${teamName(m.winnerId)} won`;
    els.overTitle.textContent = title;
    els.overBody.innerHTML = `<p>${escapeHtml(m.resultText)}.</p>` + m.innings.map((inn) =>
      `<div class="innings-line"><span>${escapeHtml(teamName(inn.battingId))}</span><strong>${inn.runs}/${inn.wickets} (${M.oversText(inn.balls.length)})</strong></div>`).join('');
    if (wc) {
      recordWorldCupResult();
      els.overActions.innerHTML = `<button class="btn primary" id="wc-continue">Back to the tournament</button>`;
      $('wc-continue').onclick = () => { els.overModal.hidden = true; showWorldCup(); };
    } else {
      els.overActions.innerHTML = `
        <button class="btn" id="menu-btn">Menu</button>
        <button class="btn primary" id="again-btn">Play again</button>`;
      $('menu-btn').onclick = () => { els.overModal.hidden = true; showHome(); };
      $('again-btn').onclick = () => { els.overModal.hidden = true; showSingleSetup(); };
    }
    els.overModal.hidden = false;
  }

  /* ---------- World Cup ---------- */

  function recordWorldCupResult() {
    const fx = wcFixture;
    WC.completeFixture(wc, fx, match);
    WC.progress(wc);
    wcFixture = null;
    match = null;
  }

  function showWorldCup() {
    show('wc');
    els.overModal.hidden = true;
    const blocking = WC.blockingFixture(wc);
    const champion = wc.championId !== null ? teamName(wc.championId) : null;
    els.wcTitle.textContent = champion ? `World Cup: ${champion} win the cup` : 'World Cup';

    const stageNames = { group: 'Group stage', knockout: 'Knockouts', done: 'Finished' };
    let html = `<p class="muted small">Playing as ${escapeHtml(teamName(wc.userTeamId))} · ${wc.overs} overs · ${wc.wickets} wickets · ${stageNames[wc.stage] || wc.stage}</p>`;

    if (wc.stage === 'done') {
      html += `<div class="result-banner champion"><strong>${escapeHtml(champion)}</strong> won the tournament.</div>`;
    }

    const groups = WC.groupNumbers(wc);
    if (groups.length) {
      groups.forEach((g) => {
        const table = WC.groupStandings(wc, g);
        html += `<div class="group-block"><h3>Group ${g}</h3><table class="standings-table"><tr><th>Team</th><th>P</th><th>W</th><th>L</th><th>NRR</th></tr>` +
          table.map((s) => `<tr class="${s.id === wc.userTeamId ? 'me' : ''}"><td>${escapeHtml(teamCode(s.id))}</td><td>${s.played}</td><td>${s.won}</td><td>${s.lost}</td><td>${s.runsFor - s.runsAgainst}</td></tr>`).join('') + '</table>';
      });
    }

    ['group', 'QF', 'SF', 'F'].forEach((round) => {
      const fixtures = WC.roundFixtures(wc, round);
      if (!fixtures.length) return;
      const label = { group: 'Group matches', QF: 'Quarter-finals', SF: 'Semi-finals', F: 'Final' }[round];
      html += `<h3>${label}</h3>`;
      html += fixtures.map((f) => {
        const mine = f.involvesUser ? ' mine' : '';
        if (f.status === 'bye') return `<div class="fixture-row bye">${escapeHtml(teamCode(f.winnerId))} &mdash; bye</div>`;
        if (f.status === 'completed') {
          return `<div class="fixture-row completed">${escapeHtml(teamCode(f.team1))} ${f.score1} v ${f.score2} ${escapeHtml(teamCode(f.team2))} &mdash; ${escapeHtml(teamCode(f.winnerId))} won</div>`;
        }
        return `<div class="fixture-row pending">${escapeHtml(teamCode(f.team1))} v ${escapeHtml(teamCode(f.team2))} &mdash; pending</div>`;
      }).join('');
    });

    els.wcBody.innerHTML = html;
    if (blocking && wc.stage !== 'done') {
      const opp = blocking.team1 === wc.userTeamId ? blocking.team2 : blocking.team1;
      els.wcAction.hidden = false;
      els.wcAction.textContent = `Play your match v ${teamCode(opp)}`;
      els.wcAction.onclick = () => playWorldCupFixture(blocking);
    } else {
      els.wcAction.hidden = true;
    }
  }

  function playWorldCupFixture(fx) {
    wcFixture = fx;
    match = WC.userMatchFor(wc, fx);
    if (match.status === 'toss_call') startToss();
    else if (match.status === 'toss') renderToss();
    else showPlay();
  }

  /* ---------- Wiring ---------- */

  $('go-single').addEventListener('click', showSingleSetup);
  $('go-wc').addEventListener('click', showWcSetup);
  document.querySelectorAll('[data-home]').forEach((b) => b.addEventListener('click', showHome));
  document.querySelectorAll('[data-back-wc]').forEach((b) => b.addEventListener('click', () => {
    match = null;
    wcFixture = null;
    showWorldCup();
  }));

  showHome();
})();
