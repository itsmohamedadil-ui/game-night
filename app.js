import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getDatabase, ref, get, set, update, onValue, onDisconnect } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';
import { games, ROLES, MIN_PLAYERS, STEAL_PCT, CATCH_POINTS } from './game.js';

const GAME = 'policeThief';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O, easy to read aloud
const configured = !Object.values(firebaseConfig).includes('PASTE_ME');

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');

const state = {
  ready: false, uid: null, code: null,
  meta: null, players: {}, presence: {}, scores: {}, pub: null, myRole: null,
  selected: null, busy: false,
};

let db, unsubs = [], hostRoles = null, resolving = false;

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nameOf = uid => state.players[uid]?.name ?? 'Someone';
const isHost = () => state.meta?.hostUid === state.uid;
const fmt = n => Number(n || 0).toLocaleString();
const roomRef = (p = '') => ref(db, `rooms/${state.code}${p ? '/' + p : ''}`);
const savedName = () => localStorage.getItem('gn:name') || '';

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => toastEl.classList.remove('show'), 3200);
}

function emblem(role, cls = '') {
  return `<svg class="emblem ${cls}" aria-hidden="true"><use href="#e-${role}"/></svg>`;
}

function card(role, { size = 'sm', label = true } = {}) {
  return `<span class="card card--${size} role-${role}">
    <span class="card__ring">${emblem(role)}${label ? `<span class="card__name">${ROLES[role].name}</span>` : ''}</span>
  </span>`;
}

function leaderboard() {
  const uids = Object.keys(state.players);
  if (!uids.length) return '';
  const rows = uids.map(u => ({ u, s: state.scores[u] || 0 })).sort((a, b) => b.s - a.s);
  const top = rows[0].s;
  return `<section class="board" aria-labelledby="board-h">
    <h3 id="board-h">Leaderboard</h3>
    <ol class="board__list">
      ${rows.map((r, i) => `<li class="board__row ${r.s === top && top > 0 ? 'is-top' : ''} ${r.u === state.uid ? 'is-me' : ''}">
        <span class="board__rank">${i + 1}</span>
        <span class="board__name">${esc(nameOf(r.u))}${r.u === state.uid ? ' <small>(you)</small>' : ''}</span>
        <span class="board__score">${fmt(r.s)}</span>
      </li>`).join('')}
    </ol>
  </section>`;
}

