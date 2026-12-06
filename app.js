import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getDatabase, ref, get, set, update, onValue, onDisconnect } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';
import { AVATAR_IDS, installAvatars, avatarSvg } from './avatars.js';
import { roast, seeded, VILLAGE_ROLES, VILLAGE_WIN, VILLAGE_ALIVE, games, ROLES, STEAL_PCT, CATCH_POINTS, NPAT_CATEGORIES, NPAT_SECONDS, normalize, isValid } from './game.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O, easy to read aloud
const AVATARS = AVATAR_IDS;
const ALL_ROLES = { ...ROLES, ...VILLAGE_ROLES };
const CAT_LABEL = { name: 'Name', place: 'Place', animal: 'Animal', thing: 'Thing' };
const configured = !Object.values(firebaseConfig).includes('PASTE_ME');

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');

const state = {
  ready: false, uid: null, code: null, offset: 0,
  meta: null, players: {}, presence: {}, scores: {}, pub: null, myRole: null,
  selected: null, busy: false,
  pick: localStorage.getItem('gn:game') || 'policeThief', codeDraft: '',
  myAnswers: null, answers: {}, vetoes: {}, done: {}, draft: { round: null, values: {} },
  mySecret: null, votes: {},
};

let db, unsubs = [], answerUnsubs = [], hostRoles = null, resolving = false;
const gameId = () => state.meta?.gameId || 'policeThief';
const serverNow = () => Date.now() + state.offset;

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nameOf = uid => state.players[uid]?.name ?? 'Someone';
const isHost = () => state.meta?.hostUid === state.uid;
const fmt = n => Number(n || 0).toLocaleString();
const roomRef = (p = '') => ref(db, `rooms/${state.code}${p ? '/' + p : ''}`);
const savedName = () => localStorage.getItem('gn:name') || '';
const myAvatar = () => {
  let a = localStorage.getItem('gn:avatar');
  if (!AVATARS.includes(a)) localStorage.setItem('gn:avatar', a = AVATARS[Math.floor(Math.random() * AVATARS.length)]);
  return a;
};
// Players without a valid avatar (or from an older version) get a steady one picked from their id.
const avatarOf = uid => {
  const a = state.players[uid]?.avatar;
  return AVATARS.includes(a) ? a : AVATARS[[...String(uid)].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATARS.length];
};
const av = uid => `<span class="av">${avatarSvg(avatarOf(uid))}</span>`;
const me = name => ({ name, avatar: myAvatar() });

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
    <span class="card__ring">${emblem(role)}${label ? `<span class="card__name">${ALL_ROLES[role].name}</span>` : ''}</span>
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
        <span class="board__name">${av(r.u)}${esc(nameOf(r.u))}${r.u === state.uid ? ' <small>(you)</small>' : ''}</span>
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

  ${configured ? '' : `<p class="notice">This copy isn't connected to Firebase yet. Follow the README to add your config, then reload.</p>`}

  <form class="panel" data-form="home" novalidate>
    <label class="field">
      <span class="field__label">Your name</span>
      <input name="name" maxlength="20" autocomplete="nickname" required value="${esc(savedName())}" placeholder="e.g. Ammi, Zaid, Uncle Rafi">
    </label>

    <fieldset class="avatars">
      <legend class="field__label">Your avatar</legend>
      <div class="avatars__grid" role="radiogroup" aria-label="Avatar">
        ${AVATARS.map(a => `<button type="button" class="avatar ${a === myAvatar() ? 'is-on' : ''}" role="radio" aria-checked="${a === myAvatar()}" aria-label="Avatar ${AVATARS.indexOf(a) + 1}" data-action="avatar" data-av="${a}">${avatarSvg(a)}</button>`).join('')}
      </div>
    </fieldset>

    ${gamePicker(state.pick)}

    <button class="btn btn--accent" data-action="create" ${configured ? '' : 'disabled'}>Create a ${esc(games[state.pick].name)} room</button>
    <div class="or"><span>or join a friend</span></div>
    <div class="join">
      <label class="field field--code">
        <span class="field__label">Room code</span>
        <input name="code" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" inputmode="text" value="${esc(state.codeDraft || invite)}" placeholder="ABCD">
      </label>
      <button class="btn btn--ghost" data-action="join" ${configured ? '' : 'disabled'}>Join</button>
    </div>
  </form>

  ${state.pick === 'village' ? `
  <details class="rules">
    <summary>How Night Village works</summary>
    <ul class="rules__list">
      ${Object.keys(VILLAGE_ROLES).map(r => `<li>${card(r, { label: false })}<span><b>${VILLAGE_ROLES[r].name}</b>: ${{
        wolf: 'knocks someone out each night. 2 Wolves from 8 players, and they know each other.',
        doctor: 'protects one person each night.',
        detective: 'secretly checks one person each night: Wolf or not?',
        villager: 'no power, just a loud voice and a vote.',
      }[r]}</span></li>`).join('')}
    </ul>
    <p class="rules__note">Each night everyone secretly picks someone. Each day the village hears who was knocked out, argues, and votes one suspect out. Villagers win when every Wolf is out. Wolves win when they equal the rest. Winning side gets ${fmt(VILLAGE_WIN)}, plus ${fmt(VILLAGE_ALIVE)} if still standing.</p>
  </details>` : state.pick === 'npat' ? `
  <details class="rules">
    <summary>How Name Place Animal Thing works</summary>
    <ul class="rules__list rules__list--plain">
      <li>A random letter appears. Write a <b>name</b>, a <b>place</b>, an <b>animal</b> and a <b>thing</b> starting with it.</li>
      <li>You have ${NPAT_SECONDS} seconds. Nobody sees your answers until time's up.</li>
      <li><b>10</b> for an answer nobody else wrote, <b>5</b> if someone wrote the same, <b>0</b> if blank or the wrong letter.</li>
      <li>Think an answer is made up? Veto it. If more than half the other players agree, it scores 0.</li>
    </ul>
  </details>` : `
  <details class="rules">
    <summary>How Police &amp; Thief works</summary>
    <ul class="rules__list">
      ${['king', 'queen', 'minister', 'soldier'].map(r => `<li>${card(r, { label: false })}<span><b>${ROLES[r].name}</b> gets ${fmt(ROLES[r].points)}</span></li>`).join('')}
      <li>${card('police', { label: false })}<span><b>Police</b> gets ${fmt(CATCH_POINTS)} for catching the Thief, nothing if wrong</span></li>
      <li>${card('thief', { label: false })}<span><b>Thief</b> gets ${fmt(CATCH_POINTS)} for escaping <em>and steals ${STEAL_PCT}% of everyone's score</em></span></li>
    </ul>
    <p class="rules__note">4 players: King, Queen, Police, Thief. 5th adds the Minister, then Soldiers. Highest total when you end the game wins.</p>
  </details>`}`;
}

function gamePicker(current, legend = 'Pick a game') {
  return `<fieldset class="picker">
    <legend class="field__label">${legend}</legend>
    ${gameTile('policeThief', `${card('police', { size: 'md', label: false })}${card('thief', { size: 'md', label: false })}`,
      'Secret cards. The Police gets one guess to catch the Thief.', '4+ players', current)}
    ${gameTile('npat', `<span class="letter-tile letter-tile--md">B</span>`,
      'A random letter, 60 seconds, four words. Be quick, be original.', '2+ players', current)}
    ${gameTile('village', `${card('wolf', { size: 'md', label: false })}${card('detective', { size: 'md', label: false })}`,
      'Hidden Wolves strike at night. Argue by day and vote them out.', '5+ players', current)}
  </fieldset>`;
}

function gameTile(id, art, lede, players, current) {
  const on = current === id;
  return `<button type="button" class="game ${on ? 'is-on' : ''}" role="radio" aria-checked="${on}" data-action="choose" data-game="${id}">
    <span class="game__art" aria-hidden="true">${art}</span>
    <span class="game__text"><span class="game__name">${esc(games[id].name)}</span><span class="game__lede">${lede}</span><span class="game__meta">${players}</span></span>
  </button>`;
}

function viewLobby() {
  const uids = Object.keys(state.players);
  const online = uids.filter(u => state.presence[u]);
  const need = Math.max(0, games[gameId()].minPlayers - online.length);
  const hasScores = Object.keys(state.scores).length > 0;
  const startLabel = { npat: 'Start the round', village: 'Deal the roles' }[gameId()] || 'Deal the cards';
  return `
  ${roomBar()}
  <section class="lobby">
    ${isHost() ? '' : `<p class="lobby__game">${esc(games[gameId()].name)}</p>`}
    <p class="lobby__label">Room code</p>
    <p class="code" aria-label="Room code ${state.code.split('').join(' ')}">${state.code.split('').map(c => `<span>${c}</span>`).join('')}</p>
    <button class="btn btn--ghost btn--sm" data-action="share"><svg class="i" aria-hidden="true"><use href="#i-share"/></svg>Share invite</button>
  </section>

  <section class="panel">
    <h2 class="panel__title">At the table <span class="count">${online.length}</span></h2>
    <ul class="seats">
      ${uids.map(u => `<li class="seat ${state.presence[u] ? '' : 'is-away'}">
        <span class="seat__dot" aria-hidden="true"></span>
        ${av(u)}<span class="seat__name">${esc(nameOf(u))}</span>
        ${u === state.meta.hostUid ? '<span class="tag">host</span>' : ''}
        ${u === state.uid ? '<span class="tag tag--you">you</span>' : ''}
        ${state.presence[u] ? '' : '<span class="seat__away">away</span>'}
      </li>`).join('')}
    </ul>
    ${isHost()
      ? `${gamePicker(gameId(), 'Game to play')}
         <button class="btn btn--accent" data-action="start" ${need ? 'disabled' : ''}>${startLabel}</button>
         <p class="hint">${need ? `Waiting for ${need} more ${need === 1 ? 'player' : 'players'}. Share the code!` : 'Everyone here? Start when ready.'}</p>`
      : `<p class="hint">Waiting for ${esc(nameOf(state.meta.hostUid))} to pick a game and start…</p>`}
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
        ${suspects.map(u => `<button class="suspect ${state.selected === u ? 'is-picked' : ''}" role="radio" aria-checked="${state.selected === u}" data-action="pick" data-uid="${u}">${av(u)}${esc(nameOf(u))}</button>`).join('')}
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
        <span class="reveal__who"><b>${av(u)}${esc(nameOf(u))}</b><small>${ROLES[roles[u]].name}${stolen[u] ? ` · robbed ${fmt(stolen[u])}` : ''}</small></span>
        <span class="reveal__pts ${p < 0 ? 'is-neg' : ''}">${p > 0 ? '+' : ''}${fmt(p)}</span>
      </li>`;
    }).join('')}
  </ul>

  ${leaderboard()}

  ${isHost()
    ? `<div class="actions"><button class="btn btn--accent" data-action="start">Next round</button>
       <button class="btn btn--ghost" data-action="switch">Play a different game</button>
       <button class="btn btn--ghost" data-action="end">End game</button></div>`
    : `<p class="hint">Waiting for ${esc(nameOf(state.meta.hostUid))} to deal the next round…</p>`}`;
}

