/* ============================================================================
   ONE SETS, EVERYONE SOLVES — the engine (rooms)
   ----------------------------------------------------------------------------
   Bundled into the Worker after RoomGames.js, whose helpers it uses (addScore,
   scoreboardOf, nextPrompt, staleTap, guessVerdict). The four games' own rules
   are SolveGames.js, shared with the page.

   The owner's decisions (23 Sep 2026, asked one by one): المشنقة's room way
   made reusable. A setter writes or picks a secret, and every other phone
   solves it on its own board - nobody sees anyone else's guesses, only how far
   each one is - and the setter moves round the table; or a race on the app's
   pick, with nobody setting. A lobby choice, "one sets, the rest solve" by
   default. Scoring as in المشنقة's race, in both ways: a solve is 10 plus a
   bonus by the order the solves came in (+5, +4 ... +1); the setter takes 5
   for every player who didn't solve it; on the board, fewer tries break a tie
   (the tries it took to get the ones a player got). 3, 5 or 10 secrets a
   game; a clock off by default; the host can move on from a quiet setter; a
   setter who leaves before setting hands it on; fewer than two ends the game;
   latecomers watch until the next secret.

   A game on the engine is a plug-in in SOLVE_KINDS: its lobby options, what a
   setter may send (`check`), the race's pick (`deal`), what the table may see
   of the secret (`pub`), a board, one guess on it (`guess`: 'won', 'miss' or
   '' for nothing), how many tries, the board as its own phone sees it
   (`view`), what the table may see of a board besides its tries (`progress`),
   and what is shown at the end (`reveal`, and `mine` for the setter's phone).
   The engine does the rest: the order, the clock, the points, leaving.

   What is hidden: the secret (room._solve.secret) until the round is scored,
   and every board (room._solve.boards), which reaches its own phone only
   (room.secrets[pid].board); the setter's phone gets the secret. `shared`
   carries only what the table may see: the public part (`pub`: a word's
   length, the range, the flag in the flag way, the emoji clue) and each
   board's tries, state and order - and for خمن الكلمة the colours of each row
   without its letters, for خمّن الدولة the closest a player has come and its wrong guesses' pins, once the round is over.

   سباق ألغاز (the owner, 26 Sep 2026) rides on the same engine: the ten solo
   puzzles as a race, always the app's pick (never a setter), a fixed clock
   (SV_RACE_CLOCKS), one action `move` a board plays with, «استسلم» (giveUp),
   and a second ending, Fast 3. Their plug-ins are RoomRace.js (each game's
   rules in its own shared file: Sudoku.js, Queens.js…); a race kind carries
   `race: true` and `score` (a rank among the finished: most right first for
   the quiz games, the order of finishing otherwise), and its progress holds
   `total` (the words, cells or questions the table's bar counts to).

   shared:
     solve     the game on the engine: 'wordle' | 'guessnum' | 'flags' | 'emoji', or a race kind (SV_RACE_IDS)
     race      true for سباق ألغاز
     startAt   when the round's puzzle was dealt (the seconds a solve took)
     closeAt   Fast 3: the moment the round closes, set when the third finishes
     phase     'setting' | 'solving' | 'result' | 'gameover'
     settings  { mode: 'setter' | 'race', rounds, clock, lang, ...the game's }
     round · rounds · order · setterAt · setter · setterName
     pub       what everyone may see of the secret · maxTries
     progress  { pid: { n, state, at, ...the game's } } · solved [pid, …] in order
     endsAt    the clock
     result    { reveal, setter, setterName, setterPts, rows: [{ id, name, state, n, pts }] }
     scores · tries (per player, on the secrets they got) · board (best first, fewer tries on a tie)
     hardest   at game over (one sets): «أصعب لغز الليلة» - the secret that took the most tries
               { round, setter, setterName, reveal, avg, solved, of } (svHardestNote, svCrownHardest);
               kept in room._svHardest until then, so no past secret sits in shared mid-game
   ========================================================================= */
// The phone shows «الوقت خلص» at its own 0 (svShowTimeUp, JS_RoomSolve.html); this is only the wait for a guess in flight.
const SV_GRACE_MS = 1200;  // 1500 -> 500 (the owner, 8 Oct 2026: felt slow) -> 1200 (the owner, Dec 2026: a guess on a slow network needs a round trip)
const SV_SOLVE_POINTS = 10;
const SV_SPEED_BONUS = [5, 4, 3, 2, 1];
const SV_SETTER_POINTS = 5;

