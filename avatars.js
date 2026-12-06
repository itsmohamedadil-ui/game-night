// Hand-drawn human avatars, built from a few SVG parts. Injected once as <symbol>s; use with avatarSvg(id).

const SKIN = ['#f6d5bd', '#ecb994', '#cf9468', '#a96c44', '#7d4b2c', '#5b3520'];
const HAIR = { black: '#1d1a24', brown: '#4b2c19', auburn: '#9c4a26', blonde: '#e2bd72', grey: '#c8ccd6', blue: '#3d7bff', pink: '#e86a9a' };
const BG = ['#1f4fbf', '#2b6fd6', '#16408f', '#3a66b0', '#5b2a86', '#2e6a3c', '#c27417', '#8c3b1c'];

const HAIR_BACK = {
  long: 'M18 31C17 17 25 12 32 12s15 5 14 19l1 19H17z',
  bob: 'M18 33C17 18 25 12 32 12s15 6 14 21c0 4-2 7-4 8V30H22v11c-2-1-4-4-4-8z',
  bun: 'M32 4a7 7 0 1 1 0 14 7 7 0 1 1 0-14z',
  afro: 'M32 8c11 0 19 8 18 19-1 6-3 9-5 11H19c-2-2-4-5-5-11C13 16 21 8 32 8z',
  hijab: 'M16 35C15 19 23 11 32 11s17 8 16 24l4 29H12z',
};
const HAIR_FRONT = {
  short: 'M20.5 29C20 18 26 15 32.5 15 40 15 44.5 20 43.5 29 41 23 36 21 30 22.5c-4 1-7 3-9.5 6.5z',
  quiff: 'M20 28C19 17 27 11 36 13c7 2 10 8 7.5 16-3-7-9-9-15-7.5-4 1-6.5 3-8.5 6.5z',
  fringe: 'M20 30c0-11 6-15.5 12-15.5S44 19 44 30c-2-5-5-7.5-8-8-1 3-6 5-11 5.5-2 .5-4 1.5-5 2.5z',
  side: 'M20 30c-.5-11 5-15.5 12-15.5 8 0 12.5 5 12 15-6-1-11-4-14-8.5-2 4-6 7-10 9z',
  curly: 'M20 28c-2-3 0-7 3-7 0-4 4-6 7-4 2-3 6-3 8 0 3-1 6 2 5 5 3 1 3 5 1 7-3-4-8-6-13-6s-8 2-11 5z',
  cap: 'M19.5 26C19.5 16 25 12 32 12s12.5 4 12.5 14zM32 23.5l19 1.5c1 0 1 2.5 0 2.5l-19-1z',
  hijabFrame: 'M20 33c-1-12 5-17.5 12-17.5S45 21 44 33c-1-8-6-13-12-13s-11 5-12 13z',
};

// [skin, bg, hairBack, hairFront, hairColour, extras]
const LOOKS = [
  [1, 0, 'long', 'fringe', 'brown', 'earrings'],
  [3, 1, null, 'quiff', 'black', ''],
  [0, 2, 'bob', 'side', 'blonde', ''],
  [4, 6, 'afro', 'curly', 'black', 'earrings'],
  [2, 4, 'hijab', 'hijabFrame', '#4c9dff', ''],
  [5, 5, null, 'short', 'black', 'beard'],
  [0, 3, 'bun', 'short', 'grey', 'glasses'],
  [2, 7, null, 'cap', '#1f4fbf', ''],
  [3, 0, 'long', 'side', 'pink', ''],
  [1, 5, null, 'short', 'grey', 'beard glasses'],
  [4, 2, 'hijab', 'hijabFrame', '#c27417', 'glasses'],
  [2, 1, null, 'quiff', 'auburn', 'glasses'],
  [5, 4, 'bun', 'curly', 'black', 'earrings'],
  [1, 6, 'bob', 'fringe', 'blue', ''],
  [3, 3, null, 'curly', 'brown', 'beard'],
  [0, 7, 'long', 'fringe', 'auburn', 'glasses'],
];

export const AVATAR_IDS = LOOKS.map((_, i) => 'h' + i);

function look([skin, bg, back, front, hc, extras]) {
  const s = SKIN[skin], h = HAIR[hc] || hc, ink = '#1d1a24';
  const shirt = BG[(bg + 3) % BG.length];
  const has = x => extras.includes(x);
  return `
    <rect width="64" height="64" fill="${BG[bg]}"/>
    <g transform="translate(32 44) scale(1.2) translate(-32 -42)">
    ${back && back !== 'hijab' ? `<path d="${HAIR_BACK[back]}" fill="${h}"/>` : ''}
    <path d="M9 66c1-13 11-19 23-19s22 6 23 19z" fill="${shirt}"/>
    <path d="M27.5 38h9v10c-2 2-7 2-9 0z" fill="${s}"/>
    <path d="M27.5 44c3 1.5 6 1.5 9 0v-2c-3 1.5-6 1.5-9 0z" fill="#000" opacity=".12"/>
    ${back === 'hijab' ? `<path d="${HAIR_BACK.hijab}" fill="${h}"/>` : ''}
    <ellipse cx="32" cy="30" rx="11.5" ry="13" fill="${s}"/>
    <ellipse cx="20.5" cy="31" rx="2" ry="3" fill="${s}"/><ellipse cx="43.5" cy="31" rx="2" ry="3" fill="${s}"/>
    ${has('beard') ? `<path d="M20.5 30c0 11 6 15.5 11.5 15.5S43.5 41 43.5 30c-2 5-6 7.5-11.5 7.5S22.5 35 20.5 30z" fill="${h}"/>` : ''}
    <circle cx="27.5" cy="31" r="1.4" fill="${ink}"/><circle cx="36.5" cy="31" r="1.4" fill="${ink}"/>
    <path d="M26 27.2q1.5-1 3 0M35 27.2q1.5-1 3 0" stroke="${ink}" stroke-width=".9" fill="none" stroke-linecap="round" opacity=".7"/>
    <path d="M29.5 36.3q2.5 2 5 0" stroke="${ink}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    <circle cx="25" cy="34.5" r="1.8" fill="#ff7a8a" opacity=".25"/><circle cx="39" cy="34.5" r="1.8" fill="#ff7a8a" opacity=".25"/>
    ${front ? `<path d="${HAIR_FRONT[front]}" fill="${h}"/>` : ''}
    ${has('glasses') ? `<g fill="none" stroke="${ink}" stroke-width="1.1"><circle cx="27.5" cy="31" r="3.6"/><circle cx="36.5" cy="31" r="3.6"/><path d="M31.1 31h1.8"/></g>` : ''}
    ${has('earrings') ? `<circle cx="20.5" cy="35.5" r="1.3" fill="#ffd36b"/><circle cx="43.5" cy="35.5" r="1.3" fill="#ffd36b"/>` : ''}
    </g>`;
}

export function installAvatars() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">${LOOKS.map((l, i) =>
    `<symbol id="av-h${i}" viewBox="0 0 64 64">${look(l)}</symbol>`).join('')}</svg>`;
  document.body.insertAdjacentHTML('afterbegin', svg);
}

export const avatarSvg = id => `<svg viewBox="0 0 64 64" aria-hidden="true"><use href="#av-${AVATAR_IDS.includes(id) ? id : 'h0'}"/></svg>`;
