#!/usr/bin/env python3
"""Render the product site's sprite strips with the app's own renderer.

    python scripts/build_site.py [--out site/sprites]

Needs a Python with PyQt6. Imports claudlet from this checkout's src/, draws
each shipped avatar x demo state x frame offscreen, and writes one horizontal
strip per (avatar, state[, facing, lang]) plus manifest.json. Also copies the
README media the site's lower sections use into site/assets/img/.
"""
import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
if os.name == "nt":
    # the offscreen platform looks for fonts in Qt's own dir and finds none, so
    # every bubble letter would be a tofu box
    os.environ.setdefault("QT_QPA_FONTDIR", os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts"))

from PyQt6.QtCore import QRect  # noqa: E402
from PyQt6.QtGui import QImage, QPainter  # noqa: E402
from PyQt6.QtWidgets import QApplication  # noqa: E402

from claudlet.core import avatars as _avatars, petconfig  # noqa: E402

U = petconfig.DEFAULT_SCALE          # the page shows the creature at the app's default size
FPS = 20                             # pet.py's tick
CANVAS_PAD = 8                       # art px around the grid; bubbles/props stick out of it
FOOT_ROW = 15.8                      # pet.py's default for avatars without foot_row
LANGS = ("en", "ko")

DEMO_STATES = {
    "idle": 68, "walk": 24, "work_search": 60, "work_computer": 60,
    "thinking": 80, "attention": 80, "celebrate": 60, "doze": 120,
    "sleeping": 120, "held": 20, "falling": 12, "wave": 40, "jump": 30,
    # the pose carousel and the window-fetch scene
    "work_web": 60, "work_skill": 60, "asking": 80, "error": 60,
    "autopilot": 48, "sing": 60, "juggle": 60, "float": 60, "strain": 40,
    "leap": 24, "settle": 40,
}
# states that draw text (speech bubble or z's): text must stay upright, so they
# get their own left-facing strips instead of a CSS mirror, and one per language
TEXT_STATES = {"thinking", "attention", "asking", "celebrate", "error", "angry", "doze", "sleeping"}
# ...of which these only draw z's: upright, but the same in every language
NO_LANG_STATES = {"doze", "sleeping"}
# slow states: render every Nth tick (the page holds each frame N ticks)
STEP = {"doze": 2, "sleeping": 2}

COMPANION_U = 3                      # pet.py COMPANION_U
# (id, built-in it starts from, colour) for the "make your own" CLI demo
MAKE_DEMO = (("blueslime", "slime", "#3FA7D6"), ("violetnaut", "astronaut", "#B98CE6"),
             ("mintcloud", "codex", "#5ED6B4"))
COMPANION_HATS = 3                   # the first few of avatar.hats; each sidekick wears one
COMPANION_STATES = {"idle": 68, "walk": 24, "work_computer": 60, "wave": 40}

_app = None


def _qt():
    global _app
    _app = QApplication.instance() or QApplication(sys.argv[:1])


def bundled_avatar(name):
    c = _avatars.bundled()[name]
    return c() if isinstance(c, type) else c


def default_palette(avatar):
    """The colour a fresh install shows this avatar in -- the pet's own
    _apply_style path with an empty config and no shiny roll."""
    look = petconfig.for_creature(petconfig._empty_config(), avatar.name, avatar)
    return petconfig.resolve_palette(look["palette"], 1.0)


def _pad(avatar):
    """Canvas padding in the avatar's art px. Props and bubbles are placed in the
    built-in's 22-wide units, so a creature drawn in finer dots needs more."""
    return CANVAS_PAD * max(1.0, avatar.grid[0] / 22.0)


def render_frame(avatar, state, frame, u, facing, lang, cap=None, palette=None):
    """One frame on an oversized transparent canvas (grid + CANVAS_PAD each side)."""
    _qt()
    avatar.set_lang(lang)
    gw, gh = avatar.grid
    pad = _pad(avatar)
    w, h = int((gw + 2 * pad) * u), int((gh + 2 * pad) * u)
    img = QImage(w, h, QImage.Format.Format_ARGB32)
    img.fill(0)
    p = QPainter(img)
    p.setRenderHint(QPainter.RenderHint.Antialiasing, False)
    avatar.draw(p, round(pad * u), round(pad * u), u, state, frame, facing=facing,
                palette=petconfig.resolve_palette(palette, 1.0) if palette else default_palette(avatar),
                autonomous=False, cap=cap)
    p.end()
    return img


def _alpha_bbox(img):
    """Tight box around non-transparent pixels, or None. ARGB32 is B,G,R,A in memory."""
    w, h = img.width(), img.height()
    bpl = img.bytesPerLine()
    raw = bytes(img.constBits().asarray(bpl * h))
    left, right, top, bottom = w, -1, None, None
    for y in range(h):
        row = raw[y * bpl + 3:y * bpl + 4 * w:4]
        lead = len(row) - len(row.lstrip(b"\x00"))
        if lead == len(row):
            continue
        trail = len(row) - len(row.rstrip(b"\x00"))
        left, right = min(left, lead), max(right, w - 1 - trail)
        top = y if top is None else top
        bottom = y
    if top is None:
        return None
    return QRect(left, top, right - left + 1, bottom - top + 1)


def _union_bbox(frames):
    box = None
    for f in frames:
        b = _alpha_bbox(f)
        if b is not None:
            box = b if box is None else box.united(b)
    return box


def _render_set(av, states, u, d, cap=None, text_states=TEXT_STATES):
    """Render every state of one avatar (at one scale, one hat) into strips in d.

    All strips share ONE cell -- the union bbox over everything rendered -- so
    swapping strips never shifts the creature. Returns its manifest entry."""
    d.mkdir(parents=True, exist_ok=True)
    variants = []
    for st, n in states.items():
        if st not in av.states:
            continue
        if st in text_states and st in NO_LANG_STATES:
            variants += [(st, n, fc, None) for fc in (1, -1)]
        elif st in text_states:
            variants += [(st, n, fc, lg) for fc in (1, -1) for lg in LANGS]
        else:
            variants.append((st, n, 1, None))
    rendered = {v: [render_frame(av, v[0], f, u, v[2], v[3] or "en", cap)
                    for f in range(0, v[1], STEP.get(v[0], 1))]
                for v in variants}
    box = _union_bbox([img for imgs in rendered.values() for img in imgs]) or QRect(0, 0, 1, 1)
    entry = {"cell": [box.width(), box.height()],
             "anchor_y": round((_pad(av) + getattr(av, "foot_row", FOOT_ROW)) * u - box.y()),
             "states": {}}
    for (st, n, fc, lg), imgs in rendered.items():
        k = len(imgs)
        strip = QImage(box.width() * k, box.height(), QImage.Format.Format_ARGB32)
        strip.fill(0)
        p = QPainter(strip)
        for i, img in enumerate(imgs):
            p.drawImage(i * box.width(), 0, img, box.x(), box.y(), box.width(), box.height())
        p.end()
        left = "-left" if fc < 0 else ""
        if st in text_states:
            fname = f"{st}{left}.{lg}.png" if lg else f"{st}{left}.png"
            entry["states"][st] = {"frames": k, "file": st, "text": True}
            if not lg:
                entry["states"][st]["lang"] = False
        else:
            fname = f"{st}.png"
            entry["states"][st] = {"frames": k, "file": fname}
        if STEP.get(st, 1) > 1:
            entry["states"][st]["step"] = STEP[st]
        strip.save(str(d / fname))
    return entry


def content_version(out_dir):
    """Hash of every strip under out_dir (path + bytes)."""
    import hashlib
    h = hashlib.sha256()
    for f in sorted(Path(out_dir).rglob("*.png")):
        h.update(f.relative_to(out_dir).as_posix().encode())
        h.update(f.read_bytes())
    return h.hexdigest()[:10]


def build(out_dir, avatars=None, states=None):
    """Write strips + manifest.json under out_dir; return the manifest."""
    names = avatars or list(_avatars.bundled())
    states = states or DEMO_STATES
    out_dir = Path(out_dir)
    manifest = {"fps": FPS, "u": U, "langs": list(LANGS), "avatars": {}}
    for name in names:
        av = bundled_avatar(name)
        entry = _render_set(av, states, U, out_dir / name)
        hats = list(av.hats[:COMPANION_HATS])
        comp = {"u": COMPANION_U, "hats": hats, "sets": {}, "states": {}}
        for hat in hats:
            # companion strips carry no text, so they mirror freely in CSS.
            # Each hat has its own cell: a top hat is taller than a cap.
            e = _render_set(av, COMPANION_STATES, COMPANION_U, out_dir / name / "companion" / hat,
                            cap=hat, text_states=())
            comp["sets"][hat] = {"cell": e["cell"], "anchor_y": e["anchor_y"]}
            comp["states"] = e["states"]
        if hats:
            entry["companions"] = comp
        manifest["avatars"][name] = entry
    # version = hash of every strip's bytes; the page appends it to strip URLs so a
    # cached old strip is never cut with a new manifest's cell size
    manifest["v"] = content_version(out_dir)
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    return manifest


def loop_length(frames, min_len=8):
    """Shortest cycle that brings the animation back to its first two frames, so
    the strip loops without a jump back mid-motion; all of it if it never does
    (a bubble typing out and then holding)."""
    n = len(frames)
    for p in range(min_len, n - 1):
        # periodic over EVERYTHING rendered, not just the first frames: a slow
        # detail (a blink, a yawn) must come round inside the cut too
        if all(frames[i] == frames[i - p] for i in range(p, n)):
            return p
    return n


def build_showcase(out_dir, name, states, u, step=1, av=None, out_name=None, palette=None):
    """Strips for one creature shown off on the details page (any installed
    creature, not only the bundled ones). Right-facing only, except `walk`:
    a creature that TURNS to walk has its own left frames, so it is rendered
    both ways rather than mirrored."""
    av = av or _avatars.get(name)          # a creature, or one of its companions
    d = Path(out_dir) / (out_name or name)
    d.mkdir(parents=True, exist_ok=True)
    # (state, frames, facing, lang): bubble states once per language, facing front
    variants = []
    for st, n in states.items():
        if st not in av.states:
            continue
        if st in TEXT_STATES and st not in NO_LANG_STATES:
            variants += [(st, n, 1, lg) for lg in LANGS]
        else:
            variants.append((st, n, 1, None))
    if "walk" in states and "walk" in av.states:
        variants.append(("walk", states["walk"], -1, None))
    rendered = {}
    for v in variants:
        imgs = [render_frame(av, v[0], f, u, v[2], v[3] or "en", palette=palette)
                for f in range(0, v[1], step)]
        rendered[v] = imgs[:loop_length(imgs, min_len=max(2, 8 // step))]
    box = _union_bbox([i for imgs in rendered.values() for i in imgs]) or QRect(0, 0, 1, 1)
    entry = {"cell": [box.width(), box.height()],
             "anchor_y": round((_pad(av) + getattr(av, "foot_row", FOOT_ROW)) * u - box.y()),
             "states": {}}
    for (st, n, fc, lg), imgs in rendered.items():
        strip = QImage(box.width() * len(imgs), box.height(), QImage.Format.Format_ARGB32)
        strip.fill(0)
        p = QPainter(strip)
        for i, img in enumerate(imgs):
            p.drawImage(i * box.width(), 0, img, box.x(), box.y(), box.width(), box.height())
        p.end()
        strip.save(str(d / (f"{st}.{lg}.png" if lg else f"{st}{'-left' if fc < 0 else ''}.png")))
        e = {"frames": len(imgs), "file": st, "text": True} if lg else {"frames": len(imgs), "file": f"{st}.png"}
        if step > 1:
            e["step"] = step
        if st == "walk":
            e["turns"] = True
        entry["states"][st] = e
    return entry


def settings_demo(out_dir, lang, scales=None):
    """The app's own settings page (cli/configui.page), made static: the page's
    calls to its local server are answered by settings-shim.js, and every
    preview it would ask the server to render is pre-rendered here by the same
    render_png. Returns the state payload the page is given."""
    from claudlet.cli import configui
    out_dir = Path(out_dir)
    cfg = petconfig._empty_config()
    cfg["lang"] = lang
    shipped = list(_avatars.bundled())
    real = _avatars.available
    _avatars.available = lambda: shipped            # never list the developer's own creatures
    try:
        payload = configui.state_payload(cfg=cfg)
    finally:
        _avatars.available = real
    html = configui.page(cfg)
    NL = chr(10)
    for o, n in (('<link rel="manifest" href="/manifest.webmanifest">' + NL, ""),
                 ('<link rel="icon" href="/api/icon?size=192" type="image/png">', ""),
                 ('"/api/preview?" + q', "__pv(q)"),
                 ('src="/api/preview?${q}"', 'src="${__pv(q)}"'),
                 # the installable-app worker belongs to the app's own server
                 ('navigator.serviceWorker.register("/sw.js");', "")):
        assert o in html, o
        html = html.replace(o, n)
    assert "/api/preview?" not in html
    head = "<script>" + NL + "let S = null;"
    inject = ("<script>window.__STATE__ = %s; window.__LANG__ = %s;</script>" % (
              json.dumps(payload, ensure_ascii=False), json.dumps(lang))
              + NL + '<script src="settings-shim.js"></script>' + NL + head)
    assert html.count(head) == 1
    html = html.replace(head, inject)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / f"settings-{lang}.html").write_text(html, encoding="utf-8")
    # every preview the page can ask for: creature x state x size x visor
    _qt()
    from claudlet.core import creature as _cr
    _cr.set_lang(lang)
    lo, hi = petconfig.MIN_SCALE, petconfig.MAX_SCALE
    for a in payload["avatars"]:
        name, colour = a["name"], a["colour"]
        av = _avatars.get(name)
        av.set_lang(lang)
        d = out_dir / "pv" / lang / name
        d.mkdir(parents=True, exist_ok=True)
        states = payload["avatar_states"][name]
        for sc in (scales or range(max(2, lo), hi + 1)):
            for st in states:
                for vis in ("off", "on"):
                    png = configui.render_png(colour, sc, st, avatar=name, visor=vis)
                    (d / f"{st}-{sc}-{vis}.png").write_bytes(png)
    return payload


OG_BG = "#1E2140"   # site.css --night


def og_card(out, u=9):
    """The link-preview card: the four creatures, drawn by the renderer."""
    _qt()
    from PyQt6.QtGui import QColor
    img = QImage(1200, 630, QImage.Format.Format_ARGB32)
    img.fill(QColor(OG_BG))
    p = QPainter(img)
    p.setRenderHint(QPainter.RenderHint.Antialiasing, False)
    names = list(_avatars.bundled())
    slot = 1200 / len(names)
    for i, name in enumerate(names):
        av = bundled_avatar(name)
        av.set_lang("en")
        gw, gh = av.grid
        x = i * slot + (slot - gw * u) / 2
        y = (630 - gh * u) / 2
        av.draw(p, round(x), round(y), u, "idle", 8, facing=1,
                palette=default_palette(av), autonomous=False)
    p.end()
    img.save(str(out))


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default=str(ROOT / "site" / "sprites"))
    a = ap.parse_args()
    m = build(Path(a.out))
    og_card(ROOT / "site" / "og.png")
    for lang in LANGS:
        settings_demo(ROOT / "site" / "details", lang)
    # the details page's showcase: the developer's own original creature, if installed
    if "luciel" in _avatars.available():
        sc = build_showcase(Path(a.out) / "showcase", "luciel",
                            {"idle": 120, "walk": 96, "work_computer": 120, "work_search": 120,
                             "work_web": 120, "work_skill": 120, "thinking": 120,
                             "attention": 120, "asking": 120, "celebrate": 120, "error": 120,
                             "angry": 120, "sleeping": 120, "wave": 120, "sing": 120, "juggle": 120,
                             "jump": 120, "tic": 120}, u=1, step=2)
        # her own sidekicks (companions.py): drawn at their own scale, no work poses
        lu = _avatars.get("luciel")
        sc["companions"] = {}
        for cls in getattr(lu, "companions", ()):
            c = cls() if isinstance(cls, type) else cls
            sc["companions"][c.name] = build_showcase(
                Path(a.out) / "showcase" / "luciel" / "companion", c.name,
                {"idle": 32, "walk": 24, "wave": 32, "celebrate": 32}, u=getattr(c, "scale", 1),
                step=2, av=c, out_name=c.name)
        m["showcase"] = {"luciel": sc}
    # the "make your own" demo: what /claudlet make hands back, drawn by the renderer
    m["make"] = {}
    for mid, base, hexc in MAKE_DEMO:
        m["make"][mid] = build_showcase(Path(a.out) / "make", base,
                                        {"idle": 68, "walk": 24, "celebrate": 60, "jump": 30},
                                        u=U, av=_avatars.get(base), out_name=mid, palette=hexc)
    m["v"] = content_version(a.out)              # every strip, showcase and demo included
    (Path(a.out) / "manifest.json").write_text(json.dumps(m, indent=1), encoding="utf-8")
    print(f"wrote {sum(len(v['states']) for v in m['avatars'].values())} states "
          f"for {len(m['avatars'])} avatars -> {a.out}")


if __name__ == "__main__":
    main()
