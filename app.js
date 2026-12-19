'use strict';

/* =========================================================
   Scorekeeper — per-turn score keeping for board games.
   All data lives in localStorage on the device.
   ========================================================= */

// A preset is a named set of settings (who wins, target score, quick buttons) that can be
// filled into the game settings on the start screen. Built-in ones; the user can add more.
const DEFAULT_PRESETS = [
  { id: 'triomino', name: 'Triomino', low: false, target: 400, quick: [
    { label: 'Bridge', value: 40 },
    { label: 'Hexagon', value: 50 },
    { label: 'Start', value: 10 },
    { label: 'Finish', value: 25 },
    { label: 'Draw', value: -5 },
  ] },
];
const BLANK_SETTINGS = { name: null, low: false, target: null, quick: [] };

// ---------- storage ----------
const KEY = { setup: 'sk.setup', presets: 'sk.presets', games: 'sk.games', current: 'sk.current',
  history: 'sk.history', view: 'sk.view', order: 'sk.order' };
function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  if (value === null || value === undefined) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(value));
}

// Earlier versions kept a single game in sk.game: move it into the list of games, open
if (localStorage.getItem('sk.game')) {
  const old = load('sk.game', null);
  if (old) { save(KEY.games, [old, ...load(KEY.games, [])]); save(KEY.current, old.id); }
  localStorage.removeItem('sk.game');
}

const state = {
  setup: load(KEY.setup, { players: [] }), // players for the next game, and when Standard was last played
  presets: load(KEY.presets, structuredClone(DEFAULT_PRESETS)),
  games: load(KEY.games, []), // games in progress
  game: null, // the open game, one of state.games
  results: null, // the game just finished, shown on the results screen (already saved to history)
  history: load(KEY.history, []), // finished games, newest first
  expr: '', // the score being entered, e.g. "3+4+5"
  view: load(KEY.view, 'simple'), // game screen: 'simple' scoreboard or 'sheet' (score sheet)
  order: load(KEY.order, 'fixed'), // game screen: players in 'fixed' seating order, or from the round 'starter'
  edit: null, // score sheet: the cell being edited, { i, p, r } or { at, p, r } for an empty cell
  screen: 'setup',
};
state.game = state.games.find((g) => g.id === load(KEY.current, null)) ?? null;
function copySettings(p) {
  return { name: p.name ?? null, low: !!p.low, target: p.target ?? null, quick: structuredClone(p.quick ?? []) };
}
function savePresets() { save(KEY.presets, state.presets); }

// ---------- helpers ----------
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0');
const num = (n) => (n < 0 ? '−' + Math.abs(n) : String(n));
// display name of a game or history record (older ones only have a mode)
// (a game without a name was started from Standard)
const gameName = (g) => g.name ?? ({ triomino: 'Triomino', general: 'General' }[g.mode] || 'Standard');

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
// indexes of the player(s) currently winning
function leaders(t, low) {
  const best = low ? Math.min(...t) : Math.max(...t);
  return t.map((x, i) => (x === best ? i : -1)).filter((i) => i >= 0);
}
function reachedTarget(game, t) {
  return game.target ? t.map((x, i) => (x >= game.target ? i : -1)).filter((i) => i >= 0) : [];
}
// Rounds (table rows): a round is one pass around the table, starting from whoever
// starts it. A turn begins a new round when it is marked as a round start (nr, set by
// "Start next round with X"), or when that player already scored in the current round.
function layoutRounds(log, n) {
  const rows = [];
  log.forEach((t, i) => {
    let row = rows[rows.length - 1];
    if (!row || t.nr || row.cells[t.p]) { row = { cells: Array(n), idx: Array(n), last: i }; rows.push(row); }
    row.cells[t.p] = t; row.idx[t.p] = i; row.last = i;
  });
  return rows;
}
// the round the next turn belongs to
function roundOf(g) {
  const rows = layoutRounds(g.turns, g.players.length);
  const last = rows[rows.length - 1];
  if (!last) return 1;
  return g.newRound || last.cells[g.current] ? rows.length + 1 : rows.length;
}
// who starts the round the next score goes into: the first to score in it, or, before
// anyone has, the player whose turn it is
function roundStarter(g) {
  const row = layoutRounds(g.turns, g.players.length)[roundOf(g) - 1];
  let first = -1;
  if (row) row.idx.forEach((ix, p) => { if (first < 0 || ix < row.idx[first]) first = p; });
  return first < 0 ? g.current : first;
}
// the order players are shown in during a game: seating order, starting with the round
// starter if the user chose that. Only the display changes; players keep their index.
function displayOrder(g) {
  const n = g.players.length;
  const s = state.order === 'starter' ? roundStarter(g) : 0;
  return g.players.map((_, k) => (s + k) % n);
}
// when, for lists of games: how long ago today, then Yesterday, then the date
function agoStr(ts) {
  const min = Math.round((Date.now() - ts) / 60000);
  const day = (d) => new Date(d).toDateString();
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (day(ts) === day(Date.now())) return `${Math.round(min / 60)} h ago`;
  if (day(ts) === day(Date.now() - 864e5)) return 'Yesterday';
  const sameYear = new Date(ts).getFullYear() === new Date().getFullYear();
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}
// "3 rounds" for a game or history record; records from older versions only have a turn count
function roundsStr(g) {
  const log = Array.isArray(g.turns) ? g.turns : g.log;
  if (!log) return `${g.turns} turn${g.turns === 1 ? '' : 's'}`;
  const n = layoutRounds(log, g.players.length).length;
  return `${n} round${n === 1 ? '' : 's'}`;
}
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
  if (screen !== 'game' && state.edit) { state.edit = null; state.expr = ''; }
  // the table opens from the results screen or History; Back returns there
  if (screen === 'table' && state.screen !== 'table') state.tableFrom = state.screen;
  state.screen = screen;
  for (const s of ['setup', 'game', 'results', 'history', 'table']) $('#screen-' + s).hidden = s !== screen;
  if (screen === 'setup') renderSetup();
  if (screen === 'game') { renderGame(); wakeLock(true); } else wakeLock(false);
  if (screen === 'history') renderHistory();
  if (screen === 'results') renderResults(state.results);
}

