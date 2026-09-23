'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  defaultSettings,
  loadSettings,
  saveSettings,
  loadStats,
  saveStats,
  resetStats,
  loadLeaderboard,
  saveLeaderboard,
  addScoreToLeaderboard,
  THEMES,
} from './settings.js';

/**
 * In-memory localStorage stand-in. `fail` makes every access throw, which is
 * how private-mode / quota-exceeded browsers behave.
 * @param {Record<string, string>} [initial]
 * @param {{fail?: boolean}} [opts]
 */
function memoryStorage(initial = {}, opts = {}) {
  /** @type {Record<string, string>} */
  const data = { ...initial };
  const boom = () => {
    throw new Error('storage denied');
  };
  return {
    data,
    /** @param {string} key */
    getItem: (key) => (opts.fail ? boom() : key in data ? data[key] : null),
    /** @param {string} key @param {string} value */
    setItem: (key, value) => {
      if (opts.fail) boom();
      data[key] = String(value);
    },
    /** @param {string} key */
    removeItem: (key) => {
      if (opts.fail) boom();
      delete data[key];
    },
  };
}

// --- Settings ----------------------------------------------------------------

test('defaultSettings returns a fresh, valid object each call', () => {
  const a = defaultSettings();
  const b = defaultSettings();
  assert.notEqual(a, b); // callers may mutate their copy safely
  assert.deepEqual(a, b);
  assert.equal(a.difficulty, 'casual');
  assert.equal(a.muted, false);
  assert.equal(a.volume, 1);
  assert.equal(a.theme, 'emerald');
  assert.equal(a.countdown, true);
});

test('loadSettings returns defaults when nothing is stored', () => {
  assert.deepEqual(loadSettings(memoryStorage()), defaultSettings());
});

test('loadSettings round-trips a saved settings object', () => {
  const storage = memoryStorage();
  /** @type {import('./settings.js').Settings} */
  const settings = {
    difficulty: 'hardcore',
    muted: true,
    volume: 0.35,
    theme: 'royal',
    countdown: false,
  };
  saveSettings(storage, settings);
  assert.deepEqual(loadSettings(storage), settings);
});

test('loadSettings drops unknown difficulty and theme values', () => {
  const storage = memoryStorage({
    'snake.settings': JSON.stringify({
      difficulty: 'impossible',
      theme: 'neon',
      muted: true,
    }),
  });
  const loaded = loadSettings(storage);
  assert.equal(loaded.difficulty, 'casual'); // fell back to the default
  assert.equal(loaded.theme, 'emerald');
  assert.equal(loaded.muted, true); // valid fields still survive
});

test('loadSettings clamps volume into 0..1 and ignores non-numbers', () => {
  const high = memoryStorage({
    'snake.settings': JSON.stringify({ volume: 42 }),
  });
  assert.equal(loadSettings(high).volume, 1);

  const low = memoryStorage({
    'snake.settings': JSON.stringify({ volume: -3 }),
  });
  assert.equal(loadSettings(low).volume, 0);

  const junk = memoryStorage({
    'snake.settings': JSON.stringify({ volume: 'loud' }),
  });
  assert.equal(loadSettings(junk).volume, 1); // default kept
});

test('loadSettings survives corrupt JSON and a throwing storage', () => {
  const corrupt = memoryStorage({ 'snake.settings': '{not json' });
  assert.deepEqual(loadSettings(corrupt), defaultSettings());
  assert.deepEqual(loadSettings(memoryStorage({}, { fail: true })), defaultSettings());
});

test('saveSettings tolerates a throwing storage', () => {
  assert.doesNotThrow(() =>
    saveSettings(memoryStorage({}, { fail: true }), defaultSettings()),
  );
});

test('every THEMES key is a non-empty unique string', () => {
  const keys = THEMES.map((t) => t.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const t of THEMES) {
    assert.ok(typeof t.key === 'string' && t.key.length > 0);
    assert.ok(typeof t.label === 'string' && t.label.length > 0);
  }
});

// --- Lifetime stats ----------------------------------------------------------

test('loadStats returns zeros when nothing is stored', () => {
  assert.deepEqual(loadStats(memoryStorage()), {
    gamesPlayed: 0,
    totalApples: 0,
    bestSnake: 0,
  });
});

test('saveStats round-trips and sanitizes negative / junk counters', () => {
  const storage = memoryStorage();
  saveStats(storage, { gamesPlayed: 7, totalApples: 120, bestSnake: 34 });
  assert.deepEqual(loadStats(storage), {
    gamesPlayed: 7,
    totalApples: 120,
    bestSnake: 34,
  });

  // @ts-expect-error — deliberately invalid counters to prove sanitization
  saveStats(storage, { gamesPlayed: -5, totalApples: 'x', bestSnake: 2.9 });
  assert.deepEqual(loadStats(storage), {
    gamesPlayed: 0,
    totalApples: 0,
    bestSnake: 2, // parseInt truncates
  });
});