function viewEnded() {
  const rows = Object.keys(state.players).map(u => ({ u, s: state.scores[u] || 0 })).sort((a, b) => b.s - a.s);
  const top = rows[0]?.s ?? 0;
  const low = rows.at(-1)?.s ?? 0;
  const second = rows.find(r => r.s < top)?.s ?? top;
  const winners = rows.filter(r => r.s === top).map(r => esc(nameOf(r.u)));
  // Same seed for this game on every phone, different next game.
  const used = new Set();
  const lines = rows.map(r => ({ ...r, rank: rows.findIndex(x => x.s === r.s) + 1 })).map(r => ({
    ...r,
    ...roast({ name: nameOf(r.u), score: r.s, rank: r.rank, players: rows.length, lead: top - second,
      tiedTop: winners.length > 1, bottom: rows.length > 1 && r.s === low && low < top }, seeded(`${state.code}:${state.meta.round}:${state.meta.createdAt}:${r.u}`), used),
  }));
  const mine = lines.find(l => l.u === state.uid);
  myRoast = mine && { ...mine, key: `${state.code}:${state.meta.createdAt}:${state.meta.round}` };
  return `
  ${roomBar()}
  <section class="final">
    ${card('king', { size: 'lg', label: false })}
    <p class="final__label">After ${state.meta.round} ${state.meta.round === 1 ? 'round' : 'rounds'}</p>
    <h2 class="final__title">${winners.join(' &amp; ')} ${winners.length > 1 ? 'win' : 'wins'}!</h2>
    <p class="final__score">${fmt(top)} points</p>
  </section>
  ${mine ? `<figure class="roast roast--${mine.kind}">
    ${av(mine.u)}
    <figcaption><span class="roast__label">The verdict on you</span><span class="roast__text">${esc(mine.text)}</span></figcaption>
  </figure>` : ''}
  <section class="board" aria-labelledby="board-h">
    <h3 id="board-h">Final standings</h3>
    <ol class="board__list">
      ${lines.map(l => `<li class="board__row board__row--roast ${l.s === top && top > 0 ? 'is-top' : ''} ${l.u === state.uid ? 'is-me' : ''}">
        <span class="board__rank">${l.rank}</span>
        <span class="board__name">${av(l.u)}${esc(nameOf(l.u))}${l.u === state.uid ? ' <small>(you)</small>' : ''}</span>
        <span class="board__score">${fmt(l.s)}</span>
        <span class="board__roast">${esc(l.text)}</span>
      </li>`).join('')}
    </ol>
  </section>
  <div class="actions"><button class="btn btn--accent" data-action="leave">Play again</button></div>`;
}