// ---------- sheet (bottom modal) ----------
// A sheet is laid out like an iOS sheet: the title stays at the top and the main buttons
// (marked data-foot) at the bottom; only what is between them scrolls.
function openSheet(html, bind) {
  // fresh element each time, so listeners from earlier sheets don't pile up
  const old = $('#sheet-body');
  const body = old.cloneNode(false);
  old.replaceWith(body);
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const part = (cls) => { const el = document.createElement('div'); el.className = cls; body.append(el); return el; };
  const head = part('sheet-head'), scroll = part('sheet-scroll'), foot = part('sheet-foot');
  for (const el of [...tmp.children]) {
    (el.matches('h2') && !head.children.length && !scroll.children.length ? head : el.hasAttribute('data-foot') ? foot : scroll).append(el);
  }
  // a line above the buttons when there is more to scroll to
  const edge = () => foot.classList.toggle('edge', scroll.scrollHeight > scroll.clientHeight + 1);
  new MutationObserver(() => requestAnimationFrame(edge)).observe(scroll, { childList: true, subtree: true, attributes: true });
  resetSheetDrag();
  $('#sheet').hidden = false;
  $('#sheet-backdrop').hidden = false;
  requestAnimationFrame(edge);
  if (bind) bind(body);
}
function closeSheet() {
  $('#sheet').hidden = true; $('#sheet-backdrop').hidden = true;
  resetSheetDrag();
}
$('#sheet-backdrop').addEventListener('click', closeSheet);

// Swipe down to close, as the grip at the top suggests. On the content, a drag only starts
// when it is scrolled to the top, so scrolling a long sheet doesn't close it; taps are unaffected.
function resetSheetDrag() {
  for (const el of [$('#sheet'), $('#sheet-backdrop')]) el.style.transform = el.style.transition = el.style.opacity = '';
}
{
  const sheet = $('#sheet'), backdrop = $('#sheet-backdrop');
  let y0 = null, x0 = 0, dy = 0, dragging = false, lastY = 0, lastT = 0, speed = 0, timer = 0;
  sheet.addEventListener('touchstart', (e) => {
    clearTimeout(timer);
    // the fixed title and buttons always drag; the content only when scrolled to the top
    const content = e.target.closest('.sheet-scroll');
    y0 = e.touches.length === 1 && (!content || content.scrollTop <= 0) ? e.touches[0].clientY : null;
    x0 = e.touches[0].clientX; dy = 0; dragging = false; speed = 0;
    lastY = y0; lastT = e.timeStamp;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    const { clientX: x, clientY: y } = e.touches[0];
    const d = y - y0;
    if (!dragging) {
      // a clear downward move starts the drag; up or sideways leaves the sheet to scroll
      if (d > 8 && d > Math.abs(x - x0)) { dragging = true; sheet.style.transition = backdrop.style.transition = 'none'; }
      else if (Math.abs(d) > 8 || Math.abs(x - x0) > 8) { y0 = null; return; } else return;
    }
    e.preventDefault();
    dy = Math.max(0, d);
    if (e.timeStamp > lastT) speed = (y - lastY) / (e.timeStamp - lastT); // px per ms, for a flick
    lastY = y; lastT = e.timeStamp;
    sheet.style.transform = `translateY(${dy}px)`;
    backdrop.style.opacity = String(Math.max(0, 1 - dy / sheet.offsetHeight));
  }, { passive: false });
  const end = () => {
    if (!dragging) { y0 = null; return; }
    dragging = false; y0 = null;
    sheet.style.transition = backdrop.style.transition = 'transform .2s ease, opacity .2s ease';
    if (dy > sheet.offsetHeight * 0.3 || (speed > 0.5 && dy > 30)) {
      sheet.style.transform = 'translateY(100%)'; backdrop.style.opacity = '0';
      timer = setTimeout(closeSheet, 200);
    } else {
      sheet.style.transform = ''; backdrop.style.opacity = '';
      timer = setTimeout(resetSheetDrag, 200);
    }
  };
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
}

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

// Name suggestions come from saved games, newest first.
// Deleting a game from History also removes names that only appeared there.
function recentNames() {
  const seen = new Set(), names = [];
  for (const g of state.history) for (const p of g.players) {
    const k = p.toLowerCase();
    if (!seen.has(k)) { seen.add(k); names.push(p); }
  }
  return names.slice(0, 24);
}

function renderSetup() {
  const { players } = state.setup;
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

  const lower = players.map((p) => p.toLowerCase());
  const recent = recentNames().filter((r) => !lower.includes(r.toLowerCase()));
  $('#recent-wrap').hidden = recent.length === 0;
  $('#recent-list').innerHTML = recent.map((r) => `<button class="chip" data-recent="${esc(r)}">+ ${esc(r)}</button>`).join('');

  renderStartList();
  renderGameList();
}

// games in progress, most recently played first
function renderGameList() {
  const games = [...state.games].sort((a, b) => (b.updated ?? b.started) - (a.updated ?? a.started));
  $('#games-wrap').hidden = games.length === 0;
  $('#players-title').classList.toggle('first', games.length === 0);
  $('#games-list').innerHTML = games.map((g) => {
    const t = totals(g);
    const lead = g.turns.length ? leaders(t, g.low) : [];
    return `<div class="card game-item">
      <div class="hh"><strong>${esc(gameName(g))}</strong><span class="muted small">Round ${roundOf(g)} · ${agoStr(g.updated ?? g.started)}</span></div>
      <div class="hs">${g.players.map((p, i) => `<span class="${lead.includes(i) ? 'w' : ''}">${esc(p)} ${num(t[i])}</span>`).join('')}</div>
      <div class="row gap game-actions">
        <button class="btn small ghost danger" data-gdel="${g.id}">Discard</button>
        <button class="btn small primary" data-gopen="${g.id}">Resume</button>
      </div>
    </div>`;
  }).join('');
}
$('#games-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-gopen], [data-gdel]'); if (!b) return;
  const g = state.games.find((x) => x.id === +(b.dataset.gopen ?? b.dataset.gdel)); if (!g) return;
  if (b.dataset.gopen) return openGame(g);
  if (confirm(`Discard ${gameName(g)} with ${g.players.join(', ')}? It won't be saved to history.`)) {
    removeGame(g); renderSetup();
  }
});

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

