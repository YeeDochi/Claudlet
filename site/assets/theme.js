// The site's look: every section is a terminal session (the pet lives on terminals),
// and each scene inside is a little pixel-art desktop at night.
document.body.classList.add("theme-desk", "theme-term");
paintWallpapers();
termHeadings();

// ----- desk: a pixel-art night wallpaper, drawn at low resolution and scaled up crisp -----
function paintWallpapers() {
  // the fetch scene: only its desktop gets the wallpaper; below the taskbar is off-screen
  for (const el of document.querySelectorAll("#stage, .scene:not(#fetch), #fetch .desk")) {
    const w = 192, h = 108;                     // the wallpaper's own pixels
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    // sky in hard bands, each seam dithered in a checkerboard, as an old desktop would
    const bands = ["#191B3A", "#1F2247", "#282C57", "#353767", "#4A3F72", "#6A4A78"];
    const bh = Math.ceil(h * 0.72 / bands.length);
    bands.forEach((col, i) => {
      g.fillStyle = col; g.fillRect(0, i * bh, w, bh);
      if (i) {
        g.fillStyle = bands[i - 1];
        for (let x = 0; x < w; x++) if (x % 2 === 0) g.fillRect(x, i * bh, 1, 1);
      }
    });
    // stars, seeded so every load draws the same sky
    let seed = el.id ? el.id.length * 97 : 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 70; i++) {
      const x = Math.floor(rnd() * w), y = Math.floor(rnd() * h * 0.6);
      g.fillStyle = rnd() < 0.25 ? "#FFE9A8" : "#C9CCFF";
      g.fillRect(x, y, 1, 1);
      if (rnd() < 0.08) { g.fillRect(x - 1, y, 3, 1); g.fillRect(x, y - 1, 1, 3); }   // a twinkle
    }
    // moon
    g.fillStyle = "#FFE9A8";
    const mx = Math.floor(w * 0.82), my = 14;
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 26) g.fillRect(mx + x, my + y, 1, 1);
    g.fillStyle = bands[1];
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if ((x - 3) * (x - 3) + (y + 1) * (y + 1) <= 20) g.fillRect(mx + x, my + y, 1, 1);
    // two rows of hills
    const hill = (base, amp, col, f) => {
      g.fillStyle = col;
      for (let x = 0; x < w; x++) {
        const top = Math.round(base - amp * (0.5 + 0.5 * Math.sin(x / f + base)) - amp * 0.3 * Math.sin(x / (f * 0.37)));
        g.fillRect(x, top, 1, h - top);
      }
    };
    hill(h * 0.78, 8, "#2B2550", 17);
    hill(h * 0.9, 6, "#1C1A3A", 11);
    el.style.backgroundImage = `url(${c.toDataURL()})`;
    el.classList.add("wallpaper");
  }
}

// ----- term: headings become prompts, sublines become comments -----
function termHeadings() {
  for (const sec of document.querySelectorAll("section.block")) {
    const h2 = sec.querySelector("h2");
    if (h2) h2.dataset.prompt = "❯";
    const p = h2 && h2.nextElementSibling;
    if (p && p.tagName === "P") p.classList.add("comment");
    const bar = document.createElement("div");
    bar.className = "term-chrome";
    bar.setAttribute("aria-hidden", "true");
    bar.innerHTML = "<i></i><i></i><i></i><span></span>";
    bar.querySelector("span").textContent = `~/claudlet — ${h2 ? h2.textContent.trim() : "claudlet"}`;
    sec.prepend(bar);
  }
}