const svPick = (list, v, w, dflt) => (list.indexOf(Number(v)) !== -1 ? Number(v) : (list.indexOf(Number(w)) !== -1 ? Number(w) : dflt));
const svPickStr = (list, v, w, dflt) => (list.indexOf(v) !== -1 ? v : (list.indexOf(w) !== -1 ? w : dflt));

/* --- the four games ------------------------------------------------------------- */

const SOLVE_KINDS = {
  wordle: {
    options: (p, was) => ({ len: svPick(SV_WORDLE_LENGTHS, p.len, was.len, 5) }),
    check(p) {
      const problem = svWordleProblem(p.word);
      if (problem) throw new Error(problem === 'length' ? 'الكلمة من 5 لـ 8 حروف' : 'اكتب كلمة بحروف لغة واحدة، من غير أرقام');
      const w = svWordleFold(p.word);
      const alpha = svWordleAlpha(w);
      return { w: w, show: alpha === 'en' ? w : svClean(p.word).replace(/ /g, ''), alpha: alpha };
    },
    deal(room, st) {
      const list = ((WORDLE_DB[st.lang] || WORDLE_DB.ar)[st.len]) || WORDLE_DB[st.lang][5];
      const pick = nextPrompt(room, list, 'solve_wordle_' + st.lang + '_' + st.len);
      const w = svWordleFold(pick);
      return { w: w, show: st.lang === 'en' ? w : pick, alpha: svWordleAlpha(w) || st.lang };
    },
    pub: (x) => ({ len: Array.from(x.w).length, alpha: x.alpha }),
    board: () => ({ g: [] }),
    tries: (x) => svWordleTries(Array.from(x.w).length),
    guess(b, x, p) {
      const g = svWordleFold(p.text);
      if (Array.from(g).length !== Array.from(x.w).length) throw new Error('الكلمة ' + Array.from(x.w).length + ' حروف');
      if (svWordleAlpha(g) !== x.alpha) throw new Error('حروف من الكيبورد بس');
      if (b.g.some(r => r.w === g)) return '';
      b.g.push({ w: g, c: svWordleColours(g, x.w) });
      return g === x.w ? 'won' : 'miss';
    },
    view: (b) => ({ g: b.g.map(r => ({ w: r.w, c: r.c })) }),
    // The colours of each row, never its letters: a Wordle grid as it is shared.
    progress: (b) => ({ rows: b.g.map(r => r.c) }),
    reveal: (x) => ({ word: x.show }),
    mine: (x) => ({ word: x.show })
  },

  guessnum: {
    options: (p, was) => ({ max: svPick(SV_NUM_RANGES, p.max, was.max, 100) }),
    check(p, st) {
      const n = Number(p.n);
      if (svNumProblem(n, st.max)) throw new Error('اختار رقم من 1 لـ ' + st.max);
      return { n: n };
    },
    deal: (room, st) => ({ n: 1 + Math.floor(Math.random() * st.max) }),
    pub: (x, st) => ({ max: st.max }),
    board: (x, st) => ({ g: [], lo: 1, hi: st.max }),
    tries: (x, st) => svNumTries(st.max),
    guess(b, x, p, st) {
      const n = Number(p.n);
      if (svNumProblem(n, st.max)) throw new Error('رقم من 1 لـ ' + st.max);
      if (b.g.some(r => r.n === n)) return '';
      const v = svNumVerdict(n, x.n);
      b.g.push({ n: n, v: v });
      if (v === 'higher') b.lo = Math.max(b.lo, n + 1);
      if (v === 'lower') b.hi = Math.min(b.hi, n - 1);
      return v === 'right' ? 'won' : 'miss';
    },
    // Where a board has narrowed the number to is its own: shown to another
    // solver, a range would give the number away.
    view: (b) => ({ g: b.g.map(r => ({ n: r.n, v: r.v })), lo: b.lo, hi: b.hi }),
    progress: () => ({}),
    reveal: (x) => ({ n: x.n }),
    mine: (x) => ({ n: x.n })
  },

  flags: {
    options: (p, was) => ({ clue: svPickStr(SV_FLAG_WAYS, p.clue, was.clue, 'flag'), level: svPickStr(SV_FLAG_LEVELS, p.level, was.level, 'easy') }),
    check(p) {
      const c = flagCountry(String(p.code || '').toUpperCase());
      if (!c) throw new Error('اختار دولة من القايمة');
      return { code: c.code };
    },
    deal: (room, st) => ({ code: nextPrompt(room, svCountryPool(st.level), 'solve_flags_' + st.level).code }),
    // The flag is the clue itself in the flag way; by distance nothing is shown.
    pub: (x, st) => (st.clue === 'flag' ? { clue: 'flag', flag: flagEmoji(x.code) } : { clue: 'far' }),
    board: () => ({ g: [] }),
    tries: (x, st) => FLAG_MODES[st.clue].guesses,
    guess(b, x, p) {
      const guess = flagCountry(String(p.code || '').toUpperCase());
      if (!guess) throw new Error('اختار دولة من القايمة');
      if (b.g.some(r => r.code === guess.code)) return '';
      const target = flagCountry(x.code);
      const right = guess.code === x.code;
      const km = right ? 0 : flagsDistance(guess, target);
      b.g.push({ code: guess.code, km: km, deg: right ? 0 : Math.round(flagsBearing(guess, target)), p: right ? 100 : flagsProximity(km) });
      return right ? 'won' : 'miss';
    },
    view(b, x, st) {
      const at = svFlagHintsAt(st.clue);
      const misses = b.g.filter(r => r.code !== x.code).length;
      const target = flagCountry(x.code);
      const hints = {};
      if (b.state === 'play' && misses >= at.cont) hints.cont = target.cont;
      if (b.state === 'play' && misses >= at.letter) hints.letter = svCountryLetter(target, st.lang);
      return { g: b.g.map(r => ({ code: r.code, km: r.km, deg: r.deg, p: r.p })), hints: hints };
    },
    // While the round is played the table sees the tries only (the owner, 2 Oct 2026: the TV must not
    // show anyone's guesses mid-round). Once it is over: the closest a player came, as a share, and the
    // pins of their wrong guesses for the TV's map (idea 450), which drop onto it together - a country
    // and how warm it is in the map's five steps, never the kilometres, and never the right guess.
    progress: (b, x, st, over) => (over ? {
      best: b.g.reduce((m, r) => Math.max(m, r.p), 0),
      pins: b.g.filter(r => r.code !== x.code).map(r => ({ c: r.code, s: flagsStep(r.km) }))
    } : {}),
    reveal: (x) => ({ code: x.code }),
    mine: (x) => ({ code: x.code })
  },

  emoji: {
    options: () => ({}),
    check(p) {
      const kind = SV_EMOJI_KINDS.indexOf(p.kind) !== -1 ? p.kind : 'thing';
      const ap = svEmojiAnswerProblem(p.answer);
      if (ap) throw new Error(ap === 'long' ? 'الإجابة لحد 8 كلمات' : ap === 'short' ? 'الإجابة حرفين على الأقل' : 'اكتب الإجابة');
      const cp = svEmojiClueProblem(p.clue, p.answer);
      if (cp) throw new Error(cp === 'spells' ? 'الإيموجي بيتهجّى الإجابة' : (cp === 'letters' ? 'الفزورة إيموجي بس، من غير حروف' : 'اكتب الفزورة بالإيموجي'));
      return { a: svClean(p.answer), alt: [], e: String(p.clue).trim(), k: kind };
    },
    // The race deals the app's riddles, sharing the quiz's memory of what was dealt.
    deal(room, st) {
      const bank = EMOJI_RIDDLES[st.lang] || EMOJI_RIDDLES.ar;
      const r = nextPrompt(room, bank, 'emoji_' + st.lang);
      return { a: r.a, alt: r.alt || [], e: r.e, c: r.c };
    },
    pub: (x) => ({ e: x.e, k: x.k || '', c: x.c || '' }),
    board: () => ({ g: [] }),
    tries: () => SV_EMOJI_TRIES,
    guess(b, x, p, st) {
      const text = svClean(p.text).slice(0, SV_EMOJI_GUESS_MAX);
      if (!text) return '';
      if (b.g.some(r => normaliseClue(r.t) === normaliseClue(text))) return '';
      // The race's riddle is judged against its own bank (a guess naming another riddle is never right by the lenient rules).
      const bank = x.c ? (EMOJI_RIDDLES[st.lang] || EMOJI_RIDDLES.ar) : null;
      const v = guessVerdict(text, [x.a].concat(x.alt || []), bank);
      b.g.push({ t: text, v: v === 'right' ? 'right' : (v === 'close' ? 'close' : '') });
      return v === 'right' ? 'won' : 'miss';
    },
    view: (b) => ({ g: b.g.map(r => ({ t: r.t, v: r.v })) }),
    progress: () => ({}),
    reveal: (x) => ({ a: x.a, e: x.e }),
    mine: (x) => ({ a: x.a, e: x.e })
  }
};

