/**
 * Pure Snake game logic — no DOM or browser APIs, so it can be unit-tested
 * with Node's built-in test runner.
 *
 * The state object is treated as immutable: every transition returns a NEW
 * state instead of mutating the input.
 */
'use strict';

/** @typedef {{x: number, y: number}} Point */
/** @typedef {'up'|'down'|'left'|'right'} Direction */
/** @typedef {'idle'|'running'|'paused'|'over'} Status */

/**
 * @typedef {{
 *   cols: number,
 *   rows: number,
 *   snake: Point[],
 *   direction: Direction,
 *   queue: Direction[],
 *   food: Point|null,
 *   score: number,
 *   speed: number,
 *   status: Status,
 *   lives: number,
 *   graceMs: number,
 *   wallGrace: number,
 *   selfGrace: number,
 *   milestoneTier: number,
 *   applesEaten: number,
 *   difficulty: Difficulty,
 * }} GameState
 */

export const OPPOSITE = Object.freeze({
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
});

// --- Difficulty configuration ------------------------------------------------
//
// The player-facing knobs (board size, lives, forgiveness windows, speed curve)
// all live in a Difficulty config instead of being hard-coded, so the game can
// offer a real choice of stakes. Each config shades the classic Snake formula
// toward "casual" (forgiving) or "hardcore" (punishing).

/** @typedef {'casual'|'classic'|'hardcore'} DifficultyKey */

/**
 * @typedef {{
 *   key: DifficultyKey,
 *   label: string,
 *   description: string,
 *   cols: number,
 *   rows: number,
 *   lives: number,
 *   graceMs: number,        // post-crash invulnerability (ms)
 *   selfGraceMs: number,    // self-collision forgiveness window (ms)
 *   wallGraceMs: number,    // wall "press" forgiveness window (ms)
 *   startSpeed: number,     // ms per tick at the start
 *   minSpeed: number,       // fastest the snake gets
 *   speedStep: number,      // ms shaved off per speed-up
 *   speedEvery: number,     // speed up every N points
 *   maxSpeedupScore: number,// no more speed-ups past this score
 * }} Difficulty
 */

export const DIFFICULTIES = Object.freeze({
  casual: Object.freeze({
    key: 'casual',
    label: 'Casual',
    description: '3 lives, forgiving walls, room to breathe',
    cols: 20,
    rows: 20,
    lives: 3,
    graceMs: 2000,
    selfGraceMs: 200,
    wallGraceMs: 200,
    startSpeed: 150,
    minSpeed: 60,
    speedStep: 5,
    speedEvery: 5,
    maxSpeedupScore: 70,
  }),
  classic: Object.freeze({
    key: 'classic',
    label: 'Classic',
    description: 'Nokia-flavored: 3 lives, instant wall death',
    cols: 20,
    rows: 20,
    lives: 3,
    graceMs: 1500,
    selfGraceMs: 0,
    wallGraceMs: 0,
    startSpeed: 140,
    minSpeed: 60,
    speedStep: 6,
    speedEvery: 5,
    maxSpeedupScore: 80,
  }),
  hardcore: Object.freeze({
    key: 'hardcore',
    label: 'Hardcore',
    description: 'One life, no mercy, faster snake',
    cols: 24,
    rows: 24,
    lives: 1,
    graceMs: 0,
    selfGraceMs: 0,
    wallGraceMs: 0,
    startSpeed: 130,
    minSpeed: 50,
    speedStep: 5,
    speedEvery: 4,
    maxSpeedupScore: 90,
  }),
});

export const DEFAULT_DIFFICULTY = DIFFICULTIES.casual;

/** All difficulty keys, ordered for menu rendering. @type {ReadonlyArray<DifficultyKey>} */
export const DIFFICULTY_KEYS = Object.freeze(['casual', 'classic', 'hardcore']);

