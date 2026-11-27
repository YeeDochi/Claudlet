// Stands in for claudlet's local settings server, so its real page runs here.
// The page (built from cli/configui.py by scripts/build_site.py) is unchanged
// except that previews go through __pv() instead of the server's renderer.
(() => {
  const ORIGINAL = window.__STATE__;
  const state = JSON.parse(JSON.stringify(ORIGINAL));
  const ok = (o) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
  const realFetch = window.fetch.bind(window);

  const LOOK_KEYS = ["palette", "scale", "visor", "nickname", "persona", "background"];
  function apply(body) {
    if (body.avatar) {                       // "wear this"
      state.creature = body.avatar;
      for (const a of state.avatars) a.selected = a.name === body.avatar;
    }
    if (body.creature) {                     // save / reset one creature's look
      const look = state.looks[body.creature] || (state.looks[body.creature] = {});
      const base = ORIGINAL.looks[body.creature] || {};
      for (const k of LOOK_KEYS) {
        if (!(k in body)) continue;
        look[k] = body[k] === null ? base[k] : body[k];   // null = back to the creature's default
      }
      const a = state.avatars.find((x) => x.name === body.creature);
      if (a && "palette" in body) a.colour = look.palette;
    }
    if (body.pointer) state.pointer = Object.assign({}, state.pointer, body.pointer);
  }

  window.fetch = async (url, opts = {}) => {
    const u = new URL(url, location.href);
    if (!u.pathname.startsWith("/api/")) return realFetch(url, opts);
    switch (u.pathname) {
      case "/api/state": return ok(state);
      case "/api/alive": case "/api/bye": return ok({ ok: true });
      case "/api/config": apply(JSON.parse(opts.body || "{}")); return ok(Object.assign({}, state, { pets: 0 }));
      default: return ok({ ok: false, error: window.__LANG__ === "ko" ? "데모에서는 안 돼요" : "Not in the demo" });
    }
  };
  try { navigator.sendBeacon = () => true; } catch (e) { /* read-only in some browsers */ }

  // ---------- previews ----------
  // Every creature x state x size x visor was rendered by the app's own
  // render_png at build time, in each creature's default colour. Another colour
  // is the app's derive_palette rule applied to those pixels: hue and
  // saturation move to the picked colour, lightness keeps its offset.
  const DEFAULT_HEX = {};
  for (const a of ORIGINAL.avatars) {
    const c = a.colour;
    DEFAULT_HEX[a.name] = typeof c === "string" && c.startsWith("#") ? c.toUpperCase() : "#D97757";
  }
  window.__pv = (q) => {
    const p = new URLSearchParams(q);
    const av = p.get("avatar") || ORIGINAL.creature;
    const states = ORIGINAL.avatar_states[av] || ["idle"];
    const st = states.includes(p.get("state")) ? p.get("state") : states[0];
    const sc = Math.min(12, Math.max(2, Math.round(+p.get("scale") || 5)));
    const vis = p.get("visor") === "on" ? "on" : "off";
    const want = (p.get("palette") || "").toUpperCase();
    let url = `pv/${window.__LANG__}/${av}/${st}-${sc}-${vis}.png`;
    if (/^#[0-9A-F]{6}$/.test(want) && want !== DEFAULT_HEX[av]) url += `#c=${want.slice(1)}&from=${DEFAULT_HEX[av].slice(1)}`;
    return url;
  };

  const hex2hsl = (h) => rgb2hsl(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16));
  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hsl2rgb(h, s, l) {
    if (!s) return [l * 255, l * 255, l * 255];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
  }
  function recolor(img) {
    const m = /#c=([0-9A-F]{6})&from=([0-9A-F]{6})/.exec(img.src);
    if (!m || img.dataset.recolored === img.src) return;
    const [th, ts, tl] = hex2hsl(m[1]), [bh, bs, bl] = hex2hsl(m[2]);
    const cv = document.createElement("canvas");
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const cx = cv.getContext("2d");
    cx.drawImage(img, 0, 0);
    const px = cx.getImageData(0, 0, cv.width, cv.height), d = px.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const [h, s, l] = rgb2hsl(d[i], d[i + 1], d[i + 2]);
      const dh = Math.min(Math.abs(h - bh), 1 - Math.abs(h - bh));
      if (s < 0.15 || dh > 0.08) continue;           // eyes, outlines, props keep their colour
      const [r, g, b] = hsl2rgb(th, Math.min(1, ts * (s / (bs || 1))), Math.max(0, Math.min(1, l + (tl - bl))));
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }
    cx.putImageData(px, 0, 0);
    const out = cv.toDataURL();
    img.dataset.recolored = out;
    img.src = out;
  }
  document.addEventListener("load", (e) => { if (e.target.tagName === "IMG") recolor(e.target); }, true);
})();