/* --- the engine ------------------------------------------------------------------- */

/** The game a room plays on the engine, or '' (the emoji quiz is not on it). */
const svKindOf = (room) => ((room && room.shared && SOLVE_KINDS[room.shared.solve]) ? room.shared.solve : '');

/**
 * فوازير إيموجي plays three ways in a room: a player writes the riddle and the
 * app's riddles as a race are the engine's, the old quiz (the table sees every
 * wrong guess) is quizAction's. A start says which; after that the room does.
 */
const svEmojiOnEngine = (room, action, payload) => (action === 'start'
  ? !!payload && (payload.way === 'setter' || payload.way === 'race')
  : !!svKindOf(room));

const svOptions = (kind, payload, prev, room) => {
  const p = payload || {};
  const was = prev || {};
  const asked = p.mode || p.way;
  if (SOLVE_KINDS[kind].race) {
    // A race: the app's pick every time, the clock fixed per game (never a setting), 3 or 5 rounds.
    return Object.assign({
      mode: 'race',
      rounds: svPick(SV_RACE_ROUNDS, p.rounds, was.rounds, 3),
      clock: SV_RACE_CLOCKS[kind] || 120,
      // 1185 (the owner, 7 Oct 2026): the last round's points count double - a lobby switch, on by default
      // (a phone that doesn't send it, or sends anything but false, keeps it on).
      double: p.double === false ? false : (p.double === true ? true : was.double !== false),
      lang: p.lang === 'en' ? 'en' : (p.lang === 'ar' ? 'ar' : (was.lang === 'en' ? 'en' : 'ar'))
    }, SOLVE_KINDS[kind].options(p, was, room));
  }
  return Object.assign({
    mode: asked === 'race' || asked === 'setter' ? asked : (was.mode === 'race' ? 'race' : 'setter'),
    rounds: svPick(SV_ROUNDS, p.rounds, was.rounds, 5),
    clock: svPick(SV_CLOCKS[kind], p.clock, was.clock, 0),
    lang: p.lang === 'en' ? 'en' : (p.lang === 'ar' ? 'ar' : (was.lang === 'en' ? 'en' : 'ar'))
  }, SOLVE_KINDS[kind].options(p, was));
};