// ---------- Name Place Animal Thing screens ----------
function viewWriting() {
  const pub = state.pub || {};
  const inRound = (pub.players || []).includes(state.uid);
  const values = state.draft.round === pub.round ? state.draft.values : myAnswersNow();
  return `
  ${roomBar()}
  <section class="npat">
    <p class="round__no">Round ${state.meta.round}</p>
    <div class="letter-stage"><span class="letter-tile letter-tile--lg" data-letter>${esc(pub.letter)}</span></div>
    <div class="timer" data-timer>
      <span class="timer__track"><span class="timer__fill" data-timer-fill></span></span>
      <span class="timer__num" data-timer-num>${NPAT_SECONDS}</span>
    </div>
    ${inRound ? `
    <form class="answers" data-round="${pub.round}" autocomplete="off" novalidate>
      ${NPAT_CATEGORIES.map((c, i) => `<label class="field field--answer">
        <span class="field__label">${CAT_LABEL[c]}</span>
        <input name="${c}" data-answer maxlength="40" autocapitalize="words" autocomplete="off" autocorrect="off" spellcheck="false"
          enterkeyhint="${i < NPAT_CATEGORIES.length - 1 ? 'next' : 'done'}" value="${esc(values[c] || '')}" placeholder="${esc(pub.letter)}…">
      </label>`).join('')}
    </form>
    <button class="btn btn--accent" data-action="done" data-done-btn>I'm done</button>
    <p class="hint" data-done-count></p>
    <p class="hint" data-save-hint>Answers save as you type. Nobody sees them until time's up.</p>`
    : `<p class="hint">This round started before you joined. You'll play from the next one.</p>`}
  </section>`;
}

function answerStatus(uid, cat) {
  const pub = state.pub || {};
  const a = state.answers[uid]?.[cat] || '';
  const others = (pub.players || []).length - 1;
  const need = Math.floor(others / 2) + 1;
  const votes = Object.keys(state.vetoes[cat]?.[uid] || {}).filter(v => v !== uid).length;
  let why = '';
  if (!normalize(a)) why = 'Blank';
  else if (!isValid(a, pub.letter)) why = normalize(a)[0] === pub.letter.toLowerCase() ? 'Too short' : 'Wrong letter';
  else if (votes >= need) why = 'Vetoed';
  return { a, why, votes, need };
}

function viewScoring() {
  const pub = state.pub || {};
  const uids = pub.players || [];
  return `
  ${roomBar()}
  <section class="npat">
    <div class="npat__head">
      <span class="letter-tile letter-tile--sm">${esc(pub.letter)}</span>
      <div><p class="round__no">Round ${state.meta.round}</p><h2 class="round__title">Time's up! Check the answers</h2></div>
    </div>
    <p class="hint">Tap <b>Veto</b> on any answer that doesn't count. It needs more than half of the other players.</p>
    ${NPAT_CATEGORIES.map(c => `<section class="check" aria-label="${CAT_LABEL[c]}">
      <h3 class="check__cat">${CAT_LABEL[c]}</h3>
      <ul class="check__list">
        ${uids.map(u => {
          const s = answerStatus(u, c);
          const mine = !!state.vetoes[c]?.[u]?.[state.uid];
          const canVeto = u !== state.uid && isValid(s.a, pub.letter);
          return `<li class="check__row ${s.why ? 'is-out' : ''}">
            <span class="check__who">${av(u)}${esc(nameOf(u))}</span>
            <span class="check__ans">${s.a ? esc(s.a) : '—'}</span>
            ${canVeto
              ? `<button class="veto ${mine ? 'is-on' : ''}" data-action="veto" data-cat="${c}" data-uid="${u}" aria-pressed="${mine}">${mine ? 'Vetoed' : 'Veto'}${s.votes ? ` ${s.votes}/${s.need}` : ''}</button>`
              : `<span class="check__why">${s.why || (s.votes ? `${s.votes}/${s.need} vetoes` : '')}</span>`}
          </li>`;
        }).join('')}
      </ul>
    </section>`).join('')}
    ${isHost()
      ? `<button class="btn btn--accent" data-action="lock">Lock scores</button>`
      : `<p class="hint">Waiting for ${esc(nameOf(state.meta.hostUid))} to lock the scores…</p>`}
  </section>`;
}

function viewNpatResult() {
  const pub = state.pub || {};
  const res = pub.result || {};
  const uids = [...(pub.players || [])].sort((a, b) => (res.points?.[b] || 0) - (res.points?.[a] || 0));
  const best = res.points?.[uids[0]] || 0;
  const winners = uids.filter(u => (res.points?.[u] || 0) === best && best > 0).map(u => esc(nameOf(u)));
  return `
  ${roomBar()}
  <section class="verdict is-npat">
    <span class="letter-tile letter-tile--md">${esc(pub.letter)}</span>
    <h2 class="verdict__title">${winners.length ? `${winners.join(' &amp; ')} ${winners.length > 1 ? 'top' : 'tops'} the round` : 'No points this round'}</h2>
    <p class="verdict__text">Round ${state.meta.round} · letter ${esc(pub.letter)}</p>
  </section>

  <ul class="tally" aria-label="Round scores">
    ${uids.map(u => `<li class="tally__item">
      <div class="tally__top"><b>${av(u)}${esc(nameOf(u))}</b><span class="reveal__pts">+${fmt(res.points?.[u] || 0)}</span></div>
      <div class="chips">
        ${NPAT_CATEGORIES.map(c => {
          const p = res.detail?.[u]?.[c] ?? 0;
          const a = state.answers[u]?.[c] || '';
          return `<span class="chip chip--${p}" title="${CAT_LABEL[c]}"><span class="chip__cat">${CAT_LABEL[c][0]}</span>${a ? esc(a) : '—'}<b>${p}</b></span>`;
        }).join('')}
      </div>
    </li>`).join('')}
  </ul>

  ${leaderboard()}

  ${isHost()
    ? `<div class="actions"><button class="btn btn--accent" data-action="start">Next letter</button>
       <button class="btn btn--ghost" data-action="switch">Play a different game</button>
       <button class="btn btn--ghost" data-action="end">End game</button></div>`
    : `<p class="hint">Waiting for ${esc(nameOf(state.meta.hostUid))} to start the next round…</p>`}`;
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

// ---------- Night Village screens ----------
const vPub = () => state.pub || {};
const vOut = () => vPub().out || {};
const vAlive = () => (vPub().players || []).filter(u => !vOut()[u]);
const iPlay = () => (vPub().players || []).includes(state.uid);
const roleName = r => ALL_ROLES[r]?.name || 'Villager';
const theRole = r => r === 'villager' ? 'a Villager' : `the ${roleName(r)}`;

function villageNews() {
  const n = vPub().news;
  if (!n) return '';
  if (n.kind === 'vote') return n.out
    ? `<p class="news is-bad">${av(n.out)}<span><b>${esc(nameOf(n.out))}</b> was voted out. They were ${n.role === 'wolf' ? '<b>a Wolf!</b>' : `${theRole(n.role)}.`}</span></p>`
    : `<p class="news">The vote was a tie. Nobody was sent away.</p>`;
  if (n.victim) return `<p class="news is-bad">${av(n.victim)}<span><b>${esc(nameOf(n.victim))}</b> was knocked out in the night. They were ${theRole(n.role)}.</span></p>`;
  return `<p class="news is-good">${n.saved ? 'Quiet night. The Doctor saved someone!' : 'Nobody was harmed tonight.'}</p>`;
}

function villageChit() {
  const sec = state.mySecret || {};
  const r = sec.role;
  if (!r) return '';
  const pack = (sec.pack || []).map(nameOf).map(esc).join(', ');
  // The Detective's result lives inside the hold-to-peek card so neighbours can't read it.
  const check = r === 'detective' && state.meta?.status === 'day' && sec.check?.night === vPub().night ? sec.check : null;
  return `<div class="stage">
    <button class="chit" data-chit aria-label="Your secret role. Press and hold to look." aria-describedby="chit-hint">
      <span class="chit__inner">
        <span class="chit__back"><svg aria-hidden="true"><use href="#rosette"/></svg></span>
        <span class="chit__face role-${r}">${emblem(r)}<span class="chit__role">${roleName(r)}</span>
          ${vOut()[state.uid] ? '<span class="chit__task">You are out</span>' : `<span class="chit__task">${VILLAGE_ROLES[r].task}</span>`}
          ${pack ? `<span class="chit__pack">Your pack: ${pack}</span>` : ''}
          ${check ? `<span class="chit__pack">Your check: ${esc(nameOf(check.target))} ${check.isWolf ? 'IS a Wolf!' : 'is not a Wolf'}</span>` : ''}</span>
      </span>
    </button>
  </div>
  <p id="chit-hint" class="hint">Hold the card to peek at your role.</p>`;
}

function viewNight() {
  const pub = vPub(), alive = vAlive();
  const ready = alive.filter(u => state.done[u]).length;
  const mineDone = !!state.done[state.uid];
  let body;
  if (!iPlay()) body = `<p class="hint">This game started before you joined. You'll be dealt in next game.</p>`;
  else if (vOut()[state.uid]) body = `${villageChit()}<p class="hint is-out-note">You're out. Watch quietly, no hints!</p>`;
  else body = `${villageChit()}
    <section class="pick-list" aria-labelledby="pick-h">
      <h3 id="pick-h" class="accuse__title">Make your secret choice</h3>
      <p class="hint">Peek at your card to see what your choice does. Everyone picks, so nobody can tell who has a power.</p>
      <div class="suspects" role="radiogroup" aria-label="Players">
        ${alive.map(u => `<button class="suspect ${state.selected === u ? 'is-picked' : ''}" role="radio" aria-checked="${state.selected === u}" data-action="pick" data-uid="${u}" ${mineDone ? 'disabled' : ''}>${av(u)}${u === state.uid ? 'Me' : esc(nameOf(u))}</button>`).join('')}
      </div>
      ${mineDone
        ? `<p class="hint hint--live">Done. Sleep tight…</p>`
        : `<button class="btn btn--accent" data-action="nightpick" ${state.selected && !state.busy ? '' : 'disabled'}>${state.selected ? 'Lock in my choice' : 'Pick someone'}</button>`}
    </section>`;
  return `
  ${roomBar()}
  <section class="village is-night">
    <svg class="moon" aria-hidden="true"><use href="#e-moon"/></svg>
    <p class="round__no">Night ${pub.night}</p>
    <h2 class="round__title">The village sleeps</h2>
    ${villageNews()}
    ${body}
    <p class="hint">${ready} of ${alive.length} ready</p>
    ${isHost() ? `<button class="btn btn--ghost btn--sm" data-action="wake">Wake the village now</button>` : ''}
  </section>`;
}