// ---------- screens ----------
function viewHome() {
  const params = new URLSearchParams(location.search);
  const invite = (params.get('room') || '').toUpperCase().slice(0, 4);
  return `
  <header class="mast">
    <h1 class="mast__title">Game Night</h1>
    <p class="mast__sub">Party games for the whole family. One phone each.</p>
  </header>

  <section class="feature" aria-labelledby="pt-h">
    <div class="fan" aria-hidden="true">
      ${['minister', 'queen', 'king', 'police', 'thief'].map(r => card(r, { size: 'md', label: false })).join('')}
    </div>
    <h2 id="pt-h" class="feature__title">Police &amp; Thief</h2>
    <p class="feature__lede">Everyone draws a secret card. The Police has one guess to find the Thief.</p>
  </section>

  ${configured ? '' : `<p class="notice">This copy isn't connected to Firebase yet. Follow the README to add your config, then reload.</p>`}

  <form class="panel" data-form="home" novalidate>
    <label class="field">
      <span class="field__label">Your name</span>
      <input name="name" maxlength="20" autocomplete="nickname" required value="${esc(savedName())}" placeholder="e.g. Ammi, Zaid, Uncle Rafi">
    </label>
    <button class="btn btn--accent" data-action="create" ${configured ? '' : 'disabled'}>Create a room</button>
    <div class="or"><span>or join a friend</span></div>
    <div class="join">
      <label class="field field--code">
        <span class="field__label">Room code</span>
        <input name="code" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" inputmode="text" value="${esc(invite)}" placeholder="ABCD">
      </label>
      <button class="btn btn--ghost" data-action="join" ${configured ? '' : 'disabled'}>Join</button>
    </div>
  </form>

  <details class="rules">
    <summary>How scoring works</summary>
    <ul class="rules__list">
      ${['king', 'queen', 'minister', 'soldier'].map(r => `<li>${card(r, { label: false })}<span><b>${ROLES[r].name}</b> gets ${fmt(ROLES[r].points)}</span></li>`).join('')}
      <li>${card('police', { label: false })}<span><b>Police</b> gets ${fmt(CATCH_POINTS)} for catching the Thief, nothing if wrong</span></li>
      <li>${card('thief', { label: false })}<span><b>Thief</b> gets ${fmt(CATCH_POINTS)} for escaping <em>and steals ${STEAL_PCT}% of everyone's score</em></span></li>
    </ul>
    <p class="rules__note">4 players: King, Queen, Police, Thief. 5th adds the Minister, then Soldiers. Highest total when you end the game wins.</p>
  </details>`;
}

function viewLobby() {
  const uids = Object.keys(state.players);
  const online = uids.filter(u => state.presence[u]);
  const need = Math.max(0, MIN_PLAYERS - online.length);
  const hasScores = Object.keys(state.scores).length > 0;
  return `
  ${roomBar()}
  <section class="lobby">
    <p class="lobby__label">Room code</p>
    <p class="code" aria-label="Room code ${state.code.split('').join(' ')}">${state.code.split('').map(c => `<span>${c}</span>`).join('')}</p>
    <button class="btn btn--ghost btn--sm" data-action="share"><svg class="i" aria-hidden="true"><use href="#i-share"/></svg>Share invite</button>
  </section>

  <section class="panel">
    <h2 class="panel__title">At the table <span class="count">${online.length}</span></h2>
    <ul class="seats">
      ${uids.map(u => `<li class="seat ${state.presence[u] ? '' : 'is-away'}">
        <span class="seat__dot" aria-hidden="true"></span>
        <span class="seat__name">${esc(nameOf(u))}</span>
        ${u === state.meta.hostUid ? '<span class="tag">host</span>' : ''}
        ${u === state.uid ? '<span class="tag tag--you">you</span>' : ''}
        ${state.presence[u] ? '' : '<span class="seat__away">away</span>'}
      </li>`).join('')}
    </ul>
    ${isHost()
      ? `<button class="btn btn--accent" data-action="start" ${need ? 'disabled' : ''}>Deal the cards</button>
         <p class="hint">${need ? `Waiting for ${need} more ${need === 1 ? 'player' : 'players'}. Share the code!` : 'Everyone here? Deal when ready.'}</p>`
      : `<p class="hint">Waiting for ${esc(nameOf(state.meta.hostUid))} to deal the cards…</p>`}
  </section>
  ${hasScores ? leaderboard() : ''}`;
}

function viewRound() {
  const pub = state.pub || {};
  const inRound = (pub.players || []).includes(state.uid);
  const iAmPolice = pub.policeUid === state.uid;
  const role = state.myRole;
  const suspects = (pub.players || []).filter(u => u !== pub.policeUid);

  let action;
  if (!inRound) {
    action = `<p class="hint">This round started before you joined. You'll be dealt in next round.</p>`;
  } else if (iAmPolice && !pub.guessUid) {
    action = `<section class="accuse" aria-labelledby="acc-h">
      <h3 id="acc-h" class="accuse__title">Who is the Thief?</h3>
      <p class="hint">Look them in the eye. You only get one guess.</p>
      <div class="suspects" role="radiogroup" aria-label="Suspects">
        ${suspects.map(u => `<button class="suspect ${state.selected === u ? 'is-picked' : ''}" role="radio" aria-checked="${state.selected === u}" data-action="pick" data-uid="${u}">${esc(nameOf(u))}</button>`).join('')}
      </div>
      <button class="btn btn--vermilion" data-action="accuse" ${state.selected && !state.busy ? '' : 'disabled'}>
        ${state.selected ? `Arrest ${esc(nameOf(state.selected))}` : 'Pick a suspect'}
      </button>
    </section>`;
  } else if (pub.guessUid) {
    action = `<p class="hint hint--live">${esc(nameOf(pub.policeUid))} accused ${esc(nameOf(pub.guessUid))}… revealing</p>`;
  } else {
    action = `<p class="hint hint--live">${esc(nameOf(pub.policeUid))} is deciding who the Thief is…</p>`;
  }

  return `
  ${roomBar()}
  <section class="round">
    <p class="round__no">Round ${state.meta.round}</p>
    <h2 class="round__title">${iAmPolice ? 'You are the Police' : `${esc(nameOf(pub.policeUid))} is the Police`}</h2>
    ${inRound ? `
      <div class="stage">
        <button class="chit" data-chit aria-label="Your secret card. Press and hold to look." aria-describedby="chit-hint">
          <span class="chit__inner">
            <span class="chit__back"><svg aria-hidden="true"><use href="#rosette"/></svg></span>
            <span class="chit__face role-${role || 'thief'}">
              ${role ? `${emblem(role)}<span class="chit__role">${ROLES[role].name}</span><span class="chit__pts">${role === 'police' || role === 'thief' ? (role === 'police' ? 'Catch the Thief' : 'Don’t get caught') : fmt(ROLES[role].points) + ' points'}</span>` : ''}
            </span>
          </span>
        </button>
      </div>
      <p id="chit-hint" class="hint">Hold the card to peek. Let go to hide it.</p>` : ''}
    ${action}
  </section>`;
}