const svHere = (room) => room.players.map(p => p.id);
/** Who solves this secret: everyone at the table but the setter. */
const svSolvers = (room) => svHere(room).filter(id => id !== room.shared.setter);

/** Each board to its own phone; the secret to the setter's. */
const svWriteSecrets = (room) => {
  const s = room.shared;
  const h = room._solve || {};
  room.secrets = {};
  if (s.phase === 'setting' || !h.secret) return;
  const K = SOLVE_KINDS[s.solve];
  Object.keys(h.boards || {}).forEach(pid => {
    const b = h.boards[pid];
    room.secrets[pid] = { board: K.view(b, h.secret, s.settings, s.phase !== 'solving'), state: b.state, n: b.n };
    // «استسلم»: its own phone says «استسلمت», not «خسرت» (the table sees it only on the result).
    if (b.gave) room.secrets[pid].gave = true;
  });
  if (s.setter && s.phase === 'solving') room.secrets[s.setter] = { mine: K.mine(h.secret, s.settings) };
};

/** What the table sees of one board: its tries, its state, its place, and whatever the game adds. */
const svProgressOf = (room, b, at, over) => {
  const s = room.shared;
  const out = Object.assign({ n: b.n, state: b.state, at: at }, SOLVE_KINDS[s.solve].progress(b, room._solve.secret, s.settings, !!over));
  if (s.race && b.state !== 'play') out.secs = svSecs(room, b);
  if (b.timeUp) out.timeUp = true;
  return out;
};

/** The secret is set: every solver gets a board, the clock starts. */
const svBegin = (room, secret) => {
  const s = room.shared;
  const K = SOLVE_KINDS[s.solve];
  room._solve = { secret: secret, boards: {} };
  s.progress = {};
  s.solved = [];
  svSolvers(room).forEach(pid => {
    room._solve.boards[pid] = Object.assign({ n: 0, state: 'play' }, K.board(secret, s.settings));
    s.progress[pid] = svProgressOf(room, room._solve.boards[pid], null);
  });
  s.pub = K.pub(secret, s.settings);
  s.maxTries = K.tries(secret, s.settings);
  s.phase = 'solving';
  s.roster = svHere(room);
  s.startAt = Date.now();
  s.closeAt = null;
  s.endsAt = s.settings.clock ? Date.now() + s.settings.clock * 1000 : null;
  svWriteSecrets(room);
};

/** The seconds a finished board took, from the deal to its last move. */
const svSecs = (room, b) => Math.max(0, Math.round(((b.at || Date.now()) - (room.shared.startAt || b.at || Date.now())) / 1000));