function viewDay() {
  const pub = vPub(), alive = vAlive(), votes = state.votes || {};
  const voted = alive.filter(u => votes[u]).length;
  const canVote = iPlay() && !vOut()[state.uid];
  return `
  ${roomBar()}
  <section class="village is-day">
    <p class="round__no">Day ${pub.night}</p>
    <h2 class="round__title">The village wakes up</h2>
    ${villageNews()}
    ${iPlay() ? villageChit() : ''}
    <section class="pick-list" aria-labelledby="vote-h">
      <h3 id="vote-h" class="accuse__title">Who's the Wolf?</h3>
      <p class="hint">${canVote ? 'Argue it out, then vote. You can change your vote until it’s counted.' : 'You can’t vote, but you can watch.'}</p>
      <div class="suspects" role="radiogroup" aria-label="Vote">
        ${alive.map(u => {
          const by = alive.filter(v => votes[v] === u);
          return `<button class="suspect ${votes[state.uid] === u ? 'is-picked' : ''} ${by.length ? 'has-votes' : ''}" role="radio" aria-checked="${votes[state.uid] === u}" data-action="vote" data-uid="${u}" ${canVote && u !== state.uid ? '' : 'disabled'}>${av(u)}${esc(nameOf(u))}<span class="suspect__votes" aria-label="${by.length} votes">${by.map(av).join('')}</span></button>`;
        }).join('')}
      </div>
      <p class="hint">${voted} of ${alive.length} voted</p>
      ${isHost() ? `<button class="btn btn--vermilion" data-action="count">Count votes now</button>` : ''}
    </section>
  </section>`;
}

