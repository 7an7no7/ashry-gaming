/**
 * The page in pieces: what loads with the page (the shell) and what each game
 * brings when it opens (a chunk). Used by build-site.mjs and build-preview.mjs.
 *
 * Every JS_*.html shares one global scope, and so do the chunks: a chunk is the
 * scripts of its files concatenated into one classic script (never a module), so
 * its top-level functions become globals exactly as they were on the one page.
 * JS_Lazy.html (in the shell) loads a chunk, with the chunks it needs first.
 *
 * What a chunk needs is worked out from the code (acorn): a name one chunk uses
 * that another declares makes the second a dependency of the first, unless the
 * edge is listed in LAZY_EDGES (a call made only when the other game is already
 * running, or made through lzRun). Which chunk a screen, a room game or a card
 * of the home needs is worked out too (the view ids and ROOM_GAMES.x = in the
 * chunk's files), with the few the code can't say in the maps at the end.
 */
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import srcMod from './sources.cjs';
import gameText from './game-text.cjs';
import { splitStyles } from './css-split.mjs';
import { splitWords } from './text-split.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import nodePath from 'node:path';

const { srcPath } = srcMod;

/* ---------------------------------------------------------------------------
   The shell: loaded with the page. The home, the nav, settings, help, the room
   engine and the TV's frame, the motion toolkit, the sounds, and every registry
   the home and Help read (the catalog, the translations, GAME_RULES, ICON_ART).
   ------------------------------------------------------------------------- */
export const SHELL_FILES = [
  'Logo', 'Tailwind', 'Style', 'Style_Screens', 'Style_Home', 'Style_Party', 'Style_Finish', 'Style_Solo', 'Style_Cards', 'Style_Boards', 'Style_Chess', 'Style_Arcade', 'Style_Living', 'Style_Rooms', 'Style_Night', 'Style_Talk',
  'JS_Lazy', 'JS_Translations', 'JS_Core', 'JS_GameRules', 'JS_Catalog', 'JS_Room', 'JS_Utils',
  'JS_PackStore',      // «اعمل مسابقتك» / «كلماتنا» on the phone: the lobbies and the word games' lists read it
  'JS_RoomAutoNext',   // «التالي لوحده»: trivia, the voting games, زي الكل, صدق ولا كذب
  'JS_RoomImposter',   // renderRoomFrame, roomAct, roomHostRow: every room screen's helpers
  'JS_RoomGames',      // the play-mode switch, كلمة واحدة and من أنا؟ rooms
  'JS_RoomVoting',     // the voting engine and renderScoreboard, used by most rooms
  'JS_RoomTv', 'JS_Dice', 'JS_Director', 'JS_Solo', 'JS_Daily', 'JS_TeamRelay',
  'JS_Sounds', 'JS_RoomChat', 'JS_RoomAudience', 'JS_RoomTurn', 'JS_Motion', 'JS_ShareCard', 'JS_Three',
  'JS_CrewCore'        // «الشلة»: which crews this phone is in, the room's pick, the doors (the page is the chunk 'crew')
];
export const SHELL_LISTS = ['Common.js', 'Games.js', 'DisabledGames.js', 'Dice.js', 'SoloShared.js', 'Packs.js'];

/* The chunks: a game, or a family of games that share their code. The order of
   files inside a chunk is always the page's own order. */
export const CHUNKS = {
  spy: ['JS_Imposter'],
  whoami: ['JS_WhoAmI'],
  charades: ['JS_Charades'],
  describe: ['JS_DescribeIt'],
  guessnum: ['JS_GuessNumber'],
  tourney: ['JS_Tournament'],
  wordle: ['JS_Wordle'],
  newgames: ['JS_Teams', 'JS_JustOne', 'JS_Reaction'],   // the team maker, كلمة واحدة and رد الفعل on one phone
  screwcalc: ['JS_Screw'],
  screw: ['JS_RoomScrew', 'SkrewCards.js'],
  monkey: ['JS_Monkey', 'JS_RoomMonkey'],
  codenames: ['JS_RoomCodenames'],
  draw: ['JS_RoomDraw', 'JS_RoomFakeArtist', 'JS_RoomTelephone'],
  trivia: ['JS_RoomTrivia'],
  connections: ['JS_Connections', 'ConnectionsWords.js'],
  triviaboard: ['JS_TriviaBoardBank', 'JS_TriviaBoard'],
  quizmaker: ['JS_QuizMaker'],   // «اعمل مسابقتك» and «كلماتنا»: the editors
  domino: ['JS_Domino', 'JS_RoomDomino', 'DominoTiles.js'],
  chameleon: ['JS_Chameleon', 'JS_RoomChameleon'],
  spyfall: ['JS_Spyfall', 'JS_RoomSpyfall', 'SpyfallPlaces.js'],
  timesup: ['JS_TimesUp'],
  bomb: ['JS_Bomb', 'JS_RoomBomb', 'JS_FiveSeconds', 'JS_RoomFiveSeconds', 'BombPrompts.js'],
  stop: ['JS_Stop', 'JS_StopBus', 'JS_RoomStop', 'StopWords.js'],
  memory: ['JS_Memory'],
  xo: ['JS_XO', 'JS_RoomXO', 'TicTacToe.js'],
  grids: ['JS_Sudoku', 'JS_2048', 'JS_Mines', 'JS_Queens', 'JS_Tango', 'JS_Nonogram',
    'Sudoku.js', 'Queens.js', 'Tango.js', 'Nonogram.js', 'Mines.js'],
  wordsolo: ['JS_WordSearch', 'JS_Pinpoint', 'Strands.js', 'Pinpoint.js'],
  wordwheel: ['JS_WordWheel', 'WordWheel.js'],   // its dictionary is every word list's
  streak: ['JS_QuizStreak', 'QuizStreak.js', 'TriviaQuestions.js'],
  flags: ['JS_Flags', 'JS_FlagsTour'],
  headsup: ['JS_HeadsUp'],
  cardscore: ['JS_CardScore', 'JS_CardRules'],
  chooser: ['JS_Chooser'],
  smallrooms: ['JS_RoomBuzzer', 'JS_RoomChairs', 'JS_RoomTwoTruths', 'JS_RoomHerd', 'JS_RoomMafia', 'JS_RoomMind', 'JS_RoomTimeline'],
  wire: ['JS_RoomWire', 'Wire.js'],
  vault: ['JS_RoomVault', 'Vault.js'],
  bumper: ['JS_RoomBumper'],
  quiz: ['JS_Emoji', 'JS_Proverbs', 'JS_RoomQuiz'],
  uno: ['JS_RoomUno', 'UnoCards.js'],
  cardslib: ['JS_Cards', 'PlayingCards.js'],
  cards: ['JS_RoomDoubt', 'JS_RoomSkull', 'JS_RoomOldMaid', 'JS_RoomEstimation', 'Skull.js', 'Estimation.js'],
  duels: ['JS_Connect4', 'JS_RoomConnect4', 'JS_RoomTournament', 'Connect4.js', 'Duels.js'],
  dots: ['JS_Dots', 'JS_RoomDots', 'DotsBoxes.js'],
  guesswho: ['JS_GuessWho', 'GuessWho.js'],
  witness: ['JS_RoomWitness', 'Witness.js'],
  hear: ['JS_RoomHear', 'Hear.js'],
  box: ['JS_RoomBox'],
  dark: ['JS_RoomDark', 'Dark.js'],
  exact: ['JS_RoomExact'],
  // رد الفعل: the room game, and the words and styles the one-phone test (newgames) reads too.
  reaction: ['JS_RoomReaction'],
  hum: ['JS_RoomHum'],
  // برنامج السهرة: the builder, the table between two games, the finale (the room engine opens it).
  program: ['JS_RoomProgram'],
  // المهمة السرية: the switch beside every game - the file, the memo, the cork board (the room engine opens it).
  mission: ['JS_RoomMission', 'Missions.js'],
  hangman: ['JS_Hangman', 'JS_HangmanEnd', 'Hangman.js'],
  solve: ['JS_RoomSolve', 'JS_RoomRace', 'SolveGames.js'],
  flagsmap: ['JS_FlagsMap'],   // خمّن الدولة's map: the solo game's and the room's
  bowling: ['JS_Bowling', 'Bowling.js'],
  battleship: ['JS_Battleship', 'Battleship.js'],
  minigolf: ['JS_MiniGolf', 'MiniGolf.js'],
  chess: ['JS_Chess', 'JS_ChessOpenings', 'JS_ChessStockfish', 'JS_ChessReview', 'JS_ChessPosition', 'JS_RoomChess', 'Chess.js'],
  chesspuzzles: ['JS_ChessPuzzles', 'ChessPuzzles.js'],
  chessrooms: ['JS_RoomBughouse', 'JS_RoomChess4', 'JS_RoomVoteChess', 'JS_RoomHandBrain', 'Chess4.js'],
  ludo: ['JS_Ludo', 'JS_RoomLudo', 'Ludo.js'],
  snakes: ['JS_Snakes', 'JS_SnakesNile', 'JS_SnakesMetro', 'JS_SnakesDesert', 'JS_SnakesHara', 'JS_RoomSnakes', 'Snakes.js'],
  bank: ['JS_Bank', 'JS_RoomBank', 'BankAlhaz.js'],
  crew: ['JS_Crew'],   // «الشلة»'s page and sheets
  move: ['JS_Move', 'MoveData.js'],   // «انقل لموبايل تاني»: the dialog and the merge (Settings opens it through openMoveData)
  // «اعمل وشك» (1282): the drawn faces (خمّن مين's, الشاهد's, every player's own in a room) and the maker in the name sheet.
  faces: ['JS_Faces', 'Faces.js'],
  // A few room games' values and lobby seats, shared with the server (rooms/RoomShared.js).
  roomshared: ['RoomShared.js'],
  // Word lists more than one chunk deals from.
  'w-chameleon': ['ChameleonWords.js'],
  'w-monkey': ['MonkeyWords.js'],
  'w-wordle': ['WordleWords.js'],
  'w-countries': ['Countries.js'],
  'w-riddles': ['EmojiRiddles.js', 'Proverbs.js'],
  laser: ['JS_RoomLaser', 'Laser.js'],   // tools/new-game.mjs, 2026-10-06
  hesba: ['JS_HesbaLook', 'JS_Hesba', 'JS_RoomHesba', 'Hesba.js'],   // tools/new-game.mjs, 2026-10-09
  boggle: ['JS_Boggle', 'JS_RoomBoggle', 'BoggleWords.js', 'Boggle.js'],   // its own words (BoggleWords.js), 10 Oct 2026
  oracle: ['JS_Oracle', 'OracleQuestions.js', 'OraclePeople.js', 'OracleCharacters.js', 'OracleAnimals.js', 'OracleThings.js', 'OracleCreators.js', 'OracleApps.js', 'OraclePlaces.js', 'Oracle.js'],   // tools/new-game.mjs, 2026-10-09; its data and engine (page only)
  blockway: ['JS_RoomBlockway', 'Blockway.js'],   // tools/new-game.mjs, 2026-10-09
};

