/*
 * Animated Micro-Dot Portrait
 * ---------------------
 * Turns a photo into a fine matrix of very small glowing dots on a <canvas> and
 * brings it to life in a cinematic full-window scene: a 3D micro-dot heart reveal,
 * breathing, swaying hair, blinking eyes that follow your cursor, a drifting micro-dot
 * backdrop with a beam of light, film grain, a soft spotlight under the cursor,
 * and click ripples.
 *
 * Plain JavaScript, no libraries, no build step. MIT licensed.
 */
(() => {
  "use strict";

  // ---------- Settings you can tweak ----------
  const DOT_ASPECT = 1.0;              // square grid for tiny circular dots
  const DOT_SIZE = 5.0;                // cell spacing in px: fine micro-dot density
  const INTRO_FORM = 0.85;
  const INTRO_SPIN_END = 3.25;         // 0.85s form + 2.4s for 3 full 360° Y-axis rotations
  const SCATTER_END = 4.55;            // 1.3s for particles to scatter wide across the screen
  const ASSEMBLE_DUR = 1.45;           // particles gather back to form the portrait
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const canvas = document.getElementById("portrait");
  const ctx = canvas.getContext("2d");

  let settings = window.PORTRAIT_SETTINGS || {};
  let theme = localStorage.getItem("ascii-theme") || "dark"; // "dark" | "paper"
  let viewMode = "original"; // always starts in Original color; user can toggle "bw" | "original"
  let image = null;
  let cells = [];        // every visible character of the portrait
  let grid = [];         // grid[row][col] -> cell or null
  let eyes = [];
  let introCells = [];
  let cols = 0, rows = 0, cellW = 0, cellH = 0, offsetX = 0, offsetY = 0;
  let stage = { x: 0, y: 0, w: 0, h: 0 };   // the scene area (the whole window)
  let bg = { cols: 0, rows: 0, w: 0, h: 0, skip: null };
  let mouseRadius = 180;
  let grain = null;
  let startTime = performance.now();
  let debug = false;

  // Mouse: raw position, a smoothed position that glides after it, and a 0..1
  // "presence" that fades in and out so the effect never pops.
  const mouse = { x: 0, y: 0, sx: 0, sy: 0, active: false, presence: 0 };
  const gaze = { x: 0, y: 0 };
  const ripples = [];
  const dust = Array.from({ length: 90 }, () => ({
    x: Math.random(), y: Math.random(), s: 0.2 + Math.random() * 0.8, p: Math.random() * 6.28,
  }));

  // ---------- Helpers ----------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const easeOut = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  const hash = (a, b, c = 0) => {
    const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };

  // Is point (x, y) inside the polygon [[x, y], ...]?
  const pointInPoly = (x, y, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };

  // ---------- Layout: the portrait framed inside the window ----------
  function build() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + "px"; canvas.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stage = { x: 0, y: 0, w: W, h: H };
    if (!image) return;

    // The scene fills the whole window: no bars or frame, the backdrop runs edge to edge.
    stage = { x: 0, y: 0, w: W, h: H };

    // Portrait fills the frame height (and scales down if the window is narrower than a landscape photo).
    const imgAspect = image.width / image.height;
    const portraitH = W >= H
      ? Math.min(stage.h * (imgAspect > 1 ? 1.0 : 1.1), (stage.w * 0.98) / imgAspect)
      : Math.min(stage.h * 0.9, (stage.w * 0.96) / imgAspect);
    rows = clamp(Math.round(portraitH / DOT_SIZE), 60, 170);
    cols = Math.round((rows * imgAspect) / DOT_ASPECT);
    cellH = portraitH / rows; cellW = cellH * DOT_ASPECT;
    offsetX = stage.x + (stage.w - cols * cellW) / 2;
    offsetY = W >= H ? stage.y + Math.max(stage.h * 0.04, (stage.h - rows * cellH) / 2) : stage.y + (stage.h - rows * cellH) / 2;
    mouseRadius = Math.max(100, stage.h * 0.16);

    // Shrink the photo to one pixel per character and read the pixels.
    const off = document.createElement("canvas");
    off.width = cols; off.height = rows;
    const octx = off.getContext("2d", { willReadFrequently: true });
    octx.imageSmoothingQuality = "high";
    octx.drawImage(image, 0, 0, cols, rows);
    const px = octx.getImageData(0, 0, cols, rows).data;
    const lumAt = (c, r) => {
      const j = (clamp(r, 0, rows - 1) * cols + clamp(c, 0, cols - 1)) * 4;
      return (0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2]) / 255;
    };
    const localMean = (c, r) => {
      let sum = 0, n = 0;
      for (let y = r - 3; y <= r + 3; y++) for (let x = c - 3; x <= c + 3; x++) { sum += lumAt(x, y); n++; }
      return sum / n;
    };

    // Background = transparent pixels, plus near-white pixels connected to any border,
    // plus very dark studio backdrops connected to the left/right edges.
    const isLightBackdrop = (c, r) => {
      const j = (r * cols + c) * 4;
      if (px[j + 3] < 200) return true;
      const sat = Math.max(px[j], px[j + 1], px[j + 2]) - Math.min(px[j], px[j + 1], px[j + 2]);
      return lumAt(c, r) > 0.8 && sat < 30;
    };
    const isDarkBackdrop = (c, r) => {
      const j = (r * cols + c) * 4;
      return px[j + 3] < 200 || lumAt(c, r) < 0.065;
    };
    const bgMask = new Uint8Array(cols * rows);
    let lightBgCount = 0;
    const floodFrom = (seeds, test) => {
      let count = 0;
      const stack = seeds.slice();
      while (stack.length) {
        const r = stack.pop(), c = stack.pop();
        if (c < 0 || r < 0 || c >= cols || r >= rows || bgMask[r * cols + c] || !test(c, r)) continue;
        bgMask[r * cols + c] = 1;
        count++;
        stack.push(c + 1, r, c - 1, r, c, r + 1, c, r - 1);
      }
      return count;
    };
    const allBorders = [];
    for (let c = 0; c < cols; c++) allBorders.push(c, 0, c, rows - 1);
    for (let r = 0; r < rows; r++) allBorders.push(0, r, cols - 1, r);
    lightBgCount = floodFrom(allBorders, isLightBackdrop);
    const sideBorders = [];
    for (let r = 0; r < rows; r++) sideBorders.push(0, r, cols - 1, r);
    floodFrom(sideBorders, isDarkBackdrop);
    const bgAt = (c, r) => c < 0 || r < 0 || c >= cols || r >= rows ? r < rows : bgMask[r * cols + c];

    const hand = settings.hand && settings.hand.length > 2 ? settings.hand : null;
    const fingers = (settings.fingers || []).map((line) => line.map(([x, y]) => [x * cols, y * rows]));
    // Distance from cell (c, r) to a finger line, plus position along it (0..1).
    const distToLine = (c, r, pts) => {
      let best = 1e9, bestU = 0, total = 0, run = 0;
      for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy, len = Math.sqrt(len2);
        const k = clamp(((c - ax) * dx + (r - ay) * dy) / len2, 0, 1);
        const d = Math.hypot((ax + dx * k - c) * DOT_ASPECT, ay + dy * k - r);
        if (d < best) { best = d; bestU = (run + k * len) / total; }
        run += len;
      }
      return [best, bestU];
    };

    const face = settings.face || { x: 0.5, y: 0.35, w: 0.22, h: 0.28 };
    const fcx = face.x * cols, fcy = face.y * rows;
    cells = []; grid = Array.from({ length: rows }, () => new Array(cols).fill(null));

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = (r * cols + c) * 4;
        // Skip the background, and trim one cell off its edge to remove halos.
        if (bgAt(c, r) || bgAt(c - 1, r) || bgAt(c + 1, r) || bgAt(c, r - 1) || bgAt(c, r + 1)) continue;
        const R = px[i], G = px[i + 1], B = px[i + 2];
        // Brightness, with local contrast boosted so hair strands and features pop.
        const base = lumAt(c, r);
        const detail = base - localMean(c, r);
        const inHand = hand && pointInPoly(c / cols, r / rows, hand);
        const lum = clamp(base + detail * 1.6, 0, 1);

        const cell = { c, r, R, G, B, lum };
        // Face oval distance (1 = on the edge). Hair = darker cells outside the face.
        const fd = Math.hypot((c - fcx) / (face.w * cols), (r - fcy) / (face.h * rows));
        const onBody = (settings.body || []).some((poly) => pointInPoly(c / cols, r / rows, poly));
        cell.hair = fd > 1 && lum < 0.33 && !onBody ? clamp((fd - 1) * 1.4, 0, 1) * smooth(fcy - face.h * rows, rows * 0.7, r) : 0;
        cell.body = r / rows;   // 0 at the top → 1 at the bottom (used for breathing)
        cell.delay = 0.4 + clamp(fd / 3.2, 0, 1) * 1.4 + hash(c, r) * 0.4;
        cell.seed = hash(r, c, 7);
        if (inHand && fingers.length) {
          // Find the nearest finger line (distance in character heights) and how far along it we are.
          let d1 = 1e9, d2 = 1e9, best = -1, along = 0;
          fingers.forEach((line, fi) => {
            const [d, u] = distToLine(c, r, line);
            if (d < d1) { d2 = d1; d1 = d; best = fi; along = u; } else if (d < d2) d2 = d;
          });
          if (d1 < 2.2) {
            cell.finger = best;                 // which finger (0 = index)
            cell.along = along;                 // 0 at the knuckle → 1 at the tip
            cell.crease = d2 - d1 < 0.6;        // halfway between two fingers = the gap
            cell.core = d1 < 0.7;               // the middle of the finger
          }
        }
        if (cell.hair) {
          // Split hair into thin strands that follow the hair's gentle curve.
          // Every strand gets its own speed, swing and timing so they move independently.
          const strand = Math.floor((c + Math.sin(r * 0.08) * 2.5) / 1.5);
          cell.sPhase = hash(strand, 1) * 6.283;
          cell.sSpeed = 0.6 + hash(strand, 2) * 0.8;
          // Only some strands catch the wind: about 1 in 4, plus loose strands at the outer
          // edge on the windward side. The rest stay almost still, like real hair.
          // (worked out below, once we know which cells are at the edge)
          cell.strand = strand;
          cell.windSide = smooth(face.x - 0.05, face.x + 0.3, c / cols);   // 0 = sheltered side
        }
        cells.push(cell);
        grid[r][c] = cell;
      }
    }

    // Backdrop grid: faint micro-dots. Skip spots hidden behind the portrait.
    bg.h = cellH * 2.1; bg.w = bg.h * DOT_ASPECT;
    bg.cols = Math.ceil(stage.w / bg.w); bg.rows = Math.ceil(stage.h / bg.h);
    bg.skip = new Uint8Array(bg.cols * bg.rows);
    for (let r = 0; r < bg.rows; r++) for (let c = 0; c < bg.cols; c++) {
      const gc = Math.floor((stage.x + (c + 0.5) * bg.w - offsetX) / cellW);
      const gr = Math.floor((stage.y + (r + 0.5) * bg.h - offsetY) / cellH);
      if (grid[gr] && grid[gr][gc]) bg.skip[r * bg.cols + c] = 1;
    }

    // Stretch the tones so the darkest 3% and brightest 3% use the full ramp.
    const sorted = cells.map((k) => k.lum).sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.03)] || 0, hi = sorted[Math.floor(sorted.length * 0.97)] || 1;
    for (const k of cells) if (!k.hand) k.lum = clamp((k.lum - lo) / (hi - lo || 1), 0, 1);

    // Feather: how many cells each character is from the background (or the photo's edge).
    // Characters near the edge fade out, so the portrait melts into the backdrop.
    const FEATHER = Math.round(60 / cellH);   // ~60px soft edge, whatever the character size
    const dist = new Float32Array(cols * rows).fill(FEATHER);
    const queue = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (bgMask[i]) { dist[i] = 0; queue.push(i); }
      else {
        const edge = Math.min(c + 1, cols - c, r + 1, rows - r);   // distance to the photo's border
        if (edge < FEATHER) { dist[i] = edge; queue.push(i); }
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q], c = i % cols, r = (i / cols) | 0, d = dist[i] + 1;
      if (d >= FEATHER) continue;
      for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, r > 0 ? i - cols : -1, r < rows - 1 ? i + cols : -1]) {
        if (j >= 0 && dist[j] > d) { dist[j] = d; queue.push(j); }
      }
    }
    for (const k of cells) {
      const f = smooth(0, FEATHER, dist[k.r * cols + k.c]);
      k.fade = f;
      if (k.hair) {
        const loose = f < 0.9;
        const active = hash(k.strand, 4) > 0.75 || (loose && hash(k.strand, 5) > 0.4);
        k.sAmp = active ? (0.6 + hash(k.strand, 3) * 0.9) * (0.3 + 0.7 * k.windSide) : 0.08;
      }
    }

    applyTheme();
    buildEyes();
    buildIntro();
  }

  // Micro-dot radius + colour for every cell depend on the theme.
  function applyTheme() {
    document.body.dataset.theme = theme;
    const maxDotR = Math.min(cellW, cellH) * 0.34;
    const minDotR = Math.max(0.28, maxDotR * 0.16);
    for (const cell of cells) {
      const { lum, R, G, B } = cell;
      // High contrast: shadows become pinpoint specks, skin and highlights become crisp small dots.
      const n = clamp(((theme === "dark" ? lum : 1 - lum) - 0.04) / 0.92, 0, 1);
      const ink = (0.14 + 0.86 * Math.pow(n, 0.85)) * (0.45 + 0.55 * cell.fade);
      cell.ink = ink;
      cell.dotR = minDotR + (maxDotR - minDotR) * Math.pow(ink, 0.9);

      const value = theme === "dark" ? 105 + ink * 150 : 120 - ink * 110;
      if (viewMode === "bw") {
        const v = clamp(value, 0, 255) | 0;
        cell.color = `rgb(${v},${v},${v})`;
      } else {
        // Colour: the photo's own colour, a little more saturated, at the brightness of the tone.
        const grey = (R + G + B) / 3, sat = 1.35;
        let r = grey + (R - grey) * sat, g = grey + (G - grey) * sat, b = grey + (B - grey) * sat;
        const m = Math.max(r, g, b, 1);
        r = clamp((r / m) * value, 0, 255) | 0; g = clamp((g / m) * value, 0, 255) | 0; b = clamp((b / m) * value, 0, 255) | 0;
        cell.color = `rgb(${r},${g},${b})`;
      }
    }
    // Film grain texture, made once.
    grain = document.createElement("canvas");
    grain.width = grain.height = 160;
    const g = grain.getContext("2d");
    const img = g.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    grain = ctx.createPattern(grain, "repeat");
  }

  // Collect the cells inside each eye so we can blink and move the pupils.
  function buildEyes() {
    eyes = (settings.eyes || []).map((e) => {
      const cx = e.x * cols, cy = e.y * rows, rx = (e.w * cols) / 2, ry = Math.max((e.h * rows) / 2, 1.5);
      const list = [];
      for (let r = Math.floor(cy - ry); r <= Math.ceil(cy + ry); r++) {
        for (let c = Math.floor(cx - rx); c <= Math.ceil(cx + rx); c++) {
          const cell = grid[r] && grid[r][c];
          if (!cell) continue;
          const u = (c - cx) / rx, v = (r - cy) / ry;
          if (u * u + v * v <= 1) { cell.eye = { u, v }; list.push(cell); }
        }
      }
      // Eyelid colour = skin just above the eye.
      const lid = grid[Math.round(cy - ry - 1.5)]?.[Math.round(cx)] || list[0];
      for (const cell of list) cell.eye.lid = lid;
      return { cells: list, cx, cy, rx, ry };
    });
  }

  // Precompute large 3D micro-dot heart centred at (0, 0) and wide particle paths.
  let introDepth = 50;
  function buildIntro() {
    introCells = [];
    const heartSize = Math.min(stage.w * 0.58, stage.h * 0.54);
    const step = Math.max(4.4, (cellH || DOT_SIZE) * 0.94);
    introDepth = heartSize * 0.16;

    const gSize = Math.max(36, Math.ceil((heartSize * 1.15) / step));
    const off = document.createElement("canvas");
    off.width = gSize; off.height = gSize;
    const octx = off.getContext("2d", { willReadFrequently: true });
    octx.save();
    octx.translate(gSize * 0.5, gSize * 0.47);
    const scale = (heartSize / step) / 36;
    octx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const a = (i / 180) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(a), 3);
      const hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
      if (i === 0) octx.moveTo(hx * scale, hy * scale);
      else octx.lineTo(hx * scale, hy * scale);
    }
    octx.closePath();
    octx.fillStyle = "#fff";
    octx.fill();
    octx.restore();

    const px = octx.getImageData(0, 0, gSize, gSize).data;
    const solid = new Uint8Array(gSize * gSize);
    for (let i = 0; i < solid.length; i++) if (px[i * 4 + 3] > 75) solid[i] = 1;

    const raw = [];
    const halfSpan = Math.max(1, heartSize * 0.5);
    const searchR = Math.max(6, Math.ceil(gSize * 0.16));
    for (let r = 0; r < gSize; r++) {
      for (let c = 0; c < gSize; c++) {
        if (!solid[r * gSize + c]) continue;
        let minD = searchR + 1;
        for (let dy = -searchR; dy <= searchR; dy++) {
          for (let dx = -searchR; dx <= searchR; dx++) {
            const nx = c + dx, ny = r + dy;
            if (nx < 0 || ny < 0 || nx >= gSize || ny >= gSize || !solid[ny * gSize + nx]) {
              const d = Math.hypot(dx, dy);
              if (d < minD) minD = d;
            }
          }
        }
        const x = (c - gSize * 0.5) * step;
        const y = (r - gSize * 0.5) * step;
        const edge = clamp((minD - 0.5) / searchR, 0, 1);
        const dotR = step * (0.18 + 0.14 * edge);
        const rimT = 1 - edge;
        const zMag = Math.sqrt(Math.max(0, 1 - rimT * rimT)) * introDepth;
        const rNorm = clamp(Math.hypot(x / halfSpan, y / halfSpan), 0, 1);
        const delay = rNorm * 0.36 + hash(c, r) * 0.16;
        const seed = hash(c, r, 11);
        if (edge < 0.08) {
          raw.push({ x, y, z: 0, dotR, edge, rNorm, step, delay, seed });
        } else {
          raw.push({ x, y, z: zMag, dotR, edge, rNorm, step, delay, seed });
          raw.push({ x, y, z: -zMag, dotR, edge, rNorm, step, delay, seed });
          if (edge < 0.30) {
            raw.push({ x, y, z: zMag * 0.45, dotR: dotR * 0.9, edge, rNorm, step, delay, seed });
            raw.push({ x, y, z: -zMag * 0.45, dotR: dotR * 0.9, edge, rNorm, step, delay, seed });
          }
        }
      }
    }

    if (!raw.length) return;
    // Shift by exact centroid so the 3D heart rotates smoothly on its vertical Y-axis in one place.
    let mx = 0, my = 0;
    for (const h of raw) { mx += h.x; my += h.y; }
    mx /= raw.length; my /= raw.length;
    for (const h of raw) { h.x -= mx; h.y -= my; }
    introCells = raw;

    const cx = stage.w * 0.5, cy = stage.h * 0.5;
    const diag = Math.hypot(stage.w, stage.h);
    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx];
      const h = introCells[(idx * 7) % introCells.length];
      const jx = (hash(cell.c, cell.r, 1) - 0.5) * step * 1.8;
      const jy = (hash(cell.c, cell.r, 2) - 0.5) * step * 1.8;
      cell.hx = cx + h.x + jx;
      cell.hy = cy + h.y + jy;

      // Spread particles far and wide across the whole screen and edges.
      const ang = Math.atan2(h.y, h.x) + (hash(cell.c, cell.r, 5) - 0.5) * 1.6;
      const radialDist = (0.42 + hash(cell.c, cell.r, 6) * 0.85) * diag * 0.56;
      const rx = cx + Math.cos(ang) * radialDist;
      const ry = cy + Math.sin(ang) * radialDist;
      const ux = (hash(cell.c, cell.r, 8) * 1.24 - 0.12) * stage.w;
      const uy = (hash(cell.c, cell.r, 10) * 1.24 - 0.12) * stage.h;
      cell.sx = rx * 0.45 + ux * 0.55;
      cell.sy = ry * 0.45 + uy * 0.55;
      cell.lag = hash(cell.c, cell.r, 9) * 0.45;
      cell.swirl = (hash(cell.c, cell.r, 4) - 0.5) * 90;
    }
  }

  // Opening 3D micro-dot heart animation: forms (0..0.85s), rotates 3 times on its vertical Y-axis
  // (0.85..3.25s), then hands off to wide-scattering micro-dot particles.
  function drawIntro(t, W, H, dark) {
    if (t > INTRO_SPIN_END + 0.22 || !introCells.length) return;
    const spinU = clamp((t - INTRO_FORM) / (INTRO_SPIN_END - INTRO_FORM), 0, 1);
    const angle = (spinU * spinU * (3 - 2 * spinU)) * 3 * Math.PI * 2 * (reduceMotion ? 0 : 1);
    const cosA = Math.cos(angle), sinA = Math.sin(angle);
    const handoff = 1 - smooth(INTRO_SPIN_END, INTRO_SPIN_END + 0.22, t);
    if (handoff <= 0.01) return;

    const maxZ = Math.max(20, introDepth * 1.15);
    ctx.save();
    ctx.translate(W * 0.5, H * 0.5);

    // Two passes: back hemisphere first (rz < 0), then front hemisphere (rz >= 0).
    for (let pass = 0; pass < 2; pass++) {
      for (const h of introCells) {
        const rz = -h.x * sinA + h.z * cosA;
        if ((pass === 0 && rz >= 0) || (pass === 1 && rz < 0)) continue;
        const p = (t - h.delay) / 0.32;
        if (p <= 0) continue;

        const rx = h.x * cosA + h.z * sinA;
        const depth = clamp(rz / maxZ, -1, 1);
        const persp = 1 + depth * 0.15;
        const shade = 0.28 + 0.72 * smooth(-0.85, 0.85, depth);
        const pulse = p < 1 ? (0.35 + 0.65 * easeOut(p)) * (0.8 + 0.4 * Math.sin(t * 24 + h.seed * 20)) : 1;
        const r = Math.max(0.32, h.dotR * persp * pulse * (rz < 0 ? 0.78 : 1));
        const a = Math.min(1, p) * handoff * (0.35 + 0.65 * shade);

        if (viewMode === "bw") {
          const v = dark
            ? Math.round((130 + 125 * (1 - h.edge * 0.3)) * shade)
            : Math.round(22 + (1 - shade) * 85);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
        } else {
          const glow = 1 - h.edge;
          if (dark) {
            ctx.fillStyle = `rgb(${Math.round(255 * shade)},${Math.round((78 + 110 * (1 - glow)) * shade)},${Math.round((118 + 95 * (1 - glow)) * shade)})`;
          } else {
            ctx.fillStyle = `rgb(${Math.round((185 + 40 * glow) * (0.55 + 0.45 * shade))},${Math.round(28 + 45 * (1 - glow))},${Math.round(68 + 45 * (1 - glow))})`;
          }
        }
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(rx * persp, h.y * persp, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 0 = open, 1 = closed. Blinks every few seconds, sometimes twice.
  function blinkAmount(t) {
    const period = 4.2;
    const n = Math.floor(t / period);
    const local = t - n * period - hash(n, 3) * 1.5;
    const one = (x) => (x > 0 && x < 0.22 ? Math.sin((x / 0.22) * Math.PI) : 0);
    return Math.max(one(local), hash(n, 9) > 0.7 ? one(local - 0.3) : 0);
  }

  // ---------- Draw one frame ----------
  function frame(now) {
    requestAnimationFrame(frame);
    const W = window.innerWidth, H = window.innerHeight;
    const t = (now - startTime) / 1000;
    const motion = calib && !calib.done ? 0 : reduceMotion ? 0.2 : 1;   // hold still during set-up
    const dark = theme === "dark";
    const S = stage;

    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath(); ctx.rect(S.x, S.y, S.w, S.h); ctx.clip();
    ctx.fillStyle = dark ? "#050505" : "#f2f2f2";
    ctx.fillRect(S.x, S.y, S.w, S.h);
    if (!cells.length) { ctx.restore(); return; }

    // Smooth mouse: glide toward the pointer, fade in/out.
    mouse.sx += (mouse.x - mouse.sx) * 0.25;
    mouse.sy += (mouse.y - mouse.sy) * 0.25;
    mouse.presence += ((mouse.active ? 1 : 0) - mouse.presence) * (mouse.active ? 0.22 : 0.05);

    drawBackdrop(t, motion, dark);

    // Camera: steady while particles scatter and assemble, then gentle drift & push-in.
    const face = settings.face || { x: 0.5, y: 0.35 };
    const settled = smooth(SCATTER_END + ASSEMBLE_DUR, SCATTER_END + ASSEMBLE_DUR + 2.0, t);
    const fx = offsetX + face.x * cols * cellW;
    const fy = offsetY + face.y * rows * cellH;
    const zoom = 1 + motion * 0.05 * settled * (0.5 - 0.5 * Math.cos(t * 0.14));
    const driftX = Math.sin(t * 0.21) * 8 * motion * settled, driftY = Math.cos(t * 0.17) * 5 * motion * settled;
    const breathe = Math.sin(t * 1.25) * motion * settled;  // ~12 breaths a minute
    ctx.save();
    ctx.translate(fx + driftX, fy + driftY);
    ctx.scale(zoom, zoom);
    ctx.translate(-fx, -fy);

    // Screen → portrait space (so the cursor lines up even while zoomed).
    const toWorld = (sx, sy) => [(sx - fx - driftX) / zoom + fx, (sy - fy - driftY) / zoom + fy];
    const [mx, my] = toWorld(mouse.sx, mouse.sy);
    const R = mouseRadius / zoom, pres = mouse.presence;

    // Soft spotlight under the cursor.
    if (pres > 0.01) {
      const spot = ctx.createRadialGradient(mx, my, 0, mx, my, R * 1.3);
      spot.addColorStop(0, dark ? `rgba(255,255,255,${0.12 * pres})` : `rgba(255,255,255,${0.5 * pres})`);
      spot.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = spot;
      ctx.fillRect(mx - R * 1.3, my - R * 1.3, R * 2.6, R * 2.6);
    }

    // Eyes follow the cursor (or wander when idle).
    const eyeMidX = offsetX + (eyes.length ? eyes.reduce((s, e) => s + e.cx, 0) / eyes.length : 0) * cellW;
    const eyeMidY = offsetY + (eyes.length ? eyes[0].cy : 0) * cellH;
    const wanderX = Math.sin(t * 0.4) * 0.4, wanderY = Math.sin(t * 0.3) * 0.2;
    const targetX = wanderX + (clamp((mx - eyeMidX) / 220, -1, 1) - wanderX) * pres;
    const targetY = wanderY + (clamp((my - eyeMidY) / 180, -1, 1) - wanderY) * pres;
    gaze.x += (targetX - gaze.x) * 0.2; gaze.y += (targetY - gaze.y) * 0.2;
    const blink = blinkAmount(t);
    const wind = settings.wind || { x: 1, y: 0 };
    const chestX = offsetX + cols * cellW * 0.5;

    for (let i = ripples.length - 1; i >= 0; i--) if (t - ripples[i].t > 2.5) ripples.splice(i, 1);
    const rippleWorld = ripples.map((rp) => { const [x, y] = toWorld(rp.x, rp.y); return { x, y, age: t - rp.t }; });

    let lastStyle = "";
    const glowing = [];   // micro-dots to re-draw with a light overlay
    const maxDotR = Math.min(cellW, cellH) * 0.34;
    const gazeScale = 9.5 / (cellH || 9.5);

    const scatter = easeOut(clamp((t - INTRO_SPIN_END) / (SCATTER_END - INTRO_SPIN_END), 0, 1));
    const scatterFade = smooth(INTRO_SPIN_END, INTRO_SPIN_END + 0.18, t);

    if (t >= INTRO_SPIN_END) for (const cell of cells) {
      const gaRaw = clamp((t - SCATTER_END) / (ASSEMBLE_DUR + (cell.lag || 0)), 0, 1);
      const ga = gaRaw * gaRaw * (3 - 2 * gaRaw);
      const p = ga;
      let dotR = cell.dotR, color = cell.color, alpha = cell.fade;
      let glow = 0;

      let x = offsetX + (cell.c + 0.5) * cellW;
      let y = offsetY + (cell.r + 0.5) * cellH;

      // Shoulders rise and fall a little with each breath.
      const lower = smooth(0.45, 1, cell.body);
      y -= breathe * 3.2 * lower;
      x += (x - chestX) * 0.006 * breathe * lower + Math.sin(t * 0.55) * 1.6 * lower * motion * settled;

      // Hair sways like it is caught in a soft breeze.
      if (cell.hair) {
        const w = cell.hair * motion * cell.sAmp * settled;
        const sp = cell.sSpeed, ph = cell.sPhase;
        const gust = Math.pow(0.5 + 0.5 * Math.sin(t * sp + ph - cell.r * 0.09), 2);
        const flutter = Math.sin(t * sp * 3.1 + cell.r * 0.35 + ph * 2) * 0.25;
        x += (wind.x * gust * 2.4 + flutter) * w * cellW;
        y += (wind.y * gust * 2.4) * w * cellH * 0.6;
      }

      if (ga < 1) {
        // Particles scatter outward from the big heart, then converge to form the portrait.
        const sx = cell.hx + (cell.sx - cell.hx) * scatter;
        const sy = cell.hy + (cell.sy - cell.hy) * scatter;
        const swirl = Math.sin((scatter * 0.5 + ga * 0.5) * Math.PI) * (cell.swirl || 0);
        x = sx + (x - sx) * ga + swirl;
        y = sy + (y - sy) * ga + Math.cos(t * 4 + cell.seed * 6.28) * 6 * (1 - ga);
        alpha = scatterFade * (0.68 + 0.32 * cell.fade) * (0.7 + 0.3 * ga);
        if (ga < 0.88) {
          const scatterR = maxDotR * (0.35 + 0.55 * cell.seed);
          dotR = scatterR + (dotR - scatterR) * smooth(0.5, 0.88, ga);
        }
        if (ga < 0.65) {
          color = viewMode === "bw"
            ? (dark ? "#e8e8e8" : "#222222")
            : (dark ? "#ff688c" : "#c8234b");
        }
        glow = Math.max(glow, 0.38 * (1 - ga));
      }

      // Fingers: a dark gap between them, a brighter core, and a glint that runs
      // from knuckle to fingertip, one finger after another.
      if (cell.finger !== undefined && p >= 1) {
        if (cell.crease) { dotR *= 0.45; alpha *= 0.5; }
        else {
          if (cell.core) dotR = Math.max(dotR, maxDotR * 0.92);
          const wave = (t * 0.7 - cell.finger * 0.18) % 2.5;
          const glint = 1 - Math.abs(wave * 1.6 - cell.along) * 4;
          glow = Math.max(glow, cell.core ? 0.25 : 0.1, glint > 0 ? glint * 0.9 : 0);
        }
      }

      // Eyes: move pupils toward the gaze, close the lids when blinking.
      if (cell.eye && p >= 0.7) {
        const src = grid[cell.r - Math.round(gaze.y * 1.3 * gazeScale)]?.[cell.c - Math.round(gaze.x * 1.5 * gazeScale)];
        if (src && src.eye && Math.abs(cell.eye.u) < 0.92) { dotR = src.dotR; color = src.color; }
        const lidLine = -1 + 2.2 * blink;   // lid moves from top (-1) to bottom
        if (cell.eye.v < lidLine - 0.35) { dotR = cell.eye.lid.dotR; color = cell.eye.lid.color; }
        else if (cell.eye.v < lidLine + 0.35 && blink > 0.05) { dotR = maxDotR * 0.36; color = dark ? "#2a2a2a" : "#111"; }
      }

      // Cursor: soft water-like ripples that keep rolling outward from the pointer.
      if (pres > 0.01) {
        const dx = x - mx, dy = y - my, d2 = dx * dx + dy * dy;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 1;
          const f = Math.pow(1 - d2 / (R * R), 2) * pres;
          const wave = Math.sin(d * 0.09 - t * 6);
          const push = wave * f * 4.5 * motion;
          x += (dx / d) * push; y += (dy / d) * push;
          glow = Math.max(0, wave) * f * 0.6;
        }
      }

      // Click ripples: an expanding ring that lifts and lights the micro-dots.
      for (const rp of rippleWorld) {
        const radius = rp.age * 420;
        const rdx = x - rp.x, rdy = y - rp.y, rd = Math.hypot(rdx, rdy);
        const band = 1 - Math.abs(rd - radius) / 50;
        if (band > 0) {
          const k = band * band * (1 - rp.age / 2.5);
          x += (rdx / (rd || 1)) * k * 10; y += (rdy / (rd || 1)) * k * 10;
          glow = Math.max(glow, k);
        }
      }

      // Shimmer: a few random micro-dots twinkle each moment.
      if (p >= 1 && hash(cell.c, cell.r, Math.floor(t * 4)) > 0.996) glow = Math.max(glow, 0.6);

      if (alpha <= 0.02 || dotR <= 0.12) continue;
      if (color + alpha !== lastStyle) {
        ctx.fillStyle = color; ctx.globalAlpha = alpha; lastStyle = color + alpha;
      }
      ctx.beginPath();
      ctx.arc(x, y, dotR, 0, Math.PI * 2);
      ctx.fill();
      if (glow > 0.03) glowing.push(x, y, dotR, glow * cell.fade);
    }

    // Light overlay for glowing micro-dots: fades smoothly with the glow amount.
    ctx.fillStyle = dark ? "#ffffff" : "#000000";
    for (let i = 0; i < glowing.length; i += 4) {
      ctx.globalAlpha = Math.min(1, glowing[i + 3] * 0.8);
      ctx.beginPath();
      ctx.arc(glowing[i], glowing[i + 1], glowing[i + 2], 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (debug) {   // press D to check eye/face positions against the photo
      ctx.globalAlpha = 0.4;
      ctx.drawImage(image, offsetX, offsetY, cols * cellW, rows * cellH);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "lime"; ctx.lineWidth = 1;
      const f = settings.face || {};
      ctx.beginPath();
      ctx.ellipse(offsetX + f.x * cols * cellW, offsetY + f.y * rows * cellH, f.w * cols * cellW, f.h * rows * cellH, 0, 0, 6.29);
      for (const e of eyes) { ctx.moveTo(offsetX + (e.cx + e.rx) * cellW, offsetY + e.cy * cellH); ctx.ellipse(offsetX + e.cx * cellW, offsetY + e.cy * cellH, e.rx * cellW, e.ry * cellH, 0, 0, 6.29); }
      for (const poly of settings.body || []) {
        poly.forEach(([hx, hy], i) => ctx[i ? "lineTo" : "moveTo"](offsetX + hx * cols * cellW, offsetY + hy * rows * cellH));
        ctx.closePath();
      }
      for (const line of settings.fingers || []) {
        line.forEach(([hx, hy], i) => ctx[i ? "lineTo" : "moveTo"](offsetX + hx * cols * cellW, offsetY + hy * rows * cellH));
      }
      if (settings.hand) {
        settings.hand.forEach(([hx, hy], i) => ctx[i ? "lineTo" : "moveTo"](offsetX + hx * cols * cellW, offsetY + hy * rows * cellH));
        ctx.closePath();
      }
      ctx.stroke();
    }
    ctx.restore();

    drawIntro(t, W, H, dark);
    if (dark) drawBloom(W, H);
    drawLens(t, dark);
    ctx.restore();
  }

  // Faint drifting micro-dot "fog" behind the portrait, brighter inside a beam of light.
  function drawBackdrop(t, motion, dark) {
    const S = stage;
    ctx.fillStyle = dark ? "rgb(200,200,200)" : "rgb(90,90,90)";
    const tm = t * motion;
    const fade = smooth(0, 1.5, t);
    const maxAlpha = dark ? 0.38 : 0.32;
    const buckets = 5;
    const paths = Array.from({ length: buckets }, () => []);
    for (let r = 0; r < bg.rows; r++) {
      for (let c = 0; c < bg.cols; c++) {
        if (bg.skip[r * bg.cols + c]) continue;
        const n = Math.sin(c * 0.09 + tm * 0.35) + Math.sin(r * 0.15 - tm * 0.25 + c * 0.03) +
                  Math.sin((c + r) * 0.05 + tm * 0.2);
        const v = (n + 3) / 6;
        const u = c / bg.cols, w = r / bg.rows;
        const beam = Math.exp(-Math.pow((u - 0.15 - w * 0.55) * 4.2, 2)) * (1 - w * 0.5);
        const level = v * (0.35 + beam * 0.9);
        if (level < 0.26) continue;
        const norm = clamp((level - 0.26) / 0.74, 0, 1);
        const bi = Math.min(buckets - 1, Math.floor(norm * buckets));
        const dotR = bg.h * (0.03 + 0.07 * norm);
        paths[bi].push(S.x + (c + 0.5) * bg.w, S.y + (r + 0.5) * bg.h, dotR);
      }
    }
    for (let bi = 0; bi < buckets; bi++) {
      const pts = paths[bi];
      if (!pts.length) continue;
      ctx.globalAlpha = fade * maxAlpha * ((bi + 1) / buckets);
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 3) {
        const px = pts[i], py = pts[i + 1], pr = pts[i + 2];
        ctx.moveTo(px + pr, py);
        ctx.arc(px, py, pr, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating dust motes (tiny dots).
    ctx.fillStyle = dark ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.2)";
    ctx.beginPath();
    for (const d of dust) {
      const x = S.x + ((d.x + t * 0.004 * d.s) % 1) * S.w;
      const y = S.y + ((d.y - t * 0.006 * d.s + 1) % 1) * S.h + Math.sin(t * 0.5 + d.p) * 8;
      const dr = d.s * 0.85;
      ctx.moveTo(x + dr, y);
      ctx.arc(x, y, dr, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  // Glow: a blurred copy of the frame added on top, so the white characters bloom
  // like a bright screen. Done at low resolution so it stays fast.
  const bloom = document.createElement("canvas");
  const bctx = bloom.getContext("2d");
  function drawBloom(W, H) {
    const bw = Math.ceil(W / 3), bh = Math.ceil(H / 3);
    if (bloom.width !== bw || bloom.height !== bh) { bloom.width = bw; bloom.height = bh; }
    bctx.drawImage(canvas, 0, 0, bloom.width, bloom.height);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.6;
    ctx.filter = "blur(5px)";
    ctx.drawImage(bloom, 0, 0, W, H);
    ctx.restore();
  }

  // Finishing touches over the whole frame: vignette, film grain, fade from black.
  function drawLens(t, dark) {
    const S = stage, cx = S.x + S.w / 2, cy = S.y + S.h / 2;
    const vig = ctx.createRadialGradient(cx, cy, S.h * 0.45, cx, cy, S.w * 0.66);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, dark ? "rgba(0,0,0,0.6)" : "rgba(0,0,0,0.25)");
    ctx.fillStyle = vig;
    ctx.fillRect(S.x, S.y, S.w, S.h);

    if (grain) {
      ctx.save();
      ctx.globalAlpha = dark ? 0.05 : 0.06;
      ctx.globalCompositeOperation = "overlay";
      ctx.translate(Math.random() * 160, Math.random() * 160);
      ctx.fillStyle = grain;
      ctx.fillRect(S.x - 160, S.y - 160, S.w + 160, S.h + 160);
      ctx.restore();
    }

    const fadeIn = 1 - smooth(0, 1.2, t);
    if (fadeIn > 0) { ctx.fillStyle = `rgba(0,0,0,${fadeIn})`; ctx.fillRect(S.x, S.y, S.w, S.h); }
  }

  // ---------- Loading photos ----------
  function load(src, newSettings) {
    const img = new Image();
    img.onload = () => {
      image = img;
      if (newSettings) settings = newSettings;
      startTime = performance.now();
      build();
    };
    img.src = src;
  }

  const toast = document.getElementById("toast");
  const showToast = (html) => { toast.innerHTML = html; toast.hidden = !html; };

  // ---------- Set-up mode (press C): click left eye, right eye, chin ----------
  let calib = null;
  const CALIB_STEPS = ["the centre of the eye on the <b>left</b> of the screen",
                       "the centre of the eye on the <b>right</b> of the screen",
                       "the <b>bottom of the chin</b>"];
  function startCalib() {
    if (!image) return;
    calib = { pts: [] };
    startTime = performance.now() - 60000;   // skip the intro so the camera stands still
    showToast(`Set-up 1/3: click ${CALIB_STEPS[0]}. <i>(Esc to cancel)</i>`);
  }
  function calibClick(x, y) {
    // The camera is still during set-up, so screen → photo is a simple mapping.
    calib.pts.push([(x - offsetX) / (cols * cellW), (y - offsetY) / (rows * cellH)]);
    const n = calib.pts.length;
    if (n < 3) { showToast(`Set-up ${n + 1}/3: click ${CALIB_STEPS[n]}.`); return; }
    const [[lx, ly], [rx, ry], [, chinY]] = calib.pts;
    const dx = Math.abs(rx - lx), eyeY = (ly + ry) / 2, aspect = image.width / image.height;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const ew = r3(dx * 0.45), eh = r3(dx * 0.45 * aspect * 0.42);
    const eyesSet = [{ x: r3(lx), y: r3(ly), w: ew, h: eh }, { x: r3(rx), y: r3(ry), w: ew, h: eh }];
    const faceSet = { x: r3((lx + rx) / 2), y: r3(eyeY + (chinY - eyeY) * 0.25), w: r3(dx), h: r3((chinY - eyeY) * 0.83) };
    settings = Object.assign({}, settings, { eyes: eyesSet, face: faceSet });
    calib = null;
    build();
    const code = `eyes: [\n    ${JSON.stringify(eyesSet[0])},\n    ${JSON.stringify(eyesSet[1])}\n  ],\n  face: ${JSON.stringify(faceSet)},`
      .replace(/"(\w+)":/g, "$1: ").replace(/,(?=\w)/g, ", ");
    if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
    showToast(`Done! Blinking and eye-tracking are on. To keep these, paste into the settings in
      <b>my-portrait.js</b> (or portrait.js), replacing the eyes/face lines:<pre>${code}</pre>
      <i>Press D to check the green shapes. Click anywhere to close.</i>`);
    calib = { done: true };
  }

  // ---------- Interaction ----------
  const setMouse = (x, y) => {
    if (!mouse.active && mouse.presence < 0.05) { mouse.sx = x; mouse.sy = y; }  // no swoop in from far away
    mouse.x = x; mouse.y = y; mouse.active = true;
  };
  window.addEventListener("pointermove", (e) => setMouse(e.clientX, e.clientY));
  document.addEventListener("pointerleave", () => { mouse.active = false; });
  window.addEventListener("blur", () => { mouse.active = false; });
  window.addEventListener("pointerdown", (e) => {
    if (e.target.closest && e.target.closest("#mode-switch, #toast pre")) return;
    if (calib && calib.done) { calib = null; showToast(""); return; }
    if (calib) { calibClick(e.clientX, e.clientY); return; }
    setMouse(e.clientX, e.clientY);
    ripples.push({ x: e.clientX, y: e.clientY, t: (performance.now() - startTime) / 1000 });
  });
  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if (k === "t") { theme = theme === "dark" ? "paper" : "dark"; localStorage.setItem("ascii-theme", theme); applyTheme(); }
    if (k === "s") {   // save the current frame
      const dpr = canvas.width / window.innerWidth;
      const out = document.createElement("canvas");
      out.width = Math.round(stage.w * dpr); out.height = Math.round(stage.h * dpr);
      out.getContext("2d").drawImage(canvas, stage.x * dpr, stage.y * dpr, out.width, out.height, 0, 0, out.width, out.height);
      const a = document.createElement("a");
      a.download = "animated-ascii-portrait.png"; a.href = out.toDataURL("image/png"); a.click();
    }
    if (k === "r") startTime = performance.now();
    if (k === "d") debug = !debug;
    if (k === "c") startCalib();
    if (k === "escape" && calib) { calib = null; showToast(""); }
  });
  let resizeTimer;
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(build, 150); });

  const modeButtons = Array.from(document.querySelectorAll("#mode-switch .mode-btn"));
  function setViewMode(mode) {
    viewMode = mode === "original" ? "original" : "bw";
    localStorage.setItem("ascii-view-mode", viewMode);
    for (const btn of modeButtons) {
      const active = btn.dataset.mode === viewMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    if (cells.length) applyTheme();
  }
  for (const btn of modeButtons) {
    btn.addEventListener("click", () => setViewMode(btn.dataset.mode));
  }
  setViewMode(viewMode);

  build();
  if (window.PORTRAIT_SRC) load(window.PORTRAIT_SRC);
  requestAnimationFrame(frame);
})();
