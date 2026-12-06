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

// Openers state the result; closers add the jab. Every opener pairs with every closer of its side,
// which gives well over a thousand different lines on top of the whole lines above.
const OPENERS = {
  champion: ['{name} takes the crown.', '{name} wins the whole thing.', 'Champion of the night: {name}.', '{name} finishes on top with {score} points.',
    '{name} beat everyone. Everyone.', 'First place goes to {name}.', '{name} has won Game Night.', 'Gold medal for {name}.',
    '{name} is your winner, sadly.', 'Nobody could stop {name} tonight.', '{name} wins, and it wasn’t even close.', 'The table bows to {name}.'],
  closeWin: ['{name} wins by a whisker.', 'A photo finish, and {name} just edges it.', '{name} sneaks the win.', '{name} wins by the width of a chapati.',
    '{name} scrapes first place.', 'Victory for {name}, barely.', '{name} squeaks over the line.', '{name} wins by a hair. A very thin hair.'],
  tiedTop: ['{name} shares the crown.', '{name} ties for first.', 'Joint winner: {name}.', '{name} is co-champion tonight.',
    '{name} won, but so did someone else.', 'A tie at the top, and {name} is in it.', '{name} splits the trophy.', '{name} ends level at the top.'],
  second: ['{name} comes second.', 'Runner-up: {name}.', 'Silver for {name}.', '{name} finishes just behind the winner.',
    '{name} was one good round from glory.', 'Second place for {name}.', '{name} is the best of the losers.', '{name} nearly did it.',
    'So close, {name}.', '{name} takes the silver.'],
  middle: ['{name} finishes in the middle.', '{name} lands somewhere in the pack.', 'Mid-table for {name}.', '{name} was neither good nor bad tonight.',
    '{name} ends up exactly average.', '{name} finishes safely in the middle.', '{name} blended in perfectly.', '{name} was there. Probably.',
    '{name} takes a comfortable middle spot.', '{name} finishes with {score} points, which is technically a number.'],
  last: ['{name} finishes last.', 'Bottom of the table: {name}.', '{name} brings up the rear.', 'Last place goes to {name}.',
    '{name} held the table up from below.', '{name} came last with {score} points.', 'Somebody had to lose, and {name} volunteered.', '{name} finished dead last.',
    'The wooden spoon goes to {name}.', '{name} is officially the underdog.', '{name} lost. Gracefully? No.', 'Last place for {name}. Again?'],
  zero: ['{name} scored {score}.', '{name} finishes with a big fat {score}.', '{score} points for {name}.', '{name} managed exactly {score} points.',
    'The scoreboard says {score} for {name}.', '{name} ended the night on {score}.', '{name} scored {score}, impressively.', '{name}: {score} points, zero shame.',
    '{name} kept their score perfectly clean at {score}.', 'Final total for {name}: {score}.'],
};
const CLOSERS = {
  win: ['Please clap, or they will remind you for a week.', 'Expect to hear about this at every family dinner.', 'Someone check their phone for hacks.',
    'They will now be unbearable until next time.', 'Their head is officially too big for the doorway.', 'The trophy is imaginary, but the bragging is real.',
    'Losers do the dishes tonight.', 'Nobody tell them it’s just a phone game.', 'They are already planning the victory speech.',
    'Suspiciously good. We are investigating.', 'Their ego just needed a bigger chair.', 'Enjoy it, it will not happen again.',
    'Mostly luck, but we will let them have it.', 'They played like they practised in the mirror.', 'Bow down, or at least nod politely.',
    'They will frame a screenshot of this.', 'The rest of you should be ashamed.', 'Their prize is everyone quietly resenting them.',
    'Group chat announcement incoming in 3, 2, 1.', 'Next game, they play with one hand.', 'Legends say they are still celebrating.',
    'Victory dance permitted for ten seconds only.', 'They peaked tonight. It’s all downhill from here.', 'Remember this moment. They certainly will.',
    'Somebody fetch them a crown made of napkins.'],
  lose: ['Your mum still thinks you won.', 'Better luck next time. Much better.', 'At least the snacks were good.', 'Strong effort, weak results.',
    'The phone was on, we checked.', 'Have you considered reading the rules?', 'Participation trophy is in the post.', 'There is always next game night.',
    'You made everyone else feel smart. Thank you for your service.', 'Bold strategy. It did not work.', 'Maybe try playing with your eyes open.',
    'History will forget this. We won’t.', 'Somewhere, a goldfish did better.', 'Don’t worry, it’s only your pride.', 'Blame the phone. Everyone does.',
    'Even the Thief feels sorry for you.', 'You were robbed. Probably by yourself.', 'Practice makes perfect. Please practise.',
    'We admire the confidence, not the score.', 'Grandma would have done better. With her glasses off.', 'Retire with dignity while you still can.',
    'Next time, try trying.', 'It’s not about winning. Keep telling yourself that.', 'A brave performance by someone who wasn’t really there.',
    'The leaderboard has spoken, and it’s laughing.'],
};
const SIDE = { champion: 'win', closeWin: 'win', tiedTop: 'win', second: 'lose', middle: 'lose', last: 'lose', zero: 'lose' };
export const roastCount = () => Object.entries(OPENERS).reduce((n, [k, o]) => n + o.length * CLOSERS[SIDE[k]].length + ROASTS[k].length, 0);

