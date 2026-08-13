'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createInitialState,
  tick,
  queueDirection,
  spawnFood,
  hitsWall,
  loadHighScore,
  saveHighScore,
  resolveDifficulty,
  DIFFICULTIES,
  DIFFICULTY_KEYS,
  DEFAULT_DIFFICULTY,
  MAX_HIGH_SCORE,
  SPEED_STEP,
  SPEED_EVERY,
  MAX_SPEEDUP_SCORE,
  MIN_SPEED,
  START_LIVES,
  GRACE_MS,
  SELF_GRACE_MS,
  WALL_GRACE_MS,
} from './game.js';

/** Deterministic RNG for spawnFood tests. */
/** @param {number[]} values */
function rngFrom(values) {
  let i = 0;
  return () => {
    const v = values[i % values.length];
    i += 1;
    return v;
  };
}

/** Build a running state with food placed away from the snake. */
function runningState(cols = 10, rows = 10, food = { x: 9, y: 9 }) {
  const s = createInitialState(cols, rows);
  s.status = 'running';
  s.food = food;
  return s;
}

test('snake advances one cell per tick and keeps length when not eating', () => {
  const s = runningState();
  const before = s.snake[0];
  const after = tick(s);
  assert.equal(after.snake[0].x, before.x + 1);
  assert.equal(after.snake[0].y, before.y);
  assert.equal(after.snake.length, s.snake.length);
});

test('hitsWall detects all four boundaries', () => {
  const s = runningState(5, 5);
  assert.equal(hitsWall(s, { x: -1, y: 2 }), true);
  assert.equal(hitsWall(s, { x: 5, y: 2 }), true);
  assert.equal(hitsWall(s, { x: 2, y: -1 }), true);
  assert.equal(hitsWall(s, { x: 2, y: 5 }), true);
  assert.equal(hitsWall(s, { x: 0, y: 4 }), false);
});

test('wall contact presses the snake against the wall for a 0.2s window', () => {
  const s = runningState(5, 5);
  s.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
  s.direction = 'right';
  const before = s.snake;
  const after = tick(s);
  assert.equal(after.status, 'running');
  assert.deepEqual(after.snake, before); // pressed against the wall
  assert.equal(after.wallGrace, WALL_GRACE_MS);
  assert.equal(after.lives, START_LIVES); // no life lost yet
});

test('turning away during the wall window avoids the crash', () => {
  let s = runningState(5, 5);
  s.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
  s.direction = 'right';
  s = tick(s); // pressed against the wall
  assert.equal(s.wallGrace, WALL_GRACE_MS);
  s = queueDirection(s, 'down');
  s = tick(s);
  assert.equal(s.status, 'running');
  assert.equal(s.wallGrace, 0);
  assert.equal(s.snake[0].x, 4);
  assert.equal(s.snake[0].y, 3); // moved down, clear of the wall
  assert.equal(s.lives, START_LIVES);
});

test('letting the 0.2s wall window expire loses a life', () => {
  let s = runningState(5, 5);
  s.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
  s.direction = 'right';
  s = tick(s); // pressed: wallGrace = WALL_GRACE_MS (200ms)
  assert.equal(s.wallGrace, WALL_GRACE_MS);
  s = tick(s); // 300ms - 150ms per tick
  assert.ok(s.wallGrace > 0 && s.wallGrace < WALL_GRACE_MS);
  const after = tick(s); // window expired → crash
  assert.equal(after.status, 'running');
  assert.equal(after.lives, START_LIVES - 1);
  assert.equal(after.graceMs, GRACE_MS);
  assert.deepEqual(after.snake, s.snake); // still pressed where it crashed
});

