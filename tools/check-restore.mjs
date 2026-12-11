/**
 * The reload check (npm run check:restore, part of npm run check; audit of 11 Dec 2026).
 *
 * A one-phone game registers its screens with soloRegister (JS_Solo.html), and a
 * reload on its board comes back through the `restore` it gives (soloRestoreView).
 * Without one, a reload mid-game silently drops the player on the setup and the
 * game is lost - and no test reloads in the middle of every game (a planted
 * `restore` taken out of حسبة passed every suite). So: every soloRegister with a
 * `play` screen gives a `restore`, or the screen has its own way back - a branch in
 * restoreView (JS_Core.html: `currentView === 'play-x'`) or VIEW_RESTORE['play-x'].
 *
 *   node check-restore.mjs
 */
import srcMod from './sources.cjs';

const { srcFiles, srcRead } = srcMod;

const core = srcRead('JS_Core.html');
const pages = srcFiles(/^JS_.*\.html$/).map((f) => [f, srcRead(f)]);
const ownWayBack = (play) => core.indexOf("currentView === '" + play + "'") !== -1 ||
  pages.some(([, t]) => t.indexOf("VIEW_RESTORE['" + play + "']") !== -1);

/** The object literal after `at` (the first `{`), braces matched; strings and comments are not special-cased. */
const objectAt = (t, at) => {
  const o = t.indexOf('{', at);
  if (o === -1) return '';
  let d = 0;
  for (let j = o; j < t.length; j++) {
    if (t[j] === '{') d++;
    else if (t[j] === '}' && --d === 0) return t.slice(o, j + 1);
  }
  return '';
};
/** Its own keys only: nested objects and functions' bodies flattened out first. */
const topKeys = (obj) => {
  let s = obj.slice(1, -1);
  for (let k = 0; k < 8 && /\{[^{}]*\}/.test(s); k++) s = s.replace(/\{[^{}]*\}/g, '{}');
  return [...s.matchAll(/(?:^|[,\s])([A-Za-z_$][\w$]*)\s*:/g)].map((m) => m[1]);
};

const bad = [];
let seen = 0;
for (const [f, t] of pages) {
  const re = /soloRegister\(\s*([^,]+),/g;
  let m;
  while ((m = re.exec(t))) {
    if (/function\s+soloRegister\s*\($/.test(t.slice(Math.max(0, m.index - 20), m.index + 13))) continue;   // its definition
    const obj = objectAt(t, m.index);
    const keys = topKeys(obj);
    if (keys.indexOf('play') === -1) continue;   // a setup alone (the dailies, the stats)
    seen++;
    if (keys.indexOf('restore') !== -1) continue;
    const play = (obj.match(/\bplay\s*:\s*'([^']+)'/) || [])[1];
    if (play && ownWayBack(play)) continue;
    bad.push(`${f}: soloRegister(${m[1].trim()}) has a play screen${play ? ' (' + play + ')' : ''} and no restore`);
  }
}

if (!seen) { console.error('check:restore: no soloRegister with a play screen found - the check reads nothing'); process.exit(1); }
if (bad.length) {
  console.error('check:restore: a reload mid-game would drop the player on the setup:');
  bad.forEach((b) => console.error('  ✗ ' + b));
  console.error('Give it `restore` (redraw the board from its saved state, return true), or a restoreView branch / VIEW_RESTORE entry.');
  process.exit(1);
}
console.log(`check:restore: every one-phone game with a board (${seen}) comes back after a reload`);
