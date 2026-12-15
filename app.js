'use strict';

/* =========================================================
   Scorekeeper — per-turn score keeping for board games.
   All data lives in localStorage on the device.
   ========================================================= */

const DEFAULT_QUICK = {
  general: [],
  triomino: [
    { label: 'Bridge', value: 40 },
    { label: 'Hexagon', value: 50 },
    { label: 'Double hex', value: 60 },
    { label: 'Triple', value: 10 },
    { label: 'Draw', value: -5 },
    { label: 'Pass', value: -10 },
  ],
};

// ---------- storage ----------
const KEY = { setup: 'sk.setup', recent: 'sk.recent', quick: 'sk.quick', game: 'sk.game', history: 'sk.history' };
function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  if (value === null || value === undefined) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(value));
}

const state = {
  setup: load(KEY.setup, { players: [], mode: 'general' }),
  recent: load(KEY.recent, []),
  quick: load(KEY.quick, structuredClone(DEFAULT_QUICK)),
  game: load(KEY.game, null),
  history: load(KEY.history, []),
  expr: '',
  quickTail: 0, // how many terms at the end of expr came from quick buttons
  screen: 'setup',
  prevScreen: 'setup',
};
for (const m of Object.keys(DEFAULT_QUICK)) if (!state.quick[m]) state.quick[m] = structuredClone(DEFAULT_QUICK[m]);

// ---------- helpers ----------
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0');
const num = (n) => (n < 0 ? '−' + Math.abs(n) : String(n));
const modeName = (m) => (m === 'triomino' ? 'Triomino' : 'General');

function totals(game) {
  const t = game.players.map(() => 0);
  for (const turn of game.turns) t[turn.p] += turn.v;
  if (game.adjust) game.adjust.forEach((a, i) => (t[i] += a));
  return t;
}
function lastScore(game, p) {
  for (let i = game.turns.length - 1; i >= 0; i--) if (game.turns[i].p === p) return game.turns[i];
  return null;
}
function roundOf(game) { return Math.floor(game.turns.length / game.players.length) + 1; }
function dateStr(ts) {
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) +
    ' · ' + new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

