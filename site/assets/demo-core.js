// Pure demo logic: the scripted agent session, the creature's body, which strip to show.
// No DOM here, so it runs under `node --test`.

const L = (en, ko) => ({ en, ko });

// One fake agent session. `pose` is a creature state from the sprite manifest;
// `line` is what the terminal prints when the step starts.
export const SCRIPT = [
  { kind: "prompt", line: L("> fix the login bug", "> 로그인 버그 고쳐줘"), pose: "idle",
    caption: L("you asked", "말 걸었어요"), ms: 1800 },
  { kind: "tool", line: L("● Read src/auth.py", "● Read src/auth.py"), pose: "work_search",
    caption: L("reading", "읽는 중"), ms: 2600 },
  { kind: "tool", line: L("✻ Thinking…", "✻ 생각하는 중…"), pose: "thinking",
    caption: L("thinking", "생각 중"), ms: 3200 },
  { kind: "tool", line: L("● Edit src/auth.py  +3 −1", "● Edit src/auth.py  +3 −1"), pose: "work_computer",
    caption: L("editing", "고치는 중"), ms: 2800 },
  { kind: "ask", line: L("? Allow Bash: pytest", "? Bash 실행 허용: pytest"), pose: "attention",
    caption: L("waiting for you", "확인 기다리는 중"), ms: 4000, waitClick: true },
  { kind: "tool", line: L("● Bash pytest  12 passed", "● Bash pytest  12 passed"), pose: "work_computer",
    caption: L("running tests", "테스트 돌리는 중"), ms: 2400 },
  { kind: "done", line: L("✓ Fixed. Login works again.", "✓ 고쳤어요. 로그인 다시 돼요."), pose: "celebrate",
    caption: L("done!", "끝!"), ms: 2600 },
  { kind: "rest", line: null, pose: "walk", caption: L("idle — roaming", "쉬는 중 — 산책"), ms: 14000 },
  { kind: "rest", line: null, pose: "doze", caption: L("idle — dozing", "쉬는 중 — 꾸벅"), ms: 5000 },
];

export const ASK_TIMEOUT_MS = 4000;

/** Advance the script. A click only counts on a step that waits for one. */
export function nextStep(i, elapsedMs, clicked) {
  const s = SCRIPT[i];
  if (elapsedMs >= s.ms || (s.waitClick && clicked)) {
    return { i: (i + 1) % SCRIPT.length, changed: true };
  }
  return { i, changed: false };
}

// The app's own numbers, per its 50 ms tick (pet.py FPS = 20), converted to ms.
const TICK = 50;
export const GRAVITY = 1.4 / (TICK * TICK);   // core/physics.py GRAVITY, px/tick²
export const WALK_SPEED = 2.2 / TICK;         // pet.py _walk_speed, px/tick

/**
 * One physics step. Body: {x, y, vx, vy, mode, facing}; x is the feet centre,
 * y the feet line. bounds: {w, h, floor, perch: {x0, x1, y} | null}.
 */
export function stepBody(b, dtMs, bounds) {
  let { x, y, vx, vy, mode, facing } = b;
  const { w, floor, perch, inner } = bounds;
  const on = (s, px, py) => s && px >= s.x0 && px <= s.x1 && Math.abs(py - s.y) < 0.5;

  if (mode === "fall") {
    const prevY = y;
    vy += GRAVITY * dtMs;
    x += vx * dtMs;
    y += vy * dtMs;
    // surfaces it can land on, top first: the title bar, then the window's own
    // bottom (the app's "contained" pet sits inside a window on its lower edge)
    const hit = [perch, inner].filter(Boolean).sort((a, c) => a.y - c.y)
      .find((s) => x >= s.x0 && x <= s.x1 && prevY <= s.y && y >= s.y);
    if (hit) {
      y = hit.y; vx = vy = 0; mode = "stand";
    } else if (y >= floor) {
      y = floor; vx = vy = 0; mode = "stand";
    }
  } else if (mode === "walk") {
    const wasOnPerch = perch && Math.abs(y - perch.y) < 0.5;
    const inside = inner && Math.abs(y - inner.y) < 0.5;
    x += vx * dtMs;
    if (vx) facing = vx > 0 ? 1 : -1;
    if (inside) {
      // the window's sides are walls from the inside
      if (x < inner.x0) { x = inner.x0; vx = 0; }
      if (x > inner.x1) { x = inner.x1; vx = 0; }
    } else if (wasOnPerch && !(x >= perch.x0 && x <= perch.x1)) { mode = "fall"; vy = 0; }
  } else if (mode === "stand") {
    vx = vy = 0;
    // the surface moved out from under it (a resize)
    if (y < floor && !on(perch, x, y) && !on(inner, x, y)) { mode = "fall"; }
  }

  // walls and ceiling: the body bounces off them instead of leaving the stage
  const pad = bounds.pad || 0, ceil = bounds.ceil ?? -Infinity;
  if (x < pad) { x = pad; if (mode === "fall") vx = Math.abs(vx) * 0.5; else if (mode === "walk") vx = 0; }
  if (x > w - pad) { x = w - pad; if (mode === "fall") vx = -Math.abs(vx) * 0.5; else if (mode === "walk") vx = 0; }
  if (y < ceil) { y = ceil; if (vy < 0) vy = 0; }
  if (y > floor) y = floor;
  return { x, y, vx, vy, mode, facing };
}