/* ----- New game: Standard and the presets, most recently played first. A row opens
   the game's settings, where the game is started; changes there apply to that game only,
   unless saved to the preset. + New preset creates one. Standard is built in. ----- */
const SETTING_KEYS = ['low', 'target', 'quick'];
const settingsKey = (st) => JSON.stringify(SETTING_KEYS.map((k) => copySettings(st)[k]));
const standard = () => ({ ...structuredClone(BLANK_SETTINGS), std: true, name: 'Standard' });
function settingsSummary(st) {
  const n = st.quick.length;
  return `${st.low ? 'Lowest' : 'Highest'} wins · ${st.target ? 'to ' + st.target : 'no target'}` +
    (n ? ` · ${n} quick button${n === 1 ? '' : 's'}` : '');
}
function renderStartList() {
  const rows = [{ ...standard(), used: state.setup.standardUsed ?? 0 },
    ...state.presets.map((p) => ({ ...p, used: p.lastUsed ?? 0 }))].sort((a, b) => b.used - a.used);
  $('#start-list').innerHTML = rows.map((r) => `
    <button class="start-row" data-popen="${r.std ? 'standard' : esc(r.id)}">
      <span class="sr-text"><strong>${esc(r.name)}</strong><span class="muted small">${settingsSummary(r)}</span></span>
      <span class="sr-go" aria-hidden="true">›</span>
    </button>`).join('');
}
$('#start-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-popen]'); if (!b) return;
  openPresetPanel(b.dataset.popen === 'standard' ? standard() : state.presets.find((p) => p.id === b.dataset.popen));
});

// a game's settings: start from here; save changes to the preset only on request
function openPresetPanel(preset) {
  const st = copySettings(preset);
  const none = state.setup.players.length === 0;
  openSheet(`
    <h2>${esc(preset.name)}</h2>
    ${settingsFieldsHtml(st)}
    <div data-foot class="menu sp-start">
      <button class="btn primary" data-act="start" ${none ? 'disabled' : ''}>Start game</button>
      ${none ? '<p class="muted small">Add players on the start screen to start.</p>' : ''}
    </div>
    <div class="row gap sp-links">
      <button class="btn small" data-act="psave" hidden>${preset.std ? 'Save as new preset…' : `Save changes to ${esc(preset.name)}`}</button>
      ${preset.std ? '' : '<button class="btn small ghost danger" data-act="pdel">Delete preset</button>'}
    </div>
    <div data-foot class="menu"><button class="btn ghost sheet-close" data-act="close">Close</button></div>`, (root) => {
    const saveLink = root.querySelector('[data-act="psave"]');
    bindSettingsFields(root, st, () => { saveLink.hidden = settingsKey(st) === settingsKey(preset); });
    root.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'start') {
        if (preset.std) { state.setup.standardUsed = Date.now(); saveSetup(); }
        else { preset.lastUsed = Date.now(); savePresets(); }
        closeSheet();
        newGame(state.setup.players, { ...st, name: preset.std ? null : preset.name });
      }
      if (a === 'psave' && preset.std) openNewPresetPanel(st);
      else if (a === 'psave') {
        Object.assign(preset, copySettings(st), { name: preset.name });
        savePresets(); renderStartList();
        saveLink.hidden = true;
        toast(`Saved changes to ${preset.name}`);
      }
      if (a === 'pdel' && confirm(`Delete the preset “${preset.name}”?`)) {
        state.presets.splice(state.presets.indexOf(preset), 1);
        savePresets(); renderStartList(); closeSheet();
      }
      if (a === 'close') closeSheet();
    });
  });
}

// create a preset; base: settings to start from (from Standard's Save as new preset)
function openNewPresetPanel(base = BLANK_SETTINGS) {
  const st = copySettings(base);
  openSheet(`
    <h2>New preset</h2>
    <div class="rules">
      <label class="rule-row">
        <span>Name</span>
        <input class="np-name" maxlength="24" placeholder="e.g. Rummy" autocapitalize="words" autocomplete="off">
      </label>
    </div>
    ${settingsFieldsHtml(st)}
    <div data-foot class="menu sp-start">
      <button class="btn primary" data-act="create" disabled>Save preset</button>
      <button class="btn ghost sheet-close" data-act="close">Close</button>
    </div>`, (root) => {
    const nameEl = root.querySelector('.np-name');
    const name = () => nameEl.value.trim().replace(/\s+/g, ' ');
    bindSettingsFields(root, st, () => {});
    nameEl.addEventListener('input', () => { root.querySelector('[data-act="create"]').disabled = !name(); });
    root.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'create') {
        const n = name();
        if (n.toLowerCase() === 'standard' || state.presets.some((p) => p.name.toLowerCase() === n.toLowerCase())) {
          return toast(`There is already a game called ${n}`);
        }
        state.presets.push({ id: 'p' + Date.now(), ...copySettings(st), name: n });
        savePresets(); renderStartList(); closeSheet();
        toast(`Saved preset ${n}`);
      }
      if (a === 'close') closeSheet();
    });
  });
}

/* ----- settings fields: winner, target, quick buttons. Used by the settings panel on the
   start screen and by Game settings during a game. st: the settings object to edit. ----- */
