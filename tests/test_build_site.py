"""scripts/build_site.py — sprite strips for the product site, drawn by the app's renderer."""
import importlib.util
import os
from pathlib import Path

import pytest

pytest.importorskip("PyQt6")
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from PyQt6.QtGui import QImage  # noqa: E402

_SPEC = importlib.util.spec_from_file_location(
    "build_site", Path(__file__).resolve().parent.parent / "scripts" / "build_site.py")
build_site = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(build_site)


def border_has_opaque_pixel(img):
    w, h = img.width(), img.height()
    edge = [(x, 0) for x in range(w)] + [(x, h - 1) for x in range(w)] \
        + [(0, y) for y in range(h)] + [(w - 1, y) for y in range(h)]
    return any(img.pixelColor(x, y).alpha() > 0 for x, y in edge)


def test_strip_has_one_equal_cell_per_frame(tmp_path):
    m = build_site.build(tmp_path, avatars=["claudlet"], states={"walk": 6})
    cw, ch = m["avatars"]["claudlet"]["cell"]
    img = QImage(str(tmp_path / "claudlet" / "walk.png"))
    assert (img.width(), img.height()) == (cw * 6, ch)


def test_bubble_is_not_clipped(tmp_path):
    # the crop is the union bbox, so nothing may be cut: an opaque pixel on the
    # border would mean the oversized canvas itself was too small
    build_site.build(tmp_path, avatars=["claudlet"], states={"thinking": 80})
    img = QImage(str(tmp_path / "claudlet" / "thinking.en.png"))
    cw = img.width() // 80
    cell = img.copy(0, 0, cw, img.height())
    # cropping is tight, so the border touches art; check the uncropped canvas instead
    raw = build_site.render_frame(build_site.bundled_avatar("claudlet"), "thinking",
                                  60, build_site.U, 1, "en")
    assert not border_has_opaque_pixel(raw)
    assert cell.width() > 0


def test_text_states_get_lang_and_left_variants(tmp_path):
    build_site.build(tmp_path, avatars=["codex"], states={"attention": 4, "walk": 4})
    names = {p.name for p in (tmp_path / "codex").iterdir()}
    assert {"attention.en.png", "attention.ko.png",
            "attention-left.en.png", "attention-left.ko.png", "walk.png"} <= names
    assert "walk-left.png" not in names


def _dominant_rgb(img):
    from collections import Counter
    c = Counter()
    for x in range(0, img.width(), 2):
        for y in range(0, img.height(), 2):
            q = img.pixelColor(x, y)
            if q.alpha() == 255:
                c[(q.red(), q.green(), q.blue())] += 1
    return c.most_common(1)[0][0]


def test_each_avatar_wears_its_own_default_colour(tmp_path):
    # codex is periwinkle in the app; painting it claudlet-orange is a different creature
    build_site.build(tmp_path, avatars=["codex", "slime"], states={"idle": 1})
    r, g, b = _dominant_rgb(QImage(str(tmp_path / "codex" / "idle.png")))
    assert b > r
    r, g, b = _dominant_rgb(QImage(str(tmp_path / "slime" / "idle.png")))
    assert g > r


def test_bubble_text_is_real_glyphs_per_language(tmp_path):
    # with no font found, both languages render the same row of tofu boxes
    build_site.build(tmp_path, avatars=["claudlet"], states={"thinking": 80})
    en = QImage(str(tmp_path / "claudlet" / "thinking.en.png"))
    ko = QImage(str(tmp_path / "claudlet" / "thinking.ko.png"))
    assert en != ko


def test_companions_are_small_and_wear_hats(tmp_path):
    m = build_site.build(tmp_path, avatars=["claudlet"], states={"idle": 2})
    comp = m["avatars"]["claudlet"]["companions"]
    assert comp["u"] == 3                              # pet.py COMPANION_U
    assert len(comp["hats"]) == 3
    hat = comp["hats"][0]
    img = QImage(str(tmp_path / "claudlet" / "companion" / hat / "walk.png"))
    cw, ch = comp["sets"][hat]["cell"]
    assert (img.width(), img.height()) == (cw * comp["states"]["walk"]["frames"], ch)
    # a hat is drawn: two hats give different pixels for the same state and frame
    a = QImage(str(tmp_path / "claudlet" / "companion" / comp["hats"][0] / "idle.png"))
    b = QImage(str(tmp_path / "claudlet" / "companion" / comp["hats"][1] / "idle.png"))
    assert a != b