/* References that don't make a dependency: the call is only made while the other
   game's own chunk is loaded (its room or its screen is showing), or it goes
   through lzRun. "from>to" by file. */
export const LAZY_EDGES = [
  // The tournament's adapters for each duel game run only in that game's tournament.
  'JS_RoomTournament>JS_Dots', 'JS_RoomTournament>JS_RoomXO', 'JS_RoomTournament>GuessWho.js',
  'JS_RoomTournament>JS_Chess', 'JS_RoomTournament>JS_RoomChess', 'JS_RoomTournament>Chess.js',
  'JS_RoomTournament>JS_Battleship',
  // A solo puzzle's race moves: only in its race, whose room loads the race.
  'JS_Sudoku>JS_RoomRace', 'JS_Mines>JS_RoomRace', 'JS_Queens>JS_RoomRace', 'JS_Tango>JS_RoomRace',
  'JS_Nonogram>JS_RoomRace', 'JS_WordSearch>JS_RoomRace', 'JS_WordWheel>JS_RoomRace', 'JS_Pinpoint>JS_RoomRace',
  'JS_QuizStreak>JS_RoomRace', 'JS_Connections>JS_RoomRace',
  // The playing cards' helpers name the two card rooms only while they play.
  'JS_Cards>JS_RoomDoubt', 'JS_Cards>JS_RoomOldMaid',
  // Wordle's soft dictionary reads the word wheel's banks once lzEnsure has fetched them (typeof-guarded).
  'JS_Wordle>WordWheel.js',
  // ...and so does a room's خمن الكلمة, once lzEnsure has fetched Wordle's chunk (1102, typeof-guarded).
  'JS_RoomSolve>JS_Wordle',
  // «جرّبها كلغز» from a chess review goes through lzRun.
  'JS_ChessReview>JS_ChessPuzzles',
  // The race's own screen: the connections board only in its race.
  'JS_RoomRace>JS_Connections',
  // «انقل لموبايل تاني» sets the chess rating only through typeof chState / lzEnsure (JS_Move.html).
  'JS_Move>JS_Chess',
  // شبكة الحروف's dictionary reads the word lists (typeof-guarded) only once lzWait has fetched the word wheel's chunk and what it needs.
  'Boggle.js>WordWheel.js', 'Boggle.js>StopWords.js', 'Boggle.js>MonkeyWords.js'
];

/* Screens, room games and cards of the home whose chunk the code can't say by itself. */
const race = (game) => ['solve', game];
export const VIEW_CHUNKS = {
  // سباق ألغاز: the race's screen (JS_RoomRace) and the puzzle's own board (RACE_UI).
  'room-sudoku': race('grids'), 'room-queens': race('grids'), 'room-tango': race('grids'),
  'room-nonogram': race('grids'), 'room-mines': race('grids'),
  'room-strands': race('wordsolo'), 'room-wordwheel': race('wordwheel'), 'room-pinpoint': race('wordsolo'),
  'room-connections': race('connections'), 'room-streak': race('streak'),
  'room-guessnum': ['solve'], 'room-flags': ['solve'],
  'room-whoami': ['whoami'],
  'setup-teams': ['newgames'], 'setup-reaction': ['newgames'],
  'setup-codenames': ['codenames'],
  // «اعمل مسابقتك» opens the trivia setup (its «لوحة الفرق» way); the screen is the board's.
  'setup-trivia': ['triviaboard'],
  // The card score keepers (JS_CardScore draws every one of them).
  ...Object.fromEntries(['estimation', 'tarneeb', 'trix', 'konkan', 'basra'].flatMap((g) =>
    [[`setup-cs-${g}`, ['cardscore']], [`play-cs-${g}`, ['cardscore']]]))
};
export const ROOM_CHUNKS = {
  whoami: ['whoami'],       // its room is drawn by JS_RoomGames (shell) from WHOAMI_DB
  emoji: ['quiz', 'solve'], // the quiz, and a riddle written by a player on the solve engine
  proverbs: ['quiz']
};
export const GAME_CHUNKS = {};

/* Screens that belong to the shell (the home, the tabs, rooms' lobby, the tools
   in JS_Core / JS_Utils); anything else must map to a chunk or the build fails. */
export const SHELL_VIEWS = ['menu', 'together', 'tools', 'room-tv', 'room-join', 'room-lobby',
  'timers', 'play-chess', 'setup-universal', 'play-universal', 'setup-spin', 'play-spin', 'tool-dice',
  'setup-daily', 'setup-daily-archive', 'setup-stats',
  // Rooms drawn by the shell's own room files (JS_RoomImposter, JS_RoomGames, JS_RoomVoting).
  'room-imposter', 'room-justone', 'room-wouldyou', 'room-mostlikely', 'room-fibbage'];

/* Each game's screens travel with its code (the owner, 7 Oct 2026). A screen's
   markup in Controller.html - its whole <div id="view-…"> - goes into the chunk
   its screen maps to (views, above), and the page keeps a comment where it was,
   <!--[lz:view-…]-->, that the markup takes the place of when the chunk runs
   (lzMarkup in JS_Lazy.html, before any of the chunk's code): the same place in
   the page, so every rule of the stylesheet sees the page it always did. The
   shell keeps the screens it draws itself (SHELL_VIEWS), a screen of two chunks
   (the race's boards: either chunk may run first), and these: */
export const SHELL_MARKUP = [
  'room-whoami'   // drawn by JS_RoomGames (the shell) from WHOAMI_DB
];
/* A game's own popups go with it too, each named here with its chunk: only popups
   that nothing outside that chunk (and the chunks it loads) names. Their comment is
   <!--[lz-pop:…]-->, moved under <body> with the other popups at start-up
   (hoistModals), so a popup comes into the page in its old place among them. */
export const POPUP_CHUNKS = {
  'imp1-accuse-modal': 'spy', 'imp1-guess-modal': 'spy', 'password-modal': 'spy',
  'domino-input-modal': 'domino',
  'skill-modal': 'newgames',
  'stop-result-modal': 'stop',
  'chameleon-accuse-modal': 'chameleon', 'chameleon-result-modal': 'chameleon',
  'spyfall-accuse-modal': 'spyfall', 'spyfall-spy-guess-modal': 'spyfall', 'spyfall-result-modal': 'spyfall',
  'timesup-result-modal': 'timesup',
  'mission-modal': 'mission', 'mission-ask': 'mission',
  'prog-modal': 'program'
};
/* An id inside a game's markup that a file outside its chunk (and the chunks
   that load it) names, checked by hand on 7 Oct 2026: not a lookup of the element,
   or one made only once the chunk has run. "File > ids". A new one fails the build. */