/**
 * Fast 3 (the owner, 26 Sep 2026): the third to finish closes the round ten
 * seconds later - whoever finishes inside them still scores a little.
 */
const svRaceCheckClose = (room) => {
  const s = room.shared;
  if (!s.race || s.settings.finish !== 'fast3' || s.closeAt || (s.solved || []).length < SV_RACE_POINTS.length) return;
  s.closeAt = Date.now() + SV_RACE_GRACE_MS;
  s.endsAt = s.endsAt ? Math.min(s.endsAt, s.closeAt) : s.closeAt;
};

/**
 * A race's finished boards ranked: by the game's own score (most right first in
 * the quiz games) and then the order they finished in - which for every other
 * game is the whole ranking. In Fast 3 the first three to finish are the podium
 * whatever the score: they are ranked by score among themselves, and whoever
 * finished in the grace comes after them (by score, then order) - a later,
 * better score never takes a 10 / 7 / 5 place.
 */
const svRaceRank = (room) => {
  const s = room.shared;
  const h = room._solve || { boards: {} };
  const K = SOLVE_KINDS[s.solve];
  const top = s.settings && s.settings.finish === 'fast3' ? SV_RACE_POINTS.length : Infinity;
  // The grace is read from the place each board finished in (b.svPlace, stamped at the solve), not
  // from its place in s.solved: a podium finisher who leaves must not lift a grace finisher onto it.
  return (s.solved || []).filter(pid => h.boards[pid] && h.boards[pid].state === 'won')
    .map((pid, at) => {
      const place = typeof h.boards[pid].svPlace === 'number' ? h.boards[pid].svPlace : at;
      return { pid: pid, at: at, grace: place >= top ? 1 : 0, score: K.score ? K.score(h.boards[pid], h.secret, s.settings) : 0 };
    })
    .sort((a, b) => a.grace - b.grace || b.score - a.score || a.at - b.at)
    .map(r => ({ pid: r.pid, at: r.at, score: r.score, grace: !!r.grace }));
};

/** The setter of this secret: the next in the order who is still here (latecomers join the end). */
const svNextSetter = (room) => {
  const s = room.shared;
  const here = svHere(room);
  s.order = (s.order || []).filter(id => here.indexOf(id) !== -1);
  here.forEach(id => { if (s.order.indexOf(id) === -1) s.order.push(id); });
  if (!s.order.length) return null;
  s.setterAt = ((typeof s.setterAt === 'number' ? s.setterAt : -1) + 1) % s.order.length;
  return s.order[s.setterAt];
};

/** A new secret: a setter to set it, or the app's for the race. */
const svDeal = (room) => {
  const s = room.shared;
  s.result = null;
  s.progress = {};
  s.solved = [];
  s.endsAt = null;
  s.pub = null;
  s.maxTries = 0;
  room._solve = { secret: null, boards: {} };
  // «خماسي السهرة»: this round's puzzle from the line-up, on its own clock (RoomRace.js).
  if (s.race && typeof svRaceRoundKind === 'function') svRaceRoundKind(room);
  if (s.settings.mode === 'race') {
    s.setter = null;
    s.setterName = '';
    svBegin(room, SOLVE_KINDS[s.solve].deal(room, s.settings));
    return;
  }
  s.setter = svNextSetter(room);
  s.setterName = roomPlayerName(room, s.setter);
  s.phase = 'setting';
  s.roster = svHere(room);
  room.secrets = {};
};

/** Every solver still here is done: solved it, or out of tries. */
const svAllDone = (room) => {
  const s = room.shared;
  const here = svHere(room);
  return Object.keys(s.progress || {}).filter(id => here.indexOf(id) !== -1).every(id => s.progress[id].state !== 'play');
};

/**
 * The board of the game: points, best first; on a tie, more rounds solved first (the seconds
 * and tries are summed over the solves only, so fewer solves would otherwise win the tie), then
 * fewer tries - or, in a race, fewer seconds (the owner, 26 Sep 2026).
 */
const svBoard = (room) => {
  const s = room.shared;
  const tries = s.tries || {};
  const solves = s.solves || {};
  if (s.race) {
    const secs = s.secs || {};
    return scoreboardOf(room).map(r => Object.assign(r, { secs: secs[r.id] || 0, solves: solves[r.id] || 0 }))
      .sort((a, b) => b.score - a.score || b.solves - a.solves || a.secs - b.secs);
  }
  return scoreboardOf(room).map(r => Object.assign(r, { tries: tries[r.id] || 0, solves: solves[r.id] || 0 }))
    .sort((a, b) => b.score - a.score || b.solves - a.solves || a.tries - b.tries);
};