test('the wall window is a fixed 0.2s regardless of speed', () => {
  // Slow game: 150ms ticks → crash after the 2nd parked tick (200ms total).
  let slow = runningState(5, 5);
  slow.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
  slow.direction = 'right';
  slow = tick(slow); // pressed
  slow = tick(slow); // 50ms left
  const slowAfter = tick(slow); // expired
  assert.equal(slowAfter.lives, START_LIVES - 1);

  // Fast game: 60ms ticks → crash after 4 parked ticks (200ms total).
  let fast = runningState(5, 5);
  fast.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
  fast.direction = 'right';
  fast.speed = MIN_SPEED;
  fast = tick(fast); // pressed
  for (let i = 0; i < 3; i++) fast = tick(fast); // 200 - 3*60 = 20ms left
  assert.ok(fast.wallGrace > 0);
  const fastAfter = tick(fast); // expired
  assert.equal(fastAfter.lives, START_LIVES - 1);
});

test('losing the final life at the wall ends the game', () => {
  let s = runningState(5, 5);
  s.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
  s.direction = 'right';
  s.lives = 1;
  s = tick(s); // pressed
  s = tick(s); // 50ms left
  const after = tick(s); // expired → crash on the final life
  assert.equal(after.status, 'over');
});

test('invulnerability keeps the snake put and prevents further loss', () => {
  let s = runningState(5, 5);
  s.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
  s.direction = 'right';
  s = tick(s); // pressed
  s = tick(s); // 150ms left
  s = tick(s); // crash → graceMs set
  assert.equal(s.lives, START_LIVES - 1);
  const parked = s.snake;
  s = queueDirection(s, 'down');
  const during = tick(s);
  assert.deepEqual(during.snake, parked); // still parked during grace
  assert.equal(during.lives, s.lives); // no further life lost
  assert.equal(during.graceMs, GRACE_MS - s.speed);
  assert.equal(during.status, 'running');
});

test('the post-crash invulnerability lasts a full 2 seconds then resumes', () => {
  let s = runningState(5, 5);
  s.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
  s.direction = 'right';
  s = tick(s); // pressed
  s = tick(s); // 150ms left
  s = tick(s); // crash
  assert.equal(s.graceMs, GRACE_MS);
  assert.equal(s.status, 'running');
  // Steer down, then wait out the whole 2s window at 150ms ticks.
  s = queueDirection(s, 'down');
  const parked = s.snake;
  for (let i = 0; i < 13; i++) {
    s = tick(s);
    assert.deepEqual(s.snake, parked, `should stay parked at tick ${i}`);
  }
  s = tick(s); // window expires → resumes moving down
  assert.equal(s.snake[0].x, 4);
  assert.equal(s.snake[0].y, 3);
  assert.equal(s.lives, START_LIVES - 1);
});

test('self-collision parks the snake for a 0.2s window to steer away', () => {
  let s = runningState(5, 5);
  s.snake = [
    { x: 2, y: 2 },
    { x: 2, y: 3 },
    { x: 1, y: 3 },
    { x: 1, y: 2 },
  ];
  s.direction = 'down'; // next head (2,3) is on the body
  s.food = { x: 0, y: 0 };
  const before = s.snake;
  s = tick(s);
  assert.equal(s.status, 'running');
  assert.equal(s.lives, START_LIVES); // no life lost yet
  assert.equal(s.selfGrace, SELF_GRACE_MS);
  assert.deepEqual(s.snake, before); // parked
  // Turn away during the window → no crash.
  s = queueDirection(s, 'right');
  s = tick(s);
  assert.equal(s.status, 'running');
  assert.equal(s.lives, START_LIVES);
  assert.equal(s.selfGrace, 0);
  assert.equal(s.snake[0].x, 3);
  assert.equal(s.snake[0].y, 2);
});