function viewResult() {
  const pub = state.pub || {};
  const res = pub.result || {};
  const roles = pub.roles || {};
  const order = ['police', 'thief', 'king', 'queen', 'minister', 'soldier'];
  const uids = Object.keys(roles).sort((a, b) => order.indexOf(roles[a]) - order.indexOf(roles[b]));
  const stolen = res.stolen || {};
  const totalStolen = Object.values(stolen).reduce((s, v) => s + v, 0);
  const tapeText = res.correct ? 'Police · Caught red-handed · ' : 'SOS · Thief on the run · ';
  return `
  ${roomBar()}
  <section class="verdict ${res.correct ? 'is-caught' : 'is-escaped'} ${Date.now() < alarmUntil ? 'is-fresh' : ''}">
    <div class="tape" aria-hidden="true"><span>${tapeText.repeat(6)}</span><span>${tapeText.repeat(6)}</span></div>
    ${card(res.correct ? 'police' : 'thief', { size: 'lg', label: false })}
    <h2 class="verdict__title">${res.correct ? 'Caught!' : 'The Thief escaped!'}</h2>
    <p class="verdict__text">
      ${esc(nameOf(res.policeUid))} accused ${esc(nameOf(res.guessUid))}.
      ${res.correct ? `Right! ${esc(nameOf(res.thiefUid))} was the Thief.` : `Wrong! ${esc(nameOf(res.thiefUid))} was the Thief${totalStolen ? ` and stole ${fmt(totalStolen)} points from the table` : ''}.`}
    </p>
  </section>

  <ul class="reveal" aria-label="Everyone's cards this round">
    ${uids.map(u => {
      const p = (res.points || {})[u] || 0;
      return `<li class="reveal__item">
        ${card(roles[u], { size: 'sm', label: false })}
        <span class="reveal__who"><b>${esc(nameOf(u))}</b><small>${ROLES[roles[u]].name}${stolen[u] ? ` · robbed ${fmt(stolen[u])}` : ''}</small></span>
        <span class="reveal__pts ${p < 0 ? 'is-neg' : ''}">${p > 0 ? '+' : ''}${fmt(p)}</span>
      </li>`;
    }).join('')}
  </ul>

  ${leaderboard()}

  ${isHost()
    ? `<div class="actions"><button class="btn btn--accent" data-action="start">Next round</button>
       <button class="btn btn--ghost" data-action="end">End game</button></div>`
    : `<p class="hint">Waiting for ${esc(nameOf(state.meta.hostUid))} to deal the next round…</p>`}`;
}

