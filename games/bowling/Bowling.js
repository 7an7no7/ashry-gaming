// بولينج - the lane, the pins and one throw, as plain arithmetic.
// Shared by the page and the rooms server: a throw is a few whole numbers,
// and every phone and the server run exactly the same steps from them. Only
// + - * / and Math.sqrt / floor / abs / min / max are used, so every
// JavaScript engine gets the same pins down.
//
// Units are metres and seconds. The lane runs along +y from the foul line
// (y = 0) to the pins; x is across, negative on the bowler's left.
//
// The pins are circles on the deck: a standing pin is its base; a falling or
// lying pin is also its belly and its head along the way it fell (dx, dy),
// so a pin that goes down sweeps the pins beside it - the "pin action" that
// turns a pocket hit into a strike. A lying pin spins on the deck (spinZ)
// around its middle. Nothing here draws anything; hopAt / hopV are only read
// by the page, to lift a pin that was hit hard into the air for a moment.

const BOWL = {
  LANE_HALF: 0.527,      // 41.5in / 2
  GUTTER: 0.235,
  HEAD_Y: 18.29,         // the head pin, 60ft from the foul line
  DECK_END: 19.25,       // the back of the pin deck
  PIT_Y: 19.8,
  KICK_Y: 17.9,          // the kickbacks start here
  BALL_R: 0.109,
  PIN_R: 0.0605,
  PIN_HEAD: 0.30,        // from the base to where a falling pin's head hits
  PIN_BELLY: 0.12,       // from the base to the widest part
  PIN_MID: 0.15,         // a lying pin turns round this point
  HEAD_R: 0.034,
  BALL_M: 7,
  PIN_M: 1.55,
  OIL_END: 12.2,
  BALL_DECEL: 0.4,       // m/s² the ball slows down the lane (8 m/s at the line is about 7 at the pins)
  HOOK_A: 1.75,          // m/s² of hook at full spin, once the oil runs out
  HOOK_MAX: 0.85,        // m/s the hook can add sideways at full spin (the ball rolls out): 5-6° into the pins
  DT: 1 / 240,
  MAX_T: 12,             // a gentle roll needs more than 8 s to reach the pins and settle them
  START_Y: 0.35,
  // the pins' physics (tuned against the USBC pin-carry study, see rules.mjs)
  E_BALL: 0.76,          // ball on pin: how much of the closing speed comes back
  E_PIN: 0.56,            // pin on pin
  KNOCK: 1.06,           // m/s a standing pin needs from another pin to go over
  KNOCK_BALL: 0.25,      // and from the ball, seven kilos at its belly: a touch is enough
  WOBBLE: 0.08,          // less than KNOCK and more than this: it rocks and stays up
  F_STAND: 6.12,            // m/s² a standing pin slides to a stop
  F_FALL: 1.53,           // a pin in the air, going over
  F_LIE: 6.73,            // a pin lying on the deck
  TW0: 2.54,              // rad/s a knocked pin starts going over at
  TWK: 0.6,              // and more for a harder hit
  TIP_G: 38,             // how fast gravity takes it over (g / the pin's reach)
  LAND_PUSH: 0.35,       // m/s a pin slides along its length as it lands
  ARM_TILT: 0.32,        // past this tilt a falling pin's belly and head can hit
  SPIN_K: 1,             // a glancing hit sets a pin spinning (rad/s per m/s across)
  SPIN_MAX: 6,
  LIE_SPIN_K: 0.77,       // a lying pin hit off its middle
  LIE_SPIN_MAX: 9,
  SPIN_F: 6,             // rad/s² the deck slows a lying pin's spin
  SPIN_F2: 1.2,
  KICK_E: 0.45,          // the kickbacks send a pin back with this much of its speed
  KICK_F: 0.02              // and keep this much of the speed along them
};

// Pins 1-10 as a bowler numbers them: 1 the head pin, 7 at the back left.
function bowlPinSpots() {
  const s = 0.3048, r = 0.264;
  const h = BOWL.HEAD_Y;
  return [
    [0, h],
    [-s / 2, h + r], [s / 2, h + r],
    [-s, h + 2 * r], [0, h + 2 * r], [s, h + 2 * r],
    [-1.5 * s, h + 3 * r], [-s / 2, h + 3 * r], [s / 2, h + 3 * r], [1.5 * s, h + 3 * r]
  ];
}