function settingsFieldsHtml(st) {
  return `
    <div class="rules">
      <div class="rule-row">
        <span>Winner</span>
        <div class="segmented sf-winner">
          <button data-low="0" class="${st.low ? '' : 'on'}">Highest score</button>
          <button data-low="1" class="${st.low ? 'on' : ''}">Lowest score</button>
        </div>
      </div>
      <label class="rule-row">
        <span>Play to</span>
        <input class="sf-target" value="${st.target ?? ''}" inputmode="numeric" placeholder="no target" maxlength="5" autocomplete="off">
        <span class="muted">points</span>
      </label>
    </div>
    <div class="label">Quick buttons</div>
    <p class="muted small sf-hint">Shown above the number pad. Use a negative value for a penalty.</p>
    <div class="sf-quick">${quickEditorHtml(st.quick)}</div>
    <button class="btn small" data-act="qadd">+ Add button</button>`;
}
function bindSettingsFields(root, st, changed) {
  root.querySelector('.sf-target').addEventListener('input', (e) => {
    const n = parseInt(e.target.value.replace(/\D/g, ''), 10);
    st.target = n > 0 ? n : null; changed();
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.low !== undefined) {
      st.low = b.dataset.low === '1';
      for (const x of root.querySelector('.sf-winner').children) x.classList.toggle('on', x === b);
      changed();
    }
    if (b.dataset.act === 'qadd') {
      st.quick.push({ label: 'Bonus', value: 10 });
      root.querySelector('.sf-quick').innerHTML = quickEditorHtml(st.quick); changed();
    }
  });
  bindQuickEditor(root.querySelector('.sf-quick'), () => st.quick, changed);
}

// quick-button editor
function quickEditorHtml(list) {
  return list.length
    ? list.map((q, i) => `
      <div class="qe-row">
        <input class="qe-label" data-qi="${i}" data-f="label" value="${esc(q.label)}" placeholder="Label" maxlength="16">
        <input class="qe-val" data-qi="${i}" data-f="value" value="${q.value}" inputmode="text" placeholder="0">
        <button data-qrm="${i}" aria-label="Remove">✕</button>
      </div>`).join('')
    : '<p class="muted small">No quick buttons.</p>';
}
// list: returns the quick-button list to edit; changed: saves it
function bindQuickEditor(box, list, changed) {
  box.addEventListener('input', (e) => {
    const el = e.target; if (!el.dataset.f) return;
    const q = list()[+el.dataset.qi];
    if (el.dataset.f === 'label') q.label = el.value;
    else q.value = parseInt(el.value.replace('−', '-'), 10) || 0;
    changed();
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-qrm]'); if (!b) return;
    list().splice(+b.dataset.qrm, 1);
    box.innerHTML = quickEditorHtml(list());
    changed();
  });
}

/* =========================================================
   GAME
   ========================================================= */
// state.game is the open game; the others in state.games are paused
function saveGames() {
  save(KEY.games, state.games);
  save(KEY.current, state.game?.id ?? null);
}
function saveGame() {
  if (state.game) state.game.updated = Date.now();
  saveGames();
}
function openGame(g) {
  state.game = g; state.expr = ''; state.edit = null;
  saveGames();
  show('game');
}
function pauseGame() {
  state.game = null;
  saveGames(); show('setup');
}
function removeGame(g) {
  state.games = state.games.filter((x) => x !== g);
  if (state.game === g) state.game = null;
  saveGames();
}

// settings: the start screen's settings, or a finished game (for "Play again").
// The game keeps its own copy, so later edits don't change a game in progress.
function newGame(players, settings, start = 0) {
  const g = { id: Date.now(), name: settings.name ?? null,
    players: [...players], turns: [], current: start % players.length, start: start % players.length, started: Date.now(),
    target: settings.target ?? null, low: !!settings.low, quick: structuredClone(settings.quick ?? []) };
  state.games.push(g);
  openGame(g);
}

function renderGame() {
  const g = state.game; if (!g) return;
  const t = totals(g);
  const lead = leaders(t, g.low);
  const reached = reachedTarget(g, t);
  const anyScore = g.turns.length > 0;
  $('#round-label').textContent = `Round ${roundOf(g)}`;
  $('#target-label').textContent = g.target ? ` · to ${g.target}` : '';
  $('#target-banner').hidden = reached.length === 0;
  if (reached.length) {
    $('#target-msg').textContent = `🏁 ${reached.map((i) => g.players[i]).join(' & ')} reached ${g.target}`;
  }
  // while editing a cell, Undo is off so a double tap can't remove a turn by accident
  $('#undo-btn').disabled = !anyScore || !!state.edit;

  const sheet = state.view === 'sheet';
  $('#scoreboard').hidden = sheet;
  $('#game-sheet').hidden = !sheet;
  if (sheet) renderGameSheet(g);
  else $('#scoreboard').innerHTML = displayOrder(g).map((i) => {
    const p = g.players[i];
    const last = lastScore(g, i);
    return `<li class="${i === g.current ? 'current' : ''} ${reached.includes(i) ? 'reached' : ''}" data-player="${i}">
      <span class="sb-name ${anyScore && lead.includes(i) ? 'lead' : ''}">${esc(p)}</span>
      <span class="sb-last">${last ? 'last ' + fmt(last.v) : ''}</span>
      <span class="sb-total" id="sbt-${i}">${num(t[i])}</span>
    </li>`;
  }).join('');
  const cur = $('#scoreboard .current');
  if (cur && !sheet) cur.scrollIntoView({ block: 'nearest' });

  const ed = state.edit;
  $('.entry').classList.toggle('editing', !!ed);
  $('#cancel-btn').hidden = !ed;
  $('#ok-btn').classList.toggle('half', !!ed);
  $('#cur-name').textContent = ed ? `${g.players[ed.p]} · round ${ed.r + 1}` : g.players[g.current];

  $('#quick-row').innerHTML = g.quick.map((q, i) =>
    `<button data-quick="${i}" class="${q.value < 0 ? 'neg' : ''}">${esc(q.label)}<span class="qv">${fmt(q.value)}</span></button>`).join('');

  renderEntry();
}

