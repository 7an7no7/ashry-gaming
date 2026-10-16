/**
 * The owner's brand, the Ashry family mark (chosen 16 Oct 2026): the linked AS - the A
 * in ink, its right leg running into the S in the product's colour - and the product's
 * name beside it in the mark's own monoline letters («Gaming»). Every app of the
 * family uses it (the foundation's OWNER.md, *The owner's brand*).
 *
 * The geometry and the colours are copied from the brand kit,
 * C:\Users\TPC\Apps Script\ashry-brand\tools\build.mjs (FAMILY.gaming, GLYPHS), so this
 * repo builds on its own (GitHub has no copy of the kit). If the kit changes, copy the
 * paths again and run `npm run build:icons`.
 *
 * Used by make-icons.mjs (Logo.html and the icons) and make-og.mjs (the link previews).
 */

/** The mark's three strokes in a 100x100 box. */
export const A = 'M12 90 L40 14 L56 56';
export const BAR = 'M24 62 H42';
export const S = 'M90 24 C82 12 60 14 60 30 C60 48 92 44 90 66 C88 88 58 90 46 76';
export const SW = 12;          // the stroke, in mark units
export const SW_SMALL = 15;    // below 32 px: no crossbar, a thicker stroke (the favicon)

export const INK = '#0F1B2D';  // the A, and the dark tiles
export const PAPER = '#FFFFFF'; // the A on a dark ground
export const S_LIGHT = '#F0641E'; // Gaming's S on a light ground
export const S_DARK = '#F58A4E';  // ... and on a dark one
/** The ink as a ground with some depth (light corner, ink, deep corner): the share card, the link preview. */
export const GROUND = ['#1B2C47', INK, '#08111F'];

/** The letters of «Gaming» (cap height 8..84, x-height 42..84, baseline 84). */
const GLYPHS = {
  G: { w: 62, d: ['M62 22 C56 13 46 8 36 8 C16 8 0 24 0 46 C0 68 16 84 36 84 C52 84 62 74 62 58 V50 H40'] },
  a: { w: 42, d: ['M21 42 A21 21 0 1 0 21.01 42', 'M42 42 V84'] },
  m: { w: 48, d: ['M0 42 V84', 'M0 58 C0 48 6 42 12 42 C19 42 24 48 24 58 V84', 'M24 58 C24 48 30 42 36 42 C43 42 48 48 48 58 V84'] },
  i: { w: 0, d: ['M0 42 V84'], dots: [[0, 20]] },
  n: { w: 36, d: ['M0 42 V84', 'M0 62 C0 48 10 42 18 42 C28 42 36 48 36 60 V84'] },
  g: { w: 42, d: ['M21 42 A21 21 0 1 0 21.01 42', 'M42 42 V98 C42 110 33 116 21 116 C12 116 5 112 2 106'] }
};
const GAP = 20;
export const NAME = 'Gaming';

/** One stroke. `paint` is a colour, or `style:<css>` to colour it from CSS (the page's symbol). */
export function stroke(d, paint, w = SW, extra = '') {
  const colour = paint.startsWith('style:') ? `style="stroke:${paint.slice(6)}"` : `stroke="${paint}"`;
  return `<path d="${d}" fill="none" ${colour} stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
}

/** The mark's paths in its 100x100 box. */
export function markPaths(a, s, { small = false } = {}) {
  const w = small ? SW_SMALL : SW;
  return stroke(A, a, w) + (small ? '' : stroke(BAR, a, w)) + stroke(S, s, w);
}

/** «Gaming» in the monoline letters: { svg (origin at x 0, y 0 the cap line's top), width }. */
export function nameWord(paint, w = SW) {
  let x = 0;
  const parts = [];
  for (const ch of NAME) {
    const g = GLYPHS[ch];
    const dotFill = paint.startsWith('style:') ? `style="fill:${paint.slice(6)}"` : `fill="${paint}"`;
    parts.push(`<g transform="translate(${x} 0)">${g.d.map((d) => stroke(d, paint, w)).join('')}` +
      (g.dots || []).map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="${+(w * 0.62).toFixed(2)}" ${dotFill}/>`).join('') + '</g>');
    x += g.w + GAP;
  }
  return { svg: parts.join(''), width: x - GAP };
}

/** The lockup's box: the mark at x 6, the name at x 128 (y 6), 136 tall - as the kit's lockup.svg. */
export const LOCKUP = { markX: 6, nameX: 128, nameY: 6, height: 136 };
export const lockupWidth = () => LOCKUP.nameX + nameWord(INK).width + 8;

/**
 * The mark on a square tile (the app icon), as a standalone SVG of `size` units.
 *   radius  the tile's corner, in % of its side (22 rounded, 0 full-bleed)
 *   pad     the mark's margin, in % (18 the icon, 24 the maskable safe zone, 12 the favicon)
 *   small   the favicon's mark (no crossbar, a thicker stroke)
 */
export function tileSvg({ radius = 22, pad = 18, small = false, ground = INK } = {}) {
  const k = (100 - 2 * pad) / 100;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<rect width="100" height="100" rx="${radius}" fill="${ground}"/>` +
    `<g transform="translate(${pad} ${pad}) scale(${k})">${markPaths(PAPER, S_DARK, { small })}</g></svg>`;
}
