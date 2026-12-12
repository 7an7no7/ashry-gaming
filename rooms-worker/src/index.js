/*
 * ashry-rooms - the rooms server on Cloudflare Workers + Durable Objects.
 *
 * The app (GitHub Pages) talks to this address:
 *
 *   POST /create  { name, game, screen }         -> { playerId, key, state }
 *   POST /join    { code, name, screen }         -> { playerId, key, state }
 *   POST /act     { code, pid, key, action, payload }
 *   POST /poll    { code, pid, key, v }          (fallback when WebSockets fail)
 *   POST /leave   { code, pid, key }
 *   GET  /ws?code=&pid=&key=                     the live connection
 *   GET  /live                                    -> { players, rooms } playing right now
 *   GET  /song/CODE/TOKEN                         دندنها: the round's song (Apple's preview), by its opaque token
 *   POST /count   { game }                        a game started on one phone (counted, nothing else kept)
 *   POST /report  { game, text, lang }            «في غلطة؟»: an item a player says is wrong
 *   POST /oracle-miss { name, answers, guesses, lang }  العرّاف lost: what the player was thinking of
 *   GET|DELETE /oracle-misses                     what /oracle-miss kept (the admin key; npm run oracle:misses)
 *   POST /err     { b, m, f, v }                  an error on a player's phone (build, message, frame, view)
 *   GET|DELETE /errors                            what /err kept (the admin key)
 *   POST /crew/create { name, me }              -> «الشلة»: { code, memberId, key, crew }
 *   POST /crew/join   { code, claim | name }    -> the same, for a member claimed or someone new
 *   POST /crew/peek   { code }                  -> the crew's name and members (the join sheet)
 *   POST /crew/get    { code, key }             -> the crew's page (a member's key)
 *   POST /crew/act    { code, key, action, payload }  rename, renameMember, removeMember, handOver, pairCode, pair, leave, addPack, removePack
 *   POST /pack/create { kind, pack }             «اعمل مسابقتك» / «كلماتنا»: -> { code, key }
 *   POST /pack/get    { code, key? }               -> { kind, pack, updated, answers }: a quiz's right choices only with its edit key
 *   POST /pack/answer { code, i, q }               -> { a }: one question's right choice, as it is played (the team board)
 *   POST /pack/save   { code, key, kind, pack }    the author's change (the key the create gave)
 *   POST /pack/played { code }                     a pack played on one phone: its year starts again
 *   POST /move/put    { data }                     «انقل بياناتي»: -> { code, key, until } kept 24 hours
 *   POST /move/get    { code }                     -> { data, until }: as often as wanted in its 24 hours
 *   POST /move/drop   { code, key }                the sender ends it early (the key the put gave)
 *   GET  /test                                    connection test page
 *
 * Bodies are JSON sent as text/plain, which browsers send without a CORS
 * preflight - one round trip instead of two. Every answer is { ok, ... }; an
 * error is { ok: false, error } with the message the app shows.
 *
 * Anything else is looked up in the built app (docs/, see [assets] in
 * wrangler.toml) before it reaches this code.
 */
import { RULES_HASH, APP_GAME_IDS, APP_REPORT_IDS, CREW_CODE_RE, crewNewCode, PACK_ALPHABET, PACK_CODE_LEN, PACK_CODE_RE, packClean, packCode, packHideAnswers, MOVE_MAX_BYTES, MOVE_KEYS } from '../generated/rules.js';
import { Room } from './room.js';
import { PromptMemory } from './memory.js';
import { LiveStats } from './live.js';
import { WordLog } from './words.js';
import { Crew } from './crew.js';
import { PackStore } from './packs.js';
import { MoveStore } from './move.js';
import TEST_PAGE from './page.js';
import { songStream, songPins } from './songs.js';

export { Room, PromptMemory, LiveStats, WordLog, Crew, PackStore, MoveStore };

// Every phone looking at the مع بعض tab asks for the count; this Worker asks
// LiveStats at most this often and answers the rest from what it last heard.
const LIVE_CACHE_MS = 15000;
let liveCache = null;   // { at, body }

// No O/0/I/1 - they get misread when someone reads a code out loud.
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LEN = 4;
const CODE_PATTERN = /^[A-Z0-9]{4,8}$/;
const MAX_BODY = 64 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS }
});

/* The address the per-address brakes below count by. A rooms server answering on this
   machine (wrangler dev: the robots and the screen test, on the PC and on GitHub's runners)
   has none: on the PC wrangler leaves CF-Connecting-IP empty, on a GitHub runner it fills it
   in, and the tests' hundred-odd rooms from one address hit the brakes there (7 Oct 2026, the
   first run of the tests on GitHub). The live server's address is never a local one, so no
   phone can get past a brake this way. */
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const clientIp = (request) => {
  try { if (LOCAL_HOSTS.has(new URL(request.url).hostname)) return ''; } catch (e) {}
  return request.headers.get('CF-Connecting-IP') || '';
};
const cleanCode = (raw) => String(raw || '').trim().toUpperCase();
const roomStub = (env, code) => env.ROOMS.get(env.ROOMS.idFromName(code));