def test_og_card_is_drawn_by_the_renderer(tmp_path):
    out = tmp_path / "og.png"
    build_site.og_card(out)
    img = QImage(str(out))
    assert (img.width(), img.height()) == (1200, 630)


def test_site_uses_no_readme_media():
    assert not hasattr(build_site, "MEDIA")


def test_manifest_lists_only_bundled_avatars(tmp_path):
    m = build_site.build(tmp_path, states={"idle": 2})
    assert set(m["avatars"]) == {"claudlet", "codex", "astronaut", "slime"}
    assert (tmp_path / "manifest.json").is_file()


def test_zs_are_not_rendered_per_language_and_slow_states_skip_ticks(tmp_path):
    m = build_site.build(tmp_path, avatars=["claudlet"], states={"doze": 120})
    names = {p.name for p in (tmp_path / "claudlet").iterdir() if p.is_file()}
    assert {"doze.png", "doze-left.png"} <= names
    assert "doze.en.png" not in names
    e = m["avatars"]["claudlet"]["states"]["doze"]
    assert e["lang"] is False and e["step"] == 2 and e["frames"] == 60


def test_manifest_carries_a_content_version(tmp_path):
    # pages cache the manifest and the strips separately; a version tied to the
    # strips' bytes lets the page ask for exactly the strips the manifest describes
    a = build_site.build(tmp_path / "a", avatars=["slime"], states={"idle": 2})
    b = build_site.build(tmp_path / "b", avatars=["slime"], states={"idle": 2})
    c = build_site.build(tmp_path / "c", avatars=["slime"], states={"idle": 3})
    assert a["v"] == b["v"] != c["v"]


def test_settings_demo_is_the_apps_own_page_with_previews_swapped(tmp_path):
    out = build_site.settings_demo(tmp_path, "ko", scales=(4,))
    html = (tmp_path / "settings-ko.html").read_text(encoding="utf-8")
    assert 'id="pickTrigger"' in html and 'id="shots"' in html        # the real markup
    assert "/api/preview?" not in html                                # every preview goes to __pv
    assert "window.__STATE__" in html and "settings-shim.js" in html
    # only the shipped creatures, never the developer's own
    assert {a["name"] for a in out["avatars"]} == {"claudlet", "codex", "astronaut", "slime"}
    assert (tmp_path / "pv" / "ko" / "slime" / "idle-4-off.png").is_file()


def test_showcase_turns_instead_of_mirroring(tmp_path):
    e = build_site.build_showcase(tmp_path, "slime", states={"walk": 4, "idle": 2}, u=2)
    names = {p.name for p in (tmp_path / "slime").iterdir()}
    assert {"walk.png", "walk-left.png", "idle.png"} <= names
    assert e["states"]["walk"]["turns"] is True


def test_showcase_takes_a_creature_object_for_companions(tmp_path):
    from claudlet.core import avatars
    av = avatars.get("slime")
    e = build_site.build_showcase(tmp_path, "slime", states={"idle": 2}, u=2, av=av, out_name="buddy")
    assert (tmp_path / "buddy" / "idle.png").is_file() and e["states"]["idle"]["frames"] == 2


def test_loop_length_is_where_the_animation_repeats():
    # frames as stand-ins: a cycle of 6 that the cutter must find, not a fixed count
    frames = [i % 6 for i in range(40)]
    assert build_site.loop_length(frames, min_len=4) == 6
    # never repeats (a bubble typing out, then holding): keep everything
    assert build_site.loop_length(list(range(30)), min_len=4) == 30


def test_loop_length_does_not_cut_a_slow_detail_like_a_blink():
    # a fast bob (period 4) with one blink at 20..23: cutting at 4 would drop the blink
    frames = [99 if 20 <= i < 24 else i % 4 for i in range(40)]
    n = build_site.loop_length(frames, min_len=2)
    assert n > 4 and 99 in frames[:n]            # the blink stays in the loop


def test_make_demo_renders_a_recoloured_creature(tmp_path):
    from claudlet.core import avatars
    e = build_site.build_showcase(tmp_path, "slime", states={"idle": 2}, u=2,
                                  av=avatars.get("slime"), out_name="blue", palette="#3FA7D6")
    r, g, b = _dominant_rgb(QImage(str(tmp_path / "blue" / "idle.png")))
    assert b > g > r                                   # blue, not the slime's own green