test('letting the 0.2s self-collision window expire costs a life', () => {
  let s = runningState(5, 5);
  s.snake = [
    { x: 2, y: 2 },
    { x: 2, y: 3 },
    { x: 1, y: 3 },
    { x: 1, y: 2 },
  ];
  s.direction = 'down';
  s.food = { x: 0, y: 0 };
  s = tick(s); // parked in the self-grace window
  assert.equal(s.selfGrace, SELF_GRACE_MS);
  s = tick(s); // 200 - 150 = 50ms left, still parked
  assert.equal(s.selfGrace, 50);
  const after = tick(s); // expired → crash
  assert.equal(after.status, 'running');
  assert.equal(after.lives, START_LIVES - 1);
  assert.equal(after.graceMs, GRACE_MS);
  assert.equal(after.selfGrace, 0);
});

test('self-collision with lives left costs a life after the 0.2s window', () => {
  let s = runningState(5, 5);
  s.snake = [
    { x: 2, y: 2 },
    { x: 2, y: 3 },
    { x: 1, y: 3 },
    { x: 1, y: 2 },
  ];
  s.direction = 'down';
  s.food = { x: 0, y: 0 };
  const before = s.snake;
  s = tick(s); // parked in the self-grace window
  assert.equal(s.status, 'running');
  assert.equal(s.lives, START_LIVES); // no life lost yet
  assert.equal(s.selfGrace, SELF_GRACE_MS);
  assert.deepEqual(s.snake, before);
  s = tick(s); // 50ms left
  s = tick(s); // window expired → crash
  assert.equal(s.status, 'running');
  assert.equal(s.lives, START_LIVES - 1);
  assert.equal(s.graceMs, GRACE_MS);
  assert.deepEqual(s.snake, before);
});

test('self-collision on the final life ends the game', () => {
  let s = runningState(5, 5);
  s.lives = 1;
  s.snake = [
    { x: 2, y: 2 },
    { x: 2, y: 3 },
    { x: 1, y: 3 },
    { x: 1, y: 2 },
  ];
  s.direction = 'down';
  s.food = { x: 0, y: 0 };
  s = tick(s); // parked in the 0.2s self-grace window
  assert.equal(s.status, 'running');
  assert.equal(s.selfGrace, SELF_GRACE_MS);
  s = tick(s); // 50ms left
  s = tick(s); // window expired → crash on the final life
  assert.equal(s.status, 'over');
});

test('tick does nothing when not running', () => {
  const s = createInitialState(10, 10);
  const before = s.snake[0];
  const after = tick(s);
  assert.equal(after.status, 'idle');
  assert.deepEqual(after.snake[0], before);
});

test('spawnFood always lands on an empty in-bounds cell', () => {
  const s = runningState(10, 10);
  for (let i = 0; i < 200; i++) {
    const food = spawnFood(s);
    assert.ok(food !== null);
    if (food !== null) {
      assert.ok(food.x >= 0 && food.x < s.cols);
      assert.ok(food.y >= 0 && food.y < s.rows);
      assert.equal(
        s.snake.some((seg) => seg.x === food.x && seg.y === food.y),
        false,
      );
    }
  }
});

test('spawnFood is deterministic with an injected rng', () => {
  const s = runningState(4, 4);
  const a = spawnFood(s, rngFrom([0.5]));
  const b = spawnFood(s, rngFrom([0.5]));
  assert.deepEqual(a, b);
});

test('eating food grows the snake by exactly 1 and increments score', () => {
  const s = runningState(10, 10);
  const head = s.snake[0];
  s.food = { x: head.x + 1, y: head.y };
  const after = tick(s);
  assert.equal(after.snake.length, s.snake.length + 1);
  assert.equal(after.score, 1);
});

test('eating grows the snake from the back (tail retained)', () => {
  const s = runningState(10, 10);
  const head = s.snake[0];
  const tail = s.snake[s.snake.length - 1];
  s.food = { x: head.x + 1, y: head.y };
  const after = tick(s);
  assert.equal(after.snake.length, s.snake.length + 1);
  // The head advances into the food cell.
  assert.deepEqual(after.snake[0], { x: head.x + 1, y: head.y });
  // The tail stays planted — the new segment extends from the back.
  assert.deepEqual(after.snake[after.snake.length - 1], tail);
});

