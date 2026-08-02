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
 * }} GameState
 */

export const OPPOSITE = Object.freeze({
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
});

export const START_SPEED = 150; // ms per tick
export const MIN_SPEED = 60;
export const SPEED_STEP = 5; // gentler speed-up (halved) so long snakes stay playable
export const SPEED_EVERY = 5; // speed up every N points
export const MAX_SPEEDUP_SCORE = 70; // no more speed-ups past this score
export const MAX_QUEUE = 2;
export const START_LIVES = 3;
export const GRACE_MS = 2000; // 2s invulnerability after losing a life
export const SELF_GRACE_MS = 200; // 0.2s window when touching your own body
export const WALL_GRACE_MS = 200; // 0.2s forgiving-edge window to steer away
// (silent — the player sees no warning; the crash just happens 0.2s late)
export const MILESTONE_EVERY = 10; // celebration every N apples
export const SPECIAL_MILESTONES = Object.freeze([25, 50, 75, 100, 125, 150]); // extra-big celebrations
export const HIGH_SCORE_KEY = 'snake.highScore';
export const MAX_HIGH_SCORE = 9_999_999;

/**
 * Create the initial game state with the snake centered and a food cell.
 * @param {number} [cols]
 * @param {number} [rows]
 * @returns {GameState}
 */
export function createInitialState(cols = 20, rows = 20) {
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
    speed: START_SPEED,
    status: 'idle',
    lives: START_LIVES,
    graceMs: 0,
    wallGrace: 0,
    selfGrace: 0,
    milestoneTier: 0,
    applesEaten: 0,
  };
  state.food = spawnFood(state);
  return state;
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
 * Advance the game by one tick. Returns a new state.
 * @param {GameState} state
 * @returns {GameState}
 */
/**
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
 * Lives: the snake starts with START_LIVES lives. A crash (wall after the
 * grace window, or a self-collision after its own grace window) costs one
 * life and starts a 2s invulnerability window during which the snake stays
 * exactly where it crashed while the player steers away. Losing the final
 * life ends the game.
 *
 * Forgiving edges: the first time the head reaches a wall the snake stays
 * pressed against it for a short 0.2s window before crashing. The window is
 * silent and invisible — the player just gets a moment to turn away. If the
 * window expires without a turn, the crash applies.
 *
 * Self-collisions: touching your own body parks the snake for a short 0.2s
 * window (same idea as the wall) so the player gets a moment to wriggle free.
 *
 * Growth: eating adds the new segment at the back — the head advances into
 * the food cell while the tail stays planted, so the body extends from the
 * tail.
 * @param {GameState} state
 * @returns {GameState}
 */
export function tick(state) {
  if (state.status !== 'running') return state;
  let next = consumeInput(state);

  // Invulnerability after losing a life: stay put and let the player steer.
  // graceMs counts down in milliseconds (decremented by the tick duration)
  // so the window is a constant 2s regardless of the current speed.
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

  // Forgiving edges: press the wall for a short window before crashing.
  // wallGrace counts down in milliseconds (decremented by the tick duration)
  // so the window is a constant 0.2s regardless of the current speed.
  if (out) {
    if (next.wallGrace > 0) {
      const wallGrace = next.wallGrace - next.speed;
      if (wallGrace <= 0) return crash(next);
      return { ...next, wallGrace, milestoneTier: 0 };
    }
    return { ...next, wallGrace: WALL_GRACE_MS, milestoneTier: 0 };
  }

  // Steered away from the wall — clear any pending wall window.
  const clear = next.wallGrace > 0 ? { ...next, wallGrace: 0 } : next;

  // Touching your own body: park for a short 0.2s window so the player can
  // steer away; if the window expires the crash applies.
  if (bodyHit(clear, head)) {
    if (clear.selfGrace > 0) {
      const selfGrace = clear.selfGrace - clear.speed;
      if (selfGrace <= 0) return crash(clear);
      return { ...clear, selfGrace, milestoneTier: 0 };
    }
    return { ...clear, selfGrace: SELF_GRACE_MS, milestoneTier: 0 };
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
    if (score <= MAX_SPEEDUP_SCORE && score % SPEED_EVERY === 0) {
      speed = Math.max(MIN_SPEED, speed - SPEED_STEP);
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
  if (state.lives > 1) {
    return {
      ...state,
      lives: state.lives - 1,
      graceMs: GRACE_MS,
      wallGrace: 0,
      selfGrace: 0,
      milestoneTier: 0,
    };
  }
  return { ...state, status: 'over', wallGrace: 0, selfGrace: 0, milestoneTier: 0 };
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