export const MARKUP_USES_OK = {
  JS_RoomReaction: 'view-play-reaction',   // a selector in RX_CSS
  JS_RoomSolve: 'wordle-grid',             // a class of its own board, not the id
  JS_Core: 'jo-phase-result',              // restoreView after a reload: lzBootWrite brought the chunk
  JS_Solo: 'queens-stage',                 // a comment
  JS_Utils: 'teams-player-list whoami-result-ui'   // a name compared; PLAY_EXIT_OVER of the screen on show
};
/* The same for an id built from parts (a quoted prefix followed by + or ${, audit 7 Oct 2026,
   L1). The screens' own prefixes are generic: setView and the room router build them for
   every game ('setup-' + id is a screen's name for setView) and wait for its chunk (lzWait)
   before looking. "File > prefixes", checked by hand like MARKUP_USES_OK. */
export const MARKUP_PREFIX_GENERIC = ['view-', 'view-room-', 'view-setup-', 'setup-'];
export const MARKUP_PREFIX_OK = {
  JS_Catalog: 'cs-',                       // a catalog key ('cs-' + id), not an element
  JS_Core: 'jo-phase-'                     // restoreView after a reload: lzBootWrite brought the chunk
};

/* --------------------------------------------------------------------------- */

const ID = /[A-Za-z_$][\w$]*/;

function patNames(p, set) {
  if (!p) return;
  if (p.type === 'Identifier') set.add(p.name);
  else if (p.type === 'ObjectPattern') p.properties.forEach((q) => patNames(q.type === 'RestElement' ? q.argument : q.value, set));
  else if (p.type === 'ArrayPattern') p.elements.forEach((q) => patNames(q, set));
  else if (p.type === 'RestElement') patNames(p.argument, set);
  else if (p.type === 'AssignmentPattern') patNames(p.left, set);
}
const localCache = new WeakMap();
function localsOf(fn) {
  if (localCache.has(fn)) return localCache.get(fn);
  const set = new Set();
  fn.params.forEach((q) => patNames(q, set));
  if (fn.id && fn.type !== 'FunctionDeclaration') set.add(fn.id.name);
  const visit = (n, top) => {
    if (!n || typeof n.type !== 'string') return;
    if (!top && /Function/.test(n.type)) { if (n.type === 'FunctionDeclaration' && n.id) set.add(n.id.name); return; }
    if (n.type === 'VariableDeclarator') patNames(n.id, set);
    if (n.type === 'CatchClause') patNames(n.param, set);
    if (n.type === 'ClassDeclaration' && n.id) set.add(n.id.name);
    for (const k in n) {
      const v = n[k];
      if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === 'string' && visit(c));
      else if (v && typeof v.type === 'string') visit(v);
    }
  };
  visit(fn.body, true);
  localCache.set(fn, set);
  return set;
}