test('loadStats survives corrupt JSON and a throwing storage', () => {
  const corrupt = memoryStorage({ 'snake.stats': 'nope' });
  assert.deepEqual(loadStats(corrupt), {
    gamesPlayed: 0,
    totalApples: 0,
    bestSnake: 0,
  });
  assert.deepEqual(loadStats(memoryStorage({}, { fail: true })), {
    gamesPlayed: 0,
    totalApples: 0,
    bestSnake: 0,
  });
});

test('resetStats clears both the stats and the leaderboard', () => {
  const storage = memoryStorage();
  saveStats(storage, { gamesPlayed: 3, totalApples: 9, bestSnake: 5 });
  addScoreToLeaderboard(storage, 12, '2026-01-01');
  resetStats(storage);
  assert.deepEqual(loadStats(storage), {
    gamesPlayed: 0,
    totalApples: 0,
    bestSnake: 0,
  });
  assert.deepEqual(loadLeaderboard(storage), []);
});

test('resetStats tolerates a throwing storage', () => {
  assert.doesNotThrow(() => resetStats(memoryStorage({}, { fail: true })));
});

// --- Leaderboard -------------------------------------------------------------

test('loadLeaderboard returns an empty list when nothing is stored', () => {
  assert.deepEqual(loadLeaderboard(memoryStorage()), []);
});

test('loadLeaderboard sorts by score descending and caps at 10', () => {
  const entries = Array.from({ length: 14 }, (_, i) => ({
    score: i + 1,
    date: '2026-01-01',
  }));
  const storage = memoryStorage({
    'snake.leaderboard': JSON.stringify(entries),
  });
  const board = loadLeaderboard(storage);
  assert.equal(board.length, 10);
  assert.equal(board[0].score, 14);
  assert.equal(board[9].score, 5);
});

test('loadLeaderboard drops corrupt entries and non-array payloads', () => {
  const storage = memoryStorage({
    'snake.leaderboard': JSON.stringify([
      { score: 10, date: '2026-01-01' },
      { score: 'abc', date: '2026-01-02' }, // unparseable score
      { score: 0, date: '2026-01-03' }, // zero is not a score
      { score: -4, date: '2026-01-04' },
      null,
      'nonsense',
      { score: 5 }, // missing date → empty string
    ]),
  });
  const board = loadLeaderboard(storage);
  assert.equal(board.length, 2);
  assert.deepEqual(board[0], { score: 10, date: '2026-01-01' });
  assert.deepEqual(board[1], { score: 5, date: '' });

  const notArray = memoryStorage({ 'snake.leaderboard': '{"score":1}' });
  assert.deepEqual(loadLeaderboard(notArray), []);
});

test('loadLeaderboard survives corrupt JSON and a throwing storage', () => {
  assert.deepEqual(loadLeaderboard(memoryStorage({ 'snake.leaderboard': '[' })), []);
  assert.deepEqual(loadLeaderboard(memoryStorage({}, { fail: true })), []);
});

test('saveLeaderboard filters junk, sorts, and caps at 10', () => {
  const storage = memoryStorage();
  saveLeaderboard(storage, [
    { score: 3, date: 'a' },
    { score: 99, date: 'b' },
    { score: 0, date: 'c' },
    { score: 42, date: 'd' },
  ]);
  const board = loadLeaderboard(storage);
  assert.deepEqual(
    board.map((e) => e.score),
    [99, 42, 3],
  );
});

test('addScoreToLeaderboard returns the 1-based rank of a new entry', () => {
  const storage = memoryStorage();
  assert.equal(addScoreToLeaderboard(storage, 10, '2026-01-01'), 1);
  assert.equal(addScoreToLeaderboard(storage, 30, '2026-01-02'), 1);
  assert.equal(addScoreToLeaderboard(storage, 20, '2026-01-03'), 2);
  assert.deepEqual(
    loadLeaderboard(storage).map((e) => e.score),
    [30, 20, 10],
  );
});

test('addScoreToLeaderboard rejects non-positive and non-finite scores', () => {
  const storage = memoryStorage();
  assert.equal(addScoreToLeaderboard(storage, 0, '2026-01-01'), -1);
  assert.equal(addScoreToLeaderboard(storage, -5, '2026-01-01'), -1);
  assert.equal(addScoreToLeaderboard(storage, NaN, '2026-01-01'), -1);
  assert.deepEqual(loadLeaderboard(storage), []);
});

test('addScoreToLeaderboard returns -1 when the score misses the top 10', () => {
  const storage = memoryStorage();
  for (let i = 1; i <= 10; i++) {
    addScoreToLeaderboard(storage, i * 10, '2026-01-01');
  }
  assert.equal(addScoreToLeaderboard(storage, 5, '2026-01-02'), -1);
  assert.equal(loadLeaderboard(storage).length, 10);
});

test('addScoreToLeaderboard tolerates a throwing storage', () => {
  // The write fails silently, but the rank is still computed from the
  // (empty) board — the game must never break because storage is unavailable.
  assert.equal(addScoreToLeaderboard(memoryStorage({}, { fail: true }), 10, 'x'), 1);
});