// sin and cos from a polynomial: Math.sin may differ in the last bit from
// one engine to the next, and a pin that falls one way on the server must
// fall the same way on every phone.
function bowlSinCos(a) {
  const TWO_PI = 6.283185307179586, PI = 3.141592653589793, HALF = 1.5707963267948966;
  const k = Math.floor(a / TWO_PI + 0.5);
  let x = a - k * TWO_PI, sc = 1;
  if (x > HALF) { x = PI - x; sc = -1; } else if (x < -HALF) { x = -PI - x; sc = -1; }
  const x2 = x * x;
  const s = x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800))))));
  const c = 1 + x2 * (-1 / 2 + x2 * (1 / 24 + x2 * (-1 / 720 + x2 * (1 / 40320 + x2 * (-1 / 3628800 + x2 / 479001600)))));
  return [s, sc * c];
}

// A throw, as whole numbers so it travels and compares exactly:
//   x     where it is let go, in cm from the middle (-40..40)
//   aim   sideways speed per 1000 of the ball's speed (-110..110)
//   speed cm/s (380..1000)
//   spin  -100..100, the hook once the oil runs out (+ hooks right)
function bowlCleanShot(s) {
  const n = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
  return { x: n(s && s.x, -40, 40), aim: n(s && s.aim, -110, 110), speed: n(s && s.speed, 380, 1000), spin: n(s && s.spin, -100, 100) };
}

// A gentle straight ball down the middle: what the phone throws for a player whose clock ran out.
function bowlGentleShot() {
  return { x: 0, aim: 0, speed: 560, spin: 0 };
}

// standing: ten booleans, the pins up before this ball.
function bowlStart(standing, shot) {
  shot = bowlCleanShot(shot);
  const v = shot.speed / 100, vx = v * shot.aim / 1000;
  const spots = bowlPinSpots();
  return {
    t: 0,
    shot,
    ball: { x: shot.x / 100, y: BOWL.START_Y, vx, vy: Math.sqrt(v * v - vx * vx), roll: 0, hook: 0, gutter: 0, gone: false, hitAt: 0 },
    pins: spots.map(([x, y], i) => ({
      n: i + 1, x, y, vx: 0, vy: 0,
      up: !!standing[i],       // standing when the ball was thrown
      state: standing[i] ? 0 : 3, // 0 standing, 1 falling, 2 down, 3 not in play
      tilt: 0, tw: 0, dx: 0, dy: 1, wob: 0, wobT: 0, spinZ: 0,
      hopAt: -1, hopV: 0, downAt: -1
    })),
    hits: 0,       // the ball's hits on pins
    knocks: 0,     // pins that started to fall
    clacks: 0,     // hard pin-on-pin hits (for the sound)
    done: false
  };
}

function bowlCircles(sim) {
  // every circle that can be hit: each pin's base, and a falling pin's belly and head
  const out = [];
  for (const p of sim.pins) {
    if (p.state === 3 || p.gone) continue;
    out.push({ p, x: p.x, y: p.y, r: BOWL.PIN_R, part: 0, arm: 0 });
    if (p.state > 0 && p.tilt > BOWL.ARM_TILT) {
      const [s] = bowlSinCos(p.tilt);
      out.push({ p, x: p.x + p.dx * BOWL.PIN_BELLY * s, y: p.y + p.dy * BOWL.PIN_BELLY * s, r: BOWL.PIN_R, part: 1, arm: BOWL.PIN_BELLY });
      out.push({ p, x: p.x + p.dx * BOWL.PIN_HEAD * s, y: p.y + p.dy * BOWL.PIN_HEAD * s, r: BOWL.HEAD_R, part: 2, arm: BOWL.PIN_HEAD });
    }
  }
  return out;
}