/** Keep a body (e.g. one being dragged) inside the stage. */
export function clampBody(b, bounds) {
  const pad = bounds.pad || 0, ceil = bounds.ceil ?? -Infinity;
  return { ...b,
    x: Math.min(Math.max(b.x, pad), bounds.w - pad),
    y: Math.min(Math.max(b.y, ceil), bounds.floor) };
}

/** Which strip to show. Text states never mirror: their words would read backwards. */
export function spriteFor(pose, facing, lang, entry) {
  if (entry.turns) return { file: facing < 0 ? entry.file.replace(".png", "-left.png") : entry.file, mirror: false };
  if (entry.text) {
    const left = facing < 0 ? "-left" : "";
    const ext = entry.lang === false ? ".png" : `.${lang}.png`;
    return { file: `${entry.file}${left}${ext}`, mirror: false };
  }
  return { file: entry.file, mirror: facing < 0 };
}

/** The part of `text` typed after `elapsedMs` at `cps` characters per second. */
export function typed(text, elapsedMs, cps) {
  const chars = [...text];
  return chars.slice(0, Math.max(0, Math.floor((elapsedMs * cps) / 1000))).join("");
}

// Jump strength from core/follow_nav.py, per tick -> per ms.
const VY_JUMP = 24 / TICK, VX_JUMP = 14 / TICK;
const JUMP_MARGIN = 48;   // the apex clears the target by this much
/** Highest a single jump can climb (px). */
export const MAX_RISE = (VY_JUMP * VY_JUMP) / (2 * GRAVITY) - JUMP_MARGIN;

/** Launch velocity for a jump from feet `from` to feet `to`, or null when one
 *  jump can't make it (too high or too far), like the app's reach envelope. */
export function planLeap(from, to) {
  const climb = from.y - to.y;
  const rise = Math.max(climb, 0) + JUMP_MARGIN;
  const vy = -Math.sqrt(2 * GRAVITY * rise);
  if (-vy > VY_JUMP + 1e-9) return null;
  const tUp = -vy / GRAVITY;
  const tDown = Math.sqrt((2 * (rise - climb)) / GRAVITY);
  const vx = (to.x - from.x) / (tUp + tDown);
  if (Math.abs(vx) > VX_JUMP) return null;
  return { vx, vy };
}

/** Which beats of a looping timeline are due at time `t` (ms since the loop
 *  began), after `phase` already fired. The LAST time is the loop's end: reaching
 *  it fires nothing and asks the caller to restart from phase -1. */
export function dueBeats(phase, t, times) {
  const fire = [];
  while (phase + 1 < times.length && t >= times[phase + 1]) {
    if (phase + 1 === times.length - 1) return { fire, phase: -1, loop: true };
    fire.push(++phase);
  }
  return { fire, phase, loop: false };
}

/** Waypoints for dragging from `start` to `target` in tugs of at most `step` px
 *  (one axis; core/follow_nav.py tug_points). */
export function tugPoints(start, target, step) {
  const n = step > 0 ? Math.max(1, Math.ceil(Math.abs(target - start) / step)) : 1;
  return Array.from({ length: n }, (_, i) => start + ((target - start) * (i + 1)) / n);
}

/** Position `t` ms into a tugged drag: each tug eases out over `tug` ms, then
 *  rests `pause` ms (core/follow_nav.py tug_at). */
export function tugAt(start, points, t, tug, pause) {
  const period = tug + pause;
  const i = period > 0 ? Math.floor(t / period) : points.length;
  if (i >= points.length) return { pos: points[points.length - 1], moving: false, done: true };
  const frac = tug > 0 ? (t - i * period) / tug : 1;
  if (frac >= 1) return { pos: points[i], moving: false, done: i === points.length - 1 };
  const prev = i === 0 ? start : points[i - 1];
  const e = 1 - (1 - frac) ** 3;
  return { pos: prev + (points[i] - prev) * e, moving: true, done: false };
}