// Backward-compatible aliases (the tests and older callers reference these
// directly; each now reports the casual difficulty's value).
export const START_SPEED = DIFFICULTIES.casual.startSpeed; // ms per tick
export const MIN_SPEED = DIFFICULTIES.casual.minSpeed;
export const SPEED_STEP = DIFFICULTIES.casual.speedStep;
export const SPEED_EVERY = DIFFICULTIES.casual.speedEvery;
export const MAX_SPEEDUP_SCORE = DIFFICULTIES.casual.maxSpeedupScore;
export const MAX_QUEUE = 2;
export const START_LIVES = DIFFICULTIES.casual.lives;
export const GRACE_MS = DIFFICULTIES.casual.graceMs; // 2s invulnerability after losing a life
export const SELF_GRACE_MS = DIFFICULTIES.casual.selfGraceMs; // 0.2s window when touching your own body
export const WALL_GRACE_MS = DIFFICULTIES.casual.wallGraceMs; // 0.2s forgiving-edge window to steer away
// (silent — the player sees no warning; the crash just happens 0.2s late)
export const MILESTONE_EVERY = 10; // celebration every N apples
export const SPECIAL_MILESTONES = Object.freeze([25, 50, 75, 100, 125, 150]); // extra-big celebrations
export const HIGH_SCORE_KEY = 'snake.highScore';
export const MAX_HIGH_SCORE = 9_999_999;

/**
 * Create the initial game state with the snake centered and a food cell.
 * @param {DifficultyKey|Difficulty|number} [difficulty] a difficulty key,
 *   a resolvable Difficulty object, or the legacy board cols (number) for
 *   backward compatibility; defaults to DEFAULT_DIFFICULTY
 * @param {number} [rows]
 * @returns {GameState}
 */
export function createInitialState(difficulty = DEFAULT_DIFFICULTY.key, rows) {
  const config = resolveDifficulty(difficulty);
  const cols = config.cols;
  rows = rows ?? config.rows;
  const cx = Math.floor(cols / 2);
  const cy = Math.floor(rows / 2);
  const snake = [
    { x: cx, y: cy },
    { x: cx - 1, y: cy },
    { x: cx - 2, y: cy },
  ];
  /** @type {GameState} */
  const state = {
    cols,
    rows,
    snake,
    direction: 'right',
    queue: [],
    food: { x: 0, y: 0 },
    score: 0,
    speed: config.startSpeed,
    status: 'idle',
    lives: config.lives,
    graceMs: 0,
    wallGrace: 0,
    selfGrace: 0,
    milestoneTier: 0,
    applesEaten: 0,
    difficulty: config,
  };
  state.food = spawnFood(state);
  return state;
}

/**
 * Resolve a difficulty argument (key, object, or legacy numeric cols) into a
 * Difficulty config. Anything unrecognized falls back to the default so a bad
 * persisted setting never crashes the game.
 * @param {DifficultyKey|Difficulty|number} difficulty
 * @returns {Difficulty}
 */
export function resolveDifficulty(difficulty = DEFAULT_DIFFICULTY.key) {
  if (typeof difficulty === 'object' && difficulty !== null && difficulty.key) {
    return DIFFICULTIES[difficulty.key] ?? DEFAULT_DIFFICULTY;
  }
  if (typeof difficulty === 'string' && DIFFICULTIES[difficulty]) {
    return DIFFICULTIES[difficulty];
  }
  // Legacy callers passed (cols, rows) as numbers — for them keep the default
  // difficulty but honor the requested board size.
  if (typeof difficulty === 'number') {
    const config = { ...DEFAULT_DIFFICULTY, cols: difficulty };
    return Object.freeze(config);
  }
  return DEFAULT_DIFFICULTY;
}

/**
 * @param {GameState} state
 * @param {Point} p
 * @returns {boolean}
 */
export function isOnSnake(state, p) {
  return state.snake.some((seg) => seg.x === p.x && seg.y === p.y);
}

/**
 * Spawn food on a random empty cell, never on the snake.
 * Returns null when the board is completely full.
 * @param {GameState} state
 * @param {() => number} [rng] injectable RNG for deterministic tests
 * @returns {Point|null}
 */
export function spawnFood(state, rng = Math.random) {
  const empty = [];
  for (let y = 0; y < state.rows; y++) {
    for (let x = 0; x < state.cols; x++) {
      if (!isOnSnake(state, { x, y })) empty.push({ x, y });
    }
  }
  if (empty.length === 0) return null;
  return empty[Math.floor(rng() * empty.length)];
}