// Opening rooms is capped per address, so a script can't spend the free plan's
// requests making them. Far above any real table (a household shares one
// address), and above the robot tests (npm run test:live opens about 20 rooms a
// run from one address). Per Worker instance - a light brake, not a wall.
const CREATE_LIMIT = 60;
const CREATE_WINDOW_MS = 10 * 60 * 1000;
const createdBy = new Map();   // address -> { n, since }
const createAllowed = (request) => {
  const ip = clientIp(request);
  if (!ip) return true;
  const now = Date.now();
  if (createdBy.size > 5000) {
    for (const [k, v] of createdBy) if (now - v.since > CREATE_WINDOW_MS) createdBy.delete(k);
  }
  const seen = createdBy.get(ip);
  if (!seen || now - seen.since > CREATE_WINDOW_MS) { createdBy.set(ip, { n: 1, since: now }); return true; }
  seen.n++;
  return seen.n <= CREATE_LIMIT;
};

// «الشلة»: making and joining crews, per address. A family joins a handful of phones;
// a script can't fill the free plan's storage with crews.
const CREW_LIMIT = 30;
const CREW_WINDOW_MS = 10 * 60 * 1000;
const crewedBy = new Map();
const crewAllowed = (request) => {
  const ip = clientIp(request);
  if (!ip) return true;
  const now = Date.now();
  if (crewedBy.size > 5000) {
    for (const [k, v] of crewedBy) if (now - v.since > CREW_WINDOW_MS) crewedBy.delete(k);
  }
  const seen = crewedBy.get(ip);
  if (!seen || now - seen.since > CREW_WINDOW_MS) { crewedBy.set(ip, { n: 1, since: now }); return true; }
  seen.n++;
  return seen.n <= CREW_LIMIT;
};
const crewRandom = () => {
  const b = new Uint32Array(1);
  crypto.getRandomValues(b);
  return b[0] / 4294967296;
};

/** «الشلة»'s endpoints (crew.js): every answer { ok, ... }, an error the message the app shows. */
async function handleCrew(env, path, body) {
  if (!env.CREWS) return { ok: false, error: 'unavailable' };
  const stub = (code) => env.CREWS.get(env.CREWS.idFromName(code));
  if (path === '/crew/create') {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = crewNewCode(crewRandom);
      const res = await stub(code).create(code, body.name, body.me);
      if (!res.taken) return res;
    }
    return { ok: false, error: 'معرفناش نعمل الشلة، جرّب تاني' };
  }
  const code = String(body.code || '').trim().toUpperCase();
  if (!CREW_CODE_RE.test(code)) return { ok: false, error: 'CREW_NOT_FOUND' };
  const crew = stub(code);
  if (path === '/crew/peek') return crew.peek();
  if (path === '/crew/join') return crew.join(body.claim ? String(body.claim) : '', body.name);
  if (path === '/crew/get') return crew.get(String(body.key || ''));
  return crew.act(String(body.key || ''), String(body.action || ''), body.payload);
}
const CREW_API = new Set(['/crew/create', '/crew/join', '/crew/peek', '/crew/get', '/crew/act']);

// A phone starts a game every few minutes; 120 counts an hour from one address
// is a whole busy household, and a script can't fill the count.
const COUNT_LIMIT = 120;
const COUNT_WINDOW_MS = 60 * 60 * 1000;
const countedBy = new Map();
const countAllowed = (request) => {
  const ip = clientIp(request);
  if (!ip) return true;
  const now = Date.now();
  if (countedBy.size > 5000) {
    for (const [k, v] of countedBy) if (now - v.since > COUNT_WINDOW_MS) countedBy.delete(k);
  }
  const seen = countedBy.get(ip);
  if (!seen || now - seen.since > COUNT_WINDOW_MS) { countedBy.set(ip, { n: 1, since: now }); return true; }
  seen.n++;
  return seen.n <= COUNT_LIMIT;
};

// A page sends at most ten errors a load (JS_Core.html); 40 an hour from one address
// is a household reloading a broken screen, and a script can't fill the log.
const ERR_LIMIT = 40;
const ERR_WINDOW_MS = 60 * 60 * 1000;
const erredBy = new Map();
const errAllowed = (request) => {
  const ip = clientIp(request);
  if (!ip) return true;
  const now = Date.now();
  if (erredBy.size > 5000) {
    for (const [k, v] of erredBy) if (now - v.since > ERR_WINDOW_MS) erredBy.delete(k);
  }
  const seen = erredBy.get(ip);
  if (!seen || now - seen.since > ERR_WINDOW_MS) { erredBy.set(ip, { n: 1, since: now }); return true; }
  seen.n++;
  return seen.n <= ERR_LIMIT;
};