test('milestone tier 1 is set on every 10th apple', () => {
  const s = runningState(10, 10);
  s.applesEaten = 9;
  const head = s.snake[0];
  s.food = { x: head.x + 1, y: head.y };
  const after = tick(s);
  assert.equal(after.applesEaten, 10);
  assert.equal(after.milestoneTier, 1);
  assert.equal(after.status, 'running');
});

test('milestone tier 2 is set on the special milestones 25, 50 and 75', () => {
  for (const n of [25, 50, 75]) {
    const s = runningState(10, 10);
    s.applesEaten = n - 1;
    const head = s.snake[0];
    s.food = { x: head.x + 1, y: head.y };
    const after = tick(s);
    assert.equal(after.applesEaten, n);
    assert.equal(after.milestoneTier, 2, `expected tier 2 at ${n} apples`);
  }
});

test('non-special tens stay at milestone tier 1', () => {
  for (const n of [20, 30, 60]) {
    const s = runningState(10, 10);
    s.applesEaten = n - 1;
    const head = s.snake[0];
    s.food = { x: head.x + 1, y: head.y };
    const after = tick(s);
    assert.equal(after.applesEaten, n);
    assert.equal(after.milestoneTier, 1, `expected tier 1 at ${n} apples`);
  }
});

test('milestone tier is 0 on ordinary eats', () => {
  const s = runningState(10, 10);
  const head = s.snake[0];
  s.food = { x: head.x + 1, y: head.y };
  const after = tick(s);
  assert.equal(after.applesEaten, 1);
  assert.equal(after.milestoneTier, 0);
});

test('milestone tier does not leak into a pressed state', () => {
  const s = runningState(5, 5);
  s.milestoneTier = 1; // simulate a stale flag
  s.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
  s.direction = 'right';
  const after = tick(s); // presses against the wall
  assert.equal(after.wallGrace, WALL_GRACE_MS);
  assert.equal(after.milestoneTier, 0);
});

test('speed increases when score crosses the threshold', () => {
  const s = runningState(10, 10);
  s.score = SPEED_EVERY - 1;
  const head = s.snake[0];
  s.food = { x: head.x + 1, y: head.y };
  const after = tick(s);
  assert.equal(after.score, SPEED_EVERY);
  assert.equal(after.speed, s.speed - SPEED_STEP);
  assert.ok(after.speed >= MIN_SPEED);
});

test('speed stops increasing after the cap score', () => {
  // Just under the cap (69 → 70) still speeds up.
  let s = runningState(10, 10);
  s.score = MAX_SPEEDUP_SCORE - 1;
  const head = s.snake[0];
  s.food = { x: head.x + 1, y: head.y };
  let after = tick(s);
  assert.equal(after.score, MAX_SPEEDUP_SCORE);
  assert.equal(after.speed, s.speed - SPEED_STEP);

  // Past the cap (74 → 75) the speed stays put.
  const t = runningState(10, 10);
  t.score = MAX_SPEEDUP_SCORE + 4;
  t.food = { x: head.x + 1, y: head.y };
  after = tick(t);
  assert.equal(after.score, MAX_SPEEDUP_SCORE + 5);
  assert.equal(after.speed, t.speed);
});

test('filling the board ends the game (win)', () => {
  const s = runningState(3, 3);
  s.snake = [
    { x: 1, y: 2 },
    { x: 0, y: 2 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 2, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 0 },
  ];
  s.direction = 'right';
  s.food = { x: 2, y: 2 };
  const after = tick(s);
  assert.equal(after.snake.length, 9);
  assert.equal(after.status, 'over');
});

test('180 degree reversal is blocked', () => {
  const s = runningState(10, 10);
  s.direction = 'right';
  const after = queueDirection(s, 'left');
  assert.deepEqual(after.queue, []);
});