/**
 * Compute where the head would be after one step in the current direction.
 * @param {GameState} state
 * @returns {Point}
 */
export function nextHead(state) {
  const head = state.snake[0];
  switch (state.direction) {
    case 'up':
      return { x: head.x, y: head.y - 1 };
    case 'down':
      return { x: head.x, y: head.y + 1 };
    case 'left':
      return { x: head.x - 1, y: head.y };
    case 'right':
      return { x: head.x + 1, y: head.y };
    default:
      return { x: head.x, y: head.y };
  }
}

/**
 * @param {GameState} state
 * @param {Point} p
 * @returns {boolean}
 */
export function hitsWall(state, p) {
  return p.x < 0 || p.y < 0 || p.x >= state.cols || p.y >= state.rows;
}

/**
 * Queue a direction change. Blocks 180° reversals against both the current
 * direction and the last queued direction, and caps the queue size so rapid
 * inputs cannot cause a double-turn inside a single tick.
 * @param {GameState} state
 * @param {Direction} dir
 * @returns {GameState}
 */
export function queueDirection(state, dir) {
  if (state.status !== 'running' && state.status !== 'idle') return state;
  const last =
    state.queue.length > 0
      ? state.queue[state.queue.length - 1]
      : state.direction;
  if (dir === last || dir === OPPOSITE[last]) return state;
  const queue = state.queue.slice(-(MAX_QUEUE - 1));
  queue.push(dir);
  return { ...state, queue };
}

/**
 * Apply the oldest queued direction, if any.
 * @param {GameState} state
 * @returns {GameState}
 */
export function consumeInput(state) {
  if (state.queue.length === 0) return state;
  return {
    ...state,
    direction: state.queue[0],
    queue: state.queue.slice(1),
  };
}

/**
 * Would the head land on the snake's own body? When the head is not eating,
 * the tail vacates its cell on this same tick, so the tail cannot collide.
 * @param {GameState} state
 * @param {Point} head
 * @returns {boolean}
 */
function bodyHit(state, head) {
  const eats =
    state.food !== null && head.x === state.food.x && head.y === state.food.y;
  // When not eating, the tail vacates its cell, so it cannot cause a collision.
  const body = eats ? state.snake : state.snake.slice(0, -1);
  return body.some((seg) => seg.x === head.x && seg.y === head.y);
}

/**
 * Advance the game by one tick. Returns a new state.
 *
 * Lives: the snake starts with config.lives lives. A crash (wall after the
 * grace window, or a self-collision after its own grace window) costs one
 * life and starts an invulnerability window (config.graceMs) during which the
 * snake stays exactly where it crashed while the player steers away. Losing
 * the final life ends the game.
 *
 * Forgiving edges: when the config grants a wall window (casual), the first
 * time the head reaches a wall the snake stays pressed against it for that
 * short window before crashing — a silent moment to turn away. If the window
 * is zero (classic / hardcore) the wall is instant death.
 *
 * Self-collisions: same idea — a config.selfGraceMs window to wriggle free,
 * or instant if the config disables it.
 *
 * Growth: eating adds the new segment at the back — the head advances into
 * the food cell while the tail stays planted, so the body extends from the
 * tail.
 * @param {GameState} state
 * @returns {GameState}
 */
