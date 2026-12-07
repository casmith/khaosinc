// The chrome nameplate logo, drawn exactly as SVG. Exported for make-logo.mjs.
export const PW = 1536, PH = 384;
const FONT = `font-family="Adwaita Sans" font-weight="900"`;
// Plate outline: a steel bar with clipped corners and a bent, torn notch at the bottom right.
const PLATE = 'M52 70 L92 34 L1440 34 L1490 78 L1490 300 L1452 338 L1180 338 L1150 318 L1108 350 L1080 338 L92 338 L52 300 Z';
// Layout from measured ink widths of Adwaita Sans Black at 240px (cap height 175, baseline 282).
const HOLE = { x: 846, y: 196, r: 84 }, AX = 624;   // bullet-hole O centre, anarchy circle centre

// Raised chrome letters; A and O are handled specially (anarchy circle, bullet hole).
const letters = (fill, extra = '') => `
  <text x="127" y="282" ${FONT} font-size="240" fill="${fill}" ${extra}>K</text>
  <text x="315" y="282" ${FONT} font-size="240" fill="${fill}" ${extra}>H</text>
  <text x="${AX - 92}" y="282" ${FONT} font-size="240" fill="${fill}" ${extra}>A</text>
  <text x="945" y="282" ${FONT} font-size="240" fill="${fill}" ${extra}>S</text>
  <text x="1138" y="282" ${FONT} font-size="120" letter-spacing="10" fill="${fill}" ${extra}>INC.</text>`;

function cracks() {
  // radial fractures out of the bullet hole, jagged, a few branching
  let d = '', seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 11; i++) {
    let a = (i / 11) * Math.PI * 2 + rnd() * 0.4, r = HOLE.r - 6, x = HOLE.x + Math.cos(a) * r, y = HOLE.y + Math.sin(a) * r;
    d += `M${x.toFixed(1)} ${y.toFixed(1)}`;
    const len = 40 + rnd() * 110;
    for (let s = 0; s < 5; s++) { a += (rnd() - 0.5) * 0.7; r += len / 5; x = HOLE.x + Math.cos(a) * r; y = HOLE.y + Math.sin(a) * r; d += ` L${x.toFixed(1)} ${y.toFixed(1)}`; }
  }
  return d;
}

function scratches() {
  let d = '', seed = 99;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) { const x = 60 + rnd() * 1420, y = 40 + rnd() * 290, l = 20 + rnd() * 120, a = -0.5 + rnd() * 0.35; d += `M${x.toFixed(0)} ${y.toFixed(0)} l${(Math.cos(a) * l).toFixed(0)} ${(Math.sin(a) * l).toFixed(0)}`; }
  return d;
}

