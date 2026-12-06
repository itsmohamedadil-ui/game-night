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

export const games = {
  policeThief: { name: 'Police & Thief', minPlayers: MIN_PLAYERS, deal, resolve },
  npat: { name: 'Name Place Animal Thing', minPlayers: 2, categories: NPAT_CATEGORIES, seconds: NPAT_SECONDS, pickLetter, score: scoreNpat },
};
