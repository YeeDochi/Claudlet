// node --test site/assets/
import test from "node:test";
import assert from "node:assert/strict";
import { SCRIPT, nextStep, stepBody, clampBody, spriteFor, GRAVITY, WALK_SPEED } from "./demo-core.js";

test("ask step waits for click but auto-continues after 4s", () => {
  const ask = SCRIPT.findIndex(s => s.waitClick);
  assert.ok(ask > 0);
  assert.equal(nextStep(ask, 3999, false).i, ask);
  assert.equal(nextStep(ask, 10, true).i, ask + 1);
  assert.equal(nextStep(ask, 4000, false).i, ask + 1);
});

test("script wraps", () => {
  const last = SCRIPT.length - 1;
  assert.equal(nextStep(last, SCRIPT[last].ms, false).i, 0);
});

test("a click does not skip steps that are not waiting for one", () => {
  assert.equal(nextStep(0, 0, true).i, 0);
});

test("poses follow the agent", () => {
  assert.deepEqual(SCRIPT.filter(s => s.kind !== "rest").map(s => s.pose),
    ["idle", "work_search", "thinking", "work_computer", "attention", "work_computer", "celebrate"]);
});

test("falling body lands on perch when over it, floor otherwise", () => {
  const bounds = { w: 800, h: 400, floor: 380, perch: { x0: 100, x1: 400, y: 120 } };
  let b = { x: 200, y: 0, vx: 0, vy: 0, mode: "fall", facing: 1 };
  for (let t = 0; t < 200; t++) b = stepBody(b, 16, bounds);
  assert.equal(b.y, 120);
  assert.equal(b.mode, "stand");
  b = { x: 600, y: 0, vx: 0, vy: 0, mode: "fall", facing: 1 };
  for (let t = 0; t < 200; t++) b = stepBody(b, 16, bounds);
  assert.equal(b.y, 380);
});

test("a body dropped from below the perch does not snap up onto it", () => {
  const bounds = { w: 800, h: 400, floor: 380, perch: { x0: 100, x1: 400, y: 120 } };
  let b = { x: 200, y: 200, vx: 0, vy: 0, mode: "fall", facing: 1 };
  for (let t = 0; t < 200; t++) b = stepBody(b, 16, bounds);
  assert.equal(b.y, 380);
});

test("body outside bounds is clamped back in", () => {
  const b = stepBody({ x: 2000, y: 900, vx: 0, vy: 0, mode: "stand", facing: 1 }, 16,
    { w: 800, h: 400, floor: 380, perch: null });
  assert.ok(b.x <= 800 && b.y <= 380);
});

test("text state facing left uses its own strip, never a mirror", () => {
  assert.deepEqual(spriteFor("thinking", -1, "ko", { file: "thinking", text: true }),
    { file: "thinking-left.ko.png", mirror: false });
  assert.deepEqual(spriteFor("thinking", 1, "en", { file: "thinking", text: true }),
    { file: "thinking.en.png", mirror: false });
  assert.deepEqual(spriteFor("walk", -1, "ko", { file: "walk.png" }),
    { file: "walk.png", mirror: true });
});

test("motion uses the app's numbers (pet.py: 20 fps tick, physics.GRAVITY 1.4, walk 2.2 px/tick)", () => {
  const TICK = 50;
  assert.equal(GRAVITY, 1.4 / (TICK * TICK));
  assert.equal(WALK_SPEED, 2.2 / TICK);
});

test("a body thrown hard upward never leaves through the top", () => {
  const bounds = { w: 800, h: 400, floor: 380, perch: null, ceil: 100, pad: 50 };
  let b = { x: 400, y: 300, vx: 0, vy: -1, mode: "fall", facing: 1 };
  let minY = Infinity;
  for (let t = 0; t < 400; t++) { b = stepBody(b, 16, bounds); minY = Math.min(minY, b.y); }
  assert.ok(minY >= 100, `went up to ${minY}`);
  assert.equal(b.y, 380);
});