/** Top-level names each file declares, and the names it uses (at load, or inside functions). */
function analyse(code, name) {
  const decl = new Set(), run = new Set(), load = new Set();
  let ast;
  try { ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true }); }
  catch (e) { throw new Error(`lazy-split: ${name} doesn't parse: ${e.message}`); }
  for (const st of ast.body) {
    if ((st.type === 'FunctionDeclaration' || st.type === 'ClassDeclaration') && st.id) decl.add(st.id.name);
    if (st.type === 'VariableDeclaration') st.declarations.forEach((d) => patNames(d.id, decl));
  }
  walk.full(ast, (node) => {
    if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' && !node.left.computed &&
        node.left.object.type === 'Identifier' && node.left.object.name === 'window') decl.add(node.left.property.name);
  });
  walk.fullAncestor(ast, (node, st, anc) => {
    if (node.type !== 'Identifier') return;
    const p = anc[anc.length - 2];
    if (p && p.type === 'MemberExpression' && p.property === node && !p.computed) return;
    if (p && p.type === 'Property' && p.key === node && !p.computed && !p.shorthand) return;
    if (p && (p.type === 'MethodDefinition' || p.type === 'PropertyDefinition') && p.key === node) return;
    if (p && (p.type === 'LabeledStatement' || p.type === 'BreakStatement' || p.type === 'ContinueStatement')) return;
    const fns = anc.filter((a, i) => i < anc.length - 1 && /Function/.test(a.type));
    if (fns.some((fn) => localsOf(fn).has(node.name))) return;
    (fns.length ? run : load).add(node.name);
  });
  // Handlers written as markup (onclick="fn(...)") inside strings.
  for (const m of code.matchAll(/\bon[a-z]+=\\?["']([^"'\\]*)/g)) for (const id of m[1].matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) run.add(id[1]);
  return { decl, run, load };
}

/**
 * Splits the page. `sources` maps each include name (JS_Core) and each list
 * (Chess.js) to its code; `order` is their order on the one page (the lists
 * first, as on the page). Returns the plan: the shell's files, the chunks in the
 * order they must run, and the maps the page asks.
 */
/* Two kinds of call the checks in plan() can't place by the screen: shell code calling a
   chunk's function (it runs from any screen), and a popup's buttons (popups are moved under
   <body> and open over any screen). Each one on the page on 7 Oct 2026 was checked by hand -
   behind a typeof, a door (lzRun / lzWait), or reached only once its chunk has run (a restore
   after lzBootWrite, a popup its own game opens). A new one fails the build: put it behind a
   door (lzRun(chunk, fn)), or check it the same way and add it here. File > names, popup id > names. */
export const SHELL_USES_OK = {
  JS_Memory: 'memoryState restoreMemory',
  JS_Monkey: 'stopTimer renderMonkeyBoard monkeyState startTimer updateTimerUI checkWinCondition runStartMonkey liarButton penaltyAndPass nextTurn',
  JS_Imposter: 'stopImposterTimer showRevealStep renderImposterBoard updateImposterTimerUI imp1Restore renderSpyCategories startImposterGame finalizeImposterGame',
  JS_TriviaBoard: 'renderTriviaBoard showTriviaCell closeTriviaCell triviaStarted resumeTriviaBoard',
  JS_Connections: 'paintConnectLevel restoreConnections setupConnections connState startConnections',
  JS_Crew: 'renderCrew crewOpenJoin crewOpenCreate',
  JS_Move: 'moveOpen',   // openMoveData: lzRun('move', …) (7 Oct 2026)
  JS_Faces: 'faceSvg facePickerPaint facePickerTake',   // behind typeof: roomFaceHtml asks lzEnsure(['faces']) first, the name sheet too (1282)
  JS_Screw: 'renderScrewBoard runStartScrew',
  JS_Domino: 'renderDominoBoard dominoOrderReturn paintDominoTeamsLine finalizeDominoTeams dominoPlayAgain',
  JS_CardScore: 'continueCardScore',   // «كمّل» on a score keeper (HOME_CONT, homeContGo waits for its chunk)
  JS_Tournament: 'renderBracket',
  JS_Teams: 'paintTeams paintTeamsSplit getSelectedPlayers',
  JS_Wordle: 'renderWordleBoard renderKeyboard startWordleGame',
  JS_GuessNumber: 'renderGuessNumHistory',
  JS_QuizMaker: 'qmRestore qmOpenSheet qmPaintHub',
  JS_Charades: 'restoreCharadesSummary renderCharadesDropdown startCharades charadesResumeMatch',
  JS_DescribeIt: 'restoreDescribeSummary startDescribeGame describeResumeMatch',
  JS_JustOne: 'nextJoRound joPaintResult startJustOneGame',
  JS_Emoji: 'restoreEmoji startEmojiGame',
  JS_Proverbs: 'restoreProverbs startProverbsGame',
  JS_FiveSeconds: 'restoreFiveSeconds startFiveGame',
  JS_Bomb: 'restoreBomb startBombRound',
  JS_Stop: 'restoreStop startStopGame stopLetterPool',
  JS_XO: 'restoreXO',
  JS_Chooser: 'openChooser',
  JS_Chameleon: 'renderChameleonCategories startChameleonGame',
  JS_Chess: 'chLocal chCoachDismissed chState chContinue',
  JS_Spyfall: 'startSpyfallGame',
  JS_Bank: 'bankState bankContinue',
  JS_Ludo: 'ludoState ludoContinue',
  JS_Snakes: 'snkState snakesContinue',
  JS_Connect4: 'c4State c4Continue',
  JS_Dots: 'dotsState dotsContinue',
  JS_Battleship: 'bsPhoneState bsPhoneContinue',
  JS_Bowling: 'bowlSoloState bowlingContinue',
  JS_MiniGolf: 'mgSoloLive mgSoloState mgContinue startMiniGolf',
  JS_2048: 'g2048State',
  JS_RoomMission: 'missionLobbyHtml missionOpenSetup missionSync missionTvSig missionTvBoardHtml',
  JS_RoomProgram: 'progOpenBuilder progPaintPill progInterlude progRender progTvSig progTvFrame progTvAfter',
  JS_WhoAmI: 'WHOAMI_DB matchCategoryKey paintWhoAmISetup',   // paintWhoAmISetup: behind typeof, only on setup-whoami (12 Dec 2026)
  JS_RoomCodenames: 'cnClockText CN_TEAM_LABEL CN_UNLIMITED CN_COVER cnLog refreshCodenamesHostTools CN_CONFETTI',
  JS_RoomTrivia: 'triviaRevealPlan startTriviaClock stopTriviaClock triviaRevealRun',
  JS_RoomDraw: 'drawHintHtml resetDrawSurface bindDrawSurface paintStrokes paintGuessList drawPaintCategory startDrawClock stopDrawClock',
  JS_RoomFakeArtist: 'faOnline faDot faName faSkipTurnCall faResultLine faFakeName fakeArt bindFakeArtistCanvas paintFakeArtist',
  JS_RoomBuzzer: 'bzFinishHtml bzGapHtml bzUndoHtml bzQuizHtml bzBoardHtml bzTvFlood',
  JS_StopBus: 'stopBusSceneHtml stopBusRoomPax stopBusLeftHtml stopBusLeftNames stopBusMem stopBusSyncPax stopBusWhenDriving stopBusFillNoteHtml stopBusFillNoteSync',
  JS_RoomStop: 'stopRoundKey stopUnknownCount stopReviewTable startStopRoomClock stopStopRoomClock',
  JS_Flags: 'startFlags',
  JS_QuizStreak: 'startStreak',
  JS_Pinpoint: 'startPinpoint',
  JS_WordSearch: 'startStrands',
  JS_WordWheel: 'startWordWheel',
  JS_Boggle: 'startBoggleSolo',   // تحدي اليوم: playDaily waits for its chunk (lzWait)
  JS_Sudoku: 'startSudoku',
  JS_Queens: 'startQueens',
  JS_Tango: 'startTango',
  JS_Nonogram: 'startNonogram',
  JS_Mines: 'startMines',
  JS_ChessPuzzles: 'chPzStartDaily',
  JS_Hesba: 'startHesba',   // the daily's start (DAILY_GAMES): playDaily / playArchive wait for the chunk
  JS_RoomVoteChess: 'vcMyTeam',
  JS_RoomTournament: 'tourTurnOf',
  JS_RoomSolve: 'roomSolveTurn',
  JS_ChessReview: 'chDrawBoardCanvas',
};
export const POPUP_USES_OK = {
  'imp1-guess-modal': 'imp1Guess',
  'imposter-result-modal': 'startImposterGame',
  'mission-modal': 'missionCloseModal',
  'prog-modal': 'progCloseBuilder',
  'ch-warn-modal': 'chCoachTakeBack chCoachPlayAnyway',
  'password-modal': 'verifyCategoryPassword',
  'domino-input-modal': 'submitDominoManual',
  'domino-mode-modal': 'setDominoMode dominoTeamsOrder',
  'skill-modal': 'generateFairTeams',
  'stop-result-modal': 'replayStop setupStop',
  'chameleon-result-modal': 'resetChameleonPlay',
  'spyfall-spy-guess-modal': 'spy1CancelGuess',
  'spyfall-result-modal': 'resetSpyfallPlay',
  'timesup-result-modal': 'resetTimesUpPlay',
  'tb-question-modal': 'toggleTriviaTimer',
};

export function plan({ sources, order, controller, roomGameIds }) {
  const shellSet = new Set([...SHELL_FILES, ...SHELL_LISTS]);
  const fileChunk = new Map();
  for (const [id, files] of Object.entries(CHUNKS)) for (const f of files) {
    if (fileChunk.has(f)) throw new Error(`lazy-split: ${f} is in two chunks`);
    if (shellSet.has(f)) throw new Error(`lazy-split: ${f} is in the shell and chunk ${id}`);
    fileChunk.set(f, id);
  }
  const pos = new Map(order.map((f, i) => [f, i]));
  for (const f of order) {
    if (!shellSet.has(f) && !fileChunk.has(f)) throw new Error(`lazy-split: ${f} is in no chunk (add it to CHUNKS or SHELL_FILES in tools/lazy-split.mjs)`);
  }
  for (const f of fileChunk.keys()) if (!pos.has(f)) throw new Error(`lazy-split: ${f} (chunk ${fileChunk.get(f)}) isn't on the page`);

  // The code of each file, as scripts.
  const code = new Map();
  for (const f of order) {
    const src = sources.get(f);
    code.set(f, /\.js$/.test(f) ? [src] : [...src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]));
  }
  const info = new Map();
  const declaredBy = new Map();
  for (const f of order) {
    if (/^Style(_|$)/.test(f) || f === 'Tailwind' || f === 'Logo') continue;
    const a = { decl: new Set(), run: new Set(), load: new Set() };
    code.get(f).forEach((c, i) => {
      const r = analyse(c, `${f}#${i}`);
      r.decl.forEach((x) => a.decl.add(x)); r.run.forEach((x) => a.run.add(x)); r.load.forEach((x) => a.load.add(x));
    });
    info.set(f, a);
    a.decl.forEach((n) => { if (!declaredBy.has(n)) declaredBy.set(n, []); declaredBy.get(n).push(f); });
  }
  const lazy = new Set(LAZY_EDGES);

  // Chunk dependencies, and the ones that must run first (used at load).
  const deps = {}, loadDeps = {}, shellUses = {};
  for (const id of Object.keys(CHUNKS)) { deps[id] = new Set(); loadDeps[id] = new Set(); }
  for (const [f, a] of info) {
    const from = fileChunk.get(f);
    const edge = (n, isLoad) => {
      if (a.decl.has(n)) return;
      const by = declaredBy.get(n) || [];
      if (!by.length || by.some((g) => shellSet.has(g))) return;
      for (const g of by) {
        const to = fileChunk.get(g);
        if (!from) { (shellUses[g] ||= new Set()).add(n); continue; }
        if (to === from || lazy.has(`${f}>${g}`)) continue;
        deps[from].add(to);
        if (isLoad) loadDeps[from].add(to);
      }
    };
    a.run.forEach((n) => edge(n, false));
    a.load.forEach((n) => edge(n, true));
  }

  // The order chunks run in: whatever one uses while it loads runs before it;
  // otherwise the page's own order (by a chunk's first file).
  const first = (id) => Math.min(...CHUNKS[id].map((f) => pos.get(f)));
  const ids = Object.keys(CHUNKS).sort((x, y) => first(x) - first(y));
  const done = new Set(), sorted = [];
  const visit = (id, stack) => {
    if (done.has(id)) return;
    if (stack.includes(id)) throw new Error(`lazy-split: chunks load each other: ${[...stack, id].join(' > ')}`);
    [...loadDeps[id]].sort((x, y) => first(x) - first(y)).forEach((d) => visit(d, [...stack, id]));
    done.add(id); sorted.push(id);
  };
  ids.forEach((id) => visit(id, []));

  // A file that sets, reads or wraps a room game's entry runs after what it needs, in both orders.
  checkRegistryOrder({ order, code, fileChunk, shellSet, sorted, deps: Object.fromEntries(Object.entries(deps).map(([k, v]) => [k, [...v]])) });

  // Screens: a view id named in a chunk's files belongs to that chunk.
  const viewIds = [...controller.matchAll(/id="view-([a-z0-9-]+)"/g)].map((m) => m[1]);
  const text = (f) => code.get(f).join('\n');
  const mentions = (f, v) => {
    const s = text(f);
    return s.includes(`'${v}'`) || s.includes(`"${v}"`) || s.includes('`' + v + '`') || s.includes(`view-${v}`);
  };
  const views = {}, unmapped = [];
  for (const v of viewIds) {
    if (VIEW_CHUNKS[v]) { views[v] = VIEW_CHUNKS[v]; continue; }
    if (SHELL_VIEWS.includes(v)) continue;
    const hit = new Set();
    for (const [f, id] of fileChunk) if (!/\.js$/.test(f) && mentions(f, v)) hit.add(id);
    // A screen named in several chunks: the one whose files open it (setView), else the fewest-deps.
    let pick = [...hit];
    if (pick.length > 1) {
      const opener = pick.filter((id) => CHUNKS[id].some((f) => !/\.js$/.test(f) && new RegExp(`setView\\((['"\`])${v}\\1`).test(text(f))));
      if (opener.length === 1) pick = opener;
    }
    if (pick.length === 1) views[v] = pick;
    else unmapped.push(`${v}${pick.length ? ' (in ' + pick.join(', ') + ')' : ''}`);
  }
  if (unmapped.length) throw new Error(`lazy-split: screens with no chunk, or several: ${unmapped.join('; ')} - add them to VIEW_CHUNKS or SHELL_VIEWS`);

  // A screen's own buttons may only call what is loaded by the time it shows:
  // the shell, or its chunks and what they need.
  const closure = (ids) => {
    const seen = new Set(), stack = [...ids];
    while (stack.length) { const id = stack.pop(); if (seen.has(id)) continue; seen.add(id); deps[id].forEach((d) => stack.push(d)); }
    return seen;
  };
  const marks = [...controller.matchAll(/id="view-([a-z0-9-]+)"|class="modal-overlay/g)];
  const handlerProblems = [];
  marks.forEach((m, i) => {
    if (!m[1]) return;
    const block = controller.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : controller.length);
    const have = closure(views[m[1]] || []);
    for (const h of block.matchAll(/\bon[a-z]+="([^"]*)"/g)) for (const fn of h[1].matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) {
      const by = declaredBy.get(fn[1]) || [];
      if (!by.length || by.some((g) => shellSet.has(g))) continue;
      if (!by.some((g) => have.has(fileChunk.get(g)))) handlerProblems.push(`view-${m[1]} calls ${fn[1]} (${by.join(', ')})`);
    }
  });
  if (handlerProblems.length) throw new Error(`lazy-split: a screen's button calls code its chunk doesn't load:\n  ${[...new Set(handlerProblems)].join('\n  ')}`);

  // Shell code and popups calling a chunk's function: only the ones checked (SHELL_USES_OK, POPUP_USES_OK).
  const listed = (o) => new Set(Object.entries(o).flatMap(([k, v]) => v.split(' ').map((n) => `${k}>${n}`)));
  const shellOk = listed(SHELL_USES_OK), popupOk = listed(POPUP_USES_OK);
  const unchecked = [];
  for (const [f, set] of Object.entries(shellUses)) for (const n of set) if (!shellOk.has(`${f}>${n}`)) unchecked.push(`shell code calls ${n} (${f}, chunk ${fileChunk.get(f)})`);
  marks.forEach((m, i) => {
    if (m[1]) return;
    const tag = controller.slice(controller.lastIndexOf('<', m.index), controller.indexOf('>', m.index) + 1);
    const pid = (/\bid="([^"]+)"/.exec(tag) || [, '?'])[1];
    const block = controller.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : controller.length);
    for (const h of block.matchAll(/\bon[a-z]+="([^"]*)"/g)) for (const fn of h[1].matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) {
      const by = declaredBy.get(fn[1]) || [];
      if (!by.length || by.some((g) => shellSet.has(g))) continue;
      if (!popupOk.has(`${pid}>${fn[1]}`)) unchecked.push(`popup ${pid} calls ${fn[1]} (${by.join(', ')})`);
    }
  });
  if (unchecked.length) throw new Error(`lazy-split: a call from the shell or a popup into a chunk that may not be loaded (put it behind lzRun, or check it and add it to SHELL_USES_OK / POPUP_USES_OK):\n  ${[...new Set(unchecked)].join('\n  ')}`);

  // Room games: its screen's chunk, and every chunk that registers it.
  const rooms = {};
  for (const g of roomGameIds) {
    const set = new Set(ROOM_CHUNKS[g] || []);
    if (views['room-' + g]) views['room-' + g].forEach((c) => set.add(c));
    const reg = new RegExp(`\\b(ROOM_GAMES|TV_GAMES|RACE_UI)\\.${g}\\s*=`);
    for (const [f, id] of fileChunk) if (!/\.js$/.test(f) && reg.test(text(f))) set.add(id);
    if (set.size) rooms[g] = [...set];
  }

  // Cards of the home: the chunk of the function its `open` names (a tool with no setup screen).
  // (the page asks it before catalogOpen, «كمّل», the daily hub and «الليلة دي؟»).
  const games = {};
  const catalog = sources.get('Games.js');
  for (const line of catalog.split('\n')) {
    const id = /^\s*\{\s*id:\s*'([\w-]+)'/.exec(line);
    if (!id) continue;
    const set = new Set(GAME_CHUNKS[id[1]] || []);
    const setup = /\bsetup:\s*'([\w-]+)'/.exec(line);
    if (setup && views[setup[1]]) views[setup[1]].forEach((c) => set.add(c));
    const open = /\bopen:\s*\[?\s*'([A-Za-z_$][\w$]*)'/.exec(line);
    if (open) (declaredBy.get(open[1]) || []).forEach((f) => { if (fileChunk.get(f)) set.add(fileChunk.get(f)); });
    if (set.size) games[id[1]] = [...set];
  }

  const markup = splitMarkup({ controller, views, sources, fileChunk, shellSet, closure });

  return {
    markup,
    shell: order.filter((f) => shellSet.has(f)),
    chunks: sorted.map((id) => ({
      id, files: [...CHUNKS[id]].sort((a, b) => pos.get(a) - pos.get(b)),
      deps: [...deps[id]].sort((x, y) => sorted.indexOf(x) - sorted.indexOf(y))
    })),
    views, rooms, games,
    shellUses: Object.fromEntries(Object.entries(shellUses).map(([f, s]) => [f, [...s]]))
  };
}

/* --- the screens' markup, by chunk (SHELL_MARKUP and POPUP_CHUNKS above) ------- */

/** The element that starts at `start` (a <div>), whole: its start and end. */
function elementAt(html, start) {
  const re = /<!--[\s\S]*?-->|<div\b|<\/div>/g;
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(html))) {
    if (m[0][1] === '!') continue;
    if (m[0][1] === '/') { if (--depth === 0) return m.index + m[0].length; } else depth++;
  }
  throw new Error(`lazy-split: an element in Controller.html never closes (at ${html.slice(start, start + 60)}…)`);
}