function viewEnded() {
  const rows = Object.keys(state.players).map(u => ({ u, s: state.scores[u] || 0 })).sort((a, b) => b.s - a.s);
  const top = rows[0]?.s ?? 0;
  const winners = rows.filter(r => r.s === top).map(r => esc(nameOf(r.u)));
  return `
  ${roomBar()}
  <section class="final">
    ${card('king', { size: 'lg', label: false })}
    <p class="final__label">After ${state.meta.round} ${state.meta.round === 1 ? 'round' : 'rounds'}</p>
    <h2 class="final__title">${winners.join(' &amp; ')} ${winners.length > 1 ? 'win' : 'wins'}!</h2>
    <p class="final__score">${fmt(top)} points</p>
  </section>
  ${leaderboard()}
  <div class="actions"><button class="btn btn--accent" data-action="leave">Play again</button></div>`;
}

function roomBar() {
  return `<header class="bar">
    <span class="bar__brand">Game Night</span>
    <span class="bar__code">Room <b>${esc(state.code)}</b></span>
    <button class="bar__leave" data-action="sound" aria-pressed="${!muted()}">Sound ${muted() ? 'off' : 'on'}</button>
    <button class="bar__leave" data-action="leave">Leave</button>
  </header>`;
}

function viewLoading() {
  return `<div class="loading" aria-label="Loading">${card('king', { size: 'md', label: false })}</div>`;
}

function render() {
  let html;
  if (!state.ready) html = viewLoading();
  else if (!state.code || !state.meta) html = state.code ? viewLoading() : viewHome();
  else html = ({ lobby: viewLobby, guessing: viewRound, result: viewResult, ended: viewEnded })[state.meta.status]?.() ?? viewLoading();
  const screen = state.code ? state.meta?.status : 'home';
  if (app.dataset.screen !== screen) {
    app.dataset.screen = screen || 'loading';
    window.scrollTo(0, 0);
  }
  app.innerHTML = html;

  const res = state.meta?.status === 'result' && state.pub?.result;
  if (res && alarmedRound !== state.pub.round) {
    alarmedRound = state.pub.round;
    alarm(res.correct);
  }
}

// ---------- alarm: flashing lights, siren, SOS vibration ----------
let audio = null, alarmedRound = null, alarmUntil = 0;
const muted = () => localStorage.getItem('gn:mute') === '1';
// Browsers only allow sound after a tap, so unlock audio on the first one.
document.addEventListener('pointerdown', () => {
  try { audio ??= new AudioContext(); audio.resume(); } catch {}
}, { passive: true });

function alarm(caught) {
  alarmUntil = Date.now() + 3000;
  render();
  document.querySelector('.alarm')?.remove();
  const el = document.createElement('div');
  el.className = `alarm alarm--${caught ? 'caught' : 'escaped'}`;
  el.setAttribute('aria-hidden', 'true');
  document.body.append(el);
  setTimeout(() => el.remove(), 3600);

  // SOS in Morse: ... --- ...
  if (!muted() && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.([100, 60, 100, 60, 100, 180, 300, 60, 300, 60, 300, 180, 100, 60, 100, 60, 100]);
  if (!audio || muted()) return;

  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.connect(gain).connect(audio.destination);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.09, t + 0.05);
  if (caught) { // police two-tone: hee-haw
    osc.type = 'square';
    for (let i = 0; i < 8; i++) osc.frequency.setValueAtTime(i % 2 ? 740 : 960, t + i * 0.38);
  } else { // rising air-raid wail
    osc.type = 'sawtooth';
    for (let i = 0; i < 3; i++) {
      osc.frequency.setValueAtTime(380, t + i * 1);
      osc.frequency.exponentialRampToValueAtTime(1250, t + i * 1 + 0.8);
    }
  }
  gain.gain.setValueAtTime(0.09, t + 2.8);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 3.1);
  osc.start(t);
  osc.stop(t + 3.2);
}

// ---------- room lifecycle ----------
function randomCode() {
  const a = new Uint32Array(4);
  crypto.getRandomValues(a);
  return Array.from(a, n => CODE_CHARS[n % CODE_CHARS.length]).join('');
}

function readName(form) {
  const name = form.name.value.trim().replace(/\s+/g, ' ');
  if (!name) { form.name.focus(); toast('Type your name first.'); return null; }
  localStorage.setItem('gn:name', name);
  return name;
}