function viewVillageResult() {
  const pub = vPub(), res = pub.result || {}, roles = pub.roles || {}, out = pub.out || {};
  const wolvesWin = res.winner === 'wolves';
  const order = ['wolf', 'detective', 'doctor', 'villager'];
  const uids = Object.keys(roles).sort((a, b) => order.indexOf(roles[a]) - order.indexOf(roles[b]));
  const wolves = uids.filter(u => roles[u] === 'wolf').map(u => esc(nameOf(u)));
  const tapeText = wolvesWin ? 'SOS · Wolves rule the village · ' : 'Wolves caught · Village saved · ';
  return `
  ${roomBar()}
  <section class="verdict ${wolvesWin ? 'is-escaped is-wolves' : 'is-caught'} ${Date.now() < alarmUntil ? 'is-fresh' : ''}">
    <div class="tape" aria-hidden="true"><span>${tapeText.repeat(6)}</span><span>${tapeText.repeat(6)}</span></div>
    ${card(wolvesWin ? 'wolf' : 'villager', { size: 'lg', label: false })}
    <h2 class="verdict__title">${wolvesWin ? 'The Wolves win!' : 'The Villagers win!'}</h2>
    <p class="verdict__text">${wolves.join(' &amp; ')} ${wolves.length > 1 ? 'were the Wolves' : 'was the Wolf'}. Game over after ${pub.night} ${pub.night === 1 ? 'night' : 'nights'}.</p>
  </section>

  <ul class="reveal" aria-label="Everyone's roles">
    ${uids.map(u => {
      const p = res.points?.[u] || 0;
      return `<li class="reveal__item ${out[u] ? 'is-out' : ''}">
        ${card(roles[u], { size: 'sm', label: false })}
        <span class="reveal__who"><b>${av(u)}${esc(nameOf(u))}</b><small>${roleName(roles[u])}${out[u] ? ` · ${out[u] === 'vote' ? 'voted out' : 'knocked out'}` : ' · survived'}</small></span>
        <span class="reveal__pts">${p ? '+' + fmt(p) : '0'}</span>
      </li>`;
    }).join('')}
  </ul>

  ${leaderboard()}

  ${isHost()
    ? `<div class="actions"><button class="btn btn--accent" data-action="start">Play again</button>
       <button class="btn btn--ghost" data-action="switch">Play a different game</button>
       <button class="btn btn--ghost" data-action="end">End game</button></div>`
    : `<p class="hint">Waiting for ${esc(nameOf(state.meta.hostUid))} to start the next game…</p>`}`;
}

const VIEWS = {
  policeThief: { lobby: viewLobby, guessing: viewRound, result: viewResult, ended: viewEnded },
  village: { lobby: viewLobby, night: viewNight, day: viewDay, result: viewVillageResult, ended: viewEnded },
  npat: { lobby: viewLobby, writing: viewWriting, scoring: viewScoring, result: viewNpatResult, ended: viewEnded },
};

function render() {
  const status = state.meta?.status;
  // Don't rebuild the answer form while people are typing; the timer loop updates it.
  if (state.code && status === 'writing' && app.querySelector(`form[data-round="${state.pub?.round}"]`)) {
    const s = app.querySelector('[data-action="sound"]');
    if (s) s.textContent = `Sound ${muted() ? 'off' : 'on'}`;
    return;
  }
  let html;
  if (!state.ready) html = viewLoading();
  else if (!state.code || !state.meta) html = state.code ? viewLoading() : viewHome();
  else html = VIEWS[gameId()]?.[status]?.() ?? viewLoading();
  const screen = state.code ? status : 'home';
  if (app.dataset.screen !== screen) {
    app.dataset.screen = screen || 'loading';
    window.scrollTo(0, 0);
  }
  app.innerHTML = html;
  if (status === 'writing') spinLetter();

  // Wait a beat: the "ended" status can arrive before the final scores, and the drumroll needs a pause anyway.
  if (status === 'ended' && myRoast && roastedKey !== myRoast.key) {
    roastedKey = myRoast.key;
    setTimeout(() => { if (state.meta?.status === 'ended' && myRoast) roastPopup(myRoast); }, 900);
  }

  const res = ['policeThief', 'village'].includes(gameId()) && status === 'result' && state.pub?.result;
  if (res && alarmedRound !== state.pub.round) {
    alarmedRound = state.pub.round;
    alarm(gameId() === 'village' ? res.winner === 'village' : res.correct);
  }
  const nightKey = status === 'night' && `${state.code}:${state.pub?.round}:${state.pub?.night}`;
  if (nightKey && howledFor !== nightKey) { howledFor = nightKey; howl(); }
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

// ---------- end-of-game roast pop-up: hazard colours, rimshot + laughing crowd ----------
let myRoast = null, roastedKey = null, howledFor = null;

// Night falls: a short wolf howl (two glides with a little wobble).
function howl() {
  if (!audio || muted()) return;
  const t = audio.currentTime + 0.05;
  const o = audio.createOscillator(), g = audio.createGain(), lfo = audio.createOscillator(), lg = audio.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(280, t); o.frequency.exponentialRampToValueAtTime(620, t + 0.6);
  o.frequency.setValueAtTime(620, t + 1.3); o.frequency.exponentialRampToValueAtTime(420, t + 2);
  lfo.frequency.value = 6; lg.gain.value = 12; lfo.connect(lg).connect(o.frequency);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.3);
  g.gain.setValueAtTime(0.12, t + 1.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.1);
  o.connect(g).connect(audio.destination);
  o.start(t); lfo.start(t); o.stop(t + 2.2); lfo.stop(t + 2.2);
}