/**
 * Which chunk brings each screen's and popup's markup, and the page without them.
 * Returns { html: Controller.html with a comment in each one's place,
 * byChunk: { chunk: [[element id, markup], …] in the page's order }, views: n }.
 * Fails the build on a screen in no place or in two, and on an id of a game's
 * markup that code outside its chunks names (MARKUP_USES_OK lists the ones checked).
 */
export function splitMarkup({ controller, views, sources, fileChunk, shellSet, closure }) {
  const blocks = [];
  for (const m of controller.matchAll(/<div\b[^>]*\bid="view-([a-z0-9-]+)"[^>]*>/g)) {
    const v = m[1];
    const to = views[v] && views[v].length === 1 && !SHELL_MARKUP.includes(v) ? views[v][0] : null;
    blocks.push({ id: 'view-' + v, view: v, start: m.index, end: elementAt(controller, m.index), chunk: to, mark: `<!--[lz:view-${v}]-->` });
  }
  const popupsSeen = new Set();
  for (const m of controller.matchAll(/<div\b[^>]*\bclass="modal-overlay\b[^"]*"[^>]*>/g)) {
    const id = (/\bid="([^"]+)"/.exec(m[0]) || [])[1];
    if (!id || !POPUP_CHUNKS[id]) continue;
    popupsSeen.add(id);
    blocks.push({ id, start: m.index, end: elementAt(controller, m.index), chunk: POPUP_CHUNKS[id], mark: `<!--[lz-pop:${id}]-->` });
  }
  for (const id of Object.keys(POPUP_CHUNKS)) if (!popupsSeen.has(id)) throw new Error(`lazy-split: POPUP_CHUNKS names ${id}, which isn't a popup in Controller.html`);
  blocks.sort((a, b) => a.start - b.start);
  for (let i = 1; i < blocks.length; i++) {
    if (blocks[i].start < blocks[i - 1].end && blocks[i].chunk && blocks[i - 1].chunk) {
      throw new Error(`lazy-split: ${blocks[i].id} is inside ${blocks[i - 1].id}; a game's markup moves whole, so keep it out of another's`);
    }
  }
  const moving = blocks.filter((b) => b.chunk);
  let html = '', at = 0;
  const byChunk = {};
  for (const b of moving) {
    html += controller.slice(at, b.start) + b.mark;
    at = b.end;
    (byChunk[b.chunk] ||= []).push([b.id, controller.slice(b.start, b.end)]);
  }
  html += controller.slice(at);

  // Every screen in exactly one place: the page, or one chunk's markup.
  const count = new Map();
  const tally = (s) => { for (const m of s.matchAll(/\bid="view-([a-z0-9-]+)"/g)) count.set(m[1], (count.get(m[1]) || 0) + 1); };
  tally(html);
  Object.values(byChunk).forEach((list) => list.forEach(([, h]) => tally(h)));
  const all = [...controller.matchAll(/\bid="view-([a-z0-9-]+)"/g)].map((m) => m[1]);
  const wrong = all.filter((v) => count.get(v) !== 1);
  if (wrong.length) throw new Error(`lazy-split: screens in no place or in two after the markup split: ${[...new Set(wrong)].join(', ')}`);

  // An id inside a game's markup may only be named by code that runs with that markup in
  // the page: its own chunk, or a chunk that loads it first. The shell and other chunks
  // run without it (the screen's chunk not yet loaded), so each of those is listed and checked.
  const ok = new Set(Object.entries(MARKUP_USES_OK).flatMap(([f, ids]) => ids.split(' ').map((id) => `${f}>${id}`)));
  const okPre = new Set(Object.entries(MARKUP_PREFIX_OK).flatMap(([f, ps]) => ps.split(' ').map((p) => `${f}>${p}`)));
  const problems = [];
  for (const b of moving) {
    const ids = [...controller.slice(b.start, b.end).matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    for (const [f, src] of sources) {
      if (/^Style(_|$)/.test(f) || f === 'Tailwind' || f === 'Logo') continue;
      const fc = fileChunk.get(f);
      if (fc && closure([fc]).has(b.chunk)) continue;
      if (!fc && !shellSet.has(f)) continue;
      for (const id of ids) {
        if (!src.includes(id)) continue;
        if (!new RegExp(`['"\`#]${id.replace(/[-$]/g, '\\$&')}(?![\\w-])`).test(src)) continue;
        if (!ok.has(`${f}>${id}`)) problems.push(`${f} (${fc ? 'chunk ' + fc : 'the shell'}) names #${id}, whose markup comes with chunk ${b.chunk}`);
      }
      // An id built from parts ('jo-phase-' + p, `jo-phase-${p}`) is a quoted prefix the
      // whole-id search above can't see (audit 7 Oct 2026, L1): a prefix ending at a '-' of a
      // moved id, followed by + or ${, is checked the same way.
      for (const m of src.matchAll(/['"`#]([A-Za-z][\w-]*-)(?:['"`]\s*\+|\$\{)/g)) {
        const pre = m[1];
        if (MARKUP_PREFIX_GENERIC.includes(pre) || okPre.has(`${f}>${pre}`)) continue;
        const id = ids.find((x) => x.startsWith(pre) && x.length > pre.length);
        if (id) problems.push(`${f} (${fc ? 'chunk ' + fc : 'the shell'}) builds an id from '${pre}' (as #${id}...), whose markup comes with chunk ${b.chunk}; checked, it goes in MARKUP_PREFIX_OK`);
      }
    }
  }
  problems.splice(0, problems.length, ...new Set(problems));
  if (problems.length) throw new Error(`lazy-split: code that can run before a game's markup is in the page names an element of it (put the code behind a door, or check it and add it to MARKUP_USES_OK):\n  ${problems.join('\n  ')}`);
  return { html, byChunk, views: moving.filter((b) => b.view).length, popups: moving.filter((b) => !b.view).length };
}

/** The code of a chunk: its files' scripts, one after another, in the page's order. */
export function chunkCode(chunk, sources, banner, markup = null, css = '', words = '') {
  // First a name of the chunk's own: a second copy of the file (a retry after a timeout,
  // JS_Lazy.html lzLoadOne, racing the first) declares it again, and the browser refuses
  // the whole script before running any of it - so a chunk never runs twice.
  // Then its words (lzWords: the TRANSLATIONS keys only it reads, text-split.mjs), its styles (lzStyle)
  // and its screens and popups (lzMarkup, whose data-i18n its words fill), into the page before any of its code runs.
  return `const __lzOnce_${chunk.id.replace(/[^\w$]/g, '_')} = 1;\n` +
    (words ? `lzWords(${words});\n` : '') +
    (css ? `lzStyle(${JSON.stringify(chunk.id)}, ${JSON.stringify(css)});\n` : '') +
    (markup && markup.length ? `lzMarkup(${JSON.stringify(markup)});\n` : '') + chunk.files.map((f) => {
    const src = sources.get(f);
    const parts = /\.js$/.test(f) ? [src] : [...src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    return parts.map((p) => (banner ? `/* ==== ${f} ==== */\n` : '') + p.replace(/\s+$/, '') + '\n;').join('\n');
  }).join('\n');
}

/* --- the registries' load order ----------------------------------------------
   ROOM_GAMES, TV_GAMES and RACE_UI are filled by whichever file runs, and on
   the one page that was the page's order; under chunks it is the chunks' order,
   which can be the other way round. Two bugs of 30 Sep 2026 came from that:
   the tournament wrapped the duels' renderers at its own load (tourWrap),
   before dots, X-O, خمّن مين, حرب السفن and chess - in chunks that run after
   it - had registered, so none of them got the tournament; and فوازير إيموجي's
   router (JS_RoomSolve) read the quiz's entry at load and replaced it, then
   the quiz chunk ran second and put the quiz back over the router. So, in both
   orders (the page's and the chunks'), an entry:
   - is written at load, without a guard, by one chunk only (a second writer
     yields: \`if (!(ROOM_GAMES.x && ROOM_GAMES.x.flag)) ROOM_GAMES.x = …\`);
   - is read at load (to keep or patch it) only after it was written, by a chunk
     that always loads the writer's chunk first;
   - wrapped by a wrapper (a function that reads ROOM_GAMES[its first
     parameter]), is wrapped by a call that runs after its last write, when the
     wrapper exists (a guarded \`if (typeof w === 'function') w('x')\` at the
     end of the writer's file does it). */
const REGISTRIES = ['ROOM_GAMES', 'TV_GAMES', 'RACE_UI'];

function registryFacts(scripts, file) {
  const out = { writes: [], reads: [], wrapCalls: [], wrappers: [], arrays: {}, objects: {}, forEachWrites: [] };
  scripts.forEach((src, si) => {
    const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });
    const at = (n) => [si, n.start];
    for (const st of ast.body) {
      if (st.type === 'VariableDeclaration') for (const d of st.declarations) {
        if (d.id.type !== 'Identifier' || !d.init) continue;
        if (d.init.type === 'ArrayExpression' && d.init.elements.every((e) => e && e.type === 'Literal' && typeof e.value === 'string')) out.arrays[d.id.name] = d.init.elements.map((e) => e.value);
        if (d.init.type === 'ObjectExpression') out.objects[d.id.name] = d.init.properties.filter((p) => p.type === 'Property' && !p.computed).map((p) => p.key.name || p.key.value);
      }
      if (st.type === 'FunctionDeclaration' && st.id && st.params[0] && st.params[0].type === 'Identifier') {
        const p = st.params[0].name;
        let reads = false;
        walk.full(st.body, (n) => {
          if (n.type === 'MemberExpression' && n.computed && n.object.type === 'Identifier' && REGISTRIES.includes(n.object.name) &&
              n.property.type === 'Identifier' && n.property.name === p) reads = true;
        });
        if (reads) out.wrappers.push(st.id.name);
      }
    }
    const fnsOf = (anc) => anc.slice(0, -1).filter((a) => /Function/.test(a.type));
    // a load-time `<list>.forEach(fn)`: the list's ids, or null
    const listOf = (obj) => {
      if (obj.type === 'ArrayExpression') return { lit: obj.elements.map((e) => e && e.type === 'Literal' ? e.value : null).filter(Boolean) };
      if (obj.type === 'Identifier') return { arr: obj.name };
      if (obj.type === 'CallExpression' && obj.callee.type === 'MemberExpression' && obj.callee.object.name === 'Object' &&
          obj.callee.property.name === 'keys' && obj.arguments[0] && obj.arguments[0].type === 'Identifier') return { obj: obj.arguments[0].name };
      return null;
    };
    walk.fullAncestor(ast, (node, _st, anc) => {
      const parent = anc[anc.length - 2];
      const fns = fnsOf(anc);
      // ROOM_GAMES[kind] = … inside `list.forEach(kind => …)` at load
      if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' && node.left.computed &&
          node.left.object.type === 'Identifier' && REGISTRIES.includes(node.left.object.name) && node.left.property.type === 'Identifier') {
        const fn = fns[fns.length - 1];
        if (fns.length === 1 && fn.params[0] && fn.params[0].name === node.left.property.name) {
          const call = anc[anc.indexOf(fn) - 1];
          if (call && call.type === 'CallExpression' && call.callee.type === 'MemberExpression' && call.callee.property.name === 'forEach') {
            const list = listOf(call.callee.object);
            if (list) out.forEachWrites.push({ reg: node.left.object.name, list, at: at(call) });
          }
        }
        return;
      }
      if (node.type === 'MemberExpression' && !node.computed && node.object.type === 'Identifier' && REGISTRIES.includes(node.object.name)) {
        if (fns.length) return; // inside a function: runs later, when everything is in
        const key = { reg: node.object.name, id: node.property.name, at: at(node) };
        const name = `${key.reg}.${key.id}`;
        if (parent && parent.type === 'AssignmentExpression' && parent.left === node) {
          const guarded = anc.some((a, i) => a.type === 'IfStatement' && anc[i + 1] !== a.test && src.slice(a.test.start, a.test.end).includes(name));
          out.writes.push({ ...key, guarded });
          return;
        }
        // an existence check (if (…), a && …, typeof …) is not a read that needs the entry
        const check = anc.some((a, i) => (a.type === 'IfStatement' && anc[i + 1] === a.test) ||
          (a.type === 'ConditionalExpression' && anc[i + 1] === a.test) ||
          (a.type === 'LogicalExpression' && anc[i + 1] === a.left) || (a.type === 'UnaryExpression' && a.operator === 'typeof'));
        if (!check) out.reads.push(key);
        return;
      }
      if (node.type === 'CallExpression' && !fns.length) {
        if (node.callee.type === 'Identifier' && node.arguments[0] && node.arguments[0].type === 'Literal') {
          out.wrapCalls.push({ fn: node.callee.name, list: { lit: [node.arguments[0].value] }, at: at(node) });
        }
        if (node.callee.type === 'MemberExpression' && node.callee.property.name === 'forEach' && node.arguments[0] && node.arguments[0].type === 'Identifier') {
          const list = listOf(node.callee.object);
          if (list) out.wrapCalls.push({ fn: node.arguments[0].name, list, at: at(node) });
        }
      }
    });
  });
  return out;
}