async function createRoom(name) {
  for (let i = 0; i < 5; i++) {
    const code = randomCode();
    try {
      await update(ref(db, `rooms/${code}`), {
        meta: { hostUid: state.uid, gameId: GAME, status: 'lobby', round: 0, createdAt: Date.now() },
        [`players/${state.uid}`]: { name },
      });
      return enterRoom(code);
    } catch (e) {
      if (e.code !== 'PERMISSION_DENIED') throw e; // code taken: try another
    }
  }
  throw new Error('Could not create a room. Try again.');
}

async function joinRoom(code, name) {
  if (!/^[A-Z]{4}$/.test(code)) return toast('Room codes are 4 letters.');
  const meta = await get(ref(db, `rooms/${code}/meta`));
  if (!meta.exists()) return toast(`No room called ${code}. Check the code.`);
  if (meta.val().status === 'ended') return toast('That game has ended. Ask for a new code.');
  await set(ref(db, `rooms/${code}/players/${state.uid}`), { name });
  enterRoom(code);
}

function enterRoom(code) {
  leaveListeners();
  state.code = code;
  localStorage.setItem('gn:room', code);
  history.replaceState(null, '', `?room=${code}`);

  const presRef = ref(db, `rooms/${code}/presence/${state.uid}`);
  const sub = (path, fn) => unsubs.push(onValue(ref(db, path), s => { fn(s.val()); render(); }, err => {
    if (path.endsWith('/meta')) { toast('Could not open that room.'); leaveRoom(); } else console.warn(path, err);
  }));

  unsubs.push(onValue(ref(db, '.info/connected'), s => {
    if (!s.val()) return;
    onDisconnect(presRef).set(false);
    set(presRef, true);
  }));
  sub(`rooms/${code}/meta`, v => {
    state.meta = v;
    if (!v) { toast('That room no longer exists.'); leaveRoom(); }
  });
  sub(`rooms/${code}/players`, v => { state.players = v || {}; });
  sub(`rooms/${code}/presence`, v => { state.presence = v || {}; });
  sub(`rooms/${code}/scores`, v => { state.scores = v || {}; });
  sub(`rooms/${code}/public`, v => {
    const roundChanged = v?.round !== state.pub?.round;
    state.pub = v;
    if (roundChanged) { state.selected = null; state.busy = false; }
    hostMaybeResolve();
  });
  sub(`rooms/${code}/secret/${state.uid}`, v => { state.myRole = v?.role ?? null; });
}

function leaveListeners() {
  unsubs.forEach(u => u());
  unsubs = [];
  Object.assign(state, { meta: null, players: {}, presence: {}, scores: {}, pub: null, myRole: null, selected: null });
  hostRoles = null;
}

function leaveRoom() {
  if (state.code && db) set(ref(db, `rooms/${state.code}/presence/${state.uid}`), false).catch(() => {});
  leaveListeners();
  state.code = null;
  localStorage.removeItem('gn:room');
  history.replaceState(null, '', location.pathname);
  render();
}

// ---------- host-only actions ----------
async function startRound() {
  const active = Object.keys(state.players).filter(u => state.presence[u]);
  if (active.length < MIN_PLAYERS) return toast(`Need ${MIN_PLAYERS} players online to deal.`);
  const roles = games[GAME].deal(active);
  const round = (state.meta.round || 0) + 1;
  const policeUid = active.find(u => roles[u] === 'police');
  hostRoles = { round, roles };
  await update(roomRef(), {
    secret: Object.fromEntries(active.map(u => [u, { role: roles[u] }])),
    public: { round, policeUid, players: active },
    'meta/status': 'guessing',
    'meta/round': round,
  });
}

// ponytail: the host's browser referees, so the game pauses if the host leaves mid-round. Add host hand-over if that bites.
async function hostMaybeResolve() {
  const pub = state.pub;
  if (!isHost() || resolving || state.meta?.status !== 'guessing' || !pub?.guessUid || pub.result) return;
  resolving = true;
  try {
    let roles = hostRoles?.round === pub.round ? hostRoles.roles : null;
    if (!roles) { // host reloaded mid-round
      const snap = (await get(roomRef('secret'))).val() || {};
      roles = Object.fromEntries(Object.entries(snap).map(([u, v]) => [u, v.role]));
    }
    const res = games[GAME].resolve(roles, pub.guessUid, state.scores);
    const patch = {
      'public/result': { correct: res.correct, policeUid: res.policeUid, thiefUid: res.thiefUid, guessUid: res.guessUid, points: res.points, stolen: res.stolen },
      'public/roles': roles,
      'meta/status': 'result',
    };
    for (const [u, t] of Object.entries(res.totals)) patch[`scores/${u}`] = t;
    await update(roomRef(), patch);
  } catch (e) {
    toast('Could not score the round. ' + e.message);
  } finally {
    resolving = false;
  }
}