test('two rapid turns apply in order', () => {
  let s = runningState(10, 10);
  s = queueDirection(s, 'up');
  s = queueDirection(s, 'left');
  assert.deepEqual(s.queue, ['up', 'left']);
  s = tick(s);
  assert.equal(s.direction, 'up');
  s = tick(s);
  assert.equal(s.direction, 'left');
});

test('opposite of a queued direction is blocked', () => {
  let s = runningState(10, 10);
  s = queueDirection(s, 'up');
  s = queueDirection(s, 'down'); // opposite of queued 'up'
  assert.deepEqual(s.queue, ['up']);
});

test('queue is capped at two pending directions', () => {
  let s = runningState(10, 10);
  s = queueDirection(s, 'up');
  s = queueDirection(s, 'left');
  s = queueDirection(s, 'down'); // valid vs 'left' but queue is full
  assert.equal(s.queue.length, 2);
});

test('loadHighScore returns 0 when nothing stored', () => {
  const storage = { getItem: () => null };
  assert.equal(loadHighScore(storage), 0);
});

test('loadHighScore parses valid values', () => {
  const storage = { getItem: () => '42' };
  assert.equal(loadHighScore(storage), 42);
});

test('loadHighScore falls back to 0 on corrupt data', () => {
  const storage = { getItem: () => 'not-a-number' };
  assert.equal(loadHighScore(storage), 0);
});

test('loadHighScore clamps out-of-range values', () => {
  const storage = { getItem: () => '999999999999' };
  assert.equal(loadHighScore(storage), MAX_HIGH_SCORE);
});

test('loadHighScore tolerates a throwing storage', () => {
  const storage = {
    getItem: () => {
      throw new Error('denied');
    },
  };
  assert.equal(loadHighScore(storage), 0);
});

test('saveHighScore clamps and persists', () => {
  /** @type {string | null} */
  let stored = null;
  const storage = {
    getItem: () => stored,
    /**
     * @param {string} key
     * @param {string} value
     */
    setItem: (key, value) => {
      stored = value;
    },
  };
  saveHighScore(storage, 1e9);
  assert.equal(stored, String(MAX_HIGH_SCORE));
  assert.equal(loadHighScore(storage), MAX_HIGH_SCORE);
});