// rank is 1-based with ties sharing a rank. lead = top score minus second-best score. bottom = shares the lowest score.
// used: closers already shown on this screen, so two players don't get the same jab.
export function roast({ name, score, rank, players, lead = 0, tiedTop = false, bottom = false }, rand = Math.random, used = new Set()) {
  let kind = 'middle';
  if (players > 1 && score <= 0) kind = 'zero';
  else if (rank === 1) kind = tiedTop ? 'tiedTop' : players > 1 && lead <= Math.max(1, score * 0.1) ? 'closeWin' : 'champion';
  else if (bottom) kind = 'last';
  else if (rank === 2) kind = 'second';
  const pick = list => list[Math.floor(rand() * list.length)];
  let line;
  if (rand() < 0.15) line = pick(ROASTS[kind]);
  else {
    const closers = CLOSERS[SIDE[kind]];
    let c = Math.floor(rand() * closers.length);
    for (let n = 0; n < closers.length && used.has(closers[c]); n++) c = (c + 1) % closers.length;
    used.add(closers[c]);
    line = `${pick(OPENERS[kind])} ${closers[c]}`;
  }
  return { kind, text: line.replaceAll('{name}', name).replaceAll('{score}', Number(score).toLocaleString()) };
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

// ---------- Night Village ----------
export const VILLAGE_ROLES = {
  wolf:      { name: 'Wolf',      side: 'wolves',  task: 'Pick someone to knock out tonight.' },
  doctor:    { name: 'Doctor',    side: 'village', task: 'Pick someone to protect tonight. You can pick yourself.' },
  detective: { name: 'Detective', side: 'village', task: 'Pick someone to secretly check.' },
  villager:  { name: 'Villager',  side: 'village', task: 'Pick who you suspect. It’s just for cover.' },
};
export const VILLAGE_MIN = 5;
export const VILLAGE_WIN = 500;   // each player on the winning side
export const VILLAGE_ALIVE = 200; // extra for winners still standing

export function villageRoles(n) {
  const roles = ['wolf', 'doctor', 'detective'];
  if (n >= 8) roles.push('wolf');
  while (roles.length < n) roles.push('villager');
  return roles;
}

export function dealVillage(uids, rand = Math.random) {
  if (uids.length < VILLAGE_MIN) throw new Error(`Need at least ${VILLAGE_MIN} players`);
  const roles = villageRoles(uids.length);
  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }
  return Object.fromEntries(uids.map((u, i) => [u, roles[i]]));
}

// Most-picked target; a tie is broken at random. Returns null if nobody was picked.
function topPick(targets, rand) {
  const counts = {};
  for (const t of targets) counts[t] = (counts[t] || 0) + 1;
  const max = Math.max(0, ...Object.values(counts));
  const top = Object.keys(counts).filter(t => counts[t] === max);
  return top.length ? top[Math.floor(rand() * top.length)] : null;
}

// roles: {uid: role}, out: {uid: 'night'|'vote'}, picks: {uid: targetUid}
export function resolveNight({ roles, out = {}, picks = {} }, rand = Math.random) {
  const live = u => u in roles && !out[u];
  const players = Object.keys(roles).filter(live);
  const wolfTargets = players.filter(u => roles[u] === 'wolf').map(u => picks[u]).filter(t => live(t) && roles[t] !== 'wolf');
  const target = topPick(wolfTargets, rand);
  const doc = players.find(u => roles[u] === 'doctor');
  const saved = !!target && !!doc && picks[doc] === target;
  const det = players.find(u => roles[u] === 'detective');
  const checked = det && picks[det];
  const check = checked && live(checked) && checked !== det ? { by: det, target: checked, isWolf: roles[checked] === 'wolf' } : null;
  return { victim: saved ? null : target, target, saved, check };
}

// votes: {voterUid: targetUid}. Only live voters and live targets count. A tie means nobody goes.
export function resolveVote(votes, roles, out = {}) {
  const live = u => u in roles && !out[u];
  const counts = {};
  for (const [v, t] of Object.entries(votes || {})) if (live(v) && live(t)) counts[t] = (counts[t] || 0) + 1;
  const max = Math.max(0, ...Object.values(counts));
  const top = Object.keys(counts).filter(t => counts[t] === max);
  return { out: top.length === 1 ? top[0] : null, counts };
}

export function villageWinner(roles, out = {}) {
  const live = Object.keys(roles).filter(u => !out[u]);
  const wolves = live.filter(u => roles[u] === 'wolf').length;
  if (!wolves) return 'village';
  if (wolves >= live.length - wolves) return 'wolves';
  return null;
}

export function villagePoints(roles, out, winner) {
  return Object.fromEntries(Object.keys(roles).map(u => [u,
    VILLAGE_ROLES[roles[u]].side === winner ? VILLAGE_WIN + (out[u] ? 0 : VILLAGE_ALIVE) : 0]));
}

export const games = {
  policeThief: { name: 'Police & Thief', minPlayers: MIN_PLAYERS, deal, resolve },
  village: { name: 'Night Village', minPlayers: VILLAGE_MIN, deal: dealVillage, resolveNight, resolveVote, winner: villageWinner, points: villagePoints },
  npat: { name: 'Name Place Animal Thing', minPlayers: 2, categories: NPAT_CATEGORIES, seconds: NPAT_SECONDS, pickLetter, score: scoreNpat },
};
