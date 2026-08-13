/**
 * Canvas renderer for Snake. Draws the entire scene each frame and handles
 * device-pixel-ratio scaling so the board stays crisp on retina displays.
 *
 * Visual effects (eat bursts, celebration confetti, crash shake) are driven
 * by explicit effect calls from the controller; draw() remains a read-only
 * view of the game state plus per-frame interpolation and effect updates.
 */
'use strict';

/** @typedef {import('./game.js').GameState} GameState */
/**
 * @typedef {{
 *   x: number,
 *   y: number,
 *   vx: number,
 *   vy: number,
 *   life: number,
 *   maxLife: number,
 *   color: string,
 *   size: number,
 *   spin: number,
 *   emoji?: string | null,
 *   circle?: boolean,
 * }} Particle
 */
/**
 * @typedef {{
 *   x: number,
 *   y: number,
 *   text: string,
 *   color: string,
 *   born: number,
 *   dur: number,
 *   size: number,
 * }} Floater
 */

/** Number of apples eaten before the fruit type changes. */
export const FRUIT_EVERY = 25;

/**
 * Fruit rotation — 21 fruit types ready to go. The fruit on screen changes
 * every FRUIT_EVERY apples eaten (index = fruitIndexFor(applesEaten)).
 * @type {ReadonlyArray<{emoji: string, glow: string}>}
 */
export const FRUITS = Object.freeze([
  { emoji: '🍎', glow: '#f43f5e' },
  { emoji: '🍌', glow: '#facc15' },
  { emoji: '🍇', glow: '#a855f7' },
  { emoji: '🍓', glow: '#fb7185' },
  { emoji: '🍊', glow: '#fb923c' },
  { emoji: '🍋', glow: '#fde047' },
  { emoji: '🍉', glow: '#f43f5e' },
  { emoji: '🍒', glow: '#e11d48' },
  { emoji: '🍑', glow: '#fda4af' },
  { emoji: '🍍', glow: '#facc15' },
  { emoji: '🥝', glow: '#84cc16' },
  { emoji: '🥥', glow: '#a8a29e' },
  { emoji: '🍈', glow: '#86efac' },
  { emoji: '🍐', glow: '#bef264' },
  { emoji: '🥭', glow: '#fb923c' },
  { emoji: '🫐', glow: '#818cf8' },
  { emoji: '🍅', glow: '#f87171' },
  { emoji: '🥑', glow: '#65a30d' },
  { emoji: '🌶️', glow: '#ef4444' },
  { emoji: '🍆', glow: '#a78bfa' },
  { emoji: '🌽', glow: '#facc15' },
]);

/**
 * Index into FRUITS for a given number of apples eaten.
 * @param {number} applesEaten
 * @returns {number}
 */
export function fruitIndexFor(applesEaten) {
  return Math.floor(applesEaten / FRUIT_EVERY) % FRUITS.length;
}

/**
 * Snake color themes. Each maps the palette where the segments, base connector,
 * and head detail live. Keys match `THEMES` in settings.js.
 * @type {Readonly<Record<string, {seg1: string, seg2: string, base: string, detail: string}>>}
 */
export const SNAKE_THEMES = Object.freeze({
  emerald: { seg1: '#4ade80', seg2: '#22c55e', base: '#14532d', detail: '#052e16' },
  ocean: { seg1: '#38bdf8', seg2: '#0ea5e9', base: '#0c4a6e', detail: '#082f49' },
  candy: { seg1: '#f472b6', seg2: '#ec4899', base: '#831843', detail: '#4c0519' },
  gold: { seg1: '#facc15', seg2: '#eab308', base: '#713f12', detail: '#422006' },
  royal: { seg1: '#a78bfa', seg2: '#8b5cf6', base: '#4c1d95', detail: '#2e1065' },
});