let toastTimer;
function toast(msg, actionLabel, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>` + (actionLabel ? `<button>${esc(actionLabel)}</button>` : '');
  el.hidden = false;
  if (actionLabel) el.querySelector('button').onclick = () => { el.hidden = true; action(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), actionLabel ? 4000 : 1800);
}

// ---------- screens ----------
function show(screen) {
  if (screen !== state.screen) state.prevScreen = state.screen;
  state.screen = screen;
  for (const s of ['setup', 'game', 'results', 'history']) $('#screen-' + s).hidden = s !== screen;
  if (screen === 'setup') renderSetup();
  if (screen === 'game') { renderGame(); wakeLock(true); } else wakeLock(false);
  if (screen === 'history') renderHistory();
}

// ---------- sheet (bottom modal) ----------
function openSheet(html, bind) {
  $('#sheet-body').innerHTML = html;
  $('#sheet').hidden = false;
  $('#sheet-backdrop').hidden = false;
  if (bind) bind($('#sheet-body'));
}
function closeSheet() { $('#sheet').hidden = true; $('#sheet-backdrop').hidden = true; }
$('#sheet-backdrop').addEventListener('click', closeSheet);

/* =========================================================
   SETUP
   ========================================================= */
function saveSetup() { save(KEY.setup, state.setup); }

function addPlayer(name) {
  name = name.trim().replace(/\s+/g, ' ');
  if (!name) return false;
  if (state.setup.players.some((p) => p.toLowerCase() === name.toLowerCase())) { toast(`${name} is already added`); return false; }
  state.setup.players.push(name);
  saveSetup();
  renderSetup();
  return true;
}

function renderSetup() {
  const { players, mode } = state.setup;
  const list = $('#player-list');
  list.innerHTML = players.map((p, i) => `
    <li>
      <span class="num">${i + 1}.</span>
      <span class="pname">${esc(p)}</span>
      <button data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
      <button data-down="${i}" ${i === players.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
      <button class="rm" data-rm="${i}" aria-label="Remove">✕</button>
    </li>`).join('');
  $('#player-empty').hidden = players.length > 0;
  $('#start-btn').disabled = players.length === 0;

  const lower = players.map((p) => p.toLowerCase());
  const recent = state.recent.filter((r) => !lower.includes(r.toLowerCase()));
  $('#recent-wrap').hidden = recent.length === 0;
  $('#recent-list').innerHTML = recent.map((r) => `<button class="chip" data-recent="${esc(r)}">+ ${esc(r)}</button>`).join('');

  for (const b of $('#mode-select').children) b.classList.toggle('on', b.dataset.mode === mode);
  renderQuickEditor();

  const g = state.game;
  $('#resume-box').hidden = !g;
  if (g) {
    const t = totals(g);
    $('#resume-info').textContent = `${modeName(g.mode)} · Round ${roundOf(g)} · ` +
      g.players.map((p, i) => `${p} ${num(t[i])}`).join(', ');
  }
}

$('#name-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#name-input');
  if (addPlayer(input.value)) input.value = '';
  input.focus();
});

$('#player-list').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const ps = state.setup.players;
  if (b.dataset.up) { const i = +b.dataset.up; [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]]; }
  if (b.dataset.down) { const i = +b.dataset.down; [ps[i + 1], ps[i]] = [ps[i], ps[i + 1]]; }
  if (b.dataset.rm) ps.splice(+b.dataset.rm, 1);
  saveSetup(); renderSetup();
});

$('#recent-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-recent]'); if (b) addPlayer(b.dataset.recent);
});

$('#mode-select').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]'); if (!b) return;
  state.setup.mode = b.dataset.mode; saveSetup(); renderSetup();
});

// quick-button editor
function renderQuickEditor() {
  const list = state.quick[state.setup.mode];
  $('#quick-editor').innerHTML = list.length
    ? list.map((q, i) => `
      <div class="qe-row">
        <input class="qe-label" data-qi="${i}" data-f="label" value="${esc(q.label)}" placeholder="Label" maxlength="16">
        <input class="qe-val" data-qi="${i}" data-f="value" value="${q.value}" inputmode="text" placeholder="0">
        <button data-qrm="${i}" aria-label="Remove">✕</button>
      </div>`).join('')
    : '<p class="muted small">No quick buttons for this game type.</p>';
}
$('#quick-editor').addEventListener('input', (e) => {
  const el = e.target; if (!el.dataset.f) return;
  const q = state.quick[state.setup.mode][+el.dataset.qi];
  if (el.dataset.f === 'label') q.label = el.value;
  else q.value = parseInt(el.value.replace('−', '-'), 10) || 0;
  save(KEY.quick, state.quick);
});
$('#quick-editor').addEventListener('click', (e) => {
  const b = e.target.closest('[data-qrm]'); if (!b) return;
  state.quick[state.setup.mode].splice(+b.dataset.qrm, 1);
  save(KEY.quick, state.quick); renderQuickEditor();
});

/* =========================================================
   GAME
   ========================================================= */
function saveGame() { save(KEY.game, state.game); }

function newGame(players, mode, start = 0) {
  state.game = { id: Date.now(), mode, players: [...players], turns: [], current: start % players.length, start: start % players.length, started: Date.now() };
  // remember names for next time
  const lower = players.map((p) => p.toLowerCase());
  state.recent = [...players, ...state.recent.filter((r) => !lower.includes(r.toLowerCase()))].slice(0, 24);
  save(KEY.recent, state.recent);
  state.expr = ''; state.quickTail = 0;
  saveGame();
  show('game');
}

function renderGame() {
  const g = state.game; if (!g) return;
  const t = totals(g);
  const max = Math.max(...t);
  const anyScore = g.turns.length > 0;
  $('#round-label').textContent = `Round ${roundOf(g)}`;
  $('#undo-btn').disabled = !anyScore;

  $('#scoreboard').innerHTML = g.players.map((p, i) => {
    const last = lastScore(g, i);
    return `<li class="${i === g.current ? 'current' : ''}" data-player="${i}">
      <span class="sb-name ${anyScore && t[i] === max ? 'lead' : ''}">${esc(p)}</span>
      <span class="sb-last">${last ? 'last ' + fmt(last.v) : ''}</span>
      <span class="sb-total" id="sbt-${i}">${num(t[i])}</span>
    </li>`;
  }).join('');
  const cur = $('#scoreboard .current');
  if (cur) cur.scrollIntoView({ block: 'nearest' });

  $('#cur-name').textContent = g.players[g.current];
  $('#cur-total').textContent = `total ${num(t[g.current])}`;
  const next = g.players[(g.current + 1) % g.players.length];
  $('#ok-btn').innerHTML = g.players.length > 1 ? `✓ <small>→ ${esc(next)}</small>` : '✓';

  $('#quick-row').innerHTML = state.quick[g.mode].map((q, i) =>
    `<button data-quick="${i}" class="${q.value < 0 ? 'neg' : ''}">${esc(q.label)}<span class="qv">${fmt(q.value)}</span></button>`).join('');

  renderEntry();
}

// ----- number entry -----
function terms(expr) { return expr.match(/[+-]?\d+/g) || []; }
function evalExpr(expr) { return terms(expr).reduce((s, x) => s + parseInt(x, 10), 0); }

function renderEntry() {
  const e = state.expr;
  const v = evalExpr(e);
  const valEl = $('#entry-value');
  valEl.textContent = e ? num(v) : '0';
  valEl.classList.toggle('neg', v < 0);
  valEl.classList.toggle('empty', !e);
  const multi = terms(e).length > 1 || /[+-]$/.test(e);
  $('#entry-expr').textContent = multi ? prettyExpr(e) + ' =' : '';
}
function prettyExpr(e) {
  return e.replace(/^-/, '−').replace(/(\d)\+/g, '$1 + ').replace(/(\d)-/g, '$1 − ').replace(/\+$/, ' +').replace(/-$/, ' −');
}

function press(key) {
  let e = state.expr;
  const lastOp = /[+-]$/.test(e);
  if (/^\d$/.test(key)) {
    // typing after a quick button starts a new term instead of extending it
    if (state.quickTail > 0 && !lastOp) e += '+';
    state.quickTail = 0;
    const cur = (e.match(/\d+$/) || [''])[0];
    if (cur.length >= 4) return;
    if (cur === '0') e = e.slice(0, -1); // no leading zeros
    e += key;
  } else if (key === '+' || key === '-') {
    if (!e) { if (key === '-') e = '-'; }
    else if (e === '-') { e = key === '-' ? '-' : ''; }
    else if (lastOp) e = e.slice(0, -1) + key;
    else e += key;
  } else if (key === 'back') {
    // a quick-button value is removed as a whole
    if (!lastOp && state.quickTail > 0) { e = e.replace(/[+-]?\d+$/, ''); state.quickTail--; }
    else e = e.slice(0, -1);
  } else if (key === 'clear') { e = ''; state.quickTail = 0; }
  else if (key === 'ok') return commit();
  state.expr = e;
  renderEntry();
}

function addQuick(v) {
  let e = state.expr;
  const sign = v < 0 ? '-' : '+';
  const abs = String(Math.abs(v));
  if (!e || e === '-') e = (v < 0 ? '-' : '') + abs;
  else if (/[+-]$/.test(e)) e = e.slice(0, -1) + sign + abs;
  else e += sign + abs;
  state.expr = e;
  state.quickTail++;
  renderEntry();
}

function commit() {
  const g = state.game;
  const e = state.expr;
  const v = evalExpr(e);
  const p = g.current;
  g.turns.push({ p, v, e: terms(e).length > 1 ? prettyExpr(e) : '' });
  g.current = (p + 1) % g.players.length;
  state.expr = ''; state.quickTail = 0;
  saveGame();
  renderGame();
  const totalEl = document.getElementById('sbt-' + p);
  if (totalEl) { totalEl.classList.remove('bump'); void totalEl.offsetWidth; totalEl.classList.add('bump'); }
  if (navigator.vibrate) navigator.vibrate(15);
}

function undo() {
  const g = state.game;
  const t = g.turns.pop(); if (!t) return;
  g.current = t.p;
  state.expr = ''; state.quickTail = 0;
  saveGame(); renderGame();
  toast(`Removed ${fmt(t.v)} from ${g.players[t.p]}`);
}

$('#keypad').addEventListener('click', (e) => {
  const b = e.target.closest('[data-key]'); if (b) press(b.dataset.key);
});
$('#quick-row').addEventListener('click', (e) => {
  const b = e.target.closest('[data-quick]'); if (b) addQuick(state.quick[state.game.mode][+b.dataset.quick].value);
});
document.addEventListener('keydown', (e) => {
  if (state.screen !== 'game' || !$('#sheet').hidden || e.metaKey || e.ctrlKey) return;
  const map = { Enter: 'ok', Backspace: 'back', Escape: 'clear', '+': '+', '-': '-' };
  const k = /^\d$/.test(e.key) ? e.key : map[e.key];
  if (k) { e.preventDefault(); press(k); }
});

// ----- player detail sheet -----
$('#scoreboard').addEventListener('click', (e) => {
  const li = e.target.closest('[data-player]'); if (li) openPlayerSheet(+li.dataset.player);
});

function openPlayerSheet(p) {
  const g = state.game;
  const t = totals(g);
  const rows = g.turns.map((turn, idx) => ({ turn, idx })).filter((x) => x.turn.p === p);
  let n = 0;
  openSheet(`
    <h2>${esc(g.players[p])} · ${num(t[p])}</h2>
    ${rows.length ? `<ul class="turns">${rows.map(({ turn, idx }) => `
      <li>
        <span class="t-no">Turn ${++n}</span>
        <span class="t-expr">${esc(turn.e)}</span>
        <span class="t-val ${turn.v < 0 ? 'neg' : ''}">${fmt(turn.v)}</span>
        <button data-del="${idx}">Delete</button>
      </li>`).reverse().join('')}</ul>` : '<p class="muted">No scores yet.</p>'}
    <div class="menu">
      ${p !== g.current ? `<button class="btn" data-act="jump">Make it ${esc(g.players[p])}’s turn</button>` : ''}
      <button class="btn ghost" data-act="close">Close</button>
    </div>`, (root) => {
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.del) {
        const removed = g.turns.splice(+b.dataset.del, 1)[0];
        saveGame(); renderGame(); openPlayerSheet(p);
        toast(`Deleted ${fmt(removed.v)}`, 'Undo', () => {
          g.turns.splice(+b.dataset.del, 0, removed); saveGame(); renderGame();
        });
      }
      if (b.dataset.act === 'jump') { g.current = p; state.expr = ''; state.quickTail = 0; saveGame(); renderGame(); closeSheet(); }
      if (b.dataset.act === 'close') closeSheet();
    });
  });
}

// ----- game menu -----
function openMenu() {
  openSheet(`
    <h2>Game</h2>
    <div class="menu">
      <button class="btn primary" data-act="end">End game &amp; save result…</button>
      <button class="btn" data-act="setup">Back to start screen <span class="muted small">(game stays saved)</span></button>
      <button class="btn" data-act="history">History</button>
      <button class="btn danger" data-act="abandon">Discard this game</button>
      <button class="btn ghost" data-act="close">Close</button>
    </div>`, (root) => {
    root.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'end') openEndSheet();
      if (a === 'setup') { closeSheet(); show('setup'); }
      if (a === 'history') { closeSheet(); show('history'); }
      if (a === 'abandon' && confirm('Discard this game? Scores will not be saved to history.')) {
        state.game = null; saveGame(); closeSheet(); show('setup');
      }
      if (a === 'close') closeSheet();
    });
  });
}

// ----- end of game -----
function openEndSheet() {
  const g = state.game;
  const t = totals(g);
  if (g.mode === 'triomino') return openTriominoEnd();
  openSheet(`
    <h2>Final adjustments</h2>
    <p class="muted small">Optional: bonus or penalty points before the game is saved. Leave empty for none.</p>
    ${g.players.map((p, i) => `
      <div class="adjust-row">
        <span class="an">${esc(p)}</span><span class="at">${num(t[i])}</span>
        <button class="btn small" data-neg="${i}" aria-label="Toggle minus">±</button>
        <input data-adj="${i}" inputmode="numeric" placeholder="0">
      </div>`).join('')}
    <div class="menu"><button class="btn primary" data-act="finish">Finish game</button>
    <button class="btn ghost" data-act="close">Cancel</button></div>`, (root) => {
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.neg) {
        const inp = root.querySelector(`[data-adj="${b.dataset.neg}"]`);
        inp.value = inp.value.startsWith('-') ? inp.value.slice(1) : '-' + inp.value;
      }
      if (b.dataset.act === 'finish') {
        const adj = g.players.map((_, i) => parseInt(root.querySelector(`[data-adj="${i}"]`).value, 10) || 0);
        finishGame(adj);
      }
      if (b.dataset.act === 'close') closeSheet();
    });
  });
}

// Triomino: whoever goes out gets +25 plus everyone else's remaining tile points.
// If the game is blocked, the player with the lowest remaining total gets
// the sum of the others' remaining points minus their own.
function openTriominoEnd() {
  const g = state.game;
  let out = null; // index, or 'blocked'
  openSheet(`
    <h2>End of game</h2>
    <div class="label" style="margin-top:0">Who played their last tile?</div>
    <div class="chips" id="out-chips">
      ${g.players.map((p, i) => `<button class="chip" data-out="${i}">${esc(p)}</button>`).join('')}
      <button class="chip" data-out="blocked">Nobody (blocked)</button>
    </div>
    <div id="remain-wrap" hidden>
      <div class="label">Points left on each player’s tiles</div>
      <div id="remain-rows"></div>
      <p id="end-preview" class="card"></p>
    </div>
    <div class="menu">
      <button class="btn primary" data-act="finish" disabled>Finish game</button>
      <button class="btn" data-act="skip">Finish without bonus</button>
      <button class="btn ghost" data-act="close">Cancel</button>
    </div>`, (root) => {
    const finishBtn = root.querySelector('[data-act="finish"]');
    const remaining = () => g.players.map((_, i) => parseInt(root.querySelector(`[data-rem="${i}"]`)?.value, 10) || 0);
    function compute() {
      const r = remaining();
      const adj = g.players.map(() => 0);
      if (out === null) return adj;
      if (out === 'blocked') {
        const min = Math.min(...r);
        const w = r.indexOf(min);
        adj[w] = r.reduce((s, x, i) => (i === w ? s : s + x), 0) - min;
      } else {
        adj[out] = 25 + r.reduce((s, x, i) => (i === out ? s : s + x), 0);
      }
      return adj;
    }
    function preview() {
      const adj = compute();
      const w = adj.findIndex((a) => a !== 0);
      root.querySelector('#end-preview').innerHTML = w >= 0
        ? `<strong>${esc(g.players[w])}</strong> gets <strong>${fmt(adj[w])}</strong>` +
          (out !== 'blocked' ? ' <span class="muted small">(25 for going out + others’ tiles)</span>' : ' <span class="muted small">(lowest tiles: others’ tiles minus own)</span>')
        : '<span class="muted">Enter the remaining tile points.</span>';
    }
    function renderRows() {
      root.querySelector('#remain-wrap').hidden = false;
      root.querySelector('#remain-rows').innerHTML = g.players.map((p, i) => (out !== 'blocked' && i === out) ? '' : `
        <div class="adjust-row"><span class="an">${esc(p)}</span>
        <input data-rem="${i}" inputmode="numeric" placeholder="0"></div>`).join('');
      finishBtn.disabled = false;
      preview();
    }
    root.addEventListener('input', preview);
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.out !== undefined) {
        out = b.dataset.out === 'blocked' ? 'blocked' : +b.dataset.out;
        root.querySelectorAll('[data-out]').forEach((c) => (c.style.borderStyle = c === b ? 'solid' : 'dashed'));
        root.querySelectorAll('[data-out]').forEach((c) => (c.style.borderColor = c === b ? 'var(--accent)' : ''));
        renderRows();
      }
      if (b.dataset.act === 'finish') finishGame(compute());
      if (b.dataset.act === 'skip') finishGame(g.players.map(() => 0));
      if (b.dataset.act === 'close') closeSheet();
    });
  });
}

function finishGame(adjust) {
  const g = state.game;
  g.adjust = adjust;
  g.finished = Date.now();
  const t = totals(g);
  const record = {
    id: g.id, mode: g.mode, started: g.started, finished: g.finished,
    players: g.players, totals: t, turns: g.turns.length,
  };
  state.history.unshift(record);
  save(KEY.history, state.history);
  state.lastFinished = g;
  state.game = null; saveGame();
  closeSheet();
  renderResults(record);
  show('results');
}

function standingsHtml(players, t) {
  const order = players.map((p, i) => i).sort((a, b) => t[b] - t[a]);
  let place = 0, prev = null;
  return `<ol class="standings">${order.map((i, k) => {
    if (t[i] !== prev) place = k + 1; prev = t[i];
    return `<li><span class="place">${place}.</span><span class="sn">${esc(players[i])}</span><span class="ss">${num(t[i])}</span></li>`;
  }).join('')}</ol>`;
}

function renderResults(rec) {
  const max = Math.max(...rec.totals);
  const winners = rec.players.filter((_, i) => rec.totals[i] === max);
  $('#results-podium').innerHTML = `
    <div class="winner-banner">
      <div class="trophy">🏆</div>
      <div class="wn">${esc(winners.join(' & '))}</div>
      <div class="muted">${winners.length > 1 ? 'tie' : 'wins'} with ${num(max)} points</div>
    </div>
    ${standingsHtml(rec.players, rec.totals)}
    <p class="muted small" style="text-align:center">${modeName(rec.mode)} · ${rec.turns} turns · saved to history</p>`;
}

/* =========================================================
   HISTORY
   ========================================================= */
function renderHistory() {
  const h = state.history;
  if (!h.length) {
    $('#stats').innerHTML = '';
    $('#history-list').innerHTML = '<p class="muted" style="text-align:center;margin-top:40px">No finished games yet.</p>';
    return;
  }
  // per-player stats
  const s = {};
  for (const g of h) {
    const max = Math.max(...g.totals);
    g.players.forEach((p, i) => {
      const k = p.toLowerCase();
      s[k] ??= { name: p, played: 0, wins: 0, best: -Infinity, sum: 0 };
      s[k].played++; s[k].sum += g.totals[i];
      s[k].best = Math.max(s[k].best, g.totals[i]);
      if (g.totals[i] === max) s[k].wins++;
    });
  }
  const rows = Object.values(s).sort((a, b) => b.wins - a.wins || b.wins / b.played - a.wins / a.played);
  $('#stats').innerHTML = `
    <div class="label">Players</div>
    <table class="stats-table">
      <tr><th>Name</th><th>Games</th><th>Wins</th><th>Best</th><th>Avg</th></tr>
      ${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${r.played}</td><td>${r.wins}</td><td>${num(r.best)}</td><td>${num(Math.round(r.sum / r.played))}</td></tr>`).join('')}
    </table>
    <div class="label">Games</div>`;

  $('#history-list').innerHTML = h.map((g, gi) => {
    const max = Math.max(...g.totals);
    const order = g.players.map((_, i) => i).sort((a, b) => g.totals[b] - g.totals[a]);
    return `<div class="card hist-item">
      <div class="hh"><strong>${modeName(g.mode)}</strong><span class="muted small">${dateStr(g.finished)}</span></div>
      <div class="hs">${order.map((i) => `<span class="${g.totals[i] === max ? 'w' : ''}">${esc(g.players[i])} ${num(g.totals[i])}</span>`).join('')}</div>
      <div class="row" style="justify-content:space-between;margin-top:8px">
        <span class="muted small">${g.turns} turns</span>
        <button class="btn small ghost danger" data-hdel="${gi}">Delete</button>
      </div>
    </div>`;
  }).join('');
}
$('#history-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-hdel]'); if (!b) return;
  if (!confirm('Delete this game from history?')) return;
  state.history.splice(+b.dataset.hdel, 1);
  save(KEY.history, state.history); renderHistory();
});