function bowlKnock(sim, p, dv, nx, ny, across, byBall) {
  if (dv > 1.1 && dv > p.hopV) {
    // A hard hit throws the pin up for a moment (the page draws it; the rules don't).
    p.hopAt = sim.t;
    p.hopV = Math.min(2.6, (dv - 0.8) * 0.55);
  }
  if (p.state === 0) {
    if (dv > (byBall ? BOWL.KNOCK_BALL : BOWL.KNOCK)) {
      p.state = 1;
      sim.knocks++;
      p.wob = 0;
      const l = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      if (l > 0.05) { p.dx = p.vx / l; p.dy = p.vy / l; } else { p.dx = nx; p.dy = ny; }
      p.tilt = 0.06;
      p.tw = BOWL.TW0 + dv * BOWL.TWK;
      p.spinZ = Math.max(-BOWL.SPIN_MAX, Math.min(BOWL.SPIN_MAX, BOWL.SPIN_K * (across || 0)));
    } else if (dv > BOWL.WOBBLE) {
      p.wob = Math.min(0.22, p.wob + dv * 0.4);
      p.wobT = 0;
      p.dx = nx; p.dy = ny;
    }
  } else if (p.state === 2 && dv > 0.3) {
    // A lying pin hit off its middle starts to spin.
    p.spinZ = Math.max(-BOWL.LIE_SPIN_MAX, Math.min(BOWL.LIE_SPIN_MAX, p.spinZ + (nx * p.dy - ny * p.dx) * dv * BOWL.LIE_SPIN_K));
  }
}