export function plateSvg({ bg = '#000', maskOnly = false } = {}) {
  const defs = `<defs>
    <linearGradient id="chrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".38" stop-color="#aeb9c9"/><stop offset=".5" stop-color="#2b3242"/><stop offset=".56" stop-color="#5d6779"/><stop offset=".8" stop-color="#d7e0ec"/><stop offset="1" stop-color="#7a8496"/></linearGradient>
    <linearGradient id="steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a505c"/><stop offset=".5" stop-color="#2a2e36"/><stop offset="1" stop-color="#1a1d23"/></linearGradient>
    <radialGradient id="hole"><stop offset="0" stop-color="#000"/><stop offset=".72" stop-color="#050506"/><stop offset=".86" stop-color="#3a2a22"/><stop offset="1" stop-color="#c8d2de"/></radialGradient>
    <filter id="grime" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9 .04" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 .2  0 0 0 0 .12  0 0 0 0 .06  0 0 0 -1.6 1.05"/></filter>
    <filter id="spray"><feTurbulence type="fractalNoise" baseFrequency=".35" numOctaves="2" seed="2" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="9"/></filter>
    <clipPath id="plate"><path d="${PLATE}"/></clipPath>
    <clipPath id="b1"><rect x="0" y="118" width="${PW}" height="22"/></clipPath>
    <clipPath id="b2"><rect x="0" y="236" width="${PW}" height="12"/></clipPath>
  </defs>`;
  if (maskOnly) return `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}">${defs}<rect width="${PW}" height="${PH}" fill="#000"/>
    <path d="${PLATE}" fill="#fff"/><g transform="translate(26 0)" clip-path="url(#b1)"><path d="${PLATE}" fill="#fff"/></g><g transform="translate(-18 0)" clip-path="url(#b2)"><path d="${PLATE}" fill="#fff"/></g>
    <circle cx="${HOLE.x}" cy="${HOLE.y}" r="${HOLE.r * 0.62}" fill="#000"/></svg>`;

  const body = `
    <path d="${PLATE}" fill="url(#steel)" stroke="#0a0b0e" stroke-width="6"/>
    <path d="${PLATE}" fill="none" stroke="#7d8696" stroke-width="2" transform="translate(0 4)" opacity=".5"/>
    <g clip-path="url(#plate)">
      <path d="${scratches()}" stroke="#8d96a6" stroke-width="2" opacity=".35"/>
      <rect width="${PW}" height="${PH}" filter="url(#grime)" opacity=".55"/>
      ${[[88, 70], [1452, 70], [88, 302], [1452, 302]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="11" fill="#9aa3b2" stroke="#0a0b0e" stroke-width="4"/><circle cx="${x - 3}" cy="${y - 3}" r="4" fill="#e8eef6"/>`).join('')}
      <!-- chrome letters: dark drop, outline, chrome fill, red/cyan glitch ghosts -->
      <g transform="translate(-7 0)" opacity=".7">${letters('#ff2a55')}</g><g transform="translate(7 0)" opacity=".7">${letters('#1fe0ff')}</g>
      <g transform="translate(6 10)">${letters('#08090c')}</g>
      ${letters('#0b0d12', 'stroke="#0b0d12" stroke-width="12" stroke-linejoin="round"')}
      ${letters('url(#chrome)')}
      <path d="${scratches()}" stroke="#20242c" stroke-width="2.5" opacity=".55" transform="translate(13 7)"/>
      <!-- bullet hole as the O -->
      <path d="${cracks()}" fill="none" stroke="#06070a" stroke-width="5" stroke-linecap="round"/>
      <path d="${cracks()}" fill="none" stroke="#dfe7f2" stroke-width="1.6" opacity=".7" transform="translate(2 2)"/>
      <circle cx="${HOLE.x}" cy="${HOLE.y}" r="${HOLE.r}" fill="url(#hole)"/>
      <circle cx="${HOLE.x}" cy="${HOLE.y}" r="${HOLE.r * 0.66}" fill="#000" stroke="#1a1410" stroke-width="6" filter="url(#spray)"/>
      <!-- anarchy circle sprayed over the A -->
      <g filter="url(#spray)" opacity=".95">
        <circle cx="${AX}" cy="196" r="118" fill="none" stroke="#e8102e" stroke-width="20"/>
        <path d="M${AX - 104} 286 L${AX} 70 L${AX + 104} 286 M${AX - 135} 210 L${AX + 135} 196" fill="none" stroke="#e8102e" stroke-width="16" stroke-linecap="round"/>
        ${[[-67, 300, 46], [18, 312, 30], [85, 286, 58], [-97, 268, 24]].map(([x, y, l]) => `<rect x="${AX + x}" y="${y}" width="8" height="${l}" rx="4" fill="#e8102e"/>`).join('')}
      </g>
    </g>
    <!-- glitch slices: bands of the whole plate shoved sideways -->`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}">${defs}<rect width="${PW}" height="${PH}" fill="${bg}"/>
    ${body}
    <g transform="translate(26 0)" clip-path="url(#b1)"><rect width="${PW}" height="${PH}" fill="${bg}"/>${body}</g>
    <g transform="translate(-18 0)" clip-path="url(#b2)"><rect width="${PW}" height="${PH}" fill="${bg}"/>${body}</g></svg>`;
}