/* =========================================================
   GLOBAL ACTIONS
   ========================================================= */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]'); if (!b) return;
  switch (b.dataset.action) {
    case 'start':
      if (state.game && !confirm('A game is in progress. Discard it and start a new one?')) return;
      newGame(state.setup.players, state.setup.mode);
      break;
    case 'resume': show('game'); break;
    case 'shuffle': {
      const ps = state.setup.players;
      for (let i = ps.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ps[i], ps[j]] = [ps[j], ps[i]]; }
      saveSetup(); renderSetup(); break;
    }
    case 'quick-add':
      state.quick[state.setup.mode].push({ label: 'Bonus', value: 10 });
      save(KEY.quick, state.quick); renderQuickEditor(); break;
    case 'quick-reset':
      state.quick[state.setup.mode] = structuredClone(DEFAULT_QUICK[state.setup.mode]);
      save(KEY.quick, state.quick); renderQuickEditor(); break;
    case 'menu': openMenu(); break;
    case 'undo': undo(); break;
    case 'rematch': {
      const last = state.lastFinished;
      // next game starts with the next player in the order
      newGame(last.players, last.mode, (last.start ?? 0) + 1);
      break;
    }
    case 'to-setup': show('setup'); break;
    case 'show-history': show('history'); break;
    case 'history-back': show(state.prevScreen === 'history' ? 'setup' : (state.prevScreen === 'game' && state.game ? 'game' : 'setup')); break;
  }
});

/* =========================================================
   Keep the screen on during a game
   ========================================================= */
let lock = null;
async function wakeLock(on) {
  try {
    if (on && !lock && 'wakeLock' in navigator) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => (lock = null));
    } else if (!on && lock) { await lock.release(); lock = null; }
  } catch { /* not supported or not allowed: ignore */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.screen === 'game') wakeLock(true);
});

/* =========================================================
   Offline support
   ========================================================= */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ---------- boot ----------
show(state.game ? 'game' : 'setup');