// ---------- events ----------
app.addEventListener('click', async e => {
  const btn = e.target.closest('[data-action]');
  if (!btn || btn.disabled) return;
  e.preventDefault();
  const action = btn.dataset.action;
  const form = btn.closest('form');
  try {
    if (action === 'create') {
      const name = readName(form); if (!name) return;
      btn.disabled = true; await createRoom(name);
    } else if (action === 'join') {
      const name = readName(form); if (!name) return;
      btn.disabled = true; await joinRoom(form.code.value.trim().toUpperCase(), name);
      btn.disabled = false;
    } else if (action === 'share') {
      const url = `${location.origin}${location.pathname}?room=${state.code}`;
      const text = `Join my Game Night room: ${state.code}`;
      if (navigator.share) await navigator.share({ title: 'Game Night', text, url }).catch(() => {});
      else { await navigator.clipboard.writeText(`${text} ${url}`); toast('Invite link copied.'); }
    } else if (action === 'start') {
      btn.disabled = true; await startRound();
    } else if (action === 'sound') {
      localStorage.setItem('gn:mute', muted() ? '0' : '1'); render();
    } else if (action === 'pick') {
      state.selected = btn.dataset.uid; render();
    } else if (action === 'accuse') {
      state.busy = true; render();
      await set(roomRef('public/guessUid'), state.selected);
    } else if (action === 'end') {
      if (confirm('End the game and show the winner?')) await update(roomRef(), { 'meta/status': 'ended' });
    } else if (action === 'leave') {
      if (state.meta?.status === 'ended' || confirm('Leave this room?')) leaveRoom();
    }
  } catch (err) {
    console.error(err);
    toast(err.code === 'PERMISSION_DENIED' ? 'Not allowed right now.' : err.message || 'Something went wrong.');
    state.busy = false;
    render();
  }
});

app.addEventListener('submit', e => e.preventDefault());
app.addEventListener('input', e => {
  if (e.target.name === 'code') e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
});
app.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.name === 'code') { e.preventDefault(); app.querySelector('[data-action="join"]')?.click(); }
});

// Hold-to-peek: the card shows only while pressed, so neighbours on the sofa can't see it.
const chitOf = e => e.target.closest?.('[data-chit]');
app.addEventListener('pointerdown', e => { const c = chitOf(e); if (c) { c.classList.add('is-open'); c.setPointerCapture(e.pointerId); } });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => app.addEventListener(t, e => chitOf(e)?.classList.remove('is-open')));
app.addEventListener('keydown', e => { const c = chitOf(e); if (c && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); c.classList.add('is-open'); } });
app.addEventListener('keyup', e => { const c = chitOf(e); if (c && (e.key === ' ' || e.key === 'Enter')) c.classList.remove('is-open'); });
app.addEventListener('contextmenu', e => { if (chitOf(e)) e.preventDefault(); });

// ---------- boot ----------
if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') window.__gn = { state, render };

if (!configured) {
  state.ready = true;
  render();
} else {
  const fb = initializeApp(firebaseConfig);
  db = getDatabase(fb);
  const auth = getAuth(fb);
  render();
  onAuthStateChanged(auth, user => {
    if (!user) { signInAnonymously(auth).catch(e => { state.ready = true; render(); toast('Could not connect: ' + e.message); }); return; }
    state.uid = user.uid;
    state.ready = true;
    const saved = localStorage.getItem('gn:room');
    const invite = new URLSearchParams(location.search).get('room')?.toUpperCase();
    if (saved && (!invite || invite === saved)) enterRoom(saved);
    else render();
  });
}