function roastPopup(r) {
  document.querySelector('.roast-pop')?.remove();
  const win = ['champion', 'closeWin', 'tiedTop'].includes(r.kind);
  const el = document.createElement('div');
  el.className = `roast-pop ${win ? 'is-win' : 'is-lose'}`;
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'roast-pop-text');
  el.innerHTML = `<div class="roast-pop__card">
    <p class="roast-pop__siren">Roast alert</p>
    <span class="roast-pop__av">${av(r.u)}</span>
    <p class="roast-pop__rank">#${r.rank} · ${fmt(r.s)} points</p>
    <h2 class="roast-pop__text" id="roast-pop-text">${esc(r.text)}</h2>
    <button class="btn btn--accent roast-pop__ok" type="button">${win ? 'I accept my crown' : 'Ouch. Fine.'}</button>
  </div>`;
  const close = () => { el.classList.add('is-closing'); setTimeout(() => el.remove(), 250); };
  el.addEventListener('click', e => { if (e.target === el || e.target.closest('.roast-pop__ok')) close(); });
  el.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.body.append(el);
  el.querySelector('.roast-pop__ok').focus({ preventScroll: true });
  if (!muted() && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.([70, 50, 70, 50, 70, 50, 250]);
  laugh();
}

function laugh() {
  if (!audio || muted()) return;
  const t = audio.currentTime + 0.05, out = audio.destination;
  const hit = (freq, at) => { // ba-dum
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.setValueAtTime(freq, at); o.frequency.exponentialRampToValueAtTime(freq * 0.6, at + 0.15);
    g.gain.setValueAtTime(0.25, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
    o.connect(g).connect(out); o.start(at); o.stop(at + 0.2);
  };
  hit(200, t); hit(150, t + 0.16);
  // tss: a burst of filtered noise
  const noise = audio.createBuffer(1, audio.sampleRate * 0.5, audio.sampleRate);
  const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = audio.createBufferSource(), hp = audio.createBiquadFilter(), ng = audio.createGain();
  src.buffer = noise; hp.type = 'highpass'; hp.frequency.value = 6000;
  ng.gain.setValueAtTime(0.12, t + 0.34); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
  src.connect(hp).connect(ng).connect(out); src.start(t + 0.34); src.stop(t + 0.82);
  // a little crowd going "ha ha ha": sawtooth voices through an "ah" vowel filter, pitch falling
  [[290, 0], [370, 0.07], [230, 0.12], [430, 0.2]].forEach(([base, lag]) => {
    for (let i = 0; i < 7; i++) {
      const at = t + 0.55 + lag + i * 0.16 + Math.random() * 0.025, f = base * (1 - i * 0.035);
      const o = audio.createOscillator(), bp = audio.createBiquadFilter(), g = audio.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 1.08, at); o.frequency.exponentialRampToValueAtTime(f * 0.82, at + 0.12);
      bp.type = 'bandpass'; bp.frequency.value = 850 + Math.random() * 150; bp.Q.value = 2.5;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.07, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
      o.connect(bp).connect(g).connect(out); o.start(at); o.stop(at + 0.15);
    }
  });
}

function beep(freq, dur, type = 'sine', vol = 0.08) {
  if (!audio || muted()) return;
  const t = audio.currentTime, osc = audio.createOscillator(), gain = audio.createGain();
  osc.type = type; osc.frequency.value = freq;
  osc.connect(gain).connect(audio.destination);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.start(t); osc.stop(t + dur + 0.02);
}

// ---------- Name Place Animal Thing: letter roulette, timer, saving ----------
let spunRound = null, lastTick = null, timeUpRound = null, saveTimer = null, ending = false;