/** The round ends: whoever is still solving has failed, and the points go on the board. */
const svEndRound = (room) => {
  const s = room.shared;
  const h = room._solve || { boards: {} };
  if (s.phase !== 'solving') return;
  const K = SOLVE_KINDS[s.solve];
  const here = svHere(room);
  const rows = [];
  let failed = 0;
  s.tries = s.tries || {};
  s.secs = s.secs || {};
  s.solves = s.solves || {};
  // A race: the finished ranked (svRaceRank); Fast 3 pays the first three 10 / 7 / 5 and the
  // grace's finishers 2, «الكل يخلّص» the engine's 10 + the order's bonus.
  const ranks = {};
  if (s.race) svRaceRank(room).forEach((r, i) => { ranks[r.pid] = { at: i, score: r.score, grace: r.grace }; });
  // 1185: the race's last round counts double (svRaceDouble).
  const mult = svRaceDouble(s) ? 2 : 1;
  Object.keys(h.boards).forEach(pid => {
    const b = h.boards[pid];
    // Still solving when the round closed: out of time (⏳), not beaten (💀).
    if (b.state === 'play') { b.state = 'lost'; b.timeUp = true; b.at = Date.now(); }
    const at = s.race ? (ranks[pid] ? ranks[pid].at : -1) : s.solved.indexOf(pid);
    let pts = 0;
    if (b.state === 'won') {
      if (s.race && s.settings.finish === 'fast3') pts = ranks[pid] && !ranks[pid].grace && at < SV_RACE_POINTS.length ? SV_RACE_POINTS[at] : SV_RACE_GRACE_POINTS;
      else pts = SV_SOLVE_POINTS + (at !== -1 ? (SV_SPEED_BONUS[at] || 0) : 0);
      pts *= mult;
      s.tries[pid] = (s.tries[pid] || 0) + b.n;
      s.solves[pid] = (s.solves[pid] || 0) + 1;
      if (s.race) s.secs[pid] = (s.secs[pid] || 0) + svSecs(room, b);
    } else if (here.indexOf(pid) !== -1) {
      failed++;
    }
    if (pts) addScore(room, pid, pts);
    s.progress[pid] = svProgressOf(room, b, at === -1 ? null : at, true);
    if (here.indexOf(pid) !== -1) {
      const row = { id: pid, name: roomPlayerName(room, pid), state: b.state, n: b.n, pts: pts };
      if (s.race) { row.secs = svSecs(room, b); row.score = ranks[pid] ? ranks[pid].score : 0; row.gave = !!b.gave; row.timeUp = !!b.timeUp; }
      rows.push(row);
    }
  });
  let setterPts = 0;
  if (s.settings.mode !== 'race' && s.setter && here.indexOf(s.setter) !== -1) {
    setterPts = failed * SV_SETTER_POINTS;
    if (setterPts) addScore(room, s.setter, setterPts);
  }
  if (s.settings.mode !== 'race' && s.setter) svHardestNote(room, K);
  rows.sort((a, b) => b.pts - a.pts || (s.race ? (b.score || 0) - (a.score || 0) || (a.secs || 0) - (b.secs || 0) : a.n - b.n));
  s.result = { reveal: K.reveal(h.secret, s.settings), setter: s.setter || null, setterName: s.setterName || '', setterPts: setterPts, rows: rows };
  if (mult > 1) s.result.double = true;
  s.endsAt = null;
  s.board = svBoard(room);
  s.phase = s.round >= s.rounds ? 'gameover' : 'result';
  room.phase = s.phase === 'gameover' ? 'gameover' : 'play';
  if (s.phase === 'gameover') svCrownHardest(room);
  svWriteSecrets(room);
};

/**
 * «أصعب لغز الليلة» (1193, the owner's picks of 7 Oct 2026): each set secret, once its round is
 * scored, is weighed by the tries its solvers spent - a board that never got it counts the game's
 * most tries and one more - and the hardest so far is kept (a tie goes to fewer solved, then the
 * earlier one). Rounds the app dealt (the race) have no setter and are never weighed.
 */