// ----- number entry -----
function terms(expr) { return expr.match(/[+-]?\d+/g) || []; }
function evalExpr(expr) { return terms(expr).reduce((s, x) => s + parseInt(x, 10), 0); }

function renderEntry() {
  const g = state.game;
  const e = state.expr;
  const v = evalExpr(e);
  const valEl = $('#entry-value');
  valEl.textContent = e && e !== '-' ? num(v) : e === '-' ? '−' : '0';
  valEl.classList.toggle('neg', v < 0 || e === '-');
  valEl.classList.toggle('empty', !e);
  // line under the name: what has been entered, term by term (empty when nothing is)
  $('#entry-expr').textContent = prettyExpr(e);

  if (state.edit) $('#ok-btn').innerHTML = '✓ Save';
  else {
    const next = g.players[(g.current + 1) % g.players.length];
    $('#ok-btn').innerHTML = g.players.length > 1 ? `✓ <small>→ ${esc(next)}</small>` : '✓';
  }
}
function prettyExpr(e) {
  return e.replace(/^-/, '−').replace(/(\d)\+/g, '$1 + ').replace(/(\d)-/g, '$1 − ').replace(/\+$/, ' +').replace(/-$/, ' −');
}

function press(key) {
  let e = state.expr;
  const lastOp = /[+-]$/.test(e);
  if (/^\d$/.test(key)) {
    const cur = (e.match(/\d+$/) || [''])[0];
    if (cur.length >= 4) return;
    if (cur === '0') e = e.slice(0, -1); // no leading zeros
    e += key;
  } else if (key === '+' || key === '-') {
    if (!e) { if (key === '-') e = '-'; }
    else if (e === '-') { e = key === '-' ? '-' : ''; }
    else if (lastOp) e = e.slice(0, -1) + key;
    else e += key;
  } else if (key === 'back') e = e.slice(0, -1);
  else if (key === 'clear') e = '';
  else if (key === 'ok') return commit();
  else if (key === 'cancel') return cancelEdit();
  state.expr = e;
  renderEntry();
}

// a quick button is a shortcut for typing its value as a term, followed by "+" so the
// next quick button or typed number becomes a new term: Draw, Draw, 12 → −5 − 5 + 12
function addQuick(q) {
  let e = state.expr;
  const v = q.value, abs = String(Math.abs(v));
  if (/-$/.test(e)) e += abs; // after a typed −, the value is subtracted, like typing it
  else if (!e) e = (v < 0 ? '-' : '') + abs;
  else if (/\+$/.test(e)) e = e.slice(0, -1) + (v < 0 ? '-' : '+') + abs;
  else e += (v < 0 ? '-' : '+') + abs;
  state.expr = e + '+';
  renderEntry();
}

// what a turn stores: score, the sum as typed (to show and to edit later)
function turnParts() {
  const e = state.expr.replace(/[+-]$/, '');
  return { v: evalExpr(e), e: terms(e).length > 1 ? prettyExpr(e) : '', m: e || undefined };
}
function withParts(turn, parts) {
  Object.assign(turn, parts);
  if (turn.m === undefined) delete turn.m;
  return turn;
}

function commit() {
  if (state.edit) return saveEdit();
  const g = state.game;
  const p = g.current;
  const wasReached = reachedTarget(g, totals(g)).length > 0;
  g.turns.push(withParts({ p, ...(g.newRound ? { nr: true } : {}) }, turnParts()));
  delete g.newRound;
  g.current = (p + 1) % g.players.length;
  state.expr = '';
  saveGame();
  renderGame();
  const totalEl = document.getElementById('sbt-' + p);
  if (totalEl) { totalEl.classList.remove('bump'); void totalEl.offsetWidth; totalEl.classList.add('bump'); }
  if (!wasReached && reachedTarget(g, totals(g)).length) {
    toast(`🏁 ${g.players[p]} reached ${g.target} — finish when you're ready`);
    if (navigator.vibrate) navigator.vibrate([30, 60, 30]);
  } else if (navigator.vibrate) navigator.vibrate(15);
}

function undo() {
  if (state.edit) return;
  const g = state.game;
  const t = g.turns.pop(); if (!t) return;
  g.current = t.p;
  if (t.nr) g.newRound = true; else delete g.newRound; // undoing a round start keeps it pending
  state.expr = '';
  saveGame(); renderGame();
  toast(`Removed ${fmt(t.v)} from ${g.players[t.p]}`);
}

$('#keypad').addEventListener('click', (e) => {
  const b = e.target.closest('[data-key]'); if (b) press(b.dataset.key);
});
$('#quick-row').addEventListener('click', (e) => {
  const b = e.target.closest('[data-quick]'); if (b) addQuick(state.game.quick[+b.dataset.quick]);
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
  // the full turn history lives in the score sheet; this panel stays short
  openSheet(`
    <h2>${esc(g.players[p])} · ${num(t[p])}</h2>
    <div data-foot class="menu">
      ${g.turns.length
        ? `<button class="btn" data-act="jump">Start next round with ${esc(g.players[p])}</button>`
        : p !== g.current ? `<button class="btn" data-act="jump">Let ${esc(g.players[p])} start</button>` : ''}
      <button class="btn ghost" data-act="close">Close</button>
    </div>`, (root) => {
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'jump') {
        state.edit = null;
        g.current = p;
        if (g.turns.length) g.newRound = true; else g.start = p;
        state.expr = ''; saveGame(); renderGame(); closeSheet();
        if (g.turns.length) toast(`Round ${roundOf(g)} starts with ${g.players[p]}`);
      }
      if (b.dataset.act === 'close') closeSheet();
    });
  });
}