test('saveHighScore tolerates a throwing storage', () => {
  const storage = {
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.doesNotThrow(() => saveHighScore(storage, 100));
});

// --- Difficulty configuration ------------------------------------------------

test('three difficulties exist and share the same shape', () => {
  assert.deepEqual(DIFFICULTY_KEYS, ['casual', 'classic', 'hardcore']);
  for (const key of DIFFICULTY_KEYS) {
    const d = DIFFICULTIES[key];
    assert.equal(d.key, key);
    assert.ok(typeof d.label === 'string' && d.label.length > 0);
    assert.ok(d.cols > 0 && d.rows > 0);
    assert.ok(d.lives >= 1);
    assert.ok(d.startSpeed >= d.minSpeed);
  }
});

test('hardcore is harsher: one life, no grace windows, bigger board', () => {
  const h = DIFFICULTIES.hardcore;
  assert.equal(h.lives, 1);
  assert.equal(h.graceMs, 0);
  assert.equal(h.wallGraceMs, 0);
  assert.equal(h.selfGraceMs, 0);
  assert.ok(h.cols > DIFFICULTIES.casual.cols);
});

test('resolveDifficulty handles keys, objects, legacy numbers, and garbage', () => {
  assert.equal(resolveDifficulty('hardcore'), DIFFICULTIES.hardcore);
  assert.equal(resolveDifficulty('classic'), DIFFICULTIES.classic);
  assert.equal(resolveDifficulty(DIFFICULTIES.casual), DIFFICULTIES.casual);
  // Legacy numeric cols → default difficulty with that board width.
  const legacy = resolveDifficulty(25);
  assert.equal(legacy.key, DEFAULT_DIFFICULTY.key);
  assert.equal(legacy.cols, 25);
  // Unknown input degrades to the default.
  // @ts-ignore — deliberate bad string input
  assert.equal(resolveDifficulty(/** @type {*} */ ('nonsense')), DEFAULT_DIFFICULTY);
  // @ts-ignore — deliberate bad input
  assert.equal(resolveDifficulty(null), DEFAULT_DIFFICULTY);
});

test('createInitialState respects the difficulty config', () => {
  const casual = createInitialState('casual');
  assert.equal(casual.lives, DIFFICULTIES.casual.lives);
  assert.equal(casual.cols, DIFFICULTIES.casual.cols);
  assert.equal(casual.speed, DIFFICULTIES.casual.startSpeed);

  const hard = createInitialState('hardcore');
  assert.equal(hard.lives, 1);
  assert.equal(hard.cols, DIFFICULTIES.hardcore.cols);
  assert.equal(hard.speed, DIFFICULTIES.hardcore.startSpeed);
});

test('hardcore delivers instant wall death (no grace window)', () => {
  let s = createInitialState('hardcore');
  s.status = 'running';
  // Put the head one cell from the right wall, moving right.
  const rows = s.rows;
  s.snake = [
    { x: s.cols - 1, y: Math.floor(rows / 2) },
    { x: s.cols - 2, y: Math.floor(rows / 2) },
    { x: s.cols - 3, y: Math.floor(rows / 2) },
  ];
  s.direction = 'right';
  const after = tick(s);
  assert.equal(after.status, 'over'); // single life lost instantly
  assert.equal(after.lives, 0);
});


test('classic wall death costs a life with no park window', () => {
  let s = createInitialState('classic');
  s.status = 'running';
  const rows = s.rows;
  s.snake = [
    { x: s.cols - 1, y: Math.floor(rows / 2) },
    { x: s.cols - 2, y: Math.floor(rows / 2) },
    { x: s.cols - 3, y: Math.floor(rows / 2) },
  ];
  s.direction = 'right';
  const after = tick(s);
  assert.equal(after.status, 'running'); // classic has 3 lives
  assert.equal(after.lives, DIFFICULTIES.classic.lives - 1);
  assert.equal(after.wallGrace, 0); // no forgiveness window
});

test('casual wall contact parks and grants the full grace window', () => {
  let s = createInitialState('casual');
  s.status = 'running';
  const rows = s.rows;
  s.snake = [
    { x: s.cols - 1, y: Math.floor(rows / 2) },
    { x: s.cols - 2, y: Math.floor(rows / 2) },
    { x: s.cols - 3, y: Math.floor(rows / 2) },
  ];
  s.direction = 'right';
  const after = tick(s);
  assert.equal(after.status, 'running');
  assert.equal(after.lives, DIFFICULTIES.casual.lives); // not lost yet
  assert.equal(after.wallGrace, DIFFICULTIES.casual.wallGraceMs);
});

test('hardcore self-collision is instant death', () => {
  let s = createInitialState('hardcore');
  s.status = 'running';
  s.snake = [
    { x: 2, y: 2 },
    { x: 2, y: 3 },
    { x: 1, y: 3 },
    { x: 1, y: 2 },
  ];
  s.direction = 'down'; // next head (2,3) is on the body
  s.food = { x: 0, y: 0 };
  const after = tick(s);
  assert.equal(after.status, 'over');
  assert.equal(after.selfGrace, 0);
});

test('casual self-collision parks in the grace window', () => {
  let s = createInitialState('casual');
  s.status = 'running';
  s.snake = [
    { x: 2, y: 2 },
    { x: 2, y: 3 },
    { x: 1, y: 3 },
    { x: 1, y: 2 },
  ];
  s.direction = 'down';
  s.food = { x: 0, y: 0 };
  const after = tick(s);
  assert.equal(after.status, 'running');
  assert.equal(after.lives, DIFFICULTIES.casual.lives);
  assert.equal(after.selfGrace, DIFFICULTIES.casual.selfGraceMs);
});
