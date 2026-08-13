/**
 * Centralized, validated persistence for player settings and lifetime stats.
 * Every read degrades gracefully (corrupt / missing / out-of-range values fall
 * back to sane defaults) and every write is clamped, so the game never breaks
 * on a broken localStorage value. Mirrors the high-score pattern in game.js.
 */
'use strict';

import { DIFFICULTY_KEYS, DEFAULT_DIFFICULTY } from './game.js';

const SETTINGS_KEY = 'snake.settings';
const STATS_KEY = 'snake.stats';

/**
 * @typedef {{
 *   difficulty: import('./game.js').DifficultyKey,
 *   muted: boolean,
 *   volume: number,
 *   theme: string,
 *   countdown: boolean,
 * }} Settings
 */

/**
 * @typedef {{
 *   gamesPlayed: number,
 *   totalApples: number,
 *   bestSnake: number,
 * }} Stats
 */

/** Snake color themes: palette keys for the renderer. @type {ReadonlyArray<{key: string, label: string}>} */
export const THEMES = Object.freeze([
  { key: 'emerald', label: 'Emerald' },
  { key: 'ocean', label: 'Ocean' },
  { key: 'candy', label: 'Candy' },
  { key: 'gold', label: 'Gold' },
  { key: 'royal', label: 'Royal' },
]);

const DEFAULT_SETTINGS = Object.freeze({
  difficulty: DEFAULT_DIFFICULTY.key,
  muted: false,
  volume: 1,
  theme: 'emerald',
  countdown: true,
});

/**
 * @returns {Settings}
 */
export function defaultSettings() {
  return { ...DEFAULT_SETTINGS };
}

/**
 * Load and validate the persisted settings object.
 * @param {{getItem: (key: string) => string | null}} storage
 * @returns {Settings}
 */
export function loadSettings(storage) {
  const out = defaultSettings();
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      if (DIFFICULTY_KEYS.includes(parsed.difficulty)) out.difficulty = parsed.difficulty;
      if (typeof parsed.muted === 'boolean') out.muted = parsed.muted;
      const v = Number(parsed.volume);
      if (Number.isFinite(v)) out.volume = Math.max(0, Math.min(1, v));
      if (THEMES.some((t) => t.key === parsed.theme)) out.theme = parsed.theme;
      if (typeof parsed.countdown === 'boolean') out.countdown = parsed.countdown;
    }
  } catch {
    /* corrupt settings — fall back to defaults */
  }
  return out;
}

/**
 * Persist validated settings. Failures are swallowed — the game keeps running.
 * @param {{setItem: (key: string, value: string) => void}} storage
 * @param {Settings} settings
 */
export function saveSettings(storage, settings) {
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable — non-fatal */
  }
}

/**
 * Load lifetime stats (games played, apples eaten, longest snake).
 * @param {{getItem: (key: string) => string | null}} storage
 * @returns {Stats}
 */
export function loadStats(storage) {
  const out = { gamesPlayed: 0, totalApples: 0, bestSnake: 0 };
  try {
    const raw = storage.getItem(STATS_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      out.gamesPlayed = cleanInt(parsed.gamesPlayed);
      out.totalApples = cleanInt(parsed.totalApples);
      out.bestSnake = cleanInt(parsed.bestSnake);
    }
  } catch {
    /* corrupt stats — fall back to zeros */
  }
  return out;
}

/**
 * Persist lifetime stats.
 * @param {{setItem: (key: string, value: string) => void}} storage
 * @param {Stats} stats
 */
export function saveStats(storage, stats) {
  try {
    storage.setItem(
      STATS_KEY,
      JSON.stringify({
        gamesPlayed: cleanInt(stats.gamesPlayed),
        totalApples: cleanInt(stats.totalApples),
        bestSnake: cleanInt(stats.bestSnake),
      }),
    );
  } catch {
    /* storage unavailable — non-fatal */
  }
}

/**
 * Reset lifetime stats back to zero.
 * @param {{removeItem: (key: string) => void}} storage
 */
export function resetStats(storage) {
  try {
    storage.removeItem(STATS_KEY);
    storage.removeItem(LEADERBOARD_KEY);
  } catch {
    /* non-fatal */
  }
}

// --- Top-10 leaderboard ------------------------------------------------------

const LEADERBOARD_KEY = 'snake.leaderboard';
const MAX_ENTRIES = 10;

/**
 * @typedef {{score: number, date: string}} ScoreEntry
 */

/**
 * Load the top-10 leaderboard, sorted by score descending. Corrupt entries are
 * dropped; the list is capped at MAX_ENTRIES.
 * @param {{getItem: (key: string) => string | null}} storage
 * @returns {ScoreEntry[]}
 */
export function loadLeaderboard(storage) {
  /** @type {ScoreEntry[]} */
  const out = [];
  try {
    const raw = storage.getItem(LEADERBOARD_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return out;
    for (const e of parsed) {
      if (e && typeof e === 'object') {
        const score = parseInt(e.score, 10);
        const date = typeof e.date === 'string' ? e.date : '';
        if (Number.isFinite(score) && score > 0) {
          out.push({ score, date });
        }
      }
    }
  } catch {
    /* corrupt leaderboard — start empty */
  }
  out.sort((a, b) => b.score - a.score || (a.date < b.date ? -1 : 1));
  return out.slice(0, MAX_ENTRIES);
}

/**
 * Persist a top-10 leaderboard.
 * @param {{setItem: (key: string, value: string) => void}} storage
 * @param {ScoreEntry[]} entries
 */
export function saveLeaderboard(storage, entries) {
  try {
    const clean = entries
      .filter((e) => e && Number.isFinite(e.score) && e.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_ENTRIES);
    storage.setItem(LEADERBOARD_KEY, JSON.stringify(clean));
  } catch {
    /* storage unavailable — non-fatal */
  }
}

/**
 * Add a score to the top-10 leaderboard and return its rank (1-based), or -1
 * if it didn't crack the top 10. The leaderboard is updated in place (sorted,
 * capped) and persisted.
 * @param {{getItem: (key: string) => string | null, setItem: (key: string, value: string) => void}} storage
 * @param {number} score
 * @param {string} date ISO date string (YYYY-MM-DD)
 * @returns {number} rank of the new entry, or -1
 */
export function addScoreToLeaderboard(storage, score, date) {
  if (!(Number.isFinite(score) && score > 0)) return -1;
  const board = loadLeaderboard(storage);
  const entry = { score, date: date || '' };
  board.push(entry);
  board.sort((a, b) => b.score - a.score || (a.date < b.date ? -1 : 1));
  const trimmed = board.slice(0, MAX_ENTRIES);
  const rank = trimmed.indexOf(entry) + 1;
  saveLeaderboard(storage, trimmed);
  return rank > 0 && rank <= MAX_ENTRIES ? rank : -1;
}

/**
 * @param {*} n
 * @returns {number}
 */
function cleanInt(n) {
  const v = parseInt(n, 10);
  return Number.isFinite(v) && v > 0 ? v : 0;
}