// ----- score sheet view: tap a name to change turn, tap a cell to edit it -----
function setView(v) {
  state.view = v; save(KEY.view, v);
  state.edit = null; state.expr = '';
  renderGame();
}
function renderGameSheet(g) {
  const box = $('#game-sheet');
  const keep = box.scrollTop;
  box.innerHTML = `<table class="score-table" style="--cols:${g.players.length}">${tableHtml(g, { live: true, edit: state.edit })}</table>`;
  // keep the cell being edited, or the next one, in view
  const target = box.querySelector('td.editing') || box.querySelector('td.next');
  box.scrollTop = keep;
  if (target) target.scrollIntoView({ block: 'nearest' });
  else box.scrollTop = box.scrollHeight;
}
$('#game-sheet').addEventListener('click', (e) => {
  const th = e.target.closest('[data-name]');
  if (th) return openPlayerSheet(+th.dataset.name);
  const td = e.target.closest('td[data-r]');
  if (td) startEdit(+td.dataset.r, +td.dataset.tp);
});

// put a stored turn back into the input: the sum as typed if stored, else the sum shown
// (turns from older versions) or just the score
function loadTurn(turn) {
  state.expr = turn.m ?? (turn.e ? turn.e.replace(/ /g, '').replace(/−/g, '-') : String(turn.v));
}
function startEdit(r, p) {
  const g = state.game;
  const rows = layoutRounds(g.turns, g.players.length);
  const row = rows[r];
  const isNext = r === roundOf(g) - 1 && p === g.current;
  if (!row || (!row.cells[p] && isNext)) { if (state.edit) cancelEdit(); return; } // that's just the next turn
  if (row.cells[p]) {
    state.edit = { i: row.idx[p], p, r };
    loadTurn(row.cells[p]);
  } else {
    state.edit = { at: row.last + 1, p, r }; // a missed turn: add it at the end of that round
    state.expr = '';
  }
  renderGame();
}
function saveEdit() {
  const g = state.game, ed = state.edit;
  const parts = turnParts();
  const v = parts.v;
  if (ed.i !== undefined) withParts(g.turns[ed.i], parts);
  else g.turns.splice(ed.at, 0, withParts({ p: ed.p }, parts));
  state.edit = null; state.expr = '';
  saveGame(); renderGame();
  toast(`${g.players[ed.p]} · round ${ed.r + 1}: ${fmt(v)}`);
}
function cancelEdit() {
  state.edit = null; state.expr = '';
  renderGame();
}

// ----- game menu -----
function openMenu() {
  openSheet(`
    <h2>Menu</h2>
    <div class="rules menu-view">
      <div class="rule-row">
        <span>View</span>
        <div class="segmented">
          <button data-view="simple" class="${state.view === 'sheet' ? '' : 'on'}">Simple</button>
          <button data-view="sheet" class="${state.view === 'sheet' ? 'on' : ''}">Score sheet</button>
        </div>
      </div>
      <div class="rule-row">
        <span>First</span>
        <div class="segmented">
          <button data-order="fixed" class="${state.order === 'starter' ? '' : 'on'}">Fixed</button>
          <button data-order="starter" class="${state.order === 'starter' ? 'on' : ''}">Round starter</button>
        </div>
      </div>
    </div>
    <div class="menu">
      <button class="btn" data-act="settings">Game settings…</button>
      <div class="menu-sep"></div>
      <button class="btn" data-act="pause">Pause game</button>
      <button class="btn primary" data-act="end">Finish game…</button>
      <button class="btn ghost sheet-close" data-act="close">Close</button>
    </div>`, (root) => {
    root.addEventListener('click', (e) => {
      // the view switches change the screen behind the menu, which stays open
      const sw = e.target.closest('[data-view], [data-order]');
      if (sw) {
        for (const x of sw.parentElement.children) x.classList.toggle('on', x === sw);
        if (sw.dataset.view && sw.dataset.view !== state.view) setView(sw.dataset.view);
        if (sw.dataset.order) { state.order = sw.dataset.order; save(KEY.order, state.order); renderGame(); }
        return;
      }
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (a === 'settings') openGameSettings();
      if (a === 'end') openEndSheet();
      if (a === 'pause') { closeSheet(); pauseGame(); }
      if (a === 'close') closeSheet();
    });
  });
}

// ----- game settings: what can change mid-game. Players can be renamed, but not added,
// removed or reordered: turns refer to players by position. -----
function openGameSettings() {
  const g = state.game;
  const changed = () => { saveGame(); renderGame(); };
  openSheet(`
    <h2>Game settings</h2>
    <div class="label">Players</div>
    <div class="rename-list">${g.players.map((p, i) => `
      <input data-rn="${i}" value="${esc(p)}" maxlength="20" autocapitalize="words" autocomplete="off" aria-label="Name of player ${i + 1}">`).join('')}
    </div>
    ${settingsFieldsHtml(g)}
    <div data-foot class="menu"><button class="btn ghost sheet-close" data-act="close">Done</button></div>`, (root) => {
    root.addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.rn !== undefined) {
        const name = el.value.trim().replace(/\s+/g, ' ');
        if (name) { g.players[+el.dataset.rn] = name; changed(); }
      }
    });
    // a name left empty goes back to the last one typed
    root.addEventListener('focusout', (e) => {
      const el = e.target;
      if (el.dataset.rn !== undefined) el.value = g.players[+el.dataset.rn];
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'close') closeSheet();
    });
    bindSettingsFields(root, g, changed);
  });
}