/** Throws when an entry's writes, reads and wraps can run in the wrong order (see above). */
export function checkRegistryOrder({ order, code, fileChunk, shellSet, sorted, deps }) {
  const facts = new Map();
  for (const f of order) {
    if (/^Style(_|$)/.test(f) || f === 'Tailwind' || f === 'Logo' || /\.js$/.test(f)) continue;
    facts.set(f, registryFacts(code.get(f), f));
  }
  const arrays = {}, objects = {}, wrapperFile = {};
  for (const [f, x] of facts) {
    Object.assign(arrays, x.arrays); Object.assign(objects, x.objects);
    x.wrappers.forEach((w) => { wrapperFile[w] = f; });
  }
  const ids = (list) => list.lit || arrays[list.arr] || objects[list.obj] || [];
  const pagePos = new Map(order.map((f, i) => [f, i]));
  const chunkIdx = new Map(sorted.map((id, i) => [id, i]));
  const closure = (id) => {
    const seen = new Set(), stack = [id];
    while (stack.length) { const c = stack.pop(); if (seen.has(c)) continue; seen.add(c); (deps[c] || []).forEach((d) => stack.push(d)); }
    return seen;
  };
  // Every event of every entry, with its file and place in the file.
  const ev = new Map(); // 'ROOM_GAMES.dots' -> [{kind, file, at, guarded}]
  const add = (reg, id, e) => { const k = `${reg}.${id}`; if (!ev.has(k)) ev.set(k, []); ev.get(k).push(e); };
  for (const [f, x] of facts) {
    x.writes.forEach((w) => add(w.reg, w.id, { kind: 'write', file: f, at: w.at, guarded: w.guarded }));
    x.forEachWrites.forEach((w) => ids(w.list).forEach((id) => add(w.reg, id, { kind: 'write', file: f, at: w.at, guarded: false })));
    x.reads.forEach((r) => add(r.reg, r.id, { kind: 'read', file: f, at: r.at }));
    x.wrapCalls.forEach((c) => {
      if (!wrapperFile[c.fn]) return;
      for (const id of ids(c.list)) for (const reg of ['ROOM_GAMES', 'TV_GAMES']) add(reg, id, { kind: 'wrap', file: f, at: c.at, fn: c.fn });
    });
  }
  const problems = [];
  for (const mode of ['page', 'chunks']) {
    // Where a file runs: the page's order, or its chunk's place (the shell first).
    const place = (f) => (mode === 'page' ? [pagePos.get(f)] : [shellSet.has(f) ? -1 : chunkIdx.get(fileChunk.get(f)), pagePos.get(f)]);
    const key = (e) => [...place(e.file), ...e.at];
    const before = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const x = a[i] ?? -1, y = b[i] ?? -1; if (x !== y) return x < y; } return false; };
    const chunkOf = (f) => (shellSet.has(f) ? null : fileChunk.get(f));
    // b's chunk is always there when a's runs: the shell, the same chunk, or one a's chunk loads first.
    const loadedWith = (a, b) => mode === 'page' || !chunkOf(b) || chunkOf(a) === chunkOf(b) || (chunkOf(a) && closure(chunkOf(a)).has(chunkOf(b)));
    for (const [name, list] of ev) {
      const writes = list.filter((e) => e.kind === 'write');
      if (!writes.length) continue;
      const plain = writes.filter((e) => !e.guarded);
      const owners = [...new Set(plain.map((e) => (mode === 'page' ? e.file : chunkOf(e.file) || e.file)))];
      if (owners.length > 1) problems.push(`${mode}: ${name} is set at load by ${[...new Set(plain.map((e) => e.file))].join(' and ')} - whichever runs second wins; make one yield (if (!(${name} && ${name}.<flag>)) …)`);
      for (const r of list.filter((e) => e.kind === 'read')) {
        const ok = writes.some((w) => before(key(w), key(r)) && loadedWith(r.file, w.file));
        if (!ok) problems.push(`${mode}: ${r.file} reads ${name} at load before it is set (by ${[...new Set(writes.map((w) => w.file))].join(', ')}) - read it when it is needed`);
      }
      const wraps = list.filter((e) => e.kind === 'wrap');
      if (wraps.length) {
        const last = writes.reduce((m, w) => (before(key(m), key(w)) ? w : m));
        const ok = wraps.some((c) => {
          const def = wrapperFile[c.fn];
          // A function is there from the start of its script: its file on the page, its whole chunk.
          const exists = mode === 'page' ? (c.file === def || pagePos.get(def) < pagePos.get(c.file)) : place(def)[0] <= place(c.file)[0];
          return exists && before(key(last), key(c)) && loadedWith(c.file, def);
        });
        if (!ok) problems.push(`${mode}: ${name} is wrapped (${[...new Set(wraps.map((c) => c.fn))].join(', ')}) before ${last.file} sets it - end ${last.file} with if (typeof ${wraps[0].fn} === 'function') ${wraps[0].fn}('${name.split('.')[1]}')`);
      }
    }
  }
  if (problems.length) throw new Error(`lazy-split: the registries can run in the wrong order:\n  ${[...new Set(problems)].join('\n  ')}`);
}