const svHardestNote = (room, K) => {
  const s = room.shared;
  const h = room._solve || { boards: {} };
  const ids = Object.keys(h.boards || {});
  if (!ids.length || !h.secret) return;
  const max = K.tries(h.secret, s.settings) || 0;
  let sum = 0, solved = 0;
  ids.forEach(pid => { const b = h.boards[pid]; if (b.state === 'won') { solved++; sum += b.n; } else sum += Math.max(b.n, max) + 1; });
  const avg = Math.round(sum / ids.length * 10) / 10;
  const was = room._svHardest;
  if (was && (was.avg > avg || (was.avg === avg && was.solved / was.of <= solved / ids.length))) return;
  room._svHardest = { round: s.round, setter: s.setter, setterName: s.setterName || roomPlayerName(room, s.setter), reveal: K.reveal(h.secret, s.settings), avg: avg, solved: solved, of: ids.length };
};

/** At game over: the hardest secret goes on the table, to be crowned and shown again. */
const svCrownHardest = (room) => {
  if (room._svHardest && room.shared) room.shared.hardest = room._svHardest;
};

/** 1185: a race's last round, when the lobby's «الجولة الأخيرة بالدبل» is on (the points ×2). */
const svRaceDouble = (s) => !!(s && s.race && s.settings && s.settings.double !== false && s.rounds > 1 && s.round >= s.rounds);

/** Fewer than two: nobody to solve, or nobody to set for. */
const svTooFew = (room) => room.players.length < 2;

const svNewGame = (room, playerId, kind, payload, again) => {
  requireHost(room, playerId);
  if (svTooFew(room)) throw new Error('اللعبة دي محتاجة لاعبين على الأقل');
  const prev = room.shared || {};
  const settings = svOptions(kind, again ? prev.settings : payload, prev.settings, room);
  // «خماسي السهرة» (RoomRace.js): the line-up every phone saw in the lobby - or, on play again, the
  // last game's - makes every round a different puzzle; the rounds are its length, round 1 its first.
  let lineup = SOLVE_KINDS[kind].race && typeof svRaceLineupOk === 'function'
    ? svRaceLineupOk(again ? (prev.settings || {}).lineup : prev.lineup) : null;
  // Play again after a line-up with a puzzle switched off since: draw it again from the puzzles
  // still on, never the last round's puzzle in every round (it may be the one switched off).
  if (!lineup && again && prev.race && Array.isArray((prev.settings || {}).lineup) && typeof svRaceLineupDraw === 'function') {
    const n = prev.settings.lineup.length;
    const drawn = svRaceLineupDraw(room, prev.settings.lineup, n);
    lineup = drawn.length === n ? drawn : null;
    if (!lineup) kind = room.game;   // too few puzzles left on: the room's own puzzle
  }
  if (lineup) { settings.lineup = lineup; settings.rounds = lineup.length; kind = lineup[0]; }
  room.shared = {
    solve: kind,
    race: !!SOLVE_KINDS[kind].race,
    settings: settings,
    round: 1,
    rounds: settings.rounds,
    order: shuffled(svHere(room)),
    setterAt: -1,
    scores: {},
    tries: {},
    secs: {},
    solves: {},
    board: []
  };
  room.phase = 'play';
  room._svHardest = null;
  svDeal(room);
  room.shared.board = svBoard(room);
};