test("the whole body stays inside the side walls, not just its feet", () => {
  const bounds = { w: 800, h: 400, floor: 380, perch: null, ceil: 100, pad: 50 };
  let b = { x: 400, y: 380, vx: 1, vy: -0.5, mode: "fall", facing: 1 };
  for (let t = 0; t < 400; t++) {
    b = stepBody(b, 16, bounds);
    assert.ok(b.x >= 50 && b.x <= 750, `x=${b.x}`);
  }
});

test("clampBody keeps a dragged body inside the stage", () => {
  const bounds = { w: 800, h: 400, floor: 380, perch: null, ceil: 100, pad: 50 };
  const b = clampBody({ x: -300, y: -500, vx: 0, vy: 0, mode: "held", facing: 1 }, bounds);
  assert.deepEqual([b.x, b.y], [50, 100]);
});

import { readFileSync } from "node:fs";
import { POSE_SLIDES, CREATURES, CREATURE_CYCLE, TALKS, TALK_FALLBACK } from "./content.js";
import { typed } from "./demo-core.js";

test("every state the page shows was rendered for every creature", () => {
  const m = JSON.parse(readFileSync(new URL("../sprites/manifest.json", import.meta.url)));
  const used = new Set([...SCRIPT.map(s => s.pose), "held", "falling", "jump", "wave",
    ...POSE_SLIDES.map(s => s.state), ...CREATURE_CYCLE,
    ...TALKS.flatMap(t => t.replies.map(r => r.pose)), ...TALK_FALLBACK.map(r => r.pose)]);
  for (const c of CREATURES) {
    const have = Object.keys(m.avatars[c.name].states);
    for (const st of used) assert.ok(have.includes(st), `${c.name} lacks ${st}`);
  }
});

test("typed text grows with time and stops at the full string", () => {
  assert.equal(typed("hello", 0, 10), "");
  assert.equal(typed("hello", 250, 10), "he");
  assert.equal(typed("hello", 99999, 10), "hello");
  assert.equal(typed("안녕하세요", 300, 10), "안녕하");
});

test("an upright-only state (z's, no words) has left strips but no language", () => {
  assert.deepEqual(spriteFor("doze", -1, "ko", { file: "doze", text: true, lang: false }),
    { file: "doze-left.png", mirror: false });
  assert.deepEqual(spriteFor("doze", 1, "en", { file: "doze", text: true, lang: false }),
    { file: "doze.png", mirror: false });
});

const WIN = { w: 800, h: 400, floor: 380, perch: { x0: 100, x1: 400, y: 120 },
              inner: { x0: 110, x1: 390, y: 300 }, pad: 20, ceil: 50 };

test("dropped inside the window, it lands on the window's own bottom, like the app's contained pet", () => {
  let b = { x: 250, y: 180, vx: 0, vy: 0, mode: "fall", facing: 1 };
  for (let t = 0; t < 200; t++) b = stepBody(b, 16, WIN);
  assert.equal(b.y, 300);
  assert.equal(b.mode, "stand");
});

test("dropped from above the window, it still lands on the title bar", () => {
  let b = { x: 250, y: 60, vx: 0, vy: 0, mode: "fall", facing: 1 };
  for (let t = 0; t < 200; t++) b = stepBody(b, 16, WIN);
  assert.equal(b.y, 120);
});

test("walking inside the window stays inside it", () => {
  let b = { x: 380, y: 300, vx: 0.044, vy: 0, mode: "walk", facing: 1 };
  for (let t = 0; t < 400; t++) b = stepBody(b, 16, WIN);
  assert.equal(b.y, 300);
  assert.ok(b.x <= 390);
  assert.notEqual(b.mode, "fall");
});

import { planLeap, MAX_RISE } from "./demo-core.js";