/* Word lists the page shares with the rooms server: one file, both sides
   (and ChessPuzzles.js, which only the page has). */
export const SHARED_LISTS = ['Common.js', 'RoomShared.js', 'Games.js', 'DisabledGames.js', 'Dice.js', 'Packs.js', 'MoveData.js', 'Faces.js', 'ChameleonWords.js', 'SpyfallPlaces.js', 'BombPrompts.js', 'EmojiRiddles.js', 'Proverbs.js', 'MonkeyWords.js', 'StopWords.js', 'TriviaQuestions.js', 'SkrewCards.js', 'UnoCards.js', 'DominoTiles.js', 'Connect4.js', 'Duels.js', 'DotsBoxes.js', 'Battleship.js', 'Chess.js', 'Chess4.js', 'Ludo.js', 'Snakes.js', 'BankAlhaz.js', 'GuessWho.js', 'Witness.js', 'Dark.js', 'Hangman.js', 'MiniGolf.js', 'PlayingCards.js', 'Skull.js', 'Estimation.js', 'Wire.js', 'Vault.js', 'Hear.js', 'Bowling.js', 'TicTacToe.js', 'WordleWords.js', 'Countries.js', 'SolveGames.js', 'SoloShared.js', 'ConnectionsWords.js', 'Sudoku.js', 'Queens.js', 'Tango.js', 'Nonogram.js', 'Mines.js', 'Strands.js', 'WordWheel.js', 'BoggleWords.js', 'Boggle.js', 'Pinpoint.js', 'QuizStreak.js', 'ChessPuzzles.js', 'Missions.js', 'Laser.js', 'OracleQuestions.js', 'OraclePeople.js', 'OracleCharacters.js', 'OracleAnimals.js', 'OracleThings.js', 'OracleCreators.js', 'OracleApps.js', 'OraclePlaces.js', 'Oracle.js', 'Hesba.js', 'Blockway.js'];