function bowlStep(sim) {
  if (sim.done) return;
  const dt = BOWL.DT, b = sim.ball;
  sim.t += dt;

  // the ball
  if (!b.gone) {
    if (!b.gutter) {
      const hook = sim.shot.spin / 100;
      let ax = hook * 0.12;
      if (b.y > BOWL.OIL_END) {
        // Out of the oil the ball grips and turns, until it rolls out.
        const cap = BOWL.HOOK_MAX * Math.abs(hook);
        ax = Math.abs(b.hook) < cap ? hook * BOWL.HOOK_A : 0;
        b.hook += ax * dt;
      }
      b.vx += ax * dt;
      // keep its speed: the hook turns it, it doesn't push it
      const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      // ...nor stalls short of the pins: a soft push slows to a walk, never to a stop (or backwards).
      const want = Math.max(Math.min(sp, 1.2), sp - BOWL.BALL_DECEL * dt);
      b.vx = b.vx * want / sp; b.vy = b.vy * want / sp;
    }
    // Seven kilos through the pins: the ball always carries on into the pit.
    if (b.hitAt && b.vy < 1.2) b.vy = 1.2;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.roll += Math.sqrt(b.vx * b.vx + b.vy * b.vy) * dt / BOWL.BALL_R;
    if (!b.gutter && b.y < BOWL.DECK_END && (b.x > BOWL.LANE_HALF + 0.02 || b.x < -BOWL.LANE_HALF - 0.02)) {
      b.gutter = b.x > 0 ? 1 : -1;
    }
    if (b.gutter) {
      const cx = b.gutter * (BOWL.LANE_HALF + BOWL.GUTTER / 2);
      b.x += (cx - b.x) * Math.min(1, dt * 12);
      b.vx = 0;
    }
    if (b.y > BOWL.PIT_Y) b.gone = true;
  }

  // the pins move, fall, spin and wobble
  for (const p of sim.pins) {
    if (p.state === 3 || p.gone) continue;
    const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    if (sp > 0) {
      const fr = (p.state === 0 ? BOWL.F_STAND : p.state === 1 ? BOWL.F_FALL : BOWL.F_LIE) * dt;
      const k = sp > fr ? (sp - fr) / sp : 0;
      p.vx *= k; p.vy *= k;
    }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.state === 1) {
      const [s] = bowlSinCos(p.tilt);
      p.tw += (BOWL.TIP_G * s + 1.5) * dt;
      p.tilt += p.tw * dt;
      if (p.tilt >= 1.5707963267948966) {
        p.tilt = 1.5707963267948966;
        p.state = 2;
        p.downAt = sim.t;
        p.tw = 0;
        // the fall pushes it a little along its length
        p.vx += p.dx * BOWL.LAND_PUSH; p.vy += p.dy * BOWL.LAND_PUSH;
      }
    } else if (p.state === 2 && p.spinZ !== 0) {
      // A lying pin turns round its middle, slowing on the wood.
      const a = p.spinZ * dt;
      const [s, c] = bowlSinCos(a);
      const mx = p.x + p.dx * BOWL.PIN_MID, my = p.y + p.dy * BOWL.PIN_MID;
      let dx = p.dx * c - p.dy * s, dy = p.dx * s + p.dy * c;
      const l = Math.sqrt(dx * dx + dy * dy);
      dx /= l; dy /= l;
      p.dx = dx; p.dy = dy;
      p.x = mx - dx * BOWL.PIN_MID; p.y = my - dy * BOWL.PIN_MID;
      const f = (BOWL.SPIN_F + BOWL.SPIN_F2 * Math.abs(p.spinZ)) * dt;
      p.spinZ = Math.abs(p.spinZ) > f ? p.spinZ - (p.spinZ > 0 ? f : -f) : 0;
    } else if (p.state === 0 && p.wob > 0) {
      p.wobT += dt;
      p.wob -= p.wob * 3.2 * dt;
      if (p.wob < 0.004) p.wob = 0;
    }
    // off the deck: into the pit or a gutter
    if (p.y > BOWL.DECK_END + 0.12 || p.x > BOWL.LANE_HALF + 0.04 || p.x < -BOWL.LANE_HALF - 0.04) {
      if (p.state === 0) {
        p.state = 1; p.tilt = 0.3; p.tw = 4; p.wob = 0; sim.knocks++;
        p.dx = p.vx; p.dy = p.vy;
        const l = Math.sqrt(p.dx * p.dx + p.dy * p.dy);
        if (l > 0) { p.dx /= l; p.dy /= l; } else { p.dx = 0; p.dy = 1; }
      }
      if (p.y > BOWL.PIT_Y || p.x > BOWL.LANE_HALF + BOWL.GUTTER || p.x < -BOWL.LANE_HALF - BOWL.GUTTER) p.gone = true;
    }
    // the kickbacks throw pins back in
    const wall = BOWL.LANE_HALF + BOWL.GUTTER;
    if (p.y > BOWL.KICK_Y && (p.x > wall - BOWL.PIN_R || p.x < -wall + BOWL.PIN_R)) {
      p.x = p.x > 0 ? wall - BOWL.PIN_R : -wall + BOWL.PIN_R;
      p.vx = -p.vx * BOWL.KICK_E;
      p.vy *= 1 - BOWL.KICK_F;
    }
  }

  // collisions: the ball against the pins, the pins against each other
  const cs = bowlCircles(sim);
  if (!b.gone && !b.gutter) {
    for (const c of cs) {
      const dx = c.x - b.x, dy = c.y - b.y, rr = BOWL.BALL_R + c.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 === 0) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
      const p = c.p;
      const rel = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
      const over = rr - d;
      const im1 = 1 / BOWL.BALL_M, im2 = 1 / BOWL.PIN_M;
      b.x -= nx * over * im1 / (im1 + im2); b.y -= ny * over * im1 / (im1 + im2);
      if (c.part < 2) { p.x += nx * over * im2 / (im1 + im2); p.y += ny * over * im2 / (im1 + im2); }
      if (rel <= 0) continue;
      const j = (1 + BOWL.E_BALL) * rel / (im1 + im2);
      const across = (b.vx - p.vx) * ny - (b.vy - p.vy) * nx;
      b.vx -= j * im1 * nx; b.vy -= j * im1 * ny;
      p.vx += j * im2 * nx; p.vy += j * im2 * ny;
      sim.hits++;
      if (!b.hitAt) b.hitAt = sim.t;
      bowlKnock(sim, p, j * im2, nx, ny, across, true);
    }
  }
  for (let i = 0; i < cs.length; i++) {
    for (let k = i + 1; k < cs.length; k++) {
      const a = cs[i], c = cs[k];
      if (a.p === c.p) continue;
      if (a.part === 2 && c.part === 2) continue;
      const dx = c.x - a.x, dy = c.y - a.y, rr = a.r + c.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 === 0) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
      const p = a.p, q = c.p;
      // a falling belly or head carries the fall's own speed
      let avx = p.vx, avy = p.vy, cvx = q.vx, cvy = q.vy;
      if (a.part) { const [, co] = bowlSinCos(p.tilt); avx += p.dx * a.arm * co * p.tw; avy += p.dy * a.arm * co * p.tw; }
      if (c.part) { const [, co] = bowlSinCos(q.tilt); cvx += q.dx * c.arm * co * q.tw; cvy += q.dy * c.arm * co * q.tw; }
      const over = (rr - d) / 2;
      if (a.part < 2) { p.x -= nx * over; p.y -= ny * over; }
      if (c.part < 2) { q.x += nx * over; q.y += ny * over; }
      const rel = (avx - cvx) * nx + (avy - cvy) * ny;
      if (rel <= 0) continue;
      const j = (1 + BOWL.E_PIN) * rel / 2;
      const across = (avx - cvx) * ny - (avy - cvy) * nx;
      p.vx -= j * nx; p.vy -= j * ny;
      q.vx += j * nx; q.vy += j * ny;
      if (j > 0.9) sim.clacks++;
      bowlKnock(sim, p, j, -nx, -ny, -across);
      bowlKnock(sim, q, j, nx, ny, across);
    }
  }

  // over once the ball is gone and nothing moves
  if (b.gone || b.gutter && b.y > BOWL.DECK_END) {
    let still = true;
    for (const p of sim.pins) {
      if (p.state === 3 || p.gone) continue;
      if (p.state === 1 || p.vx * p.vx + p.vy * p.vy > 0.0009 || (p.state === 0 && p.wob > 0.02) || (p.state === 2 && Math.abs(p.spinZ) > 0.2)) { still = false; break; }
    }
    if (still) sim.done = true;
  }
  if (sim.t >= BOWL.MAX_T) sim.done = true;
}