const solveAction = (room, playerId, action, payload) => {
  const p = payload || {};
  if (action === 'start') { svNewGame(room, playerId, room.game, p, false); return; }
  // «خماسي السهرة»: the lobby's line-up, drawn, resized, one puzzle swapped or put away (RoomRace.js).
  if (action === 'raceLineup') { svRaceLineupAction(room, playerId, p); return; }
  const s = room.shared;
  if (!s || !svKindOf(room)) throw new Error('اللعبة لم تبدأ بعد');
  const K = SOLVE_KINDS[s.solve];

  if (action === 'playAgain') {
    if (s.phase !== 'gameover') return;
    svNewGame(room, playerId, s.solve, p, true);
    return;
  }

  if (action === 'setSecret') {
    if (s.phase !== 'setting' || staleTap(p, 'round', s.round)) return;
    if (playerId !== s.setter) throw new Error('مش دورك');
    if (svSolvers(room).length < 1) throw new Error('مفيش حد يحلّ');
    svBegin(room, K.check(p, s.settings));
    return;
  }

  if (action === 'guess' || (action === 'move' && s.race)) {
    if (s.phase !== 'solving' || staleTap(p, 'round', s.round)) return;
    const h = room._solve;
    const b = h && h.boards[playerId];
    if (!b) throw new Error(playerId === s.setter ? 'انت اللي حاططها' : 'انت بتتفرج المرة دي');
    if (b.state !== 'play') return;
    const out = K.guess(b, h.secret, p, s.settings);
    // A race's move that neither finishes nor fails still moves the table's bar.
    if (!out) { if (s.race) { s.progress[playerId] = svProgressOf(room, b, null); svWriteSecrets(room); } return; }
    b.n++;
    const max = K.tries(h.secret, s.settings);
    if (out === 'won') b.state = 'won';
    else if (out === 'lost' || (max && b.n >= max)) b.state = 'lost';
    if (b.state !== 'play') b.at = Date.now();
    // Its finishing place, kept on the board: whoever leaves later can't move it (Fast 3's grace).
    if (b.state === 'won') { s.solved.push(playerId); b.svPlace = s.solved.length - 1; svRaceCheckClose(room); }
    s.progress[playerId] = svProgressOf(room, b, b.state === 'won' ? s.solved.length - 1 : null);
    if (svAllDone(room)) { svEndRound(room); return; }
    svWriteSecrets(room);
    return;
  }

  if (action === 'giveUp') {
    // «استسلم» (a race): the board is done with nothing, so the round can move on.
    if (!s.race || s.phase !== 'solving' || staleTap(p, 'round', s.round)) return;
    const h = room._solve;
    const b = h && h.boards[playerId];
    if (!b || b.state !== 'play') return;
    b.state = 'lost';
    b.gave = true;
    b.at = Date.now();
    s.progress[playerId] = svProgressOf(room, b, null);
    if (svAllDone(room)) { svEndRound(room); return; }
    svWriteSecrets(room);
    return;
  }

  if (action === 'closeRound') {
    requireMoveOn(room, playerId);
    if (s.phase !== 'solving' || staleTap(p, 'round', s.round)) return;
    svEndRound(room);
    return;
  }

  if (action === 'skipTurn') {
    // The setter's phone went quiet: the next one sets this secret.
    requireMoveOn(room, playerId);
    // The setter it was pressed for, too: a double tap must not skip the next setter as well.
    if (s.phase !== 'setting' || staleTap(p, 'round', s.round) || staleTap(p, 'setter', s.setter)) return;
    svDeal(room);
    return;
  }

  if (action === 'nextRound') {
    requireMoveOn(room, playerId);
    // The round it was pressed for: a double tap must not deal two rounds (phones send it).
    if (s.phase !== 'result' || staleTap(p, 'round', s.round)) return;
    if (svTooFew(room)) throw new Error('اللعبة دي محتاجة لاعبين على الأقل');
    s.round++;
    room.phase = 'play';
    svDeal(room);
    return;
  }

  throw new Error('إجراء غير معروف');
};

/* --- the clock --------------------------------------------------------------------- */

const svDeadline = (room) => {
  const s = room.shared || {};
  return s.phase === 'solving' && s.endsAt ? s.endsAt + SV_GRACE_MS : null;
};

const svTimeout = (room, now) => {
  const s = room.shared || {};
  if (s.phase !== 'solving' || !s.endsAt || now < s.endsAt + SV_GRACE_MS) return false;
  svEndRound(room);
  return true;
};

/* --- someone leaves -------------------------------------------------------------------
   A solver's board goes with them, and the round may be over without them. A
   setter who leaves before setting hands it to the next; after setting, the
   round plays on without their points. Fewer than two left ends the game.
   ----------------------------------------------------------------------------------- */
const svPlayerLeft = (room, playerId) => {
  const s = room.shared;
  if (!svKindOf(room) || s.phase === 'gameover') return;
  // The next setter is counted from setterAt: someone leaving at or before it moves it back one,
  // or the next one in the order would be skipped (and the one before would set twice).
  const leftAt = (s.order || []).indexOf(playerId);
  if (leftAt !== -1 && typeof s.setterAt === 'number' && leftAt <= s.setterAt) s.setterAt -= 1;
  s.order = (s.order || []).filter(id => id !== playerId);
  if (s.phase === 'solving' && room._solve && room._solve.boards[playerId]) {
    delete room._solve.boards[playerId];
    delete s.progress[playerId];
    s.solved = (s.solved || []).filter(id => id !== playerId);
  }
  if (svTooFew(room)) {
    if (s.phase === 'solving') svEndRound(room);
    s.phase = 'gameover';
    room.phase = 'gameover';
    s.endsAt = null;
    s.board = svBoard(room);
    svCrownHardest(room);
    svWriteSecrets(room);
    return;
  }
  if (s.phase === 'setting' && s.setter === playerId) {
    // The one who left was up (setterAt has moved back one above): the next in the order sets.
    svDeal(room);
    return;
  }
  if (s.phase === 'solving') {
    if (svAllDone(room)) { svEndRound(room); return; }
    svWriteSecrets(room);
  }
  s.board = svBoard(room);
};