/** Reads Controller.html, every file it includes and the shared lists. */
export async function readPage(root, readFile, path) {
  // Line endings as git stores them (LF), whatever the checkout wrote: a Windows
  // checkout's CRLF would otherwise reach the page, a byte per line.
  // JS_Translations.html and JS_GameRules.html come with every game's own entries put in (game-text.cjs).
  const read = async (name) => gameText.mergeGameText(name, (await readFile(srcPath(name), 'utf8')).replace(/\r\n/g, '\n'));
  const controller = await read('Controller.html');
  const includes = [...controller.matchAll(/<\?!=\s*include\('([^']+)'\);?\s*\?>/g)].map((m) => m[1]);
  const sources = new Map();
  for (const n of includes) sources.set(n, await read(`${n}.html`));
  for (const n of SHARED_LISTS) sources.set(n, await read(n));
  // On the page the lists come after the styles and before the scripts.
  const styles = includes.filter((n) => !/^JS_/.test(n));
  const order = [...styles, ...SHARED_LISTS, ...includes.filter((n) => /^JS_/.test(n))];
  const roomGameIds = roomGameIdsOf(sources.get('Games.js'));
  return { controller, includes, sources, order, roomGameIds };
}

/** The ids of the room games (ROOM_GAME_IDS, built from GAME_LIST in Games.js). */
export function roomGameIdsOf(gamesJs) {
  const ids = new Function(gamesJs + '\nreturn ROOM_GAME_IDS;')();
  if (!ids || !ids.length) throw new Error('lazy-split: no room games in Games.js');
  return ids;
}

/* --- putting the page together ------------------------------------------------
   Controller.html with its includes: the shell's inlined, a chunk's left out
   (its code goes to its own file), the shared lists the shell needs inlined at
   their comment, the map (window.LZ_MANIFEST) at the chunk-map comment before
   JS_Lazy.html, and the boot line (lzBootWrite) at the end of the body. With
   `whole`, the page as it was: everything inlined, no map, no chunk files.

   name(chunk, code) gives a chunk's file name (the site's carries its hash);
   prepareMarkup(html) treats a game's screens as the page's markup is treated
   (the site's minifying), so the markup a chunk brings is what the page had.
   Returns { html, chunks: [{ id, deps, file, code }], manifest, plan }; the
   template values (<?!= … ?>) are left for the caller. */
const LISTS_MARK = /<!-- tools\/build-site\.mjs and build-preview\.mjs inline the word lists[^\n]*-->/;
const MAP_MARK = /<!-- tools\/build-site\.mjs and build-preview\.mjs write the map of the chunks here[^\n]*-->/;
const BOOT_MARK = /<!-- tools\/build-site\.mjs and build-preview\.mjs write the boot line here[^\n]*-->/;

export async function assemble({ root, readFile, path, whole = false, name = (c) => `${c.id}.js`, banner = false, base = 'g/', prepare = async (code) => code, prepareMarkup = (h) => h, prepareCss = async (css) => css, splitCss = true, splitText = true }) {
  const page = await readPage(root, readFile, path);
  let html = page.controller;
  for (const m of [LISTS_MARK, MAP_MARK, BOOT_MARK]) {
    if (!m.test(html)) throw new Error(`Controller.html: a build comment is missing (${m.source.slice(0, 70)}…)`);
  }
  const tags = [...html.matchAll(/<\?!=\s*include\('([^']+)'\);?\s*\?>/g)];
  const script = (code) => `<script>\n${code}\n</script>`;

  if (whole) {
    for (const [tag, n] of tags) html = html.replace(tag, () => page.sources.get(n));
    html = html.replace(LISTS_MARK, () => SHARED_LISTS.map((n) => script(page.sources.get(n))).join('\n    '));
    html = html.replace(MAP_MARK, '').replace(BOOT_MARK, '');
    return { html, chunks: [], manifest: null, plan: null };
  }

  const p = plan(page);
  const shell = new Set(p.shell);
  // The page without the games' screens and popups (a comment in each one's place).
  html = p.markup.html;
  // And without the rules that are one game's alone (css-split.mjs; CSS_SPLIT=0 keeps them all).
  const styles = splitCss ? chunkStyles(page, p) : null;
  // And without the words only one chunk reads (text-split.mjs; TEXT_SPLIT=0 keeps them all).
  const words = splitText ? chunkWords(page, p, root) : null;
  const part = (n) => (words && n === 'JS_Translations' ? words.source
    : styles && styles.parts.has(n) ? styles.parts.get(n) : page.sources.get(n));
  for (const [tag, n] of tags) html = html.replace(tag, () => (shell.has(n) ? part(n) : ''));
  html = html.replace(LISTS_MARK, () => SHARED_LISTS.filter((n) => shell.has(n)).map((n) => script(page.sources.get(n))).join('\n    '));

  const chunks = [];
  for (const c of p.chunks) {
    const markup = (p.markup.byChunk[c.id] || []).map(([id, h]) => [id, prepareMarkup(h)]);
    const css = styles && styles.byChunk[c.id] ? await prepareCss(styles.byChunk[c.id]) : '';
    const code = await prepare(chunkCode(c, page.sources, banner, markup, css, words && words.byChunk[c.id]), c);
    chunks.push({ id: c.id, deps: c.deps, code, file: name(c, code), css: css.length });
  }
  const manifest = {
    base,
    order: chunks.map((c) => c.id),
    chunks: Object.fromEntries(chunks.map((c) => [c.id, c.deps.length ? { f: c.file, d: c.deps } : { f: c.file }])),
    views: p.views, rooms: p.rooms, games: p.games
  };
  html = html.replace(MAP_MARK, () => script(`window.LZ_MANIFEST = ${JSON.stringify(manifest).replace(/</g, '\\u003c')};`));
  html = html.replace(BOOT_MARK, () => script('if (window.lzBootWrite) lzBootWrite();'));
  return { html, chunks, manifest, plan: p, styles: styles && styles.stats, words: words && words.stats };
}

/** The TRANSLATIONS keys that are one chunk's alone (text-split.mjs), out of the shell's JS_Translations. */
export function chunkWords(page, p, root) {
  const fileChunk = new Map();
  for (const [id, files] of Object.entries(CHUNKS)) for (const f of files) fileChunk.set(f, id);
  // Who can name a key: every page file and list but the translations themselves, the page's
  // markup and each chunk's screens, and everything the rooms server runs (the shell's, always).
  const owners = [], chunkFiles = [];
  for (const [f, src] of page.sources) {
    if (f === 'JS_Translations') continue;
    const c = fileChunk.get(f) || 'shell';
    owners.push([c, src]);
    if (c !== 'shell') (/\.js$/.test(f) ? [src] : [...src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1])).forEach((code) => chunkFiles.push([c, code]));
  }
  owners.push(['shell', p.markup.html]);
  for (const [c, list] of Object.entries(p.markup.byChunk)) owners.push([c, list.map(([, h]) => h).join('\n')]);
  const build = readFileSync(nodePath.join(root, 'rooms-worker', 'build.mjs'), 'utf8');
  const files = /const FILES = \[([^\]]*)\]/.exec(build);
  if (!files) throw new Error('lazy-split: no FILES in rooms-worker/build.mjs (text-split reads what the rooms server runs)');
  for (const m of files[1].matchAll(/'([^']+)'/g)) owners.push(['shell', readFileSync(srcPath(m[1]), 'utf8')]);
  const srcDir = nodePath.join(root, 'rooms-worker', 'src');
  for (const f of readdirSync(srcDir)) if (/\.m?js$/.test(f)) owners.push(['shell', readFileSync(nodePath.join(srcDir, f), 'utf8')]);
  const deps = Object.fromEntries(p.chunks.map((c) => [c.id, c.deps]));
  const closures = new Map();
  const closure = (id) => {
    if (!closures.has(id)) {
      const seen = new Set(), stack = [id];
      while (stack.length) { const x = stack.pop(); if (seen.has(x)) continue; seen.add(x); (deps[x] || []).forEach((d) => stack.push(d)); }
      closures.set(id, seen);
    }
    return closures.get(id);
  };
  return splitWords({ translations: page.sources.get('JS_Translations'), owners, closure, chunkFiles });
}

/** The rules of the stylesheet that are one chunk's alone (css-split.mjs), out of the shell's parts. */
export function chunkStyles(page, p) {
  const fileChunk = new Map();
  for (const [id, files] of Object.entries(CHUNKS)) for (const f of files) fileChunk.set(f, id);
  // Who writes what: every page script and list, the page's markup, and each chunk's screens.
  const owners = [];
  for (const [f, src] of page.sources) {
    if (/^Style(_|$)/.test(f) || f === 'Tailwind' || f === 'Logo') continue;
    owners.push([fileChunk.get(f) || 'shell', /\.js$/.test(f) ? 'js' : 'html', src]);
  }
  owners.push(['shell', 'html', p.markup.html]);
  for (const [c, list] of Object.entries(p.markup.byChunk)) owners.push([c, 'html', list.map(([, h]) => h).join('\n')]);
  const deps = Object.fromEntries(p.chunks.map((c) => [c.id, c.deps]));
  const closures = new Map();
  const closure = (id) => {
    if (!closures.has(id)) {
      const seen = new Set(), stack = [id];
      while (stack.length) { const x = stack.pop(); if (seen.has(x)) continue; seen.add(x); (deps[x] || []).forEach((d) => stack.push(d)); }
      closures.set(id, seen);
    }
    return closures.get(id);
  };
  const related = (c) => { const r = new Set(closure(c)); for (const x of Object.keys(deps)) if (closure(x).has(c)) r.add(x); return [...r]; };
  const styleParts = p.shell.filter((n) => /^Style(_|$)/.test(n)).map((n) => [n, page.sources.get(n)]);
  return splitStyles({ styleParts, owners, related, closure });
}