function bowlRun(standing, shot) {
  const sim = bowlStart(standing, shot);
  while (!sim.done) bowlStep(sim);
  return sim;
}

// Which pins are still standing after a throw.
function bowlStanding(sim) {
  return sim.pins.map(p => p.state === 0 && !p.gone);
}

// One throw from start to finish: what is left up, and how many went down.
function bowlThrow(standing, shot) {
  const sim = bowlRun(standing, shot);
  const after = bowlStanding(sim);
  let down = 0;
  for (let i = 0; i < 10; i++) if (standing[i] && !after[i]) down++;
  return { after, down, gutter: !!sim.ball.gutter, hits: sim.hits };
}

// ----- the score sheet -----
// frames: [[r1, r2, (r3)]], rolls as pin counts. Real ten-pin scoring for
// any number of frames (5 or 10): the last frame gets its bonus balls.
function bowlScore(frames, total) {
  const rolls = [];
  frames.forEach(f => f.forEach(r => rolls.push(r)));
  const out = [];
  let i = 0, run = 0;
  for (let f = 0; f < total; f++) {
    const fr = frames[f];
    if (!fr || !fr.length) { out.push(null); continue; }
    const last = f === total - 1;
    let score = null;
    if (!last) {
      if (fr[0] === 10) {
        if (rolls.length > i + 2) score = 10 + rolls[i + 1] + rolls[i + 2];
        i += 1;
      } else {
        if (fr.length < 2) { out.push(null); break; }
        if (fr[0] + fr[1] === 10) { if (rolls.length > i + 2) score = 10 + rolls[i + 2]; }
        else score = fr[0] + fr[1];
        i += 2;
      }
    } else {
      const need = fr[0] === 10 || fr[0] + (fr[1] || 0) === 10 ? 3 : 2;
      if (fr.length >= need) score = fr.reduce((a, b) => a + b, 0);
    }
    if (score === null) { out.push(null); for (let g = f + 1; g < total; g++) out.push(null); break; }
    run += score;
    out.push(run);
  }
  while (out.length < total) out.push(null);
  return out;
}

// What a frame needs next: 'done', or how many pins are up for the next ball.
function bowlFrameNext(fr, last) {
  if (!last) {
    if (fr.length === 0) return 'fresh';
    if (fr[0] === 10 || fr.length === 2) return 'done';
    return 'second';
  }
  if (fr.length === 0) return 'fresh';
  if (fr.length === 1) return fr[0] === 10 ? 'fresh' : 'second';
  if (fr.length === 2) {
    if (fr[0] === 10) return fr[1] === 10 ? 'fresh' : 'second';
    return fr[0] + fr[1] === 10 ? 'fresh' : 'done';
  }
  return 'done';
}