function spinLetter() {
  const pub = state.pub, tile = app.querySelector('[data-letter]');
  if (!tile || spunRound === pub.round) return;
  spunRound = pub.round;
  // Only spin when the round just started (not after a refresh mid-round).
  if (pub.endsAt - serverNow() < NPAT_SECONDS * 1000 - 1500 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const pool = 'ABCDEFGHIJKLMNOPRSTUVW';
  let n = 0;
  tile.classList.add('is-spinning');
  const id = setInterval(() => {
    tile.textContent = pool[Math.floor(Math.random() * pool.length)];
    beep(500 + n * 25, 0.04, 'square', 0.03);
    if (++n >= 14) {
      clearInterval(id);
      tile.textContent = pub.letter;
      tile.classList.remove('is-spinning');
      tile.classList.add('is-landed');
      beep(880, 0.25, 'triangle', 0.1);
      app.querySelector('[data-answer]')?.focus({ preventScroll: true });
    }
  }, 70);
}

// Saved answers carry their round, so last round's answers never pre-fill a new round.
const myAnswersNow = () => {
  const { round, ...v } = state.myAnswers || {};
  return round === state.pub?.round ? v : {};
};

function saveAnswers() {
  clearTimeout(saveTimer);
  const pub = state.pub;
  if (state.meta?.status !== 'writing' || state.draft.round !== pub?.round) return;
  if (serverNow() > pub.endsAt + 2500) return;
  return update(roomRef(`answers/${state.uid}`), { ...state.draft.values, round: pub.round })
    .then(() => { const h = app.querySelector('[data-save-hint]'); if (h) h.textContent = 'Saved. Nobody sees your answers until time\'s up.'; })
    .catch(() => {});
}

setInterval(() => {
  if (gameId() !== 'npat' || state.meta?.status !== 'writing' || !state.pub?.endsAt) return;
  const pub = state.pub;
  const left = pub.endsAt - serverNow();
  const secs = Math.max(0, Math.ceil(left / 1000));
  const shown = Math.min(NPAT_SECONDS, secs);
  const num = app.querySelector('[data-timer-num]');
  if (num) {
    num.textContent = shown;
    app.querySelector('[data-timer-fill]').style.transform = `scaleX(${Math.max(0, Math.min(1, left / (NPAT_SECONDS * 1000)))})`;
    app.querySelector('[data-timer]').classList.toggle('is-urgent', shown <= 10);
  }
  // "I'm done" button + who's finished. The form isn't re-rendered while writing, so update it here.
  const active = (pub.players || []).filter(u => state.presence[u]);
  const doneCount = active.filter(u => state.done[u]).length;
  const meDone = !!state.done[state.uid];
  const btn = app.querySelector('[data-done-btn]');
  if (btn && left > 0) {
    btn.textContent = meDone ? 'Wait, let me change something' : "I'm done";
    btn.classList.toggle('btn--ghost', meDone);
    btn.classList.toggle('btn--accent', !meDone);
    app.querySelectorAll('[data-answer]').forEach(i => { i.disabled = meDone; });
  }
  const count = app.querySelector('[data-done-count]');
  if (count) count.textContent = doneCount ? `${doneCount} of ${active.length} done. The round ends when everyone is.` : '';

  if (shown <= 5 && shown > 0 && lastTick !== shown) { lastTick = shown; beep(1000, 0.06, 'square', 0.05); }
  if (left <= 0 && timeUpRound !== pub.round) {
    timeUpRound = pub.round;
    saveAnswers();
    app.querySelectorAll('[data-answer], [data-done-btn]').forEach(i => { i.disabled = true; });
    beep(180, 0.7, 'sawtooth', 0.12);
    navigator.vibrate?.(300);
  }
  // ponytail: host's phone ends the round; if the host is gone the round waits for them.
  if (isHost() && (left < -2000 || (active.length && doneCount === active.length)) && !ending) {
    ending = true;
    update(roomRef(), { 'meta/status': 'scoring' }).catch(() => {}).finally(() => { ending = false; });
  }
}, 250);

function watchAnswers(on) {
  if (on && !answerUnsubs.length) {
    const code = state.code;
    answerUnsubs.push(
      onValue(ref(db, `rooms/${code}/answers`), s => { state.answers = s.val() || {}; render(); }, () => {}),
      onValue(ref(db, `rooms/${code}/vetoes`), s => { state.vetoes = s.val() || {}; render(); }, () => {}),
    );
  } else if (!on && answerUnsubs.length) {
    answerUnsubs.forEach(u => u());
    answerUnsubs = [];
    state.answers = {}; state.vetoes = {};
  }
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
        meta: { hostUid: state.uid, gameId: state.pick, status: 'lobby', round: 0, createdAt: Date.now() },
        [`players/${state.uid}`]: me(name),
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
  await set(ref(db, `rooms/${code}/players/${state.uid}`), me(name));
  enterRoom(code);
}

function enterRoom(code) {
  leaveListeners();
  state.code = code;
  localStorage.setItem('gn:room', code);
  history.replaceState(null, '', `?room=${code}`);

  const presRef = ref(db, `rooms/${code}/presence/${state.uid}`);
  const sub = (path, fn) => unsubs.push(onValue(ref(db, path), s => { fn(s.val()); render(); hostVillage(); }, err => {
    if (path.endsWith('/meta')) { toast('Could not open that room.'); leaveRoom(); } else console.warn(path, err);
  }));

  unsubs.push(onValue(ref(db, '.info/connected'), s => {
    if (!s.val()) return;
    onDisconnect(presRef).set(false);
    set(presRef, true);
  }));
  unsubs.push(onValue(ref(db, '.info/serverTimeOffset'), s => { state.offset = s.val() || 0; }));
  sub(`rooms/${code}/meta`, v => {
    state.meta = v;
    if (!v) { toast('That room no longer exists.'); leaveRoom(); return; }
    // Others' answers are only readable after writing ends, so listen only then.
    watchAnswers(v.gameId === 'npat' && ['scoring', 'result', 'ended'].includes(v.status));
  });
  sub(`rooms/${code}/done`, v => { state.done = v || {}; });
  sub(`rooms/${code}/answers/${state.uid}`, v => {
    state.myAnswers = v;
    // Fill a refreshed form once our saved answers arrive, without touching what's being typed.
    const cur = myAnswersNow();
    app.querySelectorAll('[data-answer]').forEach(i => {
      if (!i.value && document.activeElement !== i && cur[i.name]) { i.value = cur[i.name]; if (state.draft.round === state.pub?.round) state.draft.values[i.name] = cur[i.name]; }
    });
  });
  sub(`rooms/${code}/players`, v => { state.players = v || {}; });
  sub(`rooms/${code}/presence`, v => { state.presence = v || {}; });
  sub(`rooms/${code}/scores`, v => { state.scores = v || {}; });
  sub(`rooms/${code}/public`, v => {
    const roundChanged = v?.round !== state.pub?.round || v?.night !== state.pub?.night;
    state.pub = v;
    if (roundChanged) { state.selected = null; state.busy = false; }
    hostMaybeResolve();
  });
  sub(`rooms/${code}/secret/${state.uid}`, v => { state.myRole = v?.role ?? null; state.mySecret = v; });
  sub(`rooms/${code}/votes`, v => { state.votes = v || {}; });
}

function leaveListeners() {
  unsubs.forEach(u => u());
  unsubs = [];
  watchAnswers(false);
  Object.assign(state, { meta: null, players: {}, presence: {}, scores: {}, pub: null, myRole: null, selected: null, myAnswers: null, mySecret: null, votes: {} });
  hostRoles = null;
}

function leaveRoom() {
  document.querySelector('.roast-pop')?.remove();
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
  const min = games[gameId()].minPlayers;
  if (active.length < min) return toast(`Need ${min} players online to start.`);
  const round = (state.meta.round || 0) + 1;

  if (gameId() === 'npat') {
    const used = state.pub?.used || [];
    const letter = games.npat.pickLetter(used);
    await update(roomRef(), {
      answers: null,
      vetoes: null,
      done: null,
      // +1.5s so the letter roulette doesn't eat into writing time
      public: { round, letter, used: used.length >= 21 ? [letter] : [...used, letter], endsAt: serverNow() + NPAT_SECONDS * 1000 + 1500, players: active },
      'meta/status': 'writing',
      'meta/round': round,
    });
    return;
  }

  if (gameId() === 'village') {
    const roles = games.village.deal(active);
    const wolves = active.filter(u => roles[u] === 'wolf');
    await update(roomRef(), {
      secret: Object.fromEntries(active.map(u => [u, roles[u] === 'wolf' ? { role: 'wolf', pack: wolves.filter(w => w !== u) } : { role: roles[u] }])),
      public: { round, night: 1, players: active },
      night: null, votes: null, done: null,
      'meta/status': 'night',
      'meta/round': round,
    });
    return;
  }

  const roles = games.policeThief.deal(active);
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
    const res = games.policeThief.resolve(roles, pub.guessUid, state.scores);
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

// ---------- Night Village referee (host's phone) ----------
let villageBusy = false, voteTimer = null;

async function fetchRoles() {
  const snap = (await get(roomRef('secret'))).val() || {};
  return Object.fromEntries(Object.entries(snap).map(([u, v]) => [u, v.role]));
}

function villageFinish(patch, roles, out, winner) {
  const points = games.village.points(roles, out, winner);
  patch['public/result'] = { winner, points };
  patch['public/roles'] = roles;
  patch['meta/status'] = 'result';
  for (const [u, p] of Object.entries(points)) patch[`scores/${u}`] = (state.scores[u] || 0) + p;
}

async function resolveVillageNight() {
  const pub = vPub();
  const [roles, picks] = await Promise.all([fetchRoles(), get(roomRef('night')).then(s => s.val() || {})]);
  const out = { ...(pub.out || {}) };
  const n = games.village.resolveNight({ roles, out, picks });
  if (n.victim) out[n.victim] = 'night';
  const patch = {
    'public/out': out,
    'public/news': { kind: 'night', victim: n.victim || null, role: n.victim ? roles[n.victim] : null, saved: n.saved },
    night: null, done: null, votes: null,
  };
  if (n.check) patch[`secret/${n.check.by}/check`] = { night: pub.night, target: n.check.target, isWolf: n.check.isWolf };
  const winner = games.village.winner(roles, out);
  if (winner) villageFinish(patch, roles, out, winner);
  else patch['meta/status'] = 'day';
  await update(roomRef(), patch);
}

async function resolveVillageDay() {
  const pub = vPub();
  const roles = await fetchRoles();
  const out = { ...(pub.out || {}) };
  const v = games.village.resolveVote(state.votes, roles, out);
  if (v.out) out[v.out] = 'vote';
  const patch = {
    'public/out': out,
    'public/news': { kind: 'vote', out: v.out, role: v.out ? roles[v.out] : null },
    votes: null, night: null, done: null,
  };
  const winner = games.village.winner(roles, out);
  if (winner) villageFinish(patch, roles, out, winner);
  else { patch['meta/status'] = 'night'; patch['public/night'] = (pub.night || 1) + 1; }
  await update(roomRef(), patch);
}

// ponytail: like the other games, the host's phone referees; the game waits if the host leaves.
// force: 'now' = host tapped Wake/Count, 'auto' = the vote grace timer fired.
async function hostVillage(force) {
  if (!isHost() || gameId() !== 'village' || villageBusy) return;
  const status = state.meta?.status, alive = vAlive();
  if (!['night', 'day'].includes(status) || !alive.length) return;
  const allIn = alive.every(u => status === 'night' ? state.done[u] : state.votes?.[u]);
  if (status === 'day' && !force) {
    // Everyone has voted: allow a few seconds for last-minute changes, then count.
    clearTimeout(voteTimer);
    if (allIn) voteTimer = setTimeout(() => hostVillage('auto'), 4000);
    return;
  }
  if (!allIn && force !== 'now') return;
  clearTimeout(voteTimer);
  villageBusy = true;
  try { status === 'night' ? await resolveVillageNight() : await resolveVillageDay(); }
  catch (e) { toast('Could not continue the game. ' + e.message); }
  finally { villageBusy = false; }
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
    } else if (action === 'choose' && state.code) {
      if (isHost() && state.meta.status === 'lobby') await set(roomRef('meta/gameId'), btn.dataset.game);
    } else if (action === 'choose' || action === 'avatar') {
      localStorage.setItem('gn:name', form.name.value.trim());
      state.codeDraft = form.code.value;
      if (action === 'avatar') localStorage.setItem('gn:avatar', btn.dataset.av);
      else localStorage.setItem('gn:game', state.pick = btn.dataset.game);
      render();
    } else if (action === 'nightpick') {
      state.busy = true; render();
      await set(roomRef(`night/${state.uid}`), state.selected);
      await set(roomRef(`done/${state.uid}`), true);
      state.busy = false; render();
    } else if (action === 'vote') {
      await set(roomRef(`votes/${state.uid}`), btn.dataset.uid);
    } else if (action === 'wake' || action === 'count') {
      if (confirm(action === 'wake' ? 'Wake the village now? Anyone who hasn’t picked loses their turn.' : 'Count the votes now?')) await hostVillage('now');
    } else if (action === 'switch') {
      await update(roomRef(), { 'meta/status': 'lobby' });
    } else if (action === 'done') {
      const meDone = !!state.done[state.uid];
      btn.disabled = true;
      if (!meDone) await saveAnswers(); // answers land before the "done" flag
      await set(roomRef(`done/${state.uid}`), meDone ? null : true);
      btn.disabled = false;
    } else if (action === 'veto') {
      const { cat, uid } = btn.dataset;
      const mine = !!state.vetoes[cat]?.[uid]?.[state.uid];
      await set(roomRef(`vetoes/${cat}/${uid}/${state.uid}`), mine ? null : true);
    } else if (action === 'lock') {
      if (state.meta?.status !== 'scoring') return;
      btn.disabled = true;
      const pub = state.pub;
      const [a, v] = await Promise.all([get(roomRef('answers')), get(roomRef('vetoes'))]);
      const res = games.npat.score(a.val() || {}, pub.letter, v.val() || {}, pub.players);
      const patch = { 'public/result': res, 'meta/status': 'result' };
      for (const u of pub.players) patch[`scores/${u}`] = (state.scores[u] || 0) + res.points[u];
      await update(roomRef(), patch);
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
  if (e.target.matches('[data-answer]')) {
    const round = state.pub?.round;
    if (state.draft.round !== round) state.draft = { round, values: { ...myAnswersNow() } };
    state.draft.values[e.target.name] = e.target.value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveAnswers, 400);
  }
});
app.addEventListener('focusout', e => { if (e.target.matches?.('[data-answer]')) saveAnswers(); });
app.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.name === 'code') { e.preventDefault(); app.querySelector('[data-action="join"]')?.click(); }
  if (e.key === 'Enter' && e.target.matches('[data-answer]')) {
    e.preventDefault();
    const inputs = [...app.querySelectorAll('[data-answer]')];
    const next = inputs[inputs.indexOf(e.target) + 1];
    next ? next.focus() : e.target.blur();
  }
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

installAvatars();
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