// ----- end of game -----
function openEndSheet() {
  const g = state.game;
  const t = totals(g);
  const neg = g.players.map(() => false); // per-row sign: false = add, true = subtract
  openSheet(`
    <h2>Final adjustments</h2>
    <p class="muted small">Optional: bonus or penalty points before the game is saved. Tap + / − to switch between adding and subtracting. Leave empty for none.</p>
    ${g.players.map((p, i) => `
      <div class="adjust-row">
        <span class="an">${esc(p)}<span class="at">${num(t[i])}</span></span>
        <button class="sign" data-sign="${i}" aria-label="Add or subtract">+</button>
        <input data-adj="${i}" inputmode="numeric" placeholder="0" maxlength="5">
        <span class="anew" data-new="${i}"></span>
      </div>`).join('')}
    <div data-foot class="menu"><button class="btn primary" data-act="finish">Save &amp; see results</button>
    <button class="btn ghost" data-act="close">Cancel</button></div>`, (root) => {
    const value = (i) => {
      const n = parseInt(root.querySelector(`[data-adj="${i}"]`).value.replace(/\D/g, ''), 10) || 0;
      return neg[i] ? -n : n;
    };
    function refresh(i) {
      const btn = root.querySelector(`[data-sign="${i}"]`);
      btn.textContent = neg[i] ? '−' : '+';
      btn.classList.toggle('neg', neg[i]);
      const v = value(i);
      root.querySelector(`[data-new="${i}"]`).textContent = v ? '= ' + num(t[i] + v) : '';
    }
    root.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-adj]'); if (!inp) return;
      const i = +inp.dataset.adj;
      // a typed minus (hardware keyboard) switches the row to subtract
      if (/[-−]/.test(inp.value)) { neg[i] = true; inp.value = inp.value.replace(/[-−]/g, ''); }
      refresh(i);
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.sign !== undefined) { const i = +b.dataset.sign; neg[i] = !neg[i]; refresh(i); }
      if (b.dataset.act === 'finish') finishGame(g.players.map((_, i) => value(i)));
      if (b.dataset.act === 'close') closeSheet();
    });
  });
}

/* =========================================================
   SCORE SHEET — players as columns, rounds as rows
   ========================================================= */
// g: a game in progress or a history record (turns are in g.turns or g.log).
// live: the game being played (highlight whose turn it is, allow taps); edit: cell being edited
function tableHtml(g, { live = false, edit = null } = {}) {
  const log = Array.isArray(g.turns) ? g.turns : g.log || [];
  const n = g.players.length;
  const rows = layoutRounds(log, n);
  const adj = g.adjust && g.adjust.some((a) => a) ? g.adjust : null;
  const t = g.players.map((_, i) => log.reduce((s, x) => s + (x.p === i ? x.v : 0), 0) + (adj ? adj[i] : 0));
  const lead = log.length ? leaders(t, g.low) : [];

  // in a game, show the row the next score goes into, even if that round hasn't started
  let nextRow = -1;
  if (live) { nextRow = roundOf(g) - 1; if (nextRow === rows.length) rows.push({ cells: Array(n) }); }
  if (!rows.length) rows.push({ cells: Array(n) });

  const order = live ? displayOrder(g) : g.players.map((_, i) => i);
  const run = g.players.map(() => 0);
  let body = '';
  rows.forEach((row, r) => {
    body += `<tr><th>${r + 1}</th>` + order.map((i) => {
      const cell = row.cells[i];
      const editing = edit && edit.r === r && edit.p === i;
      // 'next' isn't styled; it marks where to scroll to
      const cls = (editing ? 'editing' : !edit && r === nextRow && i === g.current ? 'next' : '');
      const at = live ? ` data-r="${r}" data-tp="${i}"` : '';
      // empty cells get the same two lines as filled ones, so rows don't change height
      if (!cell) return `<td class="${cls}"${at}><span class="tt">&nbsp;</span><span class="tp">&nbsp;</span></td>`;
      run[i] += cell.v;
      const hit = g.target && run[i] >= g.target && run[i] - cell.v < g.target;
      // running total first, like a paper score sheet; the round's points small below
      return `<td class="${cls}"${at}>${hit ? '<span class="flag">🏁</span>' : ''}<span class="tt ${hit ? 'hit' : ''}">${num(run[i])}</span>` +
        `<span class="tp">${fmt(cell.v)}</span></td>`;
    }).join('') + '</tr>';
  });
  if (adj) body += `<tr class="adj"><th>Adj.</th>${order.map((i) => adj[i]).map((a) => `<td>${a ? `<span class="tt">${fmt(a)}</span>` : ''}</td>`).join('')}</tr>`;

  return `
    <thead><tr><th></th>${order.map((i) => [g.players[i], i]).map(([p, i]) =>
      `<th class="${live && i === g.current && !edit ? 'cur' : ''}"${live ? ` data-name="${i}"` : ''}>` +
      `<span class="hn ${lead.includes(i) ? 'lead' : ''}">${esc(p)}</span><span class="ht">${num(t[i])}</span></th>`).join('')}</tr></thead>
    <tbody>${body}</tbody>`;
}

// read-only table screen for a finished game (results screen, History)
function openTable(rec) {
  if (!rec) return;
  $('#table-title').textContent = gameName(rec);
  $('#score-table').style.setProperty('--cols', rec.players.length);
  $('#score-table').innerHTML = tableHtml(rec);
  $('#table-note').textContent = rec.finished ? dateStr(rec.finished) : '';
  show('table');
  $('#table-scroll').scrollTop = 0;
}

// Finishing saves the game to history right away; the results screen can still take it
// back into play (Back to game) or remove it (Discard).
function finishGame(adjust) {
  const g = state.game;
  g.adjust = adjust;
  g.finished = Date.now();
  saveToHistory(g);
  state.results = g;
  closeSheet();
  show('results');
}
function removeFromHistory(g) {
  state.history = state.history.filter((h) => h.id !== g.id);
  save(KEY.history, state.history);
}
// Back to game: undo finishing, final adjustments included
function unfinishGame() {
  const g = state.results;
  removeFromHistory(g);
  delete g.adjust; delete g.finished;
  state.results = null;
  state.games.push(g);
  openGame(g);
}
function saveToHistory(g) {
  state.history.unshift({
    id: g.id, name: g.name ?? null, started: g.started, finished: g.finished,
    players: g.players, totals: totals(g), turns: g.turns.length, target: g.target ?? null, low: !!g.low,
    log: g.turns.map(({ p, v, nr }) => (nr ? { p, v, nr } : { p, v })), adjust: g.adjust, // for the score sheet
  });
  save(KEY.history, state.history);
  removeGame(g);
}