export function tick(state) {
  if (state.status !== 'running') return state;
  const config = state.difficulty ?? DEFAULT_DIFFICULTY;
  let next = consumeInput(state);

  // Invulnerability after losing a life: stay put and let the player steer.
  // graceMs counts down in milliseconds (decremented by the tick duration)
  // so the window is constant regardless of the current speed.
  if (next.graceMs > 0) {
    const graceMs = next.graceMs - next.speed;
    if (graceMs > 0) {
      return { ...next, graceMs, milestoneTier: 0 };
    }
    // Window expired — resume normal movement this tick.
    next = { ...next, graceMs: 0, milestoneTier: 0 };
  }

  const head = nextHead(next);
  const out = hitsWall(next, head);

  // Forgiving edges: press the wall for a short window before crashing, but
  // only when the difficulty enables it — otherwise the wall is instant death.
  if (out) {
    if (config.wallGraceMs > 0) {
      if (next.wallGrace > 0) {
        const wallGrace = next.wallGrace - next.speed;
        if (wallGrace <= 0) return crash(next);
        return { ...next, wallGrace, milestoneTier: 0 };
      }
      return { ...next, wallGrace: config.wallGraceMs, milestoneTier: 0 };
    }
    return crash(next);
  }

  // Steered away from the wall — clear any pending wall window.
  const clear = next.wallGrace > 0 ? { ...next, wallGrace: 0 } : next;

  // Touching your own body: park for a short window so the player can steer
  // away — instant collision when the difficulty disables the window.
  if (bodyHit(clear, head)) {
    if (config.selfGraceMs > 0) {
      if (clear.selfGrace > 0) {
        const selfGrace = clear.selfGrace - clear.speed;
        if (selfGrace <= 0) return crash(clear);
        return { ...clear, selfGrace, milestoneTier: 0 };
      }
      return { ...clear, selfGrace: config.selfGraceMs, milestoneTier: 0 };
    }
    return crash(clear);
  }

  // The head moved to a valid cell — clear any pending self-collision window.
  const steered = clear.selfGrace > 0 ? { ...clear, selfGrace: 0 } : clear;

  const eats =
    steered.food !== null && head.x === steered.food.x && head.y === steered.food.y;
  // Grow at the back: keep the tail so the body extends from behind.
  const snake = [head, ...steered.snake];
  let score = steered.score;
  let speed = steered.speed;
  let applesEaten = steered.applesEaten;
  let milestoneTier = 0;

  if (eats) {
    score += 1;
    applesEaten += 1;
    if (applesEaten % MILESTONE_EVERY === 0) milestoneTier = 1;
    if (SPECIAL_MILESTONES.includes(applesEaten)) milestoneTier = 2;
    if (score <= config.maxSpeedupScore && score % config.speedEvery === 0) {
      speed = Math.max(config.minSpeed, speed - config.speedStep);
    }
  } else {
    snake.pop(); // remove tail
  }

  const result = { ...steered, snake, score, speed, applesEaten, milestoneTier };
  if (eats) {
    result.food = spawnFood(result);
    if (result.food === null) return { ...result, status: 'over' }; // board full
  }
  return result;
}

/**
 * Handle a crash (wall after the grace window, or self-collision): lose a
 * life and start the invulnerability window, or end the game on the final
 * life. The snake is left exactly where it crashed.
 * @param {GameState} state
 * @returns {GameState}
 */
function crash(state) {
  const config = state.difficulty ?? DEFAULT_DIFFICULTY;
  if (state.lives > 1) {
    return {
      ...state,
      lives: state.lives - 1,
      graceMs: config.graceMs,
      wallGrace: 0,
      selfGrace: 0,
      milestoneTier: 0,
    };
  }
  return {
    ...state,
    status: 'over',
    lives: 0,
    graceMs: 0,
    wallGrace: 0,
    selfGrace: 0,
    milestoneTier: 0,
  };
}

/**
 * Load and validate the persisted high score through a storage-like adapter
 * (e.g. window.localStorage or a mock in tests). Corrupt or out-of-range
 * values degrade to 0 / the allowed maximum.
 * @param {{getItem: (key: string) => string | null}} storage
 * @returns {number}
 */
export function loadHighScore(storage) {
  try {
    const raw = storage.getItem(HIGH_SCORE_KEY);
    if (raw === null) return 0;
    const value = Number.parseInt(raw, 10);
    if (!Number.isFinite(value)) return 0;
    return clampScore(value);
  } catch {
    return 0;
  }
}

/**
 * Persist a clamped high score. Failures (quota, private mode, etc.) are
 * swallowed — the game must keep running without storage.
 * @param {{setItem: (key: string, value: string) => void}} storage
 * @param {number} value
 */
export function saveHighScore(storage, value) {
  try {
    storage.setItem(HIGH_SCORE_KEY, String(clampScore(Math.floor(value))));
  } catch {
    /* storage unavailable — non-fatal */
  }
}

/**
 * @param {number} value
 * @returns {number}
 */
function clampScore(value) {
  return Math.max(0, Math.min(MAX_HIGH_SCORE, value));
}
