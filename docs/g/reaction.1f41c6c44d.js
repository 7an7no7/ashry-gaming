const __lzOnce_reaction=1;lzWords({ar:{rx_fakes:"خدعة",rx_focus:"ركّز!"},en:{rx_fakes:"Fakes",rx_focus:"Focus!"}}),lzStyle("reaction","#view-play-reaction{background-color:var(--night)}"),lzMarkup([["view-room-reaction",'<div id="view-room-reaction" class="hidden" data-accent="rose"></div>']]);const RX_TEXT={ar:{reaction_wait:"استنى...",reaction_tap:"دوس!",reaction_too_soon:"بدري أوي! ❌",reaction_winner:"كسبت! 🏆",reaction_ms:"مللي ثانية",rx_fake_word:"استنى!",rx_fooled:"اتضحك عليك! 😜",rx_tie:"تعادل! 🤝",rx_again_tap:"دوس عشان تلعبوا تاني 🔄",rx_lobby_hint:"كل الموبايلات والتلفزيون يخضرّوا في نفس اللحظة. ٥ جولات: أسرع تلاتة كل جولة ياخدوا ٣ و٢ و١، واللي يدوس قبل الخضرا ✖.",rx_wait_sub:"لما تخضرّ دوس!",rx_early:"بدري! ✖",rx_no_tap:"ماداسش",rx_your_time:"وقتك",rx_round_of:"الجولة",rx_round_rows:"مين داس الأول؟",rx_tapped:"داسوا: {n} من {m}",rx_next_in:"الجولة الجاية بعد {n}…",rx_next_now:"الجولة الجاية دلوقتي",rx_watching:"بتتفرّج: هتلعب في اللعبة الجاية",rx_points:"النقط",rx_play_again:"العب تاني",rx_winner:"{name} أسرع إيد!",rx_tv_tap:"دوس على موبايلك!",rx_c_red:"أحمر",rx_c_green:"أخضر",rx_c_blue:"أزرق",rx_c_yellow:"أصفر",rx_focus_sub:"دوس لما الكلمة ولونها يتفقوا",rx_mode:"طريقة اللعب",rx_mode_points:"نقط · ٥ جولات",rx_mode_ko:"خروج المغلوب",rx_ko_hint:"كل جولة الأبطأ (أو اللي ✖) يخرج، لحد ما يفضل اتنين: نهائي أحسن من ٣.",rx_ko_left:"باقيين: {n}",rx_ko_out:"خرج",rx_ko_out_line:"{name} خرج 👋",rx_ko_you_out:"خرجت! بتتفرّج على الباقيين",rx_ko_final:"النهائي",rx_ko_best3:"أحسن من ٣",rx_ko_took:"{name} خد الجولة",rx_ko_nobody:"محدش خد الجولة دي: تتعاد",rx_ko_void:"النهائي خلص من غير فايز: محدش داس ٣ جولات ورا بعض"},en:{reaction_wait:"Wait...",reaction_tap:"TAP!",reaction_too_soon:"Too Soon! ❌",reaction_winner:"Winner! 🏆",reaction_ms:"ms",rx_fake_word:"Wait!",rx_fooled:"Gotcha! 😜",rx_tie:"TIE! 🤝",rx_again_tap:"Tap to play again 🔄",rx_lobby_hint:"Every phone and the TV turn green at the same moment. 5 rounds: the fastest three each round get 3, 2 and 1, and a tap before the green is ✖.",rx_wait_sub:"Tap when it turns green!",rx_early:"Too soon! ✖",rx_no_tap:"No tap",rx_your_time:"Your time",rx_round_of:"Round",rx_round_rows:"Who tapped first?",rx_tapped:"Tapped: {n} of {m}",rx_next_in:"Next round in {n}…",rx_next_now:"Next round now",rx_watching:"You're watching: you'll play in the next game",rx_points:"Points",rx_play_again:"Play again",rx_winner:"{name} has the fastest hand!",rx_tv_tap:"Tap on your phone!",rx_c_red:"RED",rx_c_green:"GREEN",rx_c_blue:"BLUE",rx_c_yellow:"YELLOW",rx_focus_sub:"Tap when the word and its colour agree",rx_mode:"Way to play",rx_mode_points:"Points · 5 rounds",rx_mode_ko:"Knockout",rx_ko_hint:"Each round the slowest (or ✖) is out, until two are left: a best-of-three final.",rx_ko_left:"Left: {n}",rx_ko_out:"Out",rx_ko_out_line:"{name} is out 👋",rx_ko_you_out:"You're out! Watching the rest",rx_ko_final:"The final",rx_ko_best3:"best of three",rx_ko_took:"{name} takes the round",rx_ko_nobody:"Nobody took this round: it's played again",rx_ko_void:"The final ended with no winner: nobody tapped three rounds in a row"}},RX_CSS=`
:root { --night-ink: #ffffff; }
.rx-half {
flex: 1; position: relative; overflow: hidden;
display: flex; flex-direction: column; align-items: center; justify-content: center;
padding: var(--sp-4); cursor: pointer;
background: var(--night); color: var(--night-ink);
transition: background-color 80ms linear;
-webkit-tap-highlight-color: transparent; user-select: none; -webkit-user-select: none;
}
.rx-half--flip { transform: rotate(180deg); }
.rx-half.is-wait, .rx-half.is-bad { background: var(--danger-btn); color: var(--danger-on); }
.rx-half.is-go, .rx-half.is-win { background: var(--success-btn); color: var(--success-on); }
.rx-half.is-go { transition: none; }   /* the green is there at once: the time is counted from its frame */
.rx-half.is-fake, .rx-half.is-tie { background: var(--pop); color: var(--pop-on); }
.rx-half.is-idle { background: var(--night); color: var(--night-ink); }
/* «ركّز!» (875): the word on the night, in the colour it is written in (the night is dark in both
   themes, so these four inks read the same in light and dark). */
.rx-half.is-focus { background: var(--night); color: var(--night-ink); }
.rx-ink { font-family: var(--font-display); font-weight: 900; text-shadow: 0 0 0.6em color-mix(in srgb, currentColor 45%, transparent); }
.rx-ink--red { color: #ff5c5c; }
.rx-ink--green { color: #4ade80; }
.rx-ink--blue { color: #60a5fa; }
.rx-ink--yellow { color: #facc15; }
.rx-ko { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: var(--sp-2); text-align: center; }
.rx-ko__line { width: 100%; font-weight: 800; color: var(--text); }
.rx-ko__vs { display: flex; align-items: center; justify-content: center; gap: var(--sp-3); width: 100%; font-weight: 800; color: var(--text); }
.rx-ko__dots { display: inline-flex; gap: 4px; }
.rx-ko__dot { width: 0.7rem; height: 0.7rem; border-radius: var(--r-full); background: var(--surface-3); }
.rx-ko__dot.is-on { background: var(--accent); }
.rx-chip.is-out { opacity: 0.55; text-decoration: line-through; }
.reaction-divider { flex: none; height: 0.5rem; width: 100%; background: var(--night); }
#view-play-reaction { background: var(--night); }
.rx-msg { position: relative; display: flex; flex-direction: column; align-items: center; gap: var(--sp-3); text-align: center; width: 100%; }
.rx-big { font-family: var(--font-display); font-weight: 900; font-size: clamp(2.25rem, 11vmin, 4.5rem); line-height: 1.1; overflow-wrap: anywhere; }
.rx-sub { font-weight: 800; font-size: var(--fs-h2); opacity: 0.9; }
.rx-again { margin-top: var(--sp-5); font-weight: 700; font-size: var(--fs-h3); opacity: 0.85; }
.rx-again--pulse { animation: rxAgain 1.6s ease-in-out infinite; }
.rx-msg--dim .rx-big { opacity: 0.35; }
.rx-msg--icon .rx-big { font-size: clamp(4.5rem, 24vmin, 9rem); }
.rx-big .metric { color: inherit; }
.rx-msg--pop .rx-big { animation: rxSlam 0.32s cubic-bezier(.2, 1.6, .4, 1) both; }
@keyframes rxSlam { from { opacity: 0; transform: scale(2.2); } to { opacity: 1; transform: none; } }
@keyframes rxAgain { 50% { opacity: 0.45; } }
.rx-burst {
position: absolute; inset-inline-start: 50%; top: 50%; width: 120%; aspect-ratio: 1; margin-inline-start: -60%; translate: 0 -50%;
border-radius: 50%; background: radial-gradient(circle, color-mix(in srgb, var(--success-on) 35%, transparent) 0 30%, transparent 62%);
opacity: 0; pointer-events: none;
}
.rx-burst-clip { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; pointer-events: none; }
.rx-pad--go .rx-burst { animation: rxBurst 0.55s ease-out both; }
@keyframes rxBurst { from { opacity: 1; transform: scale(0.15); } to { opacity: 0; transform: scale(1.4); } }
.rx-room { display: flex; flex-direction: column; gap: var(--sp-3); }
.rx-pad {
width: 100%; min-height: 16rem; border: 0; border-radius: var(--r-2xl); font: inherit;
box-shadow: var(--sh-3); touch-action: manipulation;
}
.rx-pad:disabled { cursor: default; }
.rx-pad .rx-big { font-size: clamp(2.25rem, 10vmin, 3.75rem); }
.rx-count { text-align: center; font-weight: 700; color: var(--text-2); font-size: var(--fs-sm); margin: 0; }
.rx-count:empty { display: none; }
.rx-rows .eyebrow { margin-bottom: var(--sp-2); }
.rx-row.is-out { opacity: 0.65; }
.rx-row.is-me .status-row__name { font-weight: 900; }
.rx-rank {
flex: none; min-width: 1.75rem; height: 1.75rem; border-radius: var(--r-full);
display: inline-flex; align-items: center; justify-content: center;
background: var(--accent-soft); color: var(--accent-ink); font-weight: 800; font-size: var(--fs-sm);
}
.rx-ms { color: var(--text-2); font-size: var(--fs-sm); font-weight: 700; white-space: nowrap; }
.rx-row--rise { animation: rxRise 0.45s var(--ease-out) both; animation-delay: var(--at, 0ms); }
@keyframes rxRise { from { opacity: 0; transform: translateY(0.75rem); } to { opacity: 1; transform: none; } }
.rx-over { text-align: center; }
.rx-over__line { font-family: var(--font-display); font-weight: 900; font-size: var(--fs-h1); color: var(--accent-ink); }
@media (orientation: landscape) and (max-height: 500px) {
.rx-pad { min-height: 10rem; }
.rx-pad .rx-big { font-size: 2.25rem; }
}
@media (min-width: 900px) {
.rx-room { max-width: 40rem; margin-inline: auto; width: 100%; }
.rx-pad { min-height: 18rem; }
}
.rx-tv { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(24vmin, 1fr); gap: 3vmin; align-items: center; height: 100%; }
.rx-tv__stage { display: flex; flex-direction: column; gap: 1.5vmin; min-width: 0; }
.rx-tv__side { display: flex; flex-direction: column; gap: 1.5vmin; min-width: 0; }
.rx-pad--tv { cursor: default; }
body.is-tv-view .rx-pad--tv { min-height: 56vh; border-radius: var(--tv-r); }
body.is-tv-view .rx-pad--tv .rx-big { font-size: var(--tv-xl); }
body.is-tv-view .rx-pad--tv .rx-sub { font-size: var(--tv-md); }
`;function rxText(){return Object.assign({},TRANSLATIONS[appState.lang],RX_TEXT[appState.lang==="en"?"en":"ar"])}function rxStyleOn(){if(document.getElementById("rx-style"))return;const st=document.createElement("style");st.id="rx-style",st.textContent=RX_CSS,document.body.appendChild(st)}rxStyleOn();const RXR_FLOOR_MS=100,RXR_MEDALS=["🥇","🥈","🥉"],rxr={gap:1/0,sent:"",mine:null,timer:null,seen:new Set};function rxrNoteTime(state){state&&typeof state.serverNow=="number"&&typeof state.receivedAt=="number"&&(rxr.gap=Math.min(rxr.gap,state.receivedAt-state.serverNow))}const rxrServerNow=()=>isFinite(rxr.gap)?Date.now()-rxr.gap:Date.now(),rxrTapAt=()=>isFinite(rxr.gap)?Date.now()-rxr.gap:null,rxrT=()=>rxText(),rxrFill=(str,vars)=>String(str||"").replace(/\{(\w+)\}/g,(m,k)=>vars[k]!==void 0?vars[k]:m),rxrOnce=key=>!key||rxr.seen.has(key)?!1:(rxr.seen.size>300&&rxr.seen.clear(),rxr.seen.add(key),!0),rxrRoundKey=state=>roomDealKey(state)+"|"+((state.shared||{}).round||0),rxrNameOf=(state,id)=>((state.players||[]).find(p=>p.id===id)||{}).name||"";function rxrOpts(){return recallOptions("reaction",{fakes:!0,focus:!1,mode:"points"})}function rxrSetOpt(key,v){rememberOptions("reaction",{[key]:v});const setup=document.getElementById("room-host-setup");setup&&delete setup.dataset.sig,Room.state&&routeRoomState(Room.state)}function rxrSetFakes(on){rxrSetOpt("fakes",!!on)}const rxrKo=s=>!!(s&&s.settings&&s.settings.mode==="knockout"),rxrPlaying=state=>{const s=state.shared||{};return(s.roster||[]).indexOf(Room.me)!==-1&&(!rxrKo(s)||(s.alive||[]).indexOf(Room.me)!==-1)},rxrWordHtml=(L,word)=>`<span class="rx-ink rx-ink--${escapeHTML(word.ink)}">${escapeHTML(L["rx_c_"+word.w]||"")}</span>`;function rxrMine(state){const srv=((state.shared||{}).taps||[]).find(x=>x.id===Room.me);return srv?srv.ms===null&&!srv.foul?null:{ms:srv.ms,foul:srv.foul||null,sure:!0}:rxr.mine&&rxr.mine.key===rxrRoundKey(state)?rxr.mine:null}function rxrPadHtml(state,s,o){const L=rxrT(),tv=!!(o&&o.tv),mine=tv?null:rxrMine(state),fake=s.phase==="wait"&&s.fake?s.fake.kind:"";let look,big,sub="",extra="";mine&&mine.foul?(look="bad",big=escapeHTML(mine.foul==="fake"?L.rx_fooled:L.rx_early)):mine?(look="win",big=`<span class="metric" dir="ltr"><span data-rx-ms="${mine.ms}">${mine.ms}</span> ms</span>`,sub=escapeHTML(L.rx_your_time)):s.settings&&s.settings.focus&&(s.phase==="wait"||s.phase==="go")&&s.word?(look="focus",big=rxrWordHtml(L,s.word),sub=escapeHTML(L.rx_focus_sub),extra=motionOff()?"":"rx-msg--pop"):s.phase==="go"?(look="go",big=escapeHTML(L.reaction_tap),sub=tv?escapeHTML(L.rx_tv_tap):"",extra="rx-msg--go"):s.phase==="result"?(look="idle",big="⏱",sub=escapeHTML(L.rx_no_tap),extra="rx-msg--icon"):fake==="yellow"?(look="fake",big="⚡",extra="rx-msg--icon"):fake?(look="wait",big=fake==="cat"?"🐱":escapeHTML(L.rx_fake_word),extra=(fake==="cat"?"rx-msg--icon ":"")+(motionOff()?"":"rx-msg--pop")):(look="wait",big=escapeHTML(L.reaction_wait),sub=escapeHTML(L.rx_wait_sub));const inner=`${s.phase==="go"&&look==="go"?'<i class="rx-burst-clip" aria-hidden="true"><i class="rx-burst"></i></i>':""}<div class="rx-msg ${extra}"><div class="rx-big">${big}</div>${sub?`<div class="rx-sub">${sub}</div>`:""}</div>`;if(tv)return`<div class="rx-pad rx-pad--tv rx-half is-${look}" data-rx-pad>${inner}</div>`;const live=(s.phase==="wait"||s.phase==="go")&&!mine;return`<button type="button" class="rx-pad rx-half is-${look}" data-rx-pad ${live?"":"disabled"}
            onpointerdown="rxrTap(event)" onclick="rxrTap(event)" aria-label="${escapeHTML(L.reaction_tap)}">${inner}</button>`}function rxrRowsHtml(state,s){const L=rxrT(),rows=s.rows||[];if(!rows.length)return"";const me=Room.me,rise=motionFirst(["rxr-rows",roomDealKey(state),s.round].join("|")),n=rows.length,html=rows.map((r,i)=>{const out=r.ms===null,rank=r.foul?"✖":out?"—":r.pts&&RXR_MEDALS[i]||String(i+1),what=r.foul==="fake"?L.rx_fooled:r.foul?L.rx_early:out?L.rx_no_tap:"",ko=r.out?`<span class="badge badge--danger">👋 ${escapeHTML(L.rx_ko_out)}</span>`:r.win?'<span class="badge badge--accent" dir="ltr">🏆 +1</span>':"";return`<div class="status-row rx-row ${out||r.out?"is-out":""} ${r.id===me?"is-me":""} ${rise?"rx-row--rise":""}" style="--at:${(n-1-i)*140}ms">
      <span class="rx-rank">${rank}</span>
      <div class="status-row__body"><div class="status-row__name">${escapeHTML(r.name||rxrNameOf(state,r.id))}</div></div>
      ${out?`<span class="rx-ms">${escapeHTML(what)}</span>`:`<span class="rx-ms metric" dir="ltr"><span data-rx-ms="${r.ms}">${r.ms}</span> ms</span>`}
      ${r.pts?`<span class="badge badge--accent" dir="ltr">+${r.pts}</span>`:""}${ko}
    </div>`}).join("");return`<div class="card card--tight rx-rows" ${rise?`data-reveal-ms="${n*140+300}"`:""}>
    <div class="eyebrow">${escapeHTML(L.rx_round_of)} <span class="metric">${rxrRoundText(s)}</span> · ${escapeHTML(L.rx_round_rows)}</div>${html}</div>`}const rxrRoundText=s=>rxrKo(s)?String(s.round||1):`${s.round||1}/${s.rounds||5}`;function rxrKoHtml(state,s){if(!rxrKo(s))return"";const L=rxrT(),name=id=>escapeHTML(rxrNameOf(state,id)),f=s.final;if(f){const side=id=>`<span>${name(id)}</span><span class="rx-ko__dots" aria-label="${(f.wins||{})[id]||0}">${Array.from({length:2},(_,i)=>`<i class="rx-ko__dot ${i<((f.wins||{})[id]||0)?"is-on":""}"></i>`).join("")}</span>`,line2=s.phase==="result"?s.lastWin?rxrFill(L.rx_ko_took,{name:"⁨"+rxrNameOf(state,s.lastWin)+"⁩"}):(s.rows||[]).length?L.rx_ko_nobody:"":"";return`<div class="card card--tight rx-ko"><div class="eyebrow" style="width:100%">🏁 ${escapeHTML(L.rx_ko_final)} · ${escapeHTML(L.rx_ko_best3)}</div>
      <div class="rx-ko__vs">${side(f.ids[0])}<span class="tx-muted">×</span>${side(f.ids[1])}</div>${line2?`<div class="rx-ko__line">${escapeHTML(line2)}</div>`:""}</div>`}const alive=(s.roster||[]).filter(id=>(s.alive||[]).indexOf(id)!==-1),outs=(s.roster||[]).filter(id=>(s.outRound||{})[id]).sort((a,b)=>s.outRound[b]-s.outRound[a]);return`<div class="card card--tight rx-ko">${s.phase==="result"&&s.lastOut?`<div class="rx-ko__line">${escapeHTML(rxrFill(L.rx_ko_out_line,{name:"⁨"+rxrNameOf(state,s.lastOut)+"⁩"}))}</div>`:""}<div class="eyebrow" style="width:100%">${escapeHTML(rxrFill(L.rx_ko_left,{n:alive.length}))}</div>
    ${alive.map(id=>`<span class="chip rx-chip">${name(id)}</span>`).join("")}${outs.map(id=>`<span class="chip rx-chip is-out">${name(id)}</span>`).join("")}</div>`}function rxrOverHtml(state,s){const L=rxrT(),board=s.board||[],top=board[0],line=rxrKo(s)&&s.final&&!s.final.winner&&(Number(s.final.void)||0)>=3?`<div class="rx-over__line">${escapeHTML(L.rx_ko_void||"")}</div>`:top&&top.score>0?`<div class="rx-over__line">⚡ ${escapeHTML(rxrFill(L.rx_winner,{name:"⁨"+top.name+"⁩"}))}</div>`:"",podium=renderPodium(state,board);return`<div class="card rx-over">${line}${podium}</div>`}function rxrCountText(state){const s=state.shared||{},roster=(s.roster||[]).filter(id=>(state.players||[]).some(p=>p.id===id)&&(!rxrKo(s)||(s.alive||[]).indexOf(id)!==-1));return rxrFill(rxrT().rx_tapped,{n:(s.taps||[]).length,m:roster.length})}ROOM_GAMES.reaction={lateJoin:!0,lobbyOptions(state){if(!state.youAreHost)return"";const L=rxrT(),o=rxrOpts(),ko=o.mode==="knockout",sw=(id,label,on,call,hint)=>`<div class="field">
        <label class="switch-row" for="${id}">
          <span class="field__label">${escapeHTML(label)}</span>
          <span class="switch">
            <input type="checkbox" id="${id}" role="switch" ${on?"checked":""} onchange="${call}">
            <span class="switch__track" aria-hidden="true"></span>
          </span>
        </label>
        <p class="field__hint">${escapeHTML(hint)}</p>
      </div>`;return`
      <div class="card card--tight">
        <div class="field">
          <label class="field__label">${escapeHTML(L.rx_mode)}</label>
          <div class="segmented" role="group">
            <button type="button" class="segmented__item ${ko?"":"is-active"}" onclick="rxrSetOpt('mode', 'points')">${escapeHTML(L.rx_mode_points)}</button>
            <button type="button" class="segmented__item ${ko?"is-active":""}" onclick="rxrSetOpt('mode', 'knockout')">${escapeHTML(L.rx_mode_ko)}</button>
          </div>
          <p class="field__hint">${escapeHTML(ko?L.rx_ko_hint:L.rx_lobby_hint)}</p>
        </div>
        ${sw("rxr-focus",L.rx_focus,!!o.focus,"rxrSetOpt('focus', this.checked)",L.rx_focus_hint)}
        ${o.focus?"":sw("rxr-fakes",L.rx_fakes,!!o.fakes,"rxrSetFakes(this.checked)",L.rx_fakes_hint)}
      </div>`},startPayload(){const o=rxrOpts();return{fakes:!o.focus&&!!o.fakes,focus:!!o.focus,mode:o.mode==="knockout"?"knockout":"points"}},render(state){appState.currentView!=="room-reaction"&&setView("room-reaction");const el=document.getElementById("view-room-reaction");if(!el)return;rxrNoteTime(state);const L=rxrT(),s=state.shared||{},me=Room.me,inGame=(s.roster||[]).indexOf(me)!==-1,playing=rxrPlaying(state),ko=rxrKo(s),mine=rxrMine(state),myPts=(s.points||{})[me]||0,sig=["rxr",roomDealKey(state),s.phase,s.round,s.fake?s.fake.kind:"",s.word?s.word.w+s.word.ink+s.word.n:"",mine?mine.ms+":"+mine.foul+":"+!!mine.sure:"",(s.rows||[]).map(r=>r.id+":"+r.ms+":"+r.pts).join(","),JSON.stringify(s.board||[]),ko?JSON.stringify([s.alive,s.final,s.lastOut,s.lastWin]):"",state.youAreHost,inGame,playing,appState.lang].join("|");renderRoomFrame(el,sig,()=>{const head=`
        <div class="play-head rx-head">
          <span class="badge">${escapeHTML(L.round)} <span class="metric">${rxrRoundText(s)}</span></span>
          ${inGame&&!ko?`<span class="badge badge--accent">${escapeHTML(L.rx_points)} <span class="metric">${myPts}</span></span>`:""}
          ${ko?`<span class="badge badge--accent">${escapeHTML(s.final?L.rx_ko_final:L.rx_mode_ko)}</span>`:""}
          ${s.settings&&s.settings.focus?`<span class="badge">🎨 ${escapeHTML(L.rx_focus)}</span>`:""}
          ${s.settings&&s.settings.fakes?`<span class="badge">🐱 ${escapeHTML(L.rx_fakes)}</span>`:""}
        </div>`;let main="";s.phase==="gameover"?main=rxrOverHtml(state,s):playing?main=rxrPadHtml(state,s):main=`${s.phase==="result"?"":rxrPadHtml(state,s,{tv:!0})}<div class="waiting-note">${escapeHTML(inGame&&ko?L.rx_ko_you_out:L.rx_watching)}</div>`;const count=s.phase==="wait"||s.phase==="go"?`<p class="rx-count" data-rx-count>${escapeHTML(rxrCountText(state))}</p>`:"",next=s.phase==="result"?'<p class="rx-count" data-rx-next></p>':"",host=s.phase==="result"?roomMoveOnHtml(state,roomHostRow([[L.rx_next_now,`roomAct('nextRound', { round: ${Number(s.round)||0} })`,"secondary"]])):s.phase==="gameover"&&state.youAreHost?`<div class="btn-row" style="margin-top:var(--sp-3)"><button class="btn btn--go" onclick="roomAct('playAgain', {})">▶ ${escapeHTML(L.rx_play_again)}</button><button class="btn btn--ghost" onclick="roomAct('backToHub')">${escapeHTML(L.room_another_game)}</button></div>`:"",share=s.phase==="gameover"&&typeof roomShareBtnHtml=="function"?roomShareBtnHtml(state,s.board):"",rows=s.phase==="result"||s.phase==="gameover"?rxrRowsHtml(state,s):"",board=ko?s.phase==="gameover"?"":rxrKoHtml(state,s):s.phase==="result"||s.phase==="gameover"?renderScoreboard(s.board,L.rx_points):"";return`<div class="rx-room">${head}${main}${count}${next}${host}${share}${rows}${board}${renderRoomPlayerStrip(state)}</div>`}),refreshRoomPlayerStrip(el,state),rxrAfter(state,el,!1)}};function rxrTap(ev){ev&&ev.cancelable&&ev.preventDefault();const state=Room.state,s=state&&state.shared||{};if(!state||state.game!=="reaction"||s.phase!=="wait"&&s.phase!=="go"||!rxrPlaying(state))return;const key=rxrRoundKey(state);if(rxr.sent===key)return;rxr.sent=key;const at=rxrTapAt();if(haptic("heavy"),s.phase==="go"){const ms=Math.max(RXR_FLOOR_MS,Math.round((at===null?Date.now():at)-(s.greenAt||0)));rxr.mine={key,ms,foul:null}}else rxr.mine={key,ms:null,foul:s.fake||s.fakeSeen?"fake":"early"};roomAct("tap",{round:s.round,at,red:s.phase==="wait"}).then(ok=>{ok||rxr.sent!==key||(rxr.sent="",rxr.mine=null,Room.state&&Room.state.game==="reaction"&&ROOM_GAMES.reaction.render(Room.state))}),ROOM_GAMES.reaction.render(state)}function rxrAfter(state,el,tv){const s=state.shared||{},key=rxrRoundKey(state);rxrNoteTime(state);const pad=el.querySelector("[data-rx-pad]"),focus=!!(s.settings&&s.settings.focus);if(s.phase==="go"&&!focus&&rxrOnce("go|"+(tv?"tv|":"")+key)){if(!motionOff()&&pad){pad.classList.add("rx-pad--go");const big=pad.querySelector(".rx-msg--go .rx-big");big&&motionBump(big,1.22)}tv||haptic("heavy"),playSound("success")}s.phase==="wait"&&s.fake&&rxrOnce("fake|"+(tv?"tv|":"")+key)&&(tv||!state.screens||!state.screens.some(x=>x.online))&&playSound("tick");const mine=!tv&&rxrMine(state);if(mine&&mine.sure&&!mine.foul&&rxrOnce("mine|"+key)&&!motionOff()){const n=pad&&pad.querySelector("[data-rx-ms]");n&&countUp(n,0,mine.ms)}if(mine&&mine.sure&&mine.foul&&rxrOnce("foul|"+key)&&(playSound("alarm"),pad&&!motionOff()&&pad.animate&&pad.animate([{transform:"translateX(0)"},{transform:"translateX(-8px)"},{transform:"translateX(8px)"},{transform:"translateX(0)"}],{duration:260})),(s.phase==="result"||s.phase==="gameover")&&rxrOnce("rows|"+(tv?"tv|":"")+key)&&!motionOff()&&el.querySelectorAll(".rx-rows [data-rx-ms]").forEach(n=>countUp(n,0,Number(n.dataset.rxMs)||0)),s.phase==="gameover"&&rxrOnce("over|"+(tv?"tv|":"")+roomDealKey(state))){const top=(s.board||[])[0];top&&top.score>0&&(top.id===Room.me||state.youAreScreen)&&(playFx("tada"),afterReveal(el.querySelector(".rx-over")||el,()=>{typeof confetti=="function"&&confetti({particleCount:140,spread:80,origin:{y:.6}})}))}rxr.timer&&clearInterval(rxr.timer),rxr.timer=null;const paint=()=>{const st=Room.state;if(!st||st.game!=="reaction"){rxrStop();return}const sh=st.shared||{},c=el.querySelector("[data-rx-count]");if(c){const txt=rxrCountText(st);c.textContent!==txt&&(c.textContent=txt)}const n=el.querySelector("[data-rx-next]");if(n&&sh.phase==="result"&&sh.nextAt){const left=Math.max(0,Math.ceil((sh.nextAt-rxrServerNow())/1e3)),txt=rxrFill(rxrT().rx_next_in,{n:left});n.textContent!==txt&&(n.textContent=txt,motionBump(n))}};paint(),s.phase==="result"&&(rxr.timer=setInterval(paint,250))}function rxrStop(){rxr.timer&&clearInterval(rxr.timer),rxr.timer=null}onLeaveScreen(from=>{(from==="room-reaction"||from==="room-tv")&&rxrStop()}),onRoomClocksReset(()=>{rxrStop(),rxr.mine=null});function rxrTvListHtml(state,s){const L=rxrT(),ko=rxrKo(s),rows=(state.players||[]).filter(p=>(s.roster||[]).indexOf(p.id)!==-1&&(!ko||(s.alive||[]).indexOf(p.id)!==-1)).map(p=>{const tap=(s.taps||[]).find(x=>x.id===p.id),mark=tap?tap.foul?"✖":"✓":"",right=ko?s.final?`<span class="badge">${(s.final.wins||{})[p.id]||0}</span>`:"":`<span class="badge">${(s.points||{})[p.id]||0}</span>`;return`<div class="status-row ${tap&&tap.foul?"is-out":""}"><div class="status-row__body"><div class="status-row__name">${escapeHTML(p.name)}</div></div><span class="rx-ms">${mark}</span>
      ${right}</div>`}).join(""),title=ko?s.final?L.rx_ko_final+" · "+L.rx_ko_best3:rxrFill(L.rx_ko_left,{n:(s.alive||[]).length}):L.rx_points;return`<div class="card card--tight rx-rows"><div class="eyebrow">${escapeHTML(title)}</div>${rows}</div>`}TV_GAMES.reaction={sig(state){const s=state.shared||{};return["reaction",roomDealKey(state),s.phase,s.round,s.fake?s.fake.kind:"",s.word?s.word.w+s.word.ink+s.word.n:"",(s.taps||[]).map(x=>x.id+":"+(x.foul||"")).join(","),(s.rows||[]).map(r=>r.id+":"+r.ms).join(","),rxrKo(s)?JSON.stringify([s.alive,s.final,s.lastOut,s.lastWin]):"",JSON.stringify(s.board||[]),state.youAreHost,appState.lang].join("|")},frame(state){const L=rxrT(),s=state.shared||{},ko=rxrKo(s),head=`<div class="tv-eyebrow tv-center-text">${escapeHTML(L.round)} <span class="metric">${rxrRoundText(s)}</span>${ko?" · "+escapeHTML(s.final?L.rx_ko_final:L.rx_mode_ko):""}${s.settings&&s.settings.focus?" · 🎨 "+escapeHTML(L.rx_focus):""}${s.settings&&s.settings.fakes?" · 🐱 "+escapeHTML(L.rx_fakes):""}</div>`,host=s.phase==="result"?roomMoveOnHtml(state,`<div class="tv-actions">${tvBtn(L.rx_next_now,`roomAct('nextRound', { round: ${Number(s.round)||0} })`,"secondary")}</div>`):state.youAreHost&&s.phase==="gameover"?`<div class="tv-actions">${tvBtn("▶ "+L.rx_play_again,"roomAct('playAgain', {})")}${tvBtn(L.room_another_game,"roomAct('backToHub')","ghost")}</div>`:"";if(s.phase==="gameover")return`<div class="rx-tv">
        <div class="rx-tv__stage tv-scale">${head}${rxrOverHtml(state,s)}</div>
        <div class="rx-tv__side tv-scale">${ko?rxrRowsHtml(state,s):renderScoreboard(s.board,L.rx_points)}${host}</div>
      </div>`;const stage=s.phase==="result"?`${rxrRowsHtml(state,s)}<p class="tv-note" data-rx-next></p>`:`${rxrPadHtml(state,s,{tv:!0})}<p class="tv-note" data-rx-count>${escapeHTML(rxrCountText(state))}</p>`,side=s.phase==="result"?ko?rxrKoHtml(state,s):renderScoreboard(s.board,L.rx_points):rxrTvListHtml(state,s);return`<div class="rx-tv">
      <div class="rx-tv__stage ${s.phase==="result"?"tv-scale":""}">${head}${stage}</div>
      <div class="rx-tv__side tv-scale">${side}${host}</div>
    </div>`},after(state){const el=document.getElementById("view-room-tv");el&&rxrAfter(state,el,!0)}};