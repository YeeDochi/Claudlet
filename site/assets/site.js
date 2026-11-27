import { SCRIPT, nextStep, stepBody, clampBody, spriteFor, typed, planLeap, dueBeats, tugPoints, tugAt, WALK_SPEED } from "./demo-core.js";
import { POSE_SLIDES, CREATURES, CREATURE_CYCLE, TALKS, TALK_FALLBACK } from "./content.js";

const body = document.body;
const BASE = body.dataset.base || ".";
const LANG = body.dataset.lang === "ko" ? "ko" : "en";
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const $ = (id) => document.getElementById(id);
const T = (o) => o[LANG];
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: fine */ } },
};

// ---------- copy buttons ----------
for (const btn of document.querySelectorAll("button[data-copy]")) {
  const label = btn.textContent;
  btn.addEventListener("click", async () => {
    const src = $(btn.dataset.copy);
    try {
      await navigator.clipboard.writeText(src.textContent.trim());
      btn.textContent = btn.dataset.done || "Copied";
    } catch {
      getSelection().selectAllChildren(src);
    }
    setTimeout(() => { btn.textContent = label; }, 1600);
  });
}

start().catch((e) => console.error("claudlet demo:", e));

async function start() {
  const manifest = await (await fetch(`${BASE}/sprites/manifest.json`, { cache: "no-cache" })).json();
  const spriteUrl = (path) => `${BASE}/sprites/${path}?v=${manifest.v}`;
  const images = new Map();
  const load = (url) => {
    if (!images.has(url)) {
      images.set(url, new Promise((ok, fail) => {
        const im = new Image();
        im.onload = () => ok(url);
        im.onerror = fail;
        im.src = url;
      }));
    }
    return images.get(url);
  };

  // A "sheet" is one set of strips sharing a cell: a creature, or a companion in one hat.
  const sheet = (av) => ({ ...manifest.avatars[av], dir: `${av}/` });
  const companionSheet = (av, hat) => {
    const c = manifest.avatars[av].companions;
    return { ...c.sets[hat], states: c.states, dir: `${av}/companion/${hat}/` };
  };

  /** Plays strips in one element. The cell size and the image change together,
   *  only once the new strip has loaded, so a frame is never cut at the wrong width. */
  class Sprite {
    constructor(node) { this.node = node; this.want = null; this.cur = null; this.t0 = 0; this.at = null; }
    show(sh, pose, facing = 1) {
      const e = sh.states[pose] || sh.states.idle;
      const { file, mirror } = spriteFor(pose, facing, LANG, e);
      const url = spriteUrl(sh.dir + file);
      // a text-free strip serves both directions: a turn changes only the mirror
      if (this.want && this.want.url === url && this.want.mirror === mirror) return;
      if (!this.want || this.want.pose !== pose) this.t0 = performance.now();
      const want = { url, pose, e, mirror, cell: sh.cell, anchor: sh.anchor_y };
      this.want = want;
      if (this.cur && this.cur.url === url) { this.cur = want; return; }
      load(url).then(() => {
        if (this.want !== want) return;
        this.cur = want;
        this.node.style.backgroundImage = `url("${url}")`;
        this.node.style.width = `${want.cell[0]}px`;
        this.node.style.height = `${want.cell[1]}px`;
      }, () => {});
    }
    /** Feet at (x, y) inside the positioned parent; omit to leave layout to CSS. */
    place(x, y) { this.at = [x, y]; }
    draw(now) {
      const c = this.cur;
      if (!c) return;
      const f = Math.floor(((now - this.t0) * manifest.fps) / 1000 / (c.e.step || 1)) % c.e.frames;
      this.node.style.backgroundPosition = `${-f * c.cell[0]}px 0`;
      const flip = c.mirror ? " scaleX(-1)" : "";
      if (this.at) {
        const [x, y] = this.at;
        this.node.style.transform =
          `translate(${Math.round(x - c.cell[0] / 2)}px, ${Math.round(y - c.anchor)}px)${flip}`;
      } else {
        this.node.style.transform = flip.trim();
      }
    }
  }

  /** Runs `tick(now, dt)` every frame only while `node` is on screen. */
  const scenes = [];
  function scene(node, tick, threshold = 0.25) {
    const s = { tick, visible: false };
    new IntersectionObserver(([en]) => { s.visible = en.isIntersecting; }, { threshold }).observe(node);
    scenes.push(s);
    return s;
  }

  // ---------- which creature (shared by the hero and the pose carousel) ----------
  const avatarButtons = [...document.querySelectorAll("#avatars [data-avatar]")];
  let avatar = manifest.avatars[store.get("claudlet-avatar")] ? store.get("claudlet-avatar") : "claudlet";
  const onAvatar = [];
  function setAvatar(name) {
    if (!manifest.avatars[name]) return;
    avatar = name;
    store.set("claudlet-avatar", name);
    for (const btn of avatarButtons) btn.setAttribute("aria-pressed", String(btn.dataset.avatar === name));
    for (const f of onAvatar) f(name);
  }
  for (const btn of avatarButtons) btn.addEventListener("click", () => setAvatar(btn.dataset.avatar));

  if ($("stage")) hero();
  if ($("poses")) poseCarousel();
  if ($("agents")) agentsScene();
  if ($("talk")) talkScene();
  if ($("fetch")) fetchScene();
  if ($("creatures")) creatureCarousel();
  if ($("chatwin")) chatScene();
  if ($("showcase")) showcaseScene();
  if ($("maker")) makerScene();
  setAvatar(avatar);

  let last = performance.now();
  requestAnimationFrame(function frame(now) {
    const dt = Math.min(50, now - last); last = now;
    for (const s of scenes) s.tick(now, dt, s.visible);
    requestAnimationFrame(frame);
  });

  // ================= hero: a session on a little desktop =================
  function hero() {
    const stage = $("stage"), term = $("term"), lines = $("term-lines"), caption = $("pet-caption");
    const pet = $("pet");
    const sp = new Sprite(pet);
    const A = () => manifest.avatars[avatar];
    onAvatar.push((name) => pet.setAttribute("aria-label", name));

    let step = 0, stepStart = performance.now(), clicked = false;
    const floorY = () => stage.clientHeight - 36;   // room under the feet for the caption
    // the title bar's walkable span, kept inside the side walls so both ends can be walked off
    const perch = () => {
      const pad = A().cell[0] / 2 + 8;
      return { x0: Math.max(term.offsetLeft + 24, pad), y: term.offsetTop,
               x1: Math.min(term.offsetLeft + term.offsetWidth - 24, stage.clientWidth - pad) };
    };
    // inside the window: its lower edge is a floor and its sides are walls
    const inner = () => {
      const half = A().cell[0] / 2;
      return { x0: term.offsetLeft + half, x1: term.offsetLeft + term.offsetWidth - half,
               y: term.offsetTop + term.offsetHeight - 4 };
    };
    // pad: half the body, so the whole creature stays inside the side walls;
    // ceil: the feet never rise higher than the body is tall
    const bounds = () => ({ w: stage.clientWidth, h: stage.clientHeight, floor: floorY(),
                            perch: perch(), inner: inner(), pad: A().cell[0] / 2, ceil: A().anchor_y });
    let b = { x: perch().x1 - 60, y: perch().y, vx: 0, vy: 0, mode: "stand", facing: -1 };
    let override = null, walkTarget = null;

    function printStep(i) {
      const s = SCRIPT[i];
      if (i === 0) lines.replaceChildren();
      for (const li of lines.querySelectorAll(".now")) li.classList.remove("now");
      for (const btn of lines.querySelectorAll(".allow")) btn.disabled = true;
      caption.textContent = T(s.caption);
      if (!s.line) return;
      const li = el("li", "now", T(s.line));
      if (s.kind === "done") li.classList.add("done");
      if (s.waitClick) {
        const btn = el("button", "allow", LANG === "ko" ? "허용" : "Allow");
        btn.type = "button";
        btn.addEventListener("click", () => { clicked = true; btn.disabled = true; });
        li.append(btn);
      }
      lines.append(li);
      // a short window: only the latest lines, like a real terminal scrolling
      while (lines.children.length > 4) lines.firstChild.remove();
    }
    $("replay")?.addEventListener("click", () => {
      step = 0; stepStart = performance.now(); clicked = false; walkTarget = null; printStep(0);
    });

    // roaming route, like the app's navigation: floor -> hop into the window ->
    // jump up onto its title bar -> walk off an end -> back on the floor
    function roam() {
      if (reduced.matches || (b.mode !== "stand" && b.mode !== "walk")) return;
      const bd = bounds();
      const on = (s) => Math.abs(b.y - s.y) < 0.5 && b.x >= s.x0 - 1 && b.x <= s.x1 + 1;
      const leapTo = (x, y) => {
        const v = planLeap({ x: b.x, y: b.y }, { x, y });
        if (!v) return false;
        b = { ...b, mode: "fall", vx: v.vx, vy: v.vy, facing: v.vx >= 0 ? 1 : -1 };
        walkTarget = null;
        return true;
      };
      const walkTo = (x) => {
        const dx = x - b.x;
        if (Math.abs(dx) < 4) { b.mode = "stand"; b.vx = 0; return true; }
        b.vx = Math.sign(dx) * WALK_SPEED; b.mode = "walk";
        return false;
      };
      const where = on(bd.perch) ? "perch" : on(bd.inner) ? "inner" : "floor";
      // a target belongs to the surface it was picked on; landing somewhere new picks again
      if (walkTarget && walkTarget.on !== where) walkTarget = null;
      if (where === "perch") {                   // on the title bar: walk off an end
        walkTarget ??= { on: where, x: b.x - bd.perch.x0 < bd.perch.x1 - b.x ? bd.perch.x0 - 4 : bd.perch.x1 + 4 };
        b.vx = Math.sign(walkTarget.x - b.x) * WALK_SPEED; b.mode = "walk";
      } else if (where === "inner") {            // inside: wander a bit, then up onto the top
        walkTarget ??= { on: where, x: Math.min(Math.max(b.x + (Math.random() - 0.5) * 80, bd.inner.x0), bd.inner.x1) };
        if (walkTo(walkTarget.x)) {
          const tx = Math.min(Math.max(b.x, bd.perch.x0 + 10), bd.perch.x1 - 10);
          if (!leapTo(tx, bd.perch.y)) walkTarget = null;
        }
      } else {                                   // floor: get under the window, hop in
        walkTarget ??= { on: where, x: bd.inner.x0 + Math.random() * (bd.inner.x1 - bd.inner.x0) };
        const near = Math.abs(walkTarget.x - b.x) < 120;
        if (!(near && leapTo(walkTarget.x, bd.inner.y))) walkTo(walkTarget.x);
      }
    }

    // poke: drag, throw, click
    let drag = null;
    pet.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      try { pet.setPointerCapture(ev.pointerId); } catch { /* synthetic pointer */ }
      const r = stage.getBoundingClientRect();
      drag = { id: ev.pointerId, dx: ev.clientX - r.left - b.x, dy: ev.clientY - r.top - b.y,
               sx: ev.clientX, sy: ev.clientY, moved: false, last: [] };
    });
    pet.addEventListener("pointermove", (ev) => {
      if (!drag || ev.pointerId !== drag.id) return;
      if (Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) > 5) drag.moved = true;
      if (!drag.moved) return;
      const r = stage.getBoundingClientRect();
      b = clampBody({ ...b, x: ev.clientX - r.left - drag.dx, y: ev.clientY - r.top - drag.dy,
                      mode: "held", vx: 0, vy: 0 }, bounds());
      drag.last.push({ t: performance.now(), x: b.x, y: b.y });
      if (drag.last.length > 5) drag.last.shift();
      pet.classList.add("held");
    });
    const release = (ev) => {
      if (!drag || ev.pointerId !== drag.id) return;
      pet.classList.remove("held");
      if (!drag.moved) {
        override = { pose: "wave", until: performance.now() + 2000 };
      } else {
        const l = drag.last, a = l[0], z = l[l.length - 1];
        const dt = a && z.t > a.t ? z.t - a.t : 1;
        const clamp = (v) => Math.max(-1, Math.min(1, v));
        b = { ...b, mode: "fall", vx: a ? clamp((z.x - a.x) / dt) : 0, vy: a ? clamp((z.y - a.y) / dt) : 0 };
        if (reduced.matches) { let n = 0; while (b.mode === "fall" && n++ < 4000) b = stepBody(b, 16, bounds()); }
        walkTarget = null;
      }
      drag = null;
    };
    pet.addEventListener("pointerup", release);
    pet.addEventListener("pointercancel", release);

    printStep(0);
    scene(stage, (now, dt, visible) => {
      // the session only plays while the demo is on screen
      if (!visible) stepStart += dt;
      const n = nextStep(step, now - stepStart, clicked);
      if (n.changed) {
        step = n.i; stepStart = now; clicked = false; walkTarget = null;
        if (b.mode === "walk") { b.mode = "stand"; b.vx = 0; }
        printStep(step);
      }
      const s = SCRIPT[step];
      const roaming = s.kind === "rest" && s.pose === "walk";
      if (roaming) roam();
      if (b.mode !== "held") b = stepBody(b, dt, bounds());

      let pose = s.pose;
      if (roaming) pose = b.mode === "walk" ? "walk" : "idle";
      if (b.mode === "held") pose = "held";
      else if (b.mode === "fall") pose = b.vy < 0 ? "jump" : "falling";
      else if (override && now < override.until) pose = override.pose;
      if (override && now >= override.until) override = null;

      sp.show(sheet(avatar), pose, b.facing);
      sp.place(b.x, b.y);
      sp.draw(now);
      caption.style.left = `${Math.round(b.x)}px`;
      caption.style.top = `${Math.round(b.y + 6)}px`;
    }, 0.35);
  }

  // ================= carousels =================
  function carousel(root, items, build) {
    const track = root.querySelector(".track");
    const slides = items.map((it, i) => {
      const li = el("li", "slide");
      li.setAttribute("aria-roledescription", "slide");
      li.setAttribute("aria-label", `${i + 1} / ${items.length}`);
      build(li, it);
      track.append(li);
      return li;
    });
    const by = (dir) => track.scrollBy({ left: dir * slides[0].offsetWidth, behavior: reduced.matches ? "auto" : "smooth" });
    root.querySelector(".prev").addEventListener("click", () => by(-1));
    root.querySelector(".next").addEventListener("click", () => by(1));
    // nothing to scroll to: no arrows
    const fit = () => root.classList.toggle("fits", track.scrollWidth <= track.clientWidth + 1);
    new ResizeObserver(fit).observe(track);
    fit();
    track.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") { by(1); e.preventDefault(); }
      if (e.key === "ArrowLeft") { by(-1); e.preventDefault(); }
    });
    return slides;
  }

  function poseCarousel() {
    const root = $("poses");
    const players = [];
    carousel(root, POSE_SLIDES, (li, it) => {
      const box = el("div", "sprite-box");
      const sp = new Sprite(el("div", "sprite"));
      box.append(sp.node);
      li.append(box, el("p", "slide-label", T(it.label)));
      players.push({ sp, state: it.state, li });
    });
    const paint = () => { for (const p of players) p.sp.show(sheet(avatar), p.state, 1); };
    onAvatar.push(paint);
    scene(root, (now, dt, visible) => { if (visible) for (const p of players) p.sp.draw(now); }, 0.1);
  }

  function creatureCarousel() {
    const root = $("creatures");
    const players = [];
    carousel(root, CREATURES, (li, it) => {
      const box = el("div", "sprite-box");
      const sp = new Sprite(el("div", "sprite"));
      box.append(sp.node);
      const use = el("button", "use", LANG === "ko" ? "위 데모에서 보기" : "Use in the demo");
      use.type = "button";
      use.addEventListener("click", () => { setAvatar(it.name); $("stage")?.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "center" }); });
      li.append(box, el("p", "slide-label", it.name), el("p", "slide-note", T(it.blurb)), use);
      players.push({ sp, name: it.name });
    });
    scene(root, (now, dt, visible) => {
      if (!visible) return;
      const pose = CREATURE_CYCLE[Math.floor(now / 2600) % CREATURE_CYCLE.length];
      for (const p of players) { p.sp.show(sheet(p.name), pose, 1); p.sp.draw(now); }
    }, 0.1);
  }

  // ================= sub-agents: companions join and leave =================
  function agentsScene() {
    const root = $("agents"), log = root.querySelector(".mini-log"), floor = root.querySelector(".floor");
    const L = (en, ko) => ({ en, ko });
    const TASKS = [L("map the old auth code", "옛 인증 코드 파악"),
                   L("write the new session store", "새 세션 저장소 작성"),
                   L("update the tests", "테스트 고치기")];
    const petSp = new Sprite(el("div", "sprite abs"));
    floor.append(petSp.node);
    const pet = { x: 0, facing: 1, target: 0 };
    let comps = [], t0 = performance.now(), phase = -1;

    const say = (text, cls) => {
      log.append(el("li", cls || "", text));
      while (log.children.length > 6) log.firstChild.remove();
    };
    // the beats of one session, in ms from its start
    const BEATS = [
      [0, () => { log.replaceChildren(); say(LANG === "ko" ? "> 인증 모듈 리팩터링해줘" : "> refactor the auth module"); }],
      [1500, () => spawn(0)], [3300, () => spawn(1)], [5100, () => spawn(2)],
      [9500, () => finish(0)], [11500, () => finish(1)], [13500, () => finish(2)],
      [15500, () => say(LANG === "ko" ? "✓ 리팩터링 끝" : "✓ Refactor done", "done")],
      [19000, null],
    ];
    function spawn(i) {
      say(`● Task: ${T(TASKS[i])}`);
      const hats = manifest.avatars[avatar].companions.hats;
      const sp = new Sprite(el("div", "sprite abs"));
      floor.append(sp.node);
      comps.push({ i, sp, hat: hats[i % hats.length], x: pet.x - 30 * pet.facing, facing: pet.facing,
                   leaving: false, waveUntil: 0, gone: false });
    }
    function finish(i) {
      say(`✓ ${T(TASKS[i])}`, "done");
      const c = comps.find((k) => k.i === i);
      if (c) { c.waveUntil = performance.now() + 1500; c.leaving = true; }
    }

    scene(root, (now, dt, visible) => {
      if (!visible) { t0 += dt; return; }
      const w = floor.clientWidth, y = floor.clientHeight - 6;
      const t = now - t0;
      const due = dueBeats(phase, t, BEATS.map((bt) => bt[0]));
      for (const i of due.fire) BEATS[i][1]();
      phase = due.phase;
      if (due.loop) { for (const c of comps) c.sp.node.remove(); comps = []; t0 = now; }
      if (!pet.x) pet.x = w * 0.6;
      // the pet strolls between two spots so its followers have somewhere to go
      if (Math.abs(pet.target - pet.x) < 3) pet.target = w * (0.35 + Math.random() * 0.5);
      const working = comps.some((c) => !c.leaving);
      const strolling = !reduced.matches && t < 15500;
      if (strolling) {
        const step = Math.sign(pet.target - pet.x) * WALK_SPEED * dt;
        pet.x += step; pet.facing = step >= 0 ? 1 : -1;
      }
      const done = t >= 15500;
      petSp.show(sheet(avatar), done ? "celebrate" : strolling ? "walk" : working ? "work_computer" : "idle", pet.facing);
      petSp.place(pet.x, y); petSp.draw(now);

      // followers line up behind the pet; a finished one waves, then walks off the edge
      const speed = (1.8 / 50) * dt;   // pet.py COMPANION_SPEED px/tick
      let rank = 0;
      for (const c of comps) {
        let target, pose;
        if (c.leaving && now >= c.waveUntil) { target = w + 40; }
        else target = pet.x - (++rank) * 52 * pet.facing;
        const dx = target - c.x;
        if (c.leaving && now < c.waveUntil) pose = "wave";
        else if (Math.abs(dx) > 2 && !reduced.matches) {
          c.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * (1 + Math.abs(dx) / 90));
          c.facing = dx > 0 ? 1 : -1; pose = "walk";
        } else pose = working ? "work_computer" : "idle";
        if (c.x > w + 30) { c.gone = true; c.sp.node.remove(); continue; }
        c.sp.show(companionSheet(avatar, c.hat), pose, c.facing);
        c.sp.place(c.x, y); c.sp.draw(now);
      }
      comps = comps.filter((c) => !c.gone);
    });
  }

  // ================= talk: type, send, the creature answers =================
  function talkScene() {
    const root = $("talk"), list = root.querySelector(".chat-list"), input = root.querySelector("input");
    const bubble = root.querySelector(".answer"), form = root.querySelector("form");
    const sp = new Sprite(el("div", "sprite"));
    root.querySelector(".talk-pet").prepend(sp.node);
    const CPS_YOU = 14, CPS_PET = 22;
    let queue = [], cur = null, auto = 0, userBusy = false;

    const add = (text, who) => {
      list.append(el("li", who, text));
      while (list.children.length > 6) list.firstChild.remove();
    };
    const plan = (talk) => {
      const q = [];
      if (talk.you) q.push({ kind: "type", text: T(talk.you) });
      if (talk.you) q.push({ kind: "send", text: T(talk.you), ms: 500 });
      for (const r of talk.replies) q.push({ kind: "reply", pose: r.pose, text: T(r.text) });
      q.push({ kind: "rest", ms: 2600 });
      return q;
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      add(text, "you");
      userBusy = true;
      queue = plan({ replies: TALK_FALLBACK }); cur = null;
    });
    input.addEventListener("focus", () => {
      userBusy = true;
      if (cur && (cur.kind === "type" || cur.kind === "send")) { cur = null; queue = []; input.value = ""; }
    });

    let pose = "idle";
    scene(root, (now, dt, visible) => {
      if (!visible) return;
      if (!cur) {
        if (!queue.length) {
          // never type over the visitor: wait while they're in the box or have a draft there
          if (document.activeElement === input || (userBusy && input.value)) { pose = "idle"; }
          else { userBusy = false; queue = plan(TALKS[auto++ % TALKS.length]); }
        }
        cur = queue.shift() || null;
        if (cur) cur.t0 = now;
      }
      if (cur) {
        const t = now - cur.t0;
        if (cur.kind === "type") {
          input.value = typed(cur.text, t, CPS_YOU);
          if (input.value === cur.text && t > (cur.text.length * 1000) / CPS_YOU + 600) cur = null;
        } else if (cur.kind === "send") {
          if (userBusy) cur = null;                  // they took over the box mid-send
          else if (t >= cur.ms) { input.value = ""; add(cur.text, "you"); cur = null; }
        } else if (cur.kind === "reply") {
          pose = cur.pose;
          bubble.hidden = false;
          bubble.textContent = typed(cur.text, t, CPS_PET);
          if (t > ([...cur.text].length * 1000) / CPS_PET + 1400) { add(cur.text, "pet"); cur = null; }
        } else if (cur.kind === "rest") {
          bubble.hidden = true; pose = "idle";
          if (t >= cur.ms) cur = null;
        }
      }
      sp.show(sheet(avatar), pose, 1);
      sp.draw(now);
    });
  }

  // ================= details: the real chat window =================
  // A copy of pet.py's ChatDialog, styled from CHAT_QSS: face + name + icons,
  // the affection line (♥ stage, gauge, points), two tabs, the 🎯 chip, the input bar.
  function chatScene() {
    const root = $("chatwin");
    const log = root.querySelector(".qc-log"), sess = root.querySelector(".qc-session");
    const input = root.querySelector("input"), form = root.querySelector("form");
    const face = root.querySelector(".qc-face");
    const stages = root.dataset.stages.split("|");
    const TH = [0, 30, 120, 300];                 // affection.THRESHOLDS
    const L = (en, ko) => ({ en, ko });
    let pts = 142, showSent = false;

    function faceOf(av, node, px) {
      const sh = sheet(av), e = sh.states.idle, k = px / Math.max(sh.cell[0], sh.cell[1]);
      node.style.backgroundImage = `url("${spriteUrl(sh.dir + e.file)}")`;
      node.style.backgroundSize = `${sh.cell[0] * e.frames * k}px ${sh.cell[1] * k}px`;
      node.style.width = `${Math.round(sh.cell[0] * k)}px`;
      node.style.height = `${Math.round(sh.cell[1] * k)}px`;
    }
    function paintLove() {
      const st = TH.filter((t) => pts >= t).length - 1;
      const lo = TH[st], hi = TH[st + 1] ?? TH[st];
      root.querySelector(".qc-love-l").textContent = "♥ " + stages[st];
      root.querySelector(".qc-gauge i").style.width = `${hi > lo ? ((pts - lo) / (hi - lo)) * 100 : 100}%`;
      root.querySelector(".qc-pts").textContent = hi > lo ? `${pts} / ${hi}` : `${pts}`;
    }
    onAvatar.push((av) => {
      faceOf(av, face, 36);
      root.querySelector(".qc-who").textContent = av;
      root.querySelector(".qc-what").textContent = LANG === "ko" ? "크리처" : "creature";
      for (const m of log.querySelectorAll(".mini")) faceOf(av, m, 22);
    });
    paintLove();

    // ----- a tour beside it: hover lights the part up, click explains it and does it -----
    const tour = $("chat-tour");
    if (tour) {
      const menu = root.querySelector(".qc-menu");
      const heart = () => {
        const h = el("span", "qc-heart", "+3 ♥");
        root.querySelector(".qc-love").append(h);
        setTimeout(() => h.remove(), 1200);
      };
      const STOPS = [
        { icon: "♥", label: L("Affection", "호감도"), target: ".qc-love",
          tip: L("Petting, talking and finishing work together raise it, and it never drops",
                 "쓰다듬고, 말 걸고, 같이 일을 끝내면 오르고 줄지 않아요"),
          act: () => { pts += 3; paintLove(); heart(); } },
        { icon: "⇆", label: L("Tabs", "탭"), target: ".qc-tabs",
          tip: L("Your chat with the pet, or what the session is doing", "펫과 나눈 대화, 또는 세션이 하는 일"),
          act: () => { const b = [...root.querySelectorAll(".qc-tabs button")].find((x) => x.getAttribute("aria-selected") !== "true"); b && b.click(); } },
        { icon: "🎯", label: L("Point button", "포인트 버튼"), target: ".qc-point",
          tip: L("Drag 🎯 onto any window to attach it", "🎯를 끌어서 창 위에 놓으면 그 창이 첨부돼요"),
          act: () => {
            // pretend a drop: the chip comes off, then lands again as if just attached
            const chips = root.querySelector(".qc-chips"), c = root.querySelector(".qc-chip");
            chips.style.visibility = "hidden";
            setTimeout(() => { chips.style.visibility = ""; c.classList.remove("pulse"); void c.offsetWidth; c.classList.add("pulse"); }, 600);
          } },
        { icon: "📎", label: L("Attached", "첨부 표시"), target: ".qc-chips",
          tip: L("The window going with your next message, ✕ takes it off", "다음 말에 같이 갈 창이에요, ✕로 뺄 수 있어요"),
          act: () => { const c = root.querySelector(".qc-chip"); c.classList.remove("pulse"); void c.offsetWidth; c.classList.add("pulse"); } },
        { icon: "👁", label: L("What was sent", "보낸 내용"), target: ".qc-eye",
          tip: L("Shows exactly what went to the session with each message", "말마다 세션에 실제로 간 내용을 보여 줘요"),
          act: () => root.querySelector(".qc-eye").click() },
        { icon: "⚙", label: L("Options", "설정"), target: ".qc-gear",
          tip: L("Pointer and answer-bubble options", "포인터와 답 말풍선 설정"),
          act: () => { menu.hidden = !menu.hidden; } },
      ];
      // the options menu closes on any click outside it (and Escape), like a real menu
      document.addEventListener("click", (e) => {
        if (menu.hidden || menu.contains(e.target) || e.target.closest(".stop")) return;
        menu.hidden = true;
      });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") menu.hidden = true; });
      menu.addEventListener("click", () => { menu.hidden = true; });   // picking an item closes it too
      let lit = null;
      const light = (sel) => {
        if (lit) lit.classList.remove("qc-hl");
        lit = sel ? root.querySelector(sel) : null;
        if (lit) lit.classList.add("qc-hl");
      };
      for (const s of STOPS) {
        const b = el("button", "stop");
        b.type = "button";
        b.setAttribute("aria-expanded", "false");
        b.append(el("span", "ic", s.icon), el("span", "lb", T(s.label)), el("span", "tip", T(s.tip)));
        b.addEventListener("mouseenter", () => light(s.target));
        b.addEventListener("focus", () => light(s.target));
        b.addEventListener("mouseleave", () => light(tour.querySelector("[aria-expanded=true]") ? STOPS[[...tour.children].findIndex((x) => x.getAttribute("aria-expanded") === "true")].target : null));
        b.addEventListener("click", () => {
          for (const o of tour.children) if (o !== b) o.setAttribute("aria-expanded", "false");
          b.setAttribute("aria-expanded", "true");
          if (s.target !== ".qc-gear") menu.hidden = true;   // another stop closes the options menu
          light(s.target);
          s.act();
        });
        tour.append(b);
      }
    }

    const keep = (list, n) => { while (list.children.length > n) list.firstChild.remove(); };
    function row(cls, text) {
      const li = el("li", cls);
      if (cls === "pet") { const m = el("span", "mini"); faceOf(avatar, m, 22); li.append(m, el("span", "b", text)); }
      else li.append(el("span", "b", text));
      log.append(li); keep(log, 9);
      return li;
    }

    // tabs
    for (const b of root.querySelectorAll(".qc-tabs button")) {
      b.addEventListener("click", () => {
        for (const o of root.querySelectorAll(".qc-tabs button")) o.setAttribute("aria-selected", String(o === b));
        const pet = b.dataset.tab === "pet";
        log.hidden = !pet; sess.hidden = pet;
      });
    }
    // 👁: show what was actually sent with each message
    root.querySelector(".qc-eye").addEventListener("click", (e) => {
      showSent = !showSent;
      e.currentTarget.setAttribute("aria-pressed", String(showSent));
      root.classList.toggle("show-sent", showSent);
    });

    const SCRIPT_CHAT = [
      { you: L("what's this error?", "이 에러는 뭐야?"), meta: L("just now · Konsole", "방금 · Konsole"),
        sent: L("Konsole: TypeError: 'NoneType' object is not subscriptable (auth.py:23)",
                "Konsole: TypeError: 'NoneType' object is not subscriptable (auth.py:23)"),
        reply: L("line 23 gets a None user — guard the logged-out case first", "23번째 줄에서 user 가 None 이래. 로그인 안 한 경우부터 막자"),
        session: [L("● Read src/auth.py", "● Read src/auth.py"), L("● Edit src/auth.py  +2", "● Edit src/auth.py  +2")] },
      { you: L("thanks!", "고마워!"), meta: L("just now", "방금"), reply: L("hehe, anytime~", "헤헤 별말씀을~"), gain: 3,
        session: [L("✓ 12 tests passed", "✓ 테스트 12개 통과")] },
    ];
    let k = 0, cur = null, q = [], userBusy = false;
    const plan = (c) => [
      { kind: "type", text: T(c.you) },
      { kind: "send", c, ms: 400 },
      { kind: "wait", ms: 1500 },
      { kind: "reply", c },
      { kind: "rest", ms: 2600 },
    ];
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      userBusy = true;
      q = [{ kind: "send", c: { you: L(text, text), meta: L("just now", "방금") }, ms: 0 }, { kind: "wait", ms: 1200 },
           { kind: "reply", c: { reply: L("I'll pass that to the session", "그건 세션한테 전해 볼게") } }, { kind: "rest", ms: 3000 }];
      cur = null;
    });
    input.addEventListener("focus", () => { userBusy = true; if (cur && (cur.kind === "type" || cur.kind === "send")) { cur = null; q = []; input.value = ""; } });

    let waitRow = null;
    scene(root, (now, dt, visible) => {
      if (!visible) return;
      if (!cur) {
        if (!q.length) {
          if (document.activeElement === input || (userBusy && input.value)) return;
          userBusy = false; q = plan(SCRIPT_CHAT[k++ % SCRIPT_CHAT.length]);
        }
        cur = q.shift(); cur.t0 = now;
      }
      const t = now - cur.t0;
      if (cur.kind === "type") {
        input.value = typed(cur.text, t, 14);
        if (t > ([...cur.text].length * 1000) / 14 + 500) cur = null;
      } else if (cur.kind === "send") {
        if (t >= cur.ms) {
          input.value = "";
          row("meta", T(cur.c.meta));
          row("me", T(cur.c.you));
          if (cur.c.sent) row("seen", T(cur.c.sent));
          cur = null;
        }
      } else if (cur.kind === "wait") {
        if (!waitRow) waitRow = row("wait", LANG === "ko" ? "답을 기다리는 중…" : "waiting for the answer…");
        if (t >= cur.ms) { waitRow.remove(); waitRow = null; cur = null; }
      } else if (cur.kind === "reply") {
        row("pet", T(cur.c.reply));
        for (const s of cur.c.session || []) { sess.append(el("li", "", T(s))); keep(sess, 10); }
        if (cur.c.gain) { pts += cur.c.gain; paintLove(); }
        cur = null;
      } else if (cur.kind === "rest") {
        if (t >= cur.ms) cur = null;
      }
    });
  }

  // ================= details: /claudlet make, as a pretend CLI session =================
  function makerScene() {
    const root = $("maker"), lines = root.querySelector(".mk-lines"), stage = root.querySelector(".mk-stage");
    const chips = $("mk-prompts");
    const made = manifest.make || {};
    const L = (en, ko) => ({ en, ko });
    const PROMPTS = [
      { id: "blueslime", say: L("a blue slime", "파란 슬라임") },
      { id: "violetnaut", say: L("a violet astronaut", "보라색 우주인") },
      { id: "mintcloud", say: L("a mint cloud-head", "민트색 구름 머리") },
    ].filter((p) => made[p.id]);
    const sp = new Sprite(el("div", "sprite abs"));
    stage.append(sp.node);
    let run = null, auto = performance.now() + 1200, next = 0;
    const body = { x: 0, y: -200, vy: 0, facing: 1, landed: false, at: 0 };

    const buttons = PROMPTS.map((p, i) => {
      const b = el("button", "", T(p.say));
      b.type = "button";
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", () => start(i));
      chips.append(b);
      return b;
    });
    const line = (text, cls) => {
      const li = el("li", cls || "", text);
      lines.append(li);
      while (lines.children.length > 7) lines.firstChild.remove();
      return li;
    };
    function start(i) {
      next = i + 1;
      const p = PROMPTS[i];
      buttons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
      lines.replaceChildren();
      const cmd = `/claudlet make ${T(p.say)}`;
      const prompt = line("> ", "cmd");
      const file = `~/.config/claudlet/creatures/${p.id}/__init__.py`;
      // the beats of one session (ms from its start); the last one only ends it
      run = { p, t0: performance.now(), phase: -1, prompt, cmd,
        beats: [
          [0, () => {}],
          [1900, () => line("● Read creature-authoring.md")],
          [2900, () => line(`● Write ${file}  +142`)],
          [4300, () => line(`● Bash claudlet-config ui  ${LANG === "ko" ? "미리보기 확인" : "preview ok"}`)],
          [5600, () => { line(LANG === "ko" ? `✓ ${p.id} 완성, 입혀 볼게요` : `✓ ${p.id} is ready — putting it on`, "done"); drop(); }],
          [99999, null],
        ] };
      sp.cur = null; sp.want = null; sp.node.style.backgroundImage = "";
    }
    function drop() {
      Object.assign(body, { x: stage.clientWidth / 2, y: -40, vy: 0, landed: false, facing: 1 });
    }

    scene(root, (now, dt, visible) => {
      if (!visible) { auto += dt; if (run) run.t0 += dt; return; }
      if (!run && now > auto && PROMPTS.length) start(next % PROMPTS.length);
      if (!run) return;
      const t = now - run.t0;
      run.prompt.textContent = "> " + typed(run.cmd, t, 16);
      const due = dueBeats(run.phase, t, run.beats.map((b) => b[0]));
      for (const i of due.fire) run.beats[i][1]();
      run.phase = due.phase;
      if (t > 5600 + 9000) { start(next % PROMPTS.length); return; }   // on to the next creature

      if (t < 5600) return;                                   // nothing made yet
      const sh = { ...made[run.p.id], dir: `make/${run.p.id}/` };
      const floorY = stage.clientHeight - 10, half = sh.cell[0] / 2;
      let pose;
      if (!body.landed) {
        body.vy += (1.4 / 2500) * dt; body.y += body.vy * dt; pose = "jump";   // dropped onto the desk
        if (body.y >= floorY) { body.y = floorY; body.landed = true; body.at = now; }
      } else if (now - body.at < 2000) pose = "celebrate";
      else {
        pose = "walk";
        body.x += body.facing * WALK_SPEED * dt;
        if (body.x > stage.clientWidth - half) { body.x = stage.clientWidth - half; body.facing = -1; }
        if (body.x < half) { body.x = half; body.facing = 1; }
      }
      if (reduced.matches && pose === "walk") pose = "idle";
      sp.show(sh, sh.states[pose] ? pose : "idle", pose === "walk" ? body.facing : 1);
      sp.place(body.x, body.y); sp.draw(now);
    });
  }

  // ================= details: Luciel showcase =================
  // Buttons play each of her actions; "sub-agent" brings in her own sidekicks
  // (Cub, Flake, Puff from her companions.py), who follow her and wave goodbye.
  function showcaseScene() {
    const root = $("showcase"), floor = root.querySelector(".floor"), label = root.querySelector(".show-label");
    const bar = $("show-actions");
    const sc = manifest.showcase && manifest.showcase.luciel;
    if (!sc) { root.hidden = true; if (bar) bar.hidden = true; return; }
    const sh = { ...sc, dir: "showcase/luciel/" };
    const sp = new Sprite(el("div", "sprite abs"));
    floor.append(sp.node);
    const L = (en, ko) => ({ en, ko });
    // labels follow the app's state sheet (core/creature.py LABELS)
    const ACTIONS = [
      ["walk", L("Walk", "걷기")], ["work_computer", L("Edit", "편집")], ["work_search", L("Read", "읽기")],
      ["work_web", L("Web · MCP", "웹·MCP")], ["work_skill", L("Skill", "스킬")],
      ["thinking", L("Prompt in", "프롬프트 받음")], ["attention", L("Permission", "권한 요청")], ["asking", L("Question", "질문")],
      ["celebrate", L("Done", "완료")], ["error", L("Failed", "실패")], ["angry", L("Poked too much", "화남")],
      ["sleeping", L("Asleep", "수면")], ["tic", L("Yawn", "하품")], ["wave", L("Wave", "손 흔들기")],
      ["sing", L("Sing", "노래")], ["juggle", L("Juggle", "저글링")], ["jump", L("Jump", "점프")],
    ].filter(([st]) => sh.states[st]);
    let pose = "walk", x = 0, facing = 1, auto = true, autoAt = performance.now(), ai = 0;

    const buttons = ACTIONS.map(([st, lab]) => {
      const b = el("button", "", T(lab));
      b.type = "button";
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", () => { auto = false; setPose(st); });
      bar.append(b);
      return [st, b];
    });
    const agentBtn = el("button", "agent", LANG === "ko" ? "＋ 서브에이전트" : "＋ Sub-agent");
    agentBtn.type = "button";
    bar.append(agentBtn);
    function setPose(st) {
      pose = st;
      for (const [s, b] of buttons) b.setAttribute("aria-pressed", String(s === st));
      label.textContent = T(ACTIONS.find(([s]) => s === st)[1]);
    }
    setPose(pose);

    // her sidekicks, taking turns like the app does
    const kinds = Object.keys(sc.companions || {});
    let comps = [], next = 0;
    agentBtn.addEventListener("click", () => {
      if (!kinds.length || comps.filter((c) => !c.leaving).length >= 3) return;
      const name = kinds[next++ % kinds.length], e = sc.companions[name];
      const sp = new Sprite(el("div", "sprite abs"));
      floor.append(sp.node);
      comps.push({ sp, sheet: { ...e, dir: `showcase/luciel/companion/${name}/` }, x: x - 60 * facing, facing,
                   leaveAt: performance.now() + 9000, leaving: false, waveUntil: 0 });
    });

    scene(root, (now, dt, visible) => {
      if (!visible) { autoAt += dt; return; }
      const w = floor.clientWidth, y = floor.clientHeight - 6, half = sh.cell[0] / 2;
      if (!x) x = w / 2;
      if (auto && now - autoAt > 3500) { autoAt = now; ai = (ai + 1) % ACTIONS.length; setPose(ACTIONS[ai][0]); }
      if (pose === "walk" && !reduced.matches) {
        // ~4x the built-in's height, so ~4x the ground per tick (the app paces by crown_row/foot_row)
        x += facing * WALK_SPEED * 3 * dt;
        if (x > w - half) { x = w - half; facing = -1; }
        if (x < half) { x = half; facing = 1; }
      }
      sp.show(sh, pose, pose === "walk" ? facing : 1);   // she faces front unless walking
      sp.place(x, y); sp.draw(now);

      const speed = (1.8 / 50) * dt;                      // pet.py COMPANION_SPEED px/tick
      let rank = 0;
      for (const c of comps) {
        if (!c.leaving && now > c.leaveAt) { c.leaving = true; c.waveUntil = now + 1500; }
        // they line up on whichever side of her has room, so none is pushed off the stage
        const side = x > w / 2 ? -1 : 1;
        const target = c.leaving && now >= c.waveUntil ? w + 80 : x + side * (++rank) * 90;
        const dx = target - c.x;
        let p;
        if (c.leaving && now < c.waveUntil) p = "wave";
        else if (Math.abs(dx) > 3 && !reduced.matches) {
          c.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * (1 + Math.abs(dx) / 90));
          c.facing = dx > 0 ? 1 : -1; p = "walk";
        } else p = pose === "celebrate" ? "celebrate" : "idle";
        if (c.x > w + 60) { c.gone = true; c.sp.node.remove(); continue; }
        c.sp.show(c.sheet, p, c.facing);
        c.sp.place(c.x, y); c.sp.draw(now);
      }
      comps = comps.filter((c) => !c.gone);
    });
  }

  // ================= fetch: the app's two ways of bringing a window back =================
  // pet.py: a MINIMIZED window -> hop, dive through the floor (toward the taskbar),
  // haul the window up from below and ride its top edge. A window ON SCREEN but
  // buried -> dash over, leap onto the edge facing home, brace, drag it back.
  function fetchScene() {
    const TICK = 50;
    const FETCH_RUN = 22 / TICK;            // FETCH_RUN_SPEED px/tick
    const FETCH_RUN_MS = 1200;              // FETCH_RUN_SECS
    const FETCH_PULL_MS = 1000;             // the window is hauled up this long
    const FETCH_GRIP_MS = 6 * TICK;         // FETCH_GRIP_TICKS: brace before dragging
    const FETCH_RIDE_MS = 4000, FETCH_CHEER_MS = 2500;
    const FETCH_TUG_MS = 320, FETCH_TUG_REST = 200;   // one heave of a dragged window, then a breath
    const G2 = (1.4 * 2.0) / (TICK * TICK); // physics.GRAVITY x FETCH_GRAVITY

    const root = $("fetch"), desk = root.querySelector(".desk");
    const slack = desk.querySelector(".win.slack"), docs = desk.querySelector(".win.browser");
    const termWin = desk.querySelector(".win.term"), taskSlack = desk.querySelector(".task.slack");
    const icon = desk.querySelector(".carry");
    const btnMin = root.querySelector(".fetch-min"), btnDrag = root.querySelector(".fetch-drag");
    const sp = new Sprite(el("div", "sprite abs clickable"));
    sp.node.setAttribute("role", "button");
    sp.node.setAttribute("tabindex", "0");
    sp.node.setAttribute("aria-label", LANG === "ko" ? "크리처 클릭: 터미널 가져오기" : "Click the creature to bring its terminal forward");
    desk.append(sp.node);

    const A = () => manifest.avatars[avatar];
    const line = () => desk.clientHeight - 36;          // the floor, just above the taskbar
    const home = () => Math.min(desk.clientWidth - 60, desk.clientWidth * 0.8);
    let p = { x: 0, y: 0, vy: 0, facing: -1 }, f = null, top = 30, waveUntil = 0, auto = performance.now() + 2500, nextKind = "min";

    const raise = (w) => { w.style.zIndex = String(++top); };
    const focusTerm = () => {
      raise(termWin);
      termWin.classList.remove("flash"); void termWin.offsetWidth; termWin.classList.add("flash");
      if (!f) waveUntil = performance.now() + 1200;
    };
    sp.node.addEventListener("click", focusTerm);
    sp.node.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); focusTerm(); } });

    function reset() {
      f = null;
      slack.hidden = true; slack.style.transform = ""; taskSlack.classList.remove("open");
      docs.style.transform = "";
      [...desk.querySelectorAll(".win")].forEach((w, i) => { w.style.zIndex = String(i + 1); });
      top = 30; icon.hidden = true;
    }
    function start(kind) {
      reset();
      icon.hidden = false;
      if (kind === "min") {
        // a hop, then straight down through whatever it stands on
        const h = A().cell[1];
        p.vy = -Math.sqrt(2 * G2 * Math.max(20, 0.35 * h));
        f = { kind, phase: "out", t0: performance.now() };
      } else {
        f = { kind, phase: "run", t0: performance.now() };
      }
    }
    btnMin.addEventListener("click", () => { if (!f) start("min"); });
    btnDrag.addEventListener("click", () => { if (!f) start("drag"); });
    reset();

    const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);

    scene(root, (now, dt, visible) => {
      if (!visible) { auto += dt; if (f) f.t0 += dt; return; }
      const L = line(), cell = A().cell;
      if (!p.x) { p.x = home(); p.y = L; }
      if (!f && now > auto) { start(nextKind); nextKind = nextKind === "min" ? "drag" : "min"; }
      let pose = now < waveUntil ? "wave" : "idle", clip = 0;
      const t = f ? now - f.t0 : 0;

      if (f && f.kind === "min") {
        const winTop = A().anchor_y + 8, winX = Math.max(8, Math.min(p.x - 90, desk.clientWidth - slack.offsetWidth - 8));
        if (f.phase === "out" || f.phase === "sink") {
          p.vy += G2 * dt; p.y += p.vy * dt;
          pose = p.vy < 0 ? "jump" : "falling";
          if (f.phase === "out" && p.y >= L && p.vy > 0) f.phase = "sink";
          if (f.phase === "sink") {
            clip = p.y - L;                               // the part below the floor is gone
            if (p.y - A().anchor_y > L) { f.phase = "pull"; f.t0 = now; f.winX = winX; taskSlack.classList.add("open"); slack.hidden = false; raise(slack); }
          }
        } else if (f.phase === "pull") {
          // the window comes up from below the floor with the pet on its top edge
          const k = ease(Math.min(1, t / FETCH_PULL_MS));
          const from = desk.clientHeight + 10;
          const y = from + (winTop - from) * k;
          slack.style.transform = `translate(${f.winX - slack.offsetLeft}px, ${y - slack.offsetTop}px)`;
          p.x = f.winX + slack.offsetWidth / 2; p.y = y; p.vy = 0;
          pose = "strain"; clip = Math.max(0, p.y - L);
          if (k >= 1) { f.phase = "ride"; f.t0 = now; icon.classList.add("toss"); }
        } else if (f.phase === "ride") {
          pose = t < FETCH_CHEER_MS ? "celebrate" : "idle";
          if (t > FETCH_RIDE_MS) { f.phase = "down"; p.vy = 0; icon.hidden = true; icon.classList.remove("toss"); }
        } else if (f.phase === "down") {
          p.vy += (1.4 / (TICK * TICK)) * dt; p.y += p.vy * dt; pose = "falling";
          if (p.y >= L) { p.y = L; f = null; auto = now + 3500; }
        }
      } else if (f && f.kind === "drag") {
        // the edge that leads back toward home: docs' right edge, the pet clinging to it
        const holdX = () => docs.offsetLeft + docs.offsetWidth + cell[0] / 2 - 6 + (f.dx || 0);
        const holdY = docs.offsetTop + docs.offsetHeight * 0.75 + (f.dy || 0);
        if (f.phase === "run") {
          const dx = holdX() - p.x;
          if (Math.abs(dx) <= 320 || t >= FETCH_RUN_MS) {
            f.phase = "leap"; f.t0 = now; f.from = [p.x, p.y];
            f.secs = Math.min(1000, Math.max(550, 450 + Math.hypot(dx, holdY - p.y) / 1.8));
          } else { p.x += Math.sign(dx) * FETCH_RUN * dt; p.facing = dx > 0 ? 1 : -1; pose = "walk"; }
        }
        if (f.phase === "leap") {
          const k = Math.min(1, t / f.secs), [fx, fy] = f.from, tx = holdX(), arc = 60;
          p.x = fx + (tx - fx) * k; p.y = fy + (holdY - fy) * k - Math.sin(Math.PI * k) * arc;
          p.facing = -1; pose = "leap";
          if (k >= 1) { f.phase = "grip"; f.t0 = now; raise(docs); }
        } else if (f.phase === "grip") {
          pose = "strain"; p.facing = -1; p.x = holdX(); p.y = holdY;
          if (t >= FETCH_GRIP_MS) {
            f.phase = "haul"; f.t0 = now;
            // toward where it came from (bottom right), diagonally: on a narrow desk there's
            // little room sideways but plenty downwards, so the haul still shows
            const toLeft = desk.clientWidth - cell[0] + 6 - docs.offsetWidth;
            const toTop = L - docs.offsetHeight - 8;
            f.vx = Math.max(0, toLeft - docs.offsetLeft);
            f.vy = Math.max(0, toTop - docs.offsetTop);
            f.dist = Math.hypot(f.vx, f.vy) || 1;
            // no farther per heave than the pet can manage: max(120, 2 x its window width)
            f.points = tugPoints(0, f.dist, Math.max(120, 2 * cell[0]));
          }
        } else if (f.phase === "haul") {
          // it hangs on and tugs the window back toward where it came from
          const g = tugAt(0, f.points, t, FETCH_TUG_MS, FETCH_TUG_REST);
          f.dx = (f.vx * g.pos) / f.dist;
          f.dy = (f.vy * g.pos) / f.dist;
          docs.style.transform = `translate(${f.dx}px, ${f.dy}px)`;
          p.x = holdX(); p.y = holdY; p.facing = -1;
          pose = g.moving ? "strain" : "settle";        // heave while it moves, catch a breath between
          if (g.done) { f.phase = "cheer"; f.t0 = now; icon.hidden = true; }
        } else if (f.phase === "cheer") {
          p.x = holdX(); p.y = holdY; pose = "celebrate";
          if (t > FETCH_CHEER_MS) { f.phase = "down"; p.vy = 0; }
        } else if (f.phase === "down") {
          p.vy += (1.4 / (TICK * TICK)) * dt; p.y += p.vy * dt; pose = "falling";
          if (p.y >= L) { p.y = L; f = null; auto = now + 3500; }
        }
      }
      if (!f && p.y < L) p.y = L;
      p.x = Math.min(Math.max(p.x, cell[0] / 2), desk.clientWidth - cell[0] / 2);

      sp.show(sheet(avatar), pose, p.facing);
      sp.place(p.x, p.y); sp.draw(now);
      sp.node.style.clipPath = clip > 0 ? `inset(0 0 ${Math.min(cell[1], Math.round(clip + (cell[1] - A().anchor_y)))}px 0)` : "";
      // the app icon rides in its mouth, then gets tossed up over its head
      const iy = icon.classList.contains("toss") ? p.y - A().anchor_y - 30 : p.y - A().anchor_y * 0.55;
      icon.style.transform = `translate(${Math.round(p.x - 11)}px, ${Math.round(iy)}px)`;
      icon.style.visibility = clip > 4 ? "hidden" : "";
      btnMin.disabled = btnDrag.disabled = !!f;
    });
  }
}
