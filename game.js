// Pure game rules. No Firebase here so it can be tested with plain node.

export const ROLES = {
  king:     { name: 'King',     points: 1000 },
  queen:    { name: 'Queen',    points: 800 },
  minister: { name: 'Minister', points: 700 },
  police:   { name: 'Police',   points: 500 },
  soldier:  { name: 'Soldier',  points: 300 },
  thief:    { name: 'Thief',    points: 0 },
};
export const CATCH_POINTS = 500;  // police gets this for a correct guess, thief gets it if they escape
export const STEAL_PCT = 10;      // escaped thief takes this % of every other player's total
export const MIN_PLAYERS = 4;

export function rolesFor(n) {
  const roles = ['king', 'queen', 'police', 'thief'];
  if (n >= 5) roles.push('minister');
  while (roles.length < n) roles.push('soldier');
  return roles;
}

// uids -> { uid: role }
export function deal(uids, rand = Math.random) {
  if (uids.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
  const roles = rolesFor(uids.length);
  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }
  return Object.fromEntries(uids.map((u, i) => [u, roles[i]]));
}

// roles: { uid: role }, scores: { uid: total before this round }
export function resolve(roles, guessUid, scores = {}) {
  const uids = Object.keys(roles);
  const policeUid = uids.find(u => roles[u] === 'police');
  const thiefUid = uids.find(u => roles[u] === 'thief');
  const correct = guessUid === thiefUid;

  const points = {};
  for (const u of uids) points[u] = ROLES[roles[u]].points;
  points[policeUid] = correct ? CATCH_POINTS : 0;
  points[thiefUid] = correct ? 0 : CATCH_POINTS;

  const totals = {};
  for (const u of uids) totals[u] = (scores[u] || 0) + points[u];

  // Twist: an escaped thief steals from everyone's total (after this round's points).
  const stolen = {};
  if (!correct) {
    for (const u of uids) {
      if (u === thiefUid) continue;
      const s = Math.round(totals[u] * STEAL_PCT / 100);
      if (!s) continue;
      stolen[u] = s;
      totals[u] -= s;
      points[u] -= s;
      totals[thiefUid] += s;
      points[thiefUid] += s;
    }
  }
  return { correct, policeUid, thiefUid, guessUid, points, totals, stolen };
}

// ---------- Name Place Animal Thing ----------
export const NPAT_CATEGORIES = ['name', 'place', 'animal', 'thing'];
export const NPAT_SECONDS = 60;
const NPAT_LETTERS = 'ABCDEFGHIJKLMNOPRSTUVW'; // no Q, X, Y, Z

export function pickLetter(used = [], rand = Math.random) {
  let pool = [...NPAT_LETTERS].filter(l => !used.includes(l));
  if (!pool.length) pool = [...NPAT_LETTERS];
  return pool[Math.floor(rand() * pool.length)];
}

export const normalize = s => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
export const isValid = (ans, letter) => { const n = normalize(ans); return n.length > 1 && n[0] === letter.toLowerCase(); };

// answers: { uid: {cat: text} }, vetoes: { cat: { targetUid: { voterUid: true } } }, uids: players in the round
export function scoreNpat(answers, letter, vetoes = {}, uids = Object.keys(answers)) {
  const detail = {}, points = {};
  for (const u of uids) { detail[u] = {}; points[u] = 0; }
  for (const cat of NPAT_CATEGORIES) {
    const ok = {};
    for (const u of uids) {
      const votes = Object.keys(vetoes[cat]?.[u] || {}).filter(v => v !== u && uids.includes(v)).length;
      const vetoed = votes > (uids.length - 1) / 2;
      if (isValid(answers[u]?.[cat], letter) && !vetoed) ok[u] = normalize(answers[u][cat]);
    }
    const counts = {};
    for (const n of Object.values(ok)) counts[n] = (counts[n] || 0) + 1;
    for (const u of uids) {
      const p = u in ok ? (counts[ok[u]] > 1 ? 5 : 10) : 0;
      detail[u][cat] = p;
      points[u] += p;
    }
  }
  return { points, detail };
}

// ---------- End-of-game roasts ----------
const ROASTS = {
  champion: [
    '{name} wins. Please clap, or they will remind you about it for a week.',
    'Crown secured. {name} will now be unbearable until the next game night.',
    '{name} came, saw and took everyone’s points. Rude, but impressive.',
    'Congratulations {name}. Your prize is everyone else quietly hating you.',
    '{name} played like they practised alone in the bathroom mirror. Suspicious.',
    'All hail {name}, ruler of a phone game in the living room.',
  ],
  closeWin: [
    '{name} wins by a whisker. Enjoy it, it was mostly luck.',
    'Victory for {name}! By a margin so small it needs a microscope.',
    '{name} wins, and the runner-up will be asking for a recount.',
  ],
  tiedTop: [
    'A tie at the top. Nobody won, everybody is annoyed. Perfect family game.',
    '{name} shares the crown. Like sharing dessert: technically fair, emotionally painful.',
    '{name} tied for first. Decide the real winner with a staring contest.',
  ],
  second: [
    '{name} came second. First loser, but with excellent posture.',
    'So close, {name}. The silver medal tastes like disappointment, doesn’t it?',
    '{name}: almost brilliant. "Almost" doing a lot of work there.',
    'Second place, {name}. Your mum still thinks you won.',
  ],
  middle: [
    '{name} finished comfortably in the middle. Just like in school.',
    'Not first, not last. {name} has mastered the art of being forgettable.',
    '{name} played it safe. So safe nobody noticed you were playing.',
    '{name}: a solid performance, if the goal was "participate".',
  ],
  last: [
    '{name} finished last, but with confidence. That counts for nothing.',
    'Last place, {name}. Someone had to make the others feel good.',
    '{name} is the reason the rest of the table feels smart tonight. Thank you for your service.',
    'Bottom of the table, {name}. Next time try reading the rules.',
    '{name}: last place, first place in our hearts. Just kidding, last place.',
  ],
  zero: [
    '{name} scored {score}. Impressive commitment to doing absolutely nothing.',
    'With {score} points, {name} was basically a very loud spectator.',
    '{name} scored {score}. The phone was on, we checked.',
    '{score} points, {name}. Bold strategy. It did not work.',
  ],
};

// rank is 1-based with ties sharing a rank. lead = top score minus second-best score. bottom = shares the lowest score.
export function roast({ name, score, rank, players, lead = 0, tiedTop = false, bottom = false }, rand = Math.random) {
  let kind = 'middle';
  if (players > 1 && score <= 0) kind = 'zero';
  else if (rank === 1) kind = tiedTop ? 'tiedTop' : players > 1 && lead <= Math.max(1, score * 0.1) ? 'closeWin' : 'champion';
  else if (bottom) kind = 'last';
  else if (rank === 2) kind = 'second';
  const list = ROASTS[kind];
  return { kind, text: list[Math.floor(rand() * list.length)].replaceAll('{name}', name).replaceAll('{score}', Number(score).toLocaleString()) };
}

// Small seeded random so every re-render (and every phone) shows the same roast for a game.
export function seeded(str) {
  let h = 1779033703;
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 3432918353), h = h << 13 | h >>> 19;
  return () => {
    h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export const games = {
  policeThief: { name: 'Police & Thief', minPlayers: MIN_PLAYERS, deal, resolve },
  npat: { name: 'Name Place Animal Thing', minPlayers: 2, categories: NPAT_CATEGORIES, seconds: NPAT_SECONDS, pickLetter, score: scoreNpat },
};