/**
 * العرّاف's miss, made safe to keep: { lang, name, word } or null. `name` is what the player
 * typed (40 characters, no markup, spaces folded); `word` the answers as "qid:a qid:a …" and
 * the guesses after a "|" - ids and answer codes only, anything else dropped.
 */
const ORACLE_ID_RE = /^[a-z][a-z0-9_]{0,23}$/;
const ORACLE_ANS = ['y', 'py', 'dk', 'pn', 'n'];
function oracleMissOf(body) {
  const name = String(body.name || '').replace(/[<>{}\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) return null;
  const answers = (Array.isArray(body.answers) ? body.answers : []).slice(0, 25)
    .filter((a) => Array.isArray(a) && ORACLE_ID_RE.test(String(a[0])) && ORACLE_ANS.indexOf(a[1]) !== -1)
    .map((a) => `${a[0]}:${a[1]}`);
  const guesses = (Array.isArray(body.guesses) ? body.guesses : []).slice(0, 3).filter((g) => ORACLE_ID_RE.test(String(g)));
  return { lang: body.lang === 'en' ? 'en' : 'ar', name, word: `${answers.join(' ')} | ${guesses.join(' ')}` };
}

/**
 * One error from a page, made safe to keep: the build, the view, a short message
 * with anything that could be a player's text or an address blanked out, and the
 * first frame of the page's own code. The device kind comes from the User-Agent
 * header (never stored whole). Returns null for something not worth keeping.
 */
function errEntry(body, ua) {
  const build = /^[0-9]{8,14}$/.test(String(body.b || '')) ? String(body.b) : 'unknown';
  const view = /^[a-z0-9-]{1,40}$/.test(String(body.v || '')) ? String(body.v) : '?';
  let msg = String(body.m || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!msg) return null;
  msg = msg
    .replace(/https?:\/\/[^\s'"()]+/g, '<url>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>')
    // A quoted piece is kept only when it reads like code (a property, a function name).
    .replace(/(['"`])([^'"`]*)\1/g, (all, q, inner) => (/^[\w$.#\[\]-]{1,40}$/.test(inner) ? all : q + '…' + q))
    // Three digits or more (an id, a count, a time) collapse, so one error is one line. A robot's
    // tag looked for in the log is letters only (play-all.mjs, SV5): one with digits was lost.
    .replace(/\d{3,}/g, '#')
    .slice(0, 100);
  const frame = String(body.f || '').replace(/[^\w$.@:<>/-]/g, '').slice(0, 56) || '?';   // 100 + ' @ ' + 56 fits the log's 160
  const s = String(ua || '');
  const os = /iPhone|iPad|iPod/.test(s) ? 'ios' : /Android/.test(s) ? 'android'
    : /SmartTV|SMART-TV|Tizen|Web0S|webOS|CrKey|AFT|BRAVIA/i.test(s) ? 'tv' : 'desktop';
  const br = /FBAN|FBAV|Instagram|TikTok|GSA\//.test(s) ? 'inapp'
    : /SamsungBrowser/.test(s) ? 'samsung'
    : /EdgiOS|EdgA|Edg\//.test(s) ? 'edge'
    : /FxiOS|Firefox\//.test(s) ? 'firefox'
    : /CriOS|Chrome\//.test(s) ? 'chrome'
    : /Safari\//.test(s) ? 'safari' : 'other';
  return { lang: build, cat: view, word: msg + ' @ ' + frame, long: true, keep: true, stamp: true, tag: os + '-' + br };
}

/* --- packs: «اعمل مسابقتك» and «كلماتنا» (30 Sep 2026) -------------------------
   A light brake per address, per Worker instance, like /create: a family writes a
   few quizzes an evening and saves each a few dozen times while writing. */
const limiter = (limit, windowMs) => {
  const by = new Map();
  let swept = 0;
  return (request) => {
    const ip = clientIp(request);
    if (!ip) return true;
    const now = Date.now();
    // Old entries go at most once a minute: a map kept full of fresh addresses used to be walked
    // whole on every request (the audit of 1 Oct 2026).
    if (by.size > 5000 && now - swept > 60 * 1000) {
      swept = now;
      for (const [k, v] of by) if (now - v.since > windowMs) by.delete(k);
    }
    if (by.size > 20000 && !by.has(ip)) return false;
    const seen = by.get(ip);
    if (!seen || now - seen.since > windowMs) { by.set(ip, { n: 1, since: now }); return true; }
    seen.n++;
    return seen.n <= limit;
  };
};
const packCreateAllowed = limiter(20, 10 * 60 * 1000);
const packSaveAllowed = limiter(200, 10 * 60 * 1000);
const packGetAllowed = limiter(400, 10 * 60 * 1000);
// «الشلة»'s lookup by code has its brake too: a hit answers with every member's id, and a
// member is claimed with the code alone, so codes mustn't be tried one after another.
const crewPeekAllowed = limiter(120, 10 * 60 * 1000);
// A member's page and moves: far above a household (every phone opening the page, the rooms'
// lists asking again now and then), and a script trying keys can't keep a crew busy.
const crewUseAllowed = limiter(600, 10 * 60 * 1000);
// Joining by code, so the 4-letter codes can't be swept one after another. Far above a
// household's phones and the robot tests' joins from one address; per instance, a brake.
const joinAllowed = limiter(600, 10 * 60 * 1000);
// «في غلطة؟» and العرّاف's misses each have their own hour (SV8, the audit of 11 Dec 2026): they shared
// /count's, and a busy household's game starts used it up, so a report after that was dropped.
// A room code that answers «no such room» or «not in this room» tells a script which codes are live
// (SV7, the audit of 11 Dec 2026): refusals and sockets are braked per address like /join. Per isolate,
// so a brake, not a wall; a table never comes near it (the live robots open a few hundred sockets).
const refusedAllowed = limiter(600, 10 * 60 * 1000);
const wsAllowed = limiter(1500, 10 * 60 * 1000);
const reportAllowed = limiter(60, 60 * 60 * 1000);
const missAllowed = limiter(60, 60 * 60 * 1000);
const PACK_KINDS = ['quiz', 'words'];
const packStub = (env, code) => env.PACKS.get(env.PACKS.idFromName('pack:' + code));

const randomOf = (alphabet, n) => {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
};
/** The edit key's SHA-256, hex: the only form the server keeps it in. */
const keyHash = async (key) => {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(key || '')));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
};

async function handlePack(env, request, path, body) {
  if (path === '/pack/create') {
    if (!packCreateAllowed(request)) return { ok: false, error: 'busy' };
    const kind = String(body.kind || '');
    if (PACK_KINDS.indexOf(kind) === -1) return { ok: false, error: 'kind' };
    const clean = packClean(kind, body.pack);
    if (clean.error) return { ok: false, error: clean.error, at: clean.at };
    const key = randomOf('abcdefghijkmnopqrstuvwxyz23456789', 24);
    const hash = await keyHash(key);
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = randomOf(PACK_ALPHABET, PACK_CODE_LEN);
      const res = await packStub(env, code).create(kind, clean.pack, hash);
      if (!res.taken) return { ok: true, code, key, pack: clean.pack };
    }
    return { ok: false, error: 'busy' };
  }
  const code = packCode(body.code);
  if (!PACK_CODE_RE.test(code)) return { ok: false, error: 'not_found' };
  if (path === '/pack/get' || path === '/pack/played') {
    if (!packGetAllowed(request)) return { ok: false, error: 'busy' };
    // A quiz's right choices go only to its author's key (the review of 1 Oct 2026: a crew's
    // members could read the answers before the night). A room deals a quiz on the server
    // (room.js reads the PackStore itself), and the team board asks /pack/answer as it plays.
    const hash = path === '/pack/get' && body.key ? await keyHash(body.key) : '';
    const got = await packStub(env, code).get(path === '/pack/played', hash);
    if (!got) return { ok: false, error: 'not_found' };
    if (path === '/pack/played') return { ok: true };
    const answers = got.kind !== 'quiz' || got.mine;
    return { ok: true, code, kind: got.kind, pack: answers ? got.pack : packHideAnswers(got.pack), updated: got.updated, answers };
  }
  if (path === '/pack/answer') {
    // One question's right choice, as the team board plays it on a phone without the key: the
    // same as a room shows after each question. `q` is the question as the phone has it, so a
    // quiz changed since the phone opened it answers for the right question, or not at all.
    if (!packGetAllowed(request)) return { ok: false, error: 'busy' };
    // At most one answer per address every few seconds (PackStore.answer): the board never asks faster.
    const who = await keyHash('ip:' + (clientIp(request)));
    const got = await packStub(env, code).answer(Number(body.i), body.q, who);
    if (!got) return { ok: false, error: 'not_found' };
    if (got.wait) return { ok: false, error: 'wait', in: got.wait };
    return got.a < 0 ? { ok: false, error: 'changed' } : { ok: true, a: got.a };
  }
  // '/pack/save'
  if (!packSaveAllowed(request)) return { ok: false, error: 'busy' };
  const kind = String(body.kind || '');
  const clean = packClean(kind, body.pack);
  if (clean.error) return { ok: false, error: clean.error, at: clean.at };
  const res = await packStub(env, code).save(kind, clean.pack, await keyHash(body.key));
  if (res.gone) return { ok: false, error: 'not_found' };
  if (res.denied) return { ok: false, error: 'denied' };
  return { ok: true, code, pack: clean.pack, updated: res.updated };
}
const PACK_API = new Set(['/pack/create', '/pack/get', '/pack/answer', '/pack/save', '/pack/played']);

/* --- «انقل بياناتي»: one phone's data to another (7 Oct 2026) ---------------------
   The owner: everything moves, the code works for 24 hours and can be used more than
   once in that time (a phone and a tablet). The payload is the phone's own data
   (app/MoveData.js says what is in it); it is checked for size and shape only, kept
   in one MoveStore (move.js) and never logged - an error log here names the path,
   never the body. Limited per address like /create: a person sends a few times and
   reads a few times; a script trying codes (32^6 of them) gets nowhere at 60 tries
   in 10 minutes. */
// A phone sends once per tap: 12 good sends an hour per address (a refused shape or size doesn't
// count; the robots send a few each run), and every address together has a daily budget kept in
// one MoveStore (spend, move.js), so storage and writes stay bounded (audit 7 Oct 2026, S2).
const movePutAllowed = limiter(12, 60 * 60 * 1000);
const moveGetAllowed = limiter(60, 10 * 60 * 1000);
const moveStub = (env, code) => env.MOVES.get(env.MOVES.idFromName('move:' + code));
const MOVE_API = new Set(['/move/put', '/move/get', '/move/drop']);

/** The body's text, or null once it passes `max` bytes (read no further). */
async function readCapped(request, max) {
  const reader = request.body && request.body.getReader();
  if (!reader) return '';
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { try { await reader.cancel(); } catch (e) {} return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  return new TextDecoder().decode(all);
}

/** The payload as the page builds it (moveCollect): { v, at, keys: { key: text } }, only keys that move. */
const moveShapeOk = (data) => {
  if (!data || typeof data !== 'object' || Array.isArray(data) || !data.keys || typeof data.keys !== 'object' || Array.isArray(data.keys)) return false;
  return Object.keys(data.keys).every((k) => Object.prototype.hasOwnProperty.call(MOVE_KEYS, k) && typeof data.keys[k] === 'string');
};

async function handleMove(env, request, path, body) {
  if (!env.MOVES) return { ok: false, error: 'server' };
  if (path === '/move/put') {
    if (!moveShapeOk(body.data)) return { ok: false, error: 'bad' };
    const text = JSON.stringify(body.data);
    const bytes = new TextEncoder().encode(text).length;
    if (bytes > MOVE_MAX_BYTES) return { ok: false, error: 'too_big' };
    if (!movePutAllowed(request)) return { ok: false, error: 'busy' };
    const budget = await env.MOVES.get(env.MOVES.idFromName('move-budget')).spend(bytes);
    if (!budget || !budget.ok) return { ok: false, error: 'busy' };
    const key = randomOf('abcdefghijkmnopqrstuvwxyz23456789', 24);
    const hash = await keyHash(key);
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = randomOf(PACK_ALPHABET, PACK_CODE_LEN);
      const res = await moveStub(env, code).put(text, hash);
      if (!res.taken) return { ok: true, code, key, until: res.until };
    }
    return { ok: false, error: 'busy' };
  }
  if (!moveGetAllowed(request)) return { ok: false, error: 'busy' };
  const code = packCode(body.code);
  if (!PACK_CODE_RE.test(code)) return { ok: false, error: 'not_found' };
  if (path === '/move/get') {
    const got = await moveStub(env, code).get();
    if (!got) return { ok: false, error: 'not_found' };
    let data = null;
    try { data = JSON.parse(got.text); } catch (e) { return { ok: false, error: 'not_found' }; }
    return { ok: true, code, data, until: got.until };
  }
  // '/move/drop'
  const res = await moveStub(env, code).drop(await keyHash(body.key));
  if (res.gone) return { ok: false, error: 'not_found' };
  if (res.denied) return { ok: false, error: 'denied' };
  return { ok: true };
}

/* --- دندنها: a round's song by its opaque token (1 Oct 2026) ----------------------
   GET /song/CODE/TOKEN: the room (Room.songOf) says which song the token stands for -
   only the song on now, only to its own token - and this streams its 30-second
   preview back (songs.js: Apple or Deezer, the song's second pin if the first
   fails; each looked up at play time, since Deezer's preview addresses are signed
   and expire). Apple's lookup and clip are cached at Cloudflare's edge (a day, a
   week), Deezer's for minutes. Nothing in the address or the answer names the song
   or its source: no title, no id, no upstream address in a header - which is what
   keeps it out of a guesser's traffic. A phone fetches its round's clip once (into a
   blob it plays from), so ~one request a phone a song; the brake is far above a table. */
const SONG_PATH = /^\/song\/([A-Z0-9]{4,8})\/([a-z0-9]{16,40})$/;
const songAllowed = limiter(900, 10 * 60 * 1000);
async function songResponse(env, request, url) {
  const head = { ...CORS, 'cache-control': 'no-store' };
  const m = url.pathname.match(SONG_PATH);
  if (request.method !== 'GET' || !m) return new Response('not found', { status: 404, headers: head });
  if (!songAllowed(request)) return new Response('busy', { status: 429, headers: head });
  let song = null;
  try { song = await roomStub(env, m[1]).songOf(m[2]); } catch (e) { song = null; }
  if (!song || !songPins(song).length) return new Response('not found', { status: 404, headers: head });
  try {
    const got = await songStream(song, true);
    if (!got) return new Response('gone', { status: 502, headers: head });
    return new Response(got.body, {
      status: 200,
      headers: { ...CORS, 'content-type': got.type, 'cache-control': 'private, max-age=900', 'x-content-type-options': 'nosniff' }
    });
  } catch (err) {
    console.error('/song', (err && err.message) || err);
    return new Response('gone', { status: 502, headers: head });
  }
}

const randomCode = () => {
  const bytes = new Uint8Array(ROOM_CODE_LEN);
  crypto.getRandomValues(bytes);
  // 32 letters divide 256 exactly, so every code is equally likely.
  return Array.from(bytes, (b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('');
};

async function handle(env, path, body) {
  if (path === '/create') {
    // Codes are short, so a live one may already hold the name; try another.
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = randomCode();
      const res = await roomStub(env, code).create(code, body.name, body.game, !!body.screen, body.test === true, body.face);
      if (!res.taken) return res;
    }
    return { ok: false, error: 'معرفناش نفتح الغرفة، جرّب تاني' };
  }

  const code = cleanCode(body.code);
  const pid = String(body.pid || '');
  const key = String(body.key || '');
  if (!CODE_PATTERN.test(code)) {
    return path === '/poll' || path === '/leave' ? { ok: true, gone: true } : { ok: false, error: 'ROOM_NOT_FOUND' };
  }
  const room = roomStub(env, code);
  if (path === '/join') return room.join(body.name, !!body.screen, body.face);
  if (path === '/claim') return room.claim(body);
  if (path === '/act') return room.act(pid, key, body.action, body.payload);
  if (path === '/poll') return room.poll(pid, key, body.v);
  return room.leave(pid, key);
}

const API = new Set(['/create', '/join', '/claim', '/act', '/poll', '/leave']);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (url.pathname === '/ws') {
      if (!wsAllowed(request)) return new Response('busy', { status: 429 });
      const code = cleanCode(url.searchParams.get('code'));
      if (!CODE_PATTERN.test(code)) return new Response('bad room code', { status: 400 });
      return roomStub(env, code).fetch(request);
    }

    // دندنها: a round's song, streamed by its opaque token (songResponse above).
    if (url.pathname.startsWith('/song/')) return songResponse(env, request, url);

    if (API.has(url.pathname)) {
      if (request.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
      let body;
      try {
        const text = await request.text();
        if (text.length > MAX_BODY) throw new Error('too big');
        body = JSON.parse(text || '{}') || {};
      } catch (e) {
        return json({ ok: false, error: 'bad request' }, 400);
      }
      if (url.pathname === '/create' && !createAllowed(request)) {
        return json({ ok: false, error: 'فتحت غرف كتير في وقت قصير، استنى شوية وجرب تاني' }, 429);
      }
      // «ده أنا»: asking for a seat counts as a join; coming back for the answer doesn't.
      if ((url.pathname === '/join' || (url.pathname === '/claim' && !body.claim)) && !joinAllowed(request)) {
        return json({ ok: false, error: 'جرّبت أكواد كتير، استنى شوية وجرب تاني' }, 429);
      }
      try {
        const res = await handle(env, url.pathname, body);
        const refused = res && (res.gone || res.kicked || res.error === 'ROOM_NOT_FOUND' || res.error === 'NOT_IN_ROOM');
        if (refused && url.pathname !== '/create' && url.pathname !== '/join' && !refusedAllowed(request)) {
          return json({ ok: false, error: 'جرّبت أكواد كتير، استنى شوية وجرب تاني' }, 429);
        }
        return json(res);
      } catch (err) {
        console.error(url.pathname, err && err.stack || err);
        return json({ ok: false, error: 'مش قادرين نوصل للسيرفر، جرّب تاني' }, 500);
      }
    }

    if (PACK_API.has(url.pathname)) {
      if (request.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
      let body;
      try {
        const text = await request.text();
        if (text.length > MAX_BODY) throw new Error('too big');
        body = JSON.parse(text || '{}') || {};
      } catch (e) {
        return json({ ok: false, error: 'too_big' }, 400);
      }
      try {
        return json(await handlePack(env, request, url.pathname, body));
      } catch (err) {
        console.error(url.pathname, err && err.stack || err);
        return json({ ok: false, error: 'server' }, 500);
      }
    }

    if (MOVE_API.has(url.pathname)) {
      if (request.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
      // Over the cap before it is read: the length the phone declared, then what came.
      if (Number(request.headers.get('content-length') || 0) > MOVE_MAX_BYTES + 4096) return json({ ok: false, error: 'too_big' }, 413);
      let body;
      try {
        // Read with a running count: a body with no Content-Length stops at the cap, not after it (audit 7 Oct 2026, S5).
        const text = await readCapped(request, MOVE_MAX_BYTES + 4096);
        if (text === null) return json({ ok: false, error: 'too_big' }, 413);
        body = JSON.parse(text || '{}') || {};
      } catch (e) {
        return json({ ok: false, error: 'bad' }, 400);
      }
      try {
        return json(await handleMove(env, request, url.pathname, body));
      } catch (err) {
        console.error(url.pathname, 'failed');   // never the body: it is someone's data
        return json({ ok: false, error: 'server' }, 500);
      }
    }

    if (CREW_API.has(url.pathname)) {
      if (request.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
      let body;
      try {
        const text = await request.text();
        if (text.length > 16 * 1024) throw new Error('too big');
        body = JSON.parse(text || '{}') || {};
      } catch (e) {
        return json({ ok: false, error: 'bad request' }, 400);
      }
      if (((url.pathname === '/crew/create' || url.pathname === '/crew/join') && !crewAllowed(request)) ||
          (url.pathname === '/crew/peek' && !crewPeekAllowed(request)) ||
          ((url.pathname === '/crew/get' || url.pathname === '/crew/act') && !crewUseAllowed(request))) {
        return json({ ok: false, error: 'حاولت كتير في وقت قصير، استنى شوية وجرب تاني' }, 429);
      }
      try {
        return json(await handleCrew(env, url.pathname, body));
      } catch (err) {
        console.error(url.pathname, err && err.stack || err);
        return json({ ok: false, error: 'مش قادرين نوصل للسيرفر، جرّب تاني' }, 500);
      }
    }

    if (url.pathname === '/live') {
      const now = Date.now();
      if (!liveCache || now - liveCache.at > LIVE_CACHE_MS) {
        try {
          const counts = await env.LIVE.get(env.LIVE.idFromName('live')).read();
          // `top`: the game most are playing right now, { game, players } (1275), or null.
          liveCache = { at: now, body: { ok: true, players: counts.players, rooms: counts.rooms, top: counts.top || null } };
        } catch (err) {
          console.error('/live', err && err.stack || err);
          return json({ ok: false, error: 'unavailable' }, 503);
        }
      }
      return json(liveCache.body);
    }

    // A game started on one phone: its id and the month, no name, no address kept.
    if (url.pathname === '/count') {
      if (request.method !== 'POST') return json({ ok: false }, 405);
      try {
        const text = await request.text();
        const body = JSON.parse(text.length < 200 ? text : '{}') || {};
        const game = String(body.game || '');
        // Only a game the app has (APP_GAME_IDS, Games.js): the log keeps what it has once full, so a made-up id is never kept.
        if (APP_GAME_IDS.indexOf(game) !== -1 && countAllowed(request)) {
          await env.WORDS.get(env.WORDS.idFromName('plays'))
            .add([{ lang: 'device', cat: new Date().toISOString().slice(0, 7), word: game, keep: true }]);
        }
      } catch (err) { /* a count is never worth an error */ }
      return json({ ok: true });
    }

    // «في غلطة؟»: a question, a riddle or a card a player says is wrong. The game,
    // the language and the item's text; no name, no address kept.
    if (url.pathname === '/report') {
      if (request.method !== 'POST') return json({ ok: false }, 405);
      try {
        const text = await request.text();
        const body = JSON.parse(text.length < 2000 ? text : '{}') || {};
        const game = String(body.game || '');
        const item = String(body.text || '').trim();
        const lang = body.lang === 'en' ? 'en' : 'ar';
        if (APP_REPORT_IDS.indexOf(game) !== -1 && item && reportAllowed(request)) {
          await env.WORDS.get(env.WORDS.idFromName('reports')).add([{ lang, cat: game, word: item, long: true, keep: true }]);
        }
      } catch (err) { /* a report is never worth an error */ }
      return json({ ok: true });
    }

    // العرّاف lost: «كنت بتفكر في مين؟» - the name the player typed, the answers they gave and
    // the oracle's guesses, for the owner to add (npm run oracle:misses). No player name, no
    // address kept; rate-limited like the reports; nothing of it reaches any other phone.
    if (url.pathname === '/oracle-miss') {
      if (request.method !== 'POST') return json({ ok: false }, 405);
      try {
        const text = await request.text();
        const body = JSON.parse(text.length < 3000 ? text : '{}') || {};
        const miss = oracleMissOf(body);
        if (miss && missAllowed(request)) {
          await env.WORDS.get(env.WORDS.idFromName('oracle')).add([{ lang: miss.lang, cat: miss.name, word: miss.word, xl: true, keep: true }]);
        }
      } catch (err) { /* a miss is never worth an error */ }
      return json({ ok: true });
    }
    // What /oracle-miss kept, for the owner; DELETE empties it once read.
    if (url.pathname === '/oracle-misses') {
      const auth = request.headers.get('Authorization') || '';
      if (!env.ADMIN_KEY || auth !== `Bearer ${env.ADMIN_KEY}`) return new Response('not found', { status: 404 });
      try {
        const log = env.WORDS.get(env.WORDS.idFromName('oracle'));
        if (request.method === 'DELETE') { await log.clear(); return json({ ok: true }); }
        if (request.method !== 'GET') return new Response('not found', { status: 404 });
        const list = await log.list();
        list.sort((a, b) => b.n - a.n);
        return json(list);
      } catch (err) {
        return json({ ok: false, error: 'unavailable' }, 500);
      }
    }

    // An error on a player's phone (JS_Core.html's reporter): no name, no room code, no
    // address kept - the build, the screen, the message and where in the page, and the
    // kind of device. Answered 204 whatever happens: a report is never worth an error.
    if (url.pathname === '/err') {
      if (request.method !== 'POST') return json({ ok: false }, 405);
      try {
        const text = await request.text();
        const body = JSON.parse(text.length < 2000 ? text : '{}') || {};
        const entry = errEntry(body, request.headers.get('User-Agent'));
        if (entry && errAllowed(request)) {
          await env.WORDS.get(env.WORDS.idFromName('errors')).add([entry]);
        }
      } catch (err) { /* never an error about an error */ }
      return new Response(null, { status: 204, headers: CORS });
    }

    // What /err kept, for the owner (npm run errors); DELETE empties it once read.
    if (url.pathname === '/errors') {
      const auth = request.headers.get('Authorization') || '';
      if (!env.ADMIN_KEY || auth !== `Bearer ${env.ADMIN_KEY}`) return new Response('not found', { status: 404 });
      try {
        const log = env.WORDS.get(env.WORDS.idFromName('errors'));
        if (request.method === 'DELETE') { await log.clear(); return json({ ok: true }); }
        if (request.method !== 'GET') return new Response('not found', { status: 404 });
        const list = await log.list();
        list.sort((a, b) => b.n - a.n);
        return json(list);
      } catch (err) {
        return json({ ok: false, error: 'unavailable' }, 500);
      }
    }

    // The «في غلطة؟» log stops taking new texts once full: DELETE empties it once read.
    if (url.pathname === '/reports' && request.method === 'DELETE') {
      const auth = request.headers.get('Authorization') || '';
      if (!env.ADMIN_KEY || auth !== `Bearer ${env.ADMIN_KEY}`) return new Response('not found', { status: 404 });
      try {
        await env.WORDS.get(env.WORDS.idFromName('reports')).clear();
        return json({ ok: true });
      } catch (err) {
        return json({ ok: false, error: 'unavailable' }, 500);
      }
    }

    if (url.pathname === '/plays' || url.pathname === '/reports') {
      if (request.method !== 'GET') return new Response('not found', { status: 404 });
      const auth = request.headers.get('Authorization') || '';
      if (!env.ADMIN_KEY || auth !== `Bearer ${env.ADMIN_KEY}`) return new Response('not found', { status: 404 });
      try {
        const list = await env.WORDS.get(env.WORDS.idFromName(url.pathname.slice(1))).list();
        list.sort((a, b) => b.n - a.n);
        return json(list);
      } catch (err) {
        return json({ ok: false, error: 'unavailable' }, 500);
      }
    }

    if (url.pathname === '/stop-words') {
      if (request.method !== 'GET') return new Response('not found', { status: 404 });
      const auth = request.headers.get('Authorization') || '';
      const adminKey = env.ADMIN_KEY;
      if (!adminKey || auth !== `Bearer ${adminKey}`) return new Response('not found', { status: 404 });
      try {
        const list = await env.WORDS.get(env.WORDS.idFromName('stop')).list();
        list.sort((a, b) => b.n - a.n);
        return json(list);
      } catch (err) {
        console.error('/stop-words', (err && err.stack) || err);
        return json({ ok: false, error: 'unavailable' }, 500);
      }
    }

    if (url.pathname === '/test') {
      return new Response(TEST_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    // `rules`: the fingerprint of the rules this server was built from (fingerprint.mjs).
    if (url.pathname === '/health') return json({ ok: true, rules: RULES_HASH });

    return new Response('not found', { status: 404 });
  }
};