test("jumps are only as strong as the app's (follow_nav VY_JUMP 24, margin 48)", () => {
  // apex rise of the strongest launch, minus the clearance the apex needs over the target
  assert.ok(Math.abs(MAX_RISE - (24 * 24 / (2 * 1.4) - 48)) < 1e-9);
  assert.equal(planLeap({ x: 300, y: 400 }, { x: 300, y: 400 - MAX_RISE - 5 }), null);
  assert.ok(planLeap({ x: 300, y: 400 }, { x: 320, y: 400 - MAX_RISE + 5 }));
});

test("a planned leap lands on its target surface", () => {
  const from = { x: 500, y: 380 }, to = { x: 400, y: 300 };
  const v = planLeap(from, to);
  const bounds = { w: 800, h: 400, floor: 380, perch: null, inner: { x0: 300, x1: 500, y: 300 } };
  let b = { x: from.x, y: from.y, vx: v.vx, vy: v.vy, mode: "fall", facing: -1 };
  for (let t = 0; t < 400 && b.mode === "fall"; t++) b = stepBody(b, 8, bounds);
  assert.equal(b.y, 300);
  assert.ok(Math.abs(b.x - to.x) < 6, `landed at ${b.x}`);
});

test("too far sideways for one jump is unreachable", () => {
  assert.equal(planLeap({ x: 0, y: 400 }, { x: 900, y: 390 }), null);
});

import { dueBeats } from "./demo-core.js";

test("beats due by time t fire once, in order", () => {
  assert.deepEqual(dueBeats(-1, 0, [0, 1500, 3000, 9000]), { fire: [0], phase: 0, loop: false });
  assert.deepEqual(dueBeats(0, 3100, [0, 1500, 3000, 9000]), { fire: [1, 2], phase: 2, loop: false });
  assert.deepEqual(dueBeats(2, 3200, [0, 1500, 3000, 9000]), { fire: [], phase: 2, loop: false });
});

test("reaching the last beat restarts the loop and stops there", () => {
  // the restart must not replay every beat in the same frame (that hung the page)
  assert.deepEqual(dueBeats(2, 99999, [0, 1500, 3000, 9000]), { fire: [], phase: -1, loop: true });
});

test("chat replies never use a pose that draws its own bubble (two bubbles would show)", () => {
  const m = JSON.parse(readFileSync(new URL("../sprites/manifest.json", import.meta.url)));
  const st = m.avatars.claudlet.states;
  for (const r of [...TALKS.flatMap(t => t.replies), ...TALK_FALLBACK]) assert.ok(!st[r.pose].text, r.pose);
});

import { tugPoints, tugAt } from "./demo-core.js";

test("a dragged window comes over in tugs no longer than the step (follow_nav.tug_points)", () => {
  const pts = tugPoints(0, 300, 120);
  assert.deepEqual(pts, [100, 200, 300]);
  assert.deepEqual(tugPoints(0, 50, 120), [50]);
});

test("each tug eases out, then rests before the next (follow_nav.tug_at)", () => {
  const pts = [100, 200];
  assert.deepEqual(tugAt(0, pts, 0, 320, 200), { pos: 0, moving: true, done: false });
  assert.deepEqual(tugAt(0, pts, 400, 320, 200), { pos: 100, moving: false, done: false });  // resting
  assert.ok(tugAt(0, pts, 520 + 160, 320, 200).moving);                                     // second heave
  assert.deepEqual(tugAt(0, pts, 5000, 320, 200), { pos: 200, moving: false, done: true });
});

test("a creature that turns to walk uses its own left frames, not a mirror (luciel)", () => {
  assert.deepEqual(spriteFor("walk", -1, "ko", { file: "walk.png", turns: true }), { file: "walk-left.png", mirror: false });
  assert.deepEqual(spriteFor("walk", 1, "ko", { file: "walk.png", turns: true }), { file: "walk.png", mirror: false });
});