// The marks on the sheet for one frame: 'X', '/', '-' or a number, per ball.
function bowlMarks(fr, last) {
  const out = [];
  for (let k = 0; k < fr.length; k++) {
    const v = fr[k];
    // A ball is on a fresh rack when it is the first, or (in the last frame)
    // after a strike or a spare.
    const fresh = k === 0 || (last && (k === 1 ? fr[0] === 10 : (fr[1] === 10 && fr[0] === 10) || (fr[0] !== 10 && fr[0] + fr[1] === 10)));
    if (fresh && v === 10) out.push('X');
    else if (!fresh && fr[k - 1] + v === 10) out.push('/');
    else out.push(v === 0 ? '-' : String(v));
  }
  return out;
}

// What a ball did, for the banner: 'strike', 'spare', 'gutter', 'miss' or 'count'.
function bowlBallKind(fr, last, gutter) {
  const k = fr.length - 1;
  if (k < 0) return 'count';
  const m = bowlMarks(fr, last)[k];
  if (m === 'X') return 'strike';
  if (m === '/') return 'spare';
  if (fr[k] === 0) return gutter ? 'gutter' : 'miss';
  return 'count';
}

// A whole game for one player, as the room and the phone both keep it:
// frames [[..]], standing (the pins up now), and where it is.
function bowlNewCard(total, quick) {
  const card = { frames: [[]], standing: [true, true, true, true, true, true, true, true, true, true], total: total, over: false };
  // «جولة سريعة» (the owner's pick of 7 Oct 2026): BOWL_QUICK_BALLS balls, each on a full rack; the pins add up.
  if (quick) { card.quick = true; card.total = BOWL_QUICK_BALLS; }
  return card;
}

/** «جولة سريعة»: how many balls each player throws. */
const BOWL_QUICK_BALLS = 3;

/** A quick round's running total after each ball (null for a ball not thrown yet), like bowlScore's. */
function bowlQuickScore(frames, total) {
  const out = [];
  let run = 0;
  for (let f = 0; f < total; f++) {
    const fr = frames[f];
    if (!fr || !fr.length) { out.push(null); continue; }
    run += fr[0];
    out.push(run);
  }
  return out;
}

// One ball onto a card: its pins, then the rack for the next ball. Returns
// what happened: { down, kind, frameDone, over, fresh }.
function bowlApply(card, after, down, gutter) {
  if (card.quick) {
    // «جولة سريعة»: one ball a box, the rack set full again, the turn passes on.
    const fr = card.frames[card.frames.length - 1];
    fr.push(down);
    const kind = down === 10 ? 'strike' : down === 0 ? (gutter ? 'gutter' : 'miss') : 'count';
    if (card.frames.length >= card.total) card.over = true;
    else card.frames.push([]);
    card.standing = [true, true, true, true, true, true, true, true, true, true];
    return { down, kind, frameDone: true, over: card.over, fresh: !card.over };
  }
  const f = card.frames.length - 1;
  const fr = card.frames[f];
  const last = f === card.total - 1;
  fr.push(down);
  const kind = bowlBallKind(fr, last, gutter);
  const next = bowlFrameNext(fr, last);
  let frameDone = false, fresh = false;
  if (next === 'done') {
    frameDone = true;
    if (last) card.over = true;
    else { card.frames.push([]); card.standing = [true, true, true, true, true, true, true, true, true, true]; fresh = true; }
  } else if (next === 'fresh') { card.standing = [true, true, true, true, true, true, true, true, true, true]; fresh = true; }
  else card.standing = after.slice();
  return { down, kind, frameDone, over: card.over, fresh };
}

// The card's total so far (the last scored frame).
function bowlTotal(card) {
  const sc = card.quick ? bowlQuickScore(card.frames, card.total) : bowlScore(card.frames, card.total);
  let t = 0;
  sc.forEach(v => { if (v !== null) t = v; });
  return t;
}