function standingsHtml(players, t, low) {
  const order = players.map((p, i) => i).sort((a, b) => (low ? t[a] - t[b] : t[b] - t[a]));
  let place = 0, prev = null;
  return `<ol class="standings">${order.map((i, k) => {
    if (t[i] !== prev) place = k + 1; prev = t[i];
    // everyone in first place (a tie) gets the winner's gold outline
    return `<li class="${place === 1 ? 'win' : ''}"><span class="place">${place}.</span><span class="sn">${esc(players[i])}</span><span class="ss">${num(t[i])}</span></li>`;
  }).join('')}</ol>`;
}

function renderResults(g) {
  if (!g) return;
  const t = totals(g);
  const win = leaders(t, g.low);
  const winners = win.map((i) => g.players[i]);
  const best = t[win[0]];
  $('#results-podium').innerHTML = `
    <div class="winner-banner">
      <div class="trophy">🏆</div>
      <div class="wn">${esc(winners.join(' & '))}</div>
      <div class="muted">${winners.length > 1 ? 'tie' : 'wins'} with ${num(best)} points${g.low ? ' (lowest wins)' : ''}</div>
    </div>
    ${standingsHtml(g.players, t, g.low)}
    <p class="muted small" style="text-align:center">${esc(gameName(g))} · ${roundsStr(g)}</p>
    <div class="row gap results-links">
      <button class="btn small" data-action="results-table">Score sheet</button>
      <button class="btn small ghost" data-action="results-back">Back to game</button>
      <button class="btn small ghost danger" data-action="results-delete">Delete</button>
    </div>`;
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
    const win = leaders(g.totals, g.low);
    g.players.forEach((p, i) => {
      const k = p.toLowerCase();
      s[k] ??= { name: p, played: 0, wins: 0, best: -Infinity, sum: 0 };
      s[k].played++; s[k].sum += g.totals[i];
      // "Best" only counts highest-wins games; a high score is bad in lowest-wins games
      if (!g.low) s[k].best = Math.max(s[k].best, g.totals[i]);
      if (win.includes(i)) s[k].wins++;
    });
  }
  const rows = Object.values(s).sort((a, b) => b.wins - a.wins || b.wins / b.played - a.wins / a.played);
  $('#stats').innerHTML = `
    <h2 class="section-title first">Player stats</h2>
    <table class="stats-table">
      <tr><th>Name</th><th>Games</th><th>Wins</th><th>Best</th><th>Avg</th></tr>
      ${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${r.played}</td><td>${r.wins}</td><td>${r.best === -Infinity ? '–' : num(r.best)}</td><td>${num(Math.round(r.sum / r.played))}</td></tr>`).join('')}
    </table>
    <h2 class="section-title">Games</h2>`;

  $('#history-list').innerHTML = h.map((g, gi) => {
    const win = leaders(g.totals, g.low);
    const order = g.players.map((_, i) => i).sort((a, b) => (g.low ? g.totals[a] - g.totals[b] : g.totals[b] - g.totals[a]));
    return `<div class="card hist-item">
      <div class="hh"><strong>${esc(gameName(g))}${g.low ? ' <span class="muted small">· lowest wins</span>' : ''}</strong><span class="muted small">${agoStr(g.finished)}</span></div>
      <div class="hs">${order.map((i) => `<span class="${win.includes(i) ? 'w' : ''}">${esc(g.players[i])} ${num(g.totals[i])}</span>`).join('')}</div>
      <div class="row" style="justify-content:space-between;margin-top:8px">
        <span class="muted small">${roundsStr(g)}</span>
        <span class="row gap">
          <button class="btn small ghost danger" data-hdel="${gi}">Delete</button>
          ${g.log ? `<button class="btn small" data-htable="${gi}">Score sheet</button>` : ''}
        </span>
      </div>
    </div>`;
  }).join('');
}
$('#history-list').addEventListener('click', (e) => {
  const tb = e.target.closest('[data-htable]');
  if (tb) return openTable(state.history[+tb.dataset.htable]);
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
    case 'new-preset': openNewPresetPanel(); break;
    case 'menu': openMenu(); break;
    case 'end-game': openEndSheet(); break;
    case 'undo': undo(); break;
    case 'results-done': state.results = null; show('setup'); break;
    case 'results-delete':
      if (confirm('Delete this game from History?')) { removeFromHistory(state.results); state.results = null; show('setup'); }
      break;
    case 'rematch': {
      const last = state.results;
      state.results = null;
      // next game starts with the next player in the order
      newGame(last.players, last, (last.start ?? 0) + 1);
      break;
    }
    case 'results-back': unfinishGame(); break;
    case 'show-history': show('history'); break;
    case 'history-back': show('setup'); break;
    case 'table-back': show(state.tableFrom || 'setup'); break;
    case 'results-table': openTable(state.results); break;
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

// after rotating the phone, iOS can leave the page scrolled; put it back
window.addEventListener('resize', () => requestAnimationFrame(() => window.scrollTo(0, 0)));

/* =========================================================
   Offline support
   ========================================================= */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const hadVersion = !!navigator.serviceWorker.controller; // false on the very first visit
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    // the app is often resumed rather than restarted, so check for updates then too
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});

  // A new version has taken over: reload into it. If the user is busy (typing a score,
  // a sheet open), offer the reload instead of losing what they were doing.
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadVersion || reloading) return;
    const busy = state.expr || state.edit || !$('#sheet').hidden || document.activeElement?.matches('input');
    const reload = () => { reloading = true; location.reload(); };
    if (busy) toast('A new version is ready', 'Reload', reload);
    else reload();
  });
}

// ---------- boot ----------
// a game finished by an earlier version but not yet saved: save it now
for (const g of state.games.filter((x) => x.finished)) saveToHistory(g);
if (state.game?.finished) state.game = null;
show(state.game ? 'game' : 'setup');