/**
 * Font stack that always includes a color-emoji font. Safari renders canvas
 * emoji with a plain sans-serif stack as a faint monochrome outline (a
 * "faint circle" instead of the apple), so the emoji fonts must be listed
 * explicitly.
 */
const EMOJI_FONT =
  '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", ui-sans-serif, system-ui, sans-serif';

/**
 * @param {HTMLCanvasElement} canvas
 * @param {string} [theme] snake color theme key (see SNAKE_THEMES)
 */
export function createRenderer(canvas, theme = 'emerald') {
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  /** Current snake palette. @type {{seg1: string, seg2: string, base: string, detail: string}} */
  let snakeTheme = SNAKE_THEMES[theme] ?? SNAKE_THEMES.emerald;

  // --- Smooth-movement interpolation -------------------------------------
  /** @type {import('./game.js').Point[] | null} */
  let fromSnake = null;
  /** @type {import('./game.js').Point[] | null} */
  let toSnake = null;
  let moveStartedAt = 0;

  // --- Effects -----------------------------------------------------------
  /** @type {Particle[]} */
  let particles = [];
  /** @type {Particle[]} */
  let confetti = [];
  /** @type {Floater[]} */
  let floaters = [];
  let shakeUntil = 0;
  let shakeMag = 0;
  let lastFrame = 0;
  let celebrateUntil = 0;
  let celebrateTier = 0;
  let foodSpawnAt = 0;
  /** @type {{x: number, y: number, vx: number, vy: number, born: number, dir: import('./game.js').Direction} | null} */
  let popHead = null;
  /** @type {import('./game.js').Point | null} */
  let lastFood = null;

  // --- Snake face animation -------------------------------------------------
  /** @type {'normal' | 'happy' | 'dead'} */
  let faceMode = 'normal';
  let faceUntil = 0;

  /** Ease-out curve for segment interpolation. @param {number} t */
  const ease = (t) => 1 - Math.pow(1 - t, 2);

  /**
   * Draw the full game state.
   * @param {GameState} state
   */
  function draw(state) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000);
    lastFrame = now;

    const size = Math.min(window.innerWidth - 32, 560);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // The playfield sits inside a decorative frame (pad = frame thickness),
    // so the border never covers the snake or the fruit.
    const pad = Math.max(6, size * 0.02);
    const inner = size - pad * 2;
    const cell = inner / Math.max(state.cols, state.rows);

    // A new tick (head moved or the snake grew) restarts interpolation.
    if (
      toSnake === null ||
      toSnake.length !== state.snake.length ||
      toSnake[0].x !== state.snake[0].x ||
      toSnake[0].y !== state.snake[0].y
    ) {
      const prevHead = toSnake === null ? null : toSnake[0];
      fromSnake = toSnake;
      toSnake = state.snake.map((p) => ({ x: p.x, y: p.y }));
      moveStartedAt = now;
      // Teleport (e.g. game restart) — snap instead of sweeping the board.
      if (
        prevHead !== null &&
        (Math.abs(prevHead.x - toSnake[0].x) > 1 ||
          Math.abs(prevHead.y - toSnake[0].y) > 1)
      ) {
        fromSnake = null;
      }
    }
    const t = Math.min(1, (now - moveStartedAt) / Math.max(state.speed, 1));

    // Screen shake.
    let sx = 0;
    let sy = 0;
    if (now < shakeUntil) {
      const k = Math.max(0, (shakeUntil - now) / 350);
      sx = (Math.random() - 0.5) * shakeMag * k;
      sy = (Math.random() - 0.5) * shakeMag * k;
    }
    ctx.save();
    ctx.translate(sx, sy);

    // Detect a new apple so it can pop in with an animation.
    if (state.food === null) {
      lastFood = null;
    } else if (
      lastFood === null ||
      lastFood.x !== state.food.x ||
      lastFood.y !== state.food.y
    ) {
      lastFood = { x: state.food.x, y: state.food.y };
      foodSpawnAt = now;
    }

    ctx.save();
    ctx.translate(pad, pad);
    drawBoard(inner, state, cell);
    drawFood(state, cell, now);
    drawSnake(state, cell, t, now);
    updateAndDrawParticles(cell, dt);
    updateAndDrawConfetti(state, cell, dt);
    ctx.restore();
    drawFrame(size, pad);
    // Floaters render on top of everything (even outside the frame) so long
    // messages are never clipped or hidden behind the border.
    updateAndDrawFloaters(cell, pad, inner);
    ctx.restore();
  }

  /**
   * Board background and subtle grid. Drawn inside the frame, so `size` is
   * the inner playfield size, not the full canvas size.
   * @param {number} size
   * @param {GameState} state
   * @param {number} cell
   */
  function drawBoard(size, state, cell) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 1; x < state.cols; x++) {
      ctx.beginPath();
      ctx.moveTo(x * cell, 0);
      ctx.lineTo(x * cell, size);
      ctx.stroke();
    }
    for (let y = 1; y < state.rows; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * cell);
      ctx.lineTo(size, y * cell);
      ctx.stroke();
    }
  }

  /**
   * Decorative arcade frame. Drawn as a ring OUTSIDE the playfield (the
   * playfield is inset by `pad`), so it never covers the snake or the fruit:
   * a gradient border with a glow, an inner hairline, and corner notches.
   * @param {number} size
   * @param {number} pad
   */
  function drawFrame(size, pad) {
    // The gradient border's stroke (lineWidth = pad) covers the whole ring,
    // so no background fill is needed — and we must NOT fill the canvas here:
    // that would paint over the playfield (snake, fruit, board) drawn before.
    // Gradient border — its stroke spans exactly the padding ring.
    ctx.save();
    ctx.shadowColor = 'rgba(52, 211, 153, 0.45)';
    ctx.shadowBlur = size * 0.02;
    const frameGrad = ctx.createLinearGradient(0, 0, size, size);
    frameGrad.addColorStop(0, '#34d399');
    frameGrad.addColorStop(0.5, '#38bdf8');
    frameGrad.addColorStop(1, '#a78bfa');
    ctx.strokeStyle = frameGrad;
    ctx.lineWidth = pad;
    ctx.strokeRect(pad / 2, pad / 2, size - pad, size - pad);
    ctx.restore();

    // Hairline at the playfield boundary so the edge of the board reads clearly.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad - 0.5, pad - 0.5, size - 2 * pad + 1, size - 2 * pad + 1);

    // Small bright corner notches that stay inside the ring.
    ctx.fillStyle = '#fbbf24';
    const n = pad * 0.85;
    const t = pad * 0.22;
    ctx.fillRect(0, 0, n, t);
    ctx.fillRect(0, 0, t, n);
    ctx.fillRect(size - n, 0, n, t);
    ctx.fillRect(size - t, 0, t, n);
    ctx.fillRect(0, size - t, n, t);
    ctx.fillRect(0, size - n, t, n);
    ctx.fillRect(size - n, size - t, n, t);
    ctx.fillRect(size - t, size - n, t, n);
  }

  /**
   * The fruit for this run: the emoji rotates every 25 apples eaten (see
   * FRUITS) with a glow in the fruit's color. Pops in with a "boing" when a
   * new fruit spawns and gently pulses while it sits there.
   * @param {GameState} state
   * @param {number} cell
   * @param {number} now
   */
  function drawFood(state, cell, now) {
    if (state.food === null) return;
    const fx = state.food.x * cell + cell / 2;
    const fy = state.food.y * cell + cell / 2;

    // Pop-in "boing" when a new fruit spawns.
    const age = now - foodSpawnAt;
    const s = age < 300 ? 1 + Math.sin((age / 300) * Math.PI) * 0.3 : 1;
    const pulse = 1 + 0.12 * Math.sin(now / 190);

    // The fruit type changes every FRUIT_EVERY apples eaten, cycling the list.
    const fruit = FRUITS[fruitIndexFor(state.applesEaten)];

    // Subtle glow in the fruit's color (kept faint so it doesn't wash out).
    const glowR = cell * 0.7;
    const glow = ctx.createRadialGradient(fx, fy, glowR * 0.2, fx, fy, glowR * 1.2);
    glow.addColorStop(0, `${fruit.glow}2e`);
    glow.addColorStop(1, `${fruit.glow}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(fx - glowR * 1.2, fy - glowR * 1.2, glowR * 2.4, glowR * 2.4);

    ctx.save();
    ctx.translate(fx, fy);
    ctx.scale(s * pulse, s * pulse);
    ctx.font = `${cell * 0.8}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Solid fallback fill: if the browser can't render the color emoji it
    // draws a monochrome glyph — this keeps it dark and clearly visible
    // instead of inheriting the faint glow gradient.
    ctx.fillStyle = '#052e16';
    ctx.fillText(fruit.emoji, 0, cell * 0.04);
    ctx.restore();
  }

  /**
   * Snake body with alternating two-tone segments, directional head, a
   * celebration wiggle, and a growth pulse at the tail after eating.
   * When the head pops off (crash), the body is drawn headless while the
   * head flies away on its own.
   * @param {GameState} state
   * @param {number} cell
   * @param {number} t
   * @param {number} now
   */
  function drawSnake(state, cell, t, now) {
    const n = state.snake.length;
    if (n === 0) return;

    const grew =
      fromSnake !== null && toSnake !== null && toSnake.length > fromSnake.length;
    const blink =
      state.graceMs > 0 ? Math.floor(now / 140) % 2 === 0 : false;
    const headOff = popHead !== null && now - popHead.born < 700;

    const pts = state.snake.map((seg, i) => {
      const to =
        toSnake !== null && toSnake[i] !== undefined ? toSnake[i] : seg;
      const from =
        fromSnake !== null && fromSnake[i] !== undefined ? fromSnake[i] : to;
      const e = ease(t);
      return {
        x: (from.x + (to.x - from.x) * e) * cell + cell / 2,
        y: (from.y + (to.y - from.y) * e) * cell + cell / 2,
      };
    });

    // Celebration wiggle — the snake boogies at milestones.
    if (now < celebrateUntil) {
      const phase = celebrateTier === 2 ? 70 : 120;
      const amp = cell * (celebrateTier === 2 ? 0.07 : 0.04);
      for (let i = 1; i < pts.length; i++) {
        pts[i].y += Math.sin(now / phase + i * 0.9) * amp;
      }
    }

    // Tail growth pulse — the new back segment glows briefly after eating.
    if (grew && now - moveStartedAt < 350) {
      const tail = pts[pts.length - 1];
      const gr = ctx.createRadialGradient(
        tail.x, tail.y, 0,
        tail.x, tail.y, cell * 1.1,
      );
      gr.addColorStop(0, 'rgba(74, 222, 128, 0.65)');
      gr.addColorStop(1, 'rgba(74, 222, 128, 0)');
      ctx.fillStyle = gr;
      ctx.fillRect(tail.x - cell * 1.1, tail.y - cell * 1.1, cell * 2.2, cell * 2.2);
    }

    ctx.save();
    if (blink) ctx.globalAlpha = 0.4;

    // Segmented "beads on a connected base": a thin continuous body runs
    // underneath while rounded segments sit on top with small gaps — the
    // snake keeps its separated look yet still reads as one connected body
    // even when it gets long.
    const start = headOff ? 1 : 0;
    const tail = pts[n - 1];
    if (n - start >= 2) {
      // Base: a continuous darker-green connector that bridges the gaps
      // between beads, so a long snake never falls apart visually.
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = snakeTheme.base;
      ctx.lineWidth = cell * 0.45;
      ctx.beginPath();
      ctx.moveTo(pts[start].x, pts[start].y);
      for (let i = start + 1; i < n; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.restore();

      // Beads: rounded segments with a small gap between them. Alternating
      // light/dark shades plus a thin outline keep every segment easy to
      // pick out, so a long snake never blurs into one unreadable stripe.
      const inset = cell * 0.12;
      const radius = cell * 0.3;
      const shades = [snakeTheme.seg1, snakeTheme.seg2];
      for (let i = start; i < n; i++) {
        const p = pts[i];
        ctx.fillStyle = shades[i % 2];
        ctx.beginPath();
        roundedRect(
          p.x - cell / 2 + inset,
          p.y - cell / 2 + inset,
          cell - inset * 2,
          cell - inset * 2,
          radius,
        );
        ctx.fill();
        ctx.strokeStyle = snakeTheme.base + '8c'; // ~55% alpha
        ctx.lineWidth = Math.max(1, cell * 0.045);
        ctx.stroke();
      }
    }

    if (headOff) {
      drawDetachedHead(cell, now);
    } else {
      drawHead(state, pts[0], cell, now);
    }
    ctx.restore();
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {number} w
   * @param {number} h
   * @param {number} r
   */
  function roundedRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  /**
   * Distinctive head: expressive face (happy when eating, dazed when dead,
   * blinking while moving) and a flicking tongue oriented by direction.
   * @param {GameState} state
   * @param {{x: number, y: number}} p
   * @param {number} cell
   * @param {number} now
   */
  function drawHead(state, p, cell, now) {
    const dir = state.direction;
    const off = cell * 0.2;
    const fwd = cell * 0.2;

    let ex1 = p.x + fwd;
    let ey1 = p.y - off;
    let ex2 = p.x + fwd;
    let ey2 = p.y + off;
    switch (dir) {
      case 'right':
        ex1 = p.x + fwd; ey1 = p.y - off; ex2 = p.x + fwd; ey2 = p.y + off;
        break;
      case 'left':
        ex1 = p.x - fwd; ey1 = p.y - off; ex2 = p.x - fwd; ey2 = p.y + off;
        break;
      case 'up':
        ex1 = p.x - off; ey1 = p.y - fwd; ex2 = p.x + off; ey2 = p.y - fwd;
        break;
      case 'down':
        ex1 = p.x - off; ey1 = p.y + fwd; ex2 = p.x + off; ey2 = p.y + fwd;
        break;
    }

    // Flicking tongue pointing forward.
    if (Math.sin(now / 90) > 0) {
      const len = cell * 0.4;
      let tx = p.x;
      let ty = p.y;
      switch (dir) {
        case 'right': tx = p.x + len; break;
        case 'left': tx = p.x - len; break;
        case 'up': ty = p.y - len; break;
        case 'down': ty = p.y + len; break;
      }
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = Math.max(1.5, cell * 0.06);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }

    // Face state — 'happy' right after eating, 'dead' after losing a life,
    // otherwise 'normal' with a gentle blink while moving.
    const face = now < faceUntil ? faceMode : 'normal';

    if (face === 'happy') {
      // Happy closed eyes (^) and a big smile.
      ctx.strokeStyle = 'snakeTheme.detail';
      ctx.lineWidth = Math.max(1.5, cell * 0.07);
      ctx.lineCap = 'round';
      for (const [ex, ey] of [[ex1, ey1], [ex2, ey2]]) {
        ctx.beginPath();
        ctx.arc(ex, ey + cell * 0.05, cell * 0.13, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y + cell * 0.06, cell * 0.15, 0, Math.PI);
      ctx.stroke();
    } else if (face === 'dead') {
      // Dazed X eyes and a small open mouth.
      ctx.strokeStyle = 'snakeTheme.detail';
      ctx.lineWidth = Math.max(1.5, cell * 0.07);
      ctx.lineCap = 'round';
      for (const [ex, ey] of [[ex1, ey1], [ex2, ey2]]) {
        const r = cell * 0.11;
        ctx.beginPath();
        ctx.moveTo(ex - r, ey - r);
        ctx.lineTo(ex + r, ey + r);
        ctx.moveTo(ex + r, ey - r);
        ctx.lineTo(ex - r, ey + r);
        ctx.stroke();
      }
      ctx.fillStyle = 'snakeTheme.detail';
      ctx.beginPath();
      ctx.arc(p.x, p.y + cell * 0.18, cell * 0.09, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Normal eyes with a periodic blink.
      const blink = now % 2400 < 140;
      if (blink) {
        ctx.strokeStyle = 'snakeTheme.detail';
        ctx.lineWidth = Math.max(1.5, cell * 0.07);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ex1 - cell * 0.12, ey1);
        ctx.lineTo(ex1 + cell * 0.12, ey1);
        ctx.moveTo(ex2 - cell * 0.12, ey2);
        ctx.lineTo(ex2 + cell * 0.12, ey2);
        ctx.stroke();
      } else {
        // Eye whites.
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex1, ey1, cell * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ex2, ey2, cell * 0.16, 0, Math.PI * 2);
        ctx.fill();

        // Pupils shifted slightly forward.
        let px = 0;
        let py = 0;
        switch (dir) {
          case 'right': px = cell * 0.06; break;
          case 'left': px = -cell * 0.06; break;
          case 'up': py = -cell * 0.06; break;
          case 'down': py = cell * 0.06; break;
        }
        ctx.fillStyle = 'snakeTheme.detail';
        ctx.beginPath();
        ctx.arc(ex1 + px, ey1 + py, cell * 0.085, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ex2 + px, ey2 + py, cell * 0.085, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /**
   * The head flying off after a crash — it arcs up, spins, and fades.
   * @param {number} cell
   * @param {number} now
   */
  function drawDetachedHead(cell, now) {
    if (popHead === null) return;
    const age = (now - popHead.born) / 1000;
    const dur = 0.7;
    if (age >= dur) return;
    const g = 9; // gravity in cells/s²
    const x = (popHead.x + popHead.vx * age) * cell + cell / 2;
    const y =
      (popHead.y + popHead.vy * age + 0.5 * g * age * age) * cell + cell / 2;
    const k = 1 - age / dur;
    const scale = Math.max(0.1, 1 - (age / dur) * 0.6);

    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 2);
    ctx.translate(x, y);
    ctx.rotate(popHead.vx * age * 4);
    ctx.scale(scale, scale);

    // Head circle.
    ctx.fillStyle = snakeTheme.seg1;
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.42, 0, Math.PI * 2);
    ctx.fill();

    // Knocked-out X eyes.
    ctx.strokeStyle = 'snakeTheme.detail';
    ctx.lineWidth = Math.max(1.5, cell * 0.07);
    ctx.lineCap = 'round';
    for (const [ex, ey] of [
      [-cell * 0.14, -cell * 0.13],
      [cell * 0.14, -cell * 0.13],
    ]) {
      const r = cell * 0.11;
      ctx.beginPath();
      ctx.moveTo(ex - r, ey - r);
      ctx.lineTo(ex + r, ey + r);
      ctx.moveTo(ex + r, ey - r);
      ctx.lineTo(ex - r, ey + r);
      ctx.stroke();
    }

    // Small open mouth.
    ctx.fillStyle = 'snakeTheme.detail';
    ctx.beginPath();
    ctx.arc(0, cell * 0.17, cell * 0.09, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /**
   * Eat burst particles (positions in cell units).
   * @param {number} cellX
   * @param {number} cellY
   */
  function burst(cellX, cellY) {
    const colors = ['#f43f5e', '#fbbf24', '#4ade80', '#ffffff'];
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 4;
      particles.push({
        x: cellX,
        y: cellY,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.4,
        color: colors[i % colors.length],
        size: 2 + Math.random() * 3,
        spin: 0,
      });
    }
    if (particles.length > 250) particles.splice(0, particles.length - 250);
  }

  /**
   * Confetti celebration. Tier 2 (25/50/75…) is bigger with emoji + circles.
   * @param {number} [tier]
   */
  function celebrate(tier = 1) {
    celebrateUntil = performance.now() + (tier === 2 ? 2500 : 1400);
    celebrateTier = tier;
    const colors = ['#f43f5e', '#fbbf24', '#4ade80', '#38bdf8', '#a78bfa', '#ffffff'];
    const count = tier === 2 ? 220 : 90;
    for (let i = 0; i < count; i++) {
      const emoji =
        tier === 2 && i % 6 === 0
          ? i % 3 === 0
            ? '🎉'
            : i % 3 === 1
              ? '⭐'
              : '✨'
          : null;
      confetti.push({
        x: Math.random() * 1.1 - 0.05,
        y: -0.1 - Math.random() * 0.5,
        vx: (Math.random() - 0.5) * 0.6,
        vy: 0.5 + Math.random() * 0.9,
        life: 0,
        maxLife: 1.8 + Math.random() * 1.4,
        color: colors[i % colors.length],
        size: 3 + Math.random() * 4,
        spin: (Math.random() - 0.5) * 10,
        emoji,
        circle: !emoji && tier === 2 && i % 3 === 0,
      });
    }
    if (confetti.length > 500) confetti.splice(0, confetti.length - 500);
  }

  /**
   * Pop the snake head off — it flies away cartoon-style after a crash.
   * @param {number} cellX
   * @param {number} cellY
   * @param {import('./game.js').Direction} dir
   */
  function headPop(cellX, cellY, dir) {
    let vx = 0;
    let vy = -3.2;
    switch (dir) {
      case 'right': vx = 2.2; break;
      case 'left': vx = -2.2; break;
      case 'up': vx = (Math.random() - 0.5) * 1.5; vy = -4.4; break;
      case 'down': vx = (Math.random() - 0.5) * 1.5; vy = -2; break;
    }
    popHead = { x: cellX, y: cellY, vx, vy, born: performance.now(), dir };
  }

  /**
   * Floating comic text that rises and fades ("Yummy!", "25!", "Ouch!").
   * @param {string} text
   * @param {number} cellX
   * @param {number} cellY
   * @param {string} [color]
   * @param {number} [scale]
   * @param {number} [dy] vertical offset in cell units (for stacking)
   */
  function floatText(text, cellX, cellY, color = '#fbbf24', scale = 1, dy = 0) {
    const now = performance.now();
    const x = cellX + 0.5;
    // Rough half-width of the message in cell units (emoji count as ~2 chars).
    const emoji = (text.match(/\p{Extended_Pictographic}/gu) || []).length;
    const halfW = (text.length + emoji) * 0.14 * scale + 0.2;

    // Slide new messages below any still-visible ones they'd overlap, so
    // messages never stack on top of each other.
    let y = cellY + 0.25 + dy;
    let guard = 0;
    let bumped = true;
    while (bumped && guard < 6) {
      bumped = false;
      for (const o of floaters) {
        const oAge = now - o.born;
        if (oAge >= o.dur) continue;
        const oEmoji = (o.text.match(/\p{Extended_Pictographic}/gu) || []).length;
        const oHalfW = (o.text.length + oEmoji) * 0.14 * (o.size / 15) + 0.2;
        const oY = o.y - (oAge / o.dur) * 1.6;
        if (Math.abs(x - o.x) < halfW + oHalfW && Math.abs(y - oY) < 0.7) {
          y += 0.8;
          bumped = true;
        }
      }
      guard++;
    }

    floaters.push({
      x,
      y,
      text,
      color,
      born: now,
      dur: 1000,
      size: 15 * scale,
    });
    if (floaters.length > 30) floaters.splice(0, floaters.length - 30);
  }

  /**
   * @param {number} cell
   * @param {number} [pad] offset from the canvas edge to the playfield
   * @param {number} [maxW] playfield width used to shrink overly long messages
   */
  function updateAndDrawFloaters(cell, pad = 0, maxW = 0) {
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      const age = performance.now() - f.born;
      if (age > f.dur) {
        floaters.splice(i, 1);
        continue;
      }
      const k = age / f.dur;
      const x = pad + f.x * cell;
      const y = pad + f.y * cell - k * cell * 1.6;
      const pop = k < 0.15 ? 0.5 + (k / 0.15) * 0.7 : 1.2 - (k - 0.15) * 0.3;
      const alpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      let fontSize = f.size * pop;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(x, y);
      ctx.font = `900 ${fontSize}px ${EMOJI_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Long messages shrink so they still read clearly, even when they're
      // allowed to spill past the frame.
      if (maxW > 0) {
        const tw = ctx.measureText(f.text).width;
        const fit = maxW * 0.95;
        if (tw > fit && fontSize > 9) {
          fontSize = Math.max(9, (fontSize * fit) / tw);
          ctx.font = `900 ${fontSize}px ${EMOJI_FONT}`;
        }
      }
      ctx.lineWidth = Math.max(2, f.size / 5);
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
  }

  /** Crash / life-lost screen shake. @param {number} [mag] */
  function shake(mag = 8) {
    shakeUntil = performance.now() + 350;
    shakeMag = mag;
  }

  /** Happy face: the snake grins right after eating. */
  function faceHappy() {
    faceMode = 'happy';
    faceUntil = performance.now() + 450;
  }

  /** Dazed/dead face: the snake is knocked out after losing a life. */
  function faceDead() {
    faceMode = 'dead';
    faceUntil = performance.now() + 1600;
  }

  /**
   * @param {number} cell
   * @param {number} dt
   */
  function updateAndDrawParticles(cell, dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 6 * dt; // gravity
      const k = 1 - p.life / p.maxLife;
      ctx.globalAlpha = k;
      ctx.fillStyle = p.color;
      const s = p.size * k + 1;
      ctx.fillRect(p.x * cell - s / 2, p.y * cell - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * @param {GameState} state
   * @param {number} cell
   * @param {number} dt
   */
  function updateAndDrawConfetti(state, cell, dt) {
    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        confetti.splice(i, 1);
        continue;
      }
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.spin += dt * 6;
      const k = 1 - c.life / c.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.translate(c.x * state.cols * cell, c.y * state.rows * cell);
      ctx.rotate(c.spin);
      if (c.emoji) {
        ctx.font = `${c.size * 2}px ${EMOJI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c.emoji, 0, 0);
      } else if (c.circle) {
        ctx.fillStyle = c.color;
        ctx.beginPath();
        ctx.arc(0, 0, c.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = c.color;
        ctx.fillRect(-c.size / 2, -c.size / 2, c.size, c.size * 0.6);
      }
      ctx.restore();
    }
  }

  /** Clear interpolation and effects (new game). */
  function reset() {
    fromSnake = null;
    toSnake = null;
    particles = [];
    confetti = [];
    floaters = [];
    shakeUntil = 0;
    shakeMag = 0;
    celebrateUntil = 0;
    celebrateTier = 0;
    popHead = null;
    lastFood = null;
    foodSpawnAt = 0;
    faceMode = 'normal';
    faceUntil = 0;
  }

  /**
   * Switch the snake color theme live (e.g. from the options panel).
   * @param {string} theme
   */
  function setTheme(theme) {
    snakeTheme = SNAKE_THEMES[theme] ?? SNAKE_THEMES.emerald;
  }

  return {
    draw,
    burst,
    celebrate,
    shake,
    reset,
    headPop,
    floatText,
    faceHappy,
    faceDead,
    setTheme,
  };
}
