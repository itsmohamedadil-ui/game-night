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

// More games go here later, each with its own deal/resolve.
export const games = {
  policeThief: { name: 'Police & Thief', minPlayers: MIN_PLAYERS, deal, resolve },
};
