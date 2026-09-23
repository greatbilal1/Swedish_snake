/**
 * Controller for the Snake game: wires pure logic, renderer, and input
 * together, runs the requestAnimationFrame loop with delta-time, and handles
 * the menu / options / results / pause / countdown flow plus settings and
 * lifetime stats persistence.
 */
'use strict';

import {
  createInitialState,
  tick,
  queueDirection,
  DIFFICULTY_KEYS,
  DIFFICULTIES,
  DEFAULT_DIFFICULTY,
} from './game.js';
import { createRenderer, FRUITS, FRUIT_EVERY, fruitIndexFor } from './renderer.js';
import { attachKeyboard, attachTouch } from './input.js';
import { createAudio } from './sound.js';
import {
  loadSettings,
  saveSettings,
  loadStats,
  saveStats,
  resetStats,
  loadLeaderboard,
  addScoreToLeaderboard,
  THEMES,
} from './settings.js';

// --- DOM refs ---------------------------------------------------------------
/** @param {string} id @returns {HTMLElement} */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const canvas = /** @type {HTMLCanvasElement} */ ($('board'));
const scoreEl = /** @type {HTMLSpanElement} */ ($('score'));
const highScoreEl = /** @type {HTMLSpanElement} */ ($('high-score'));
const livesEl = /** @type {HTMLSpanElement} */ ($('lives'));
const nextFruitEl = /** @type {HTMLSpanElement} */ ($('next-fruit'));
const pauseBtn = /** @type {HTMLButtonElement} */ ($('pause'));
const muteBtn = /** @type {HTMLButtonElement} */ ($('mute'));

const menuScreen = $('menu-screen');
const gameScreen = $('game-screen');
const optionsScreen = $('options-screen');
const resultsScreen = $('results-screen');
const howtoModal = $('howto-modal');
const pauseOverlay = $('pause-overlay');
const countdownEl = $('countdown');
const countdownNum = $('countdown-num');
const srLive = $('sr-live');

const menuBest = $('menu-best');
const menuBestDate = $('menu-best-date');
const menuHighscoresBtn = /** @type {HTMLButtonElement} */ ($('menu-highscores'));
const highscoresEl = $('highscores');
const highscoreList = $('highscore-list');
const difficultyChoices = $('difficulty-choices');
const difficultyDesc = $('difficulty-desc');
const themeChoices = $('theme-choices');
const volumeInput = /** @type {HTMLInputElement} */ ($('volume'));
const volumeLabel = $('volume-label');
const countdownInput = /** @type {HTMLInputElement} */ ($('countdown'));
const reducedMotionInput = /** @type {HTMLInputElement} */ ($('reduced-motion'));

const resultsTitle = $('results-title');
const resultsNewBest = $('results-newbest');
const resScore = $('res-score');
const resBest = $('res-best');
const resLongest = $('res-longest');
const resRank = $('results-rank');
const resStats = $('results-stats');
const resultsHighscores = $('results-highscores');
const resultsHighscoreList = $('results-highscore-list');

// --- State ------------------------------------------------------------------
const storage = window.localStorage;
const settings = loadSettings(storage);
let stats = loadStats(storage);

const renderer = createRenderer(canvas, settings.theme);
const audio = createAudio(settings.muted);
audio.setVolume(settings.volume);

let state = createInitialState(settings.difficulty);
let leaderboard = loadLeaderboard(storage);
let highScore = leaderboard.length > 0 ? leaderboard[0].score : 0;
let rafId = 0;
let lastTime = 0;
let accumulator = 0;
let gameOverAt = 0;
let yumCounter = 0; // show comic words only every few apples
let recordCelebrated = false; // celebrate beating the best score once per run
let lastRank = -1; // rank the last finished run landed on the leaderboard (-1 = no)
let reducedMotion = false;
try {
  reducedMotion = storage.getItem('snake.reducedMotion') === '1';
} catch {
  reducedMotion = false;
}

const YUMS = ['Yum!', 'Nom!', 'Mmm!', 'Sweet!', 'Crunch!'];
function yummy() {
  return YUMS[Math.floor(Math.random() * YUMS.length)];
}

// One funky funny message per 10-apple milestone (index = apples/10 - 1).
const FUNKY = [
  'TEN! Ssssmooth moves 🐍',
  'Twenty! You’re on a roll! 🎲',
  'Thirty! Getting ssserious! 😎',
  'Forty! The snake is feelin’ it 💃',
  'FIFTY! Legendary snack! 🏆',
  'Sixty! Ooh la la! 🥖',
  'Seventy! Lucky sevens! 🎰',
  'Eighty! Full speed ahead! 🚀',
  'Ninety! So close to the big one… 🤏',
  'A HUNDRED! Snake whisperer! 🐍💬',
  '110! You eat like a champion! 🥇',
  '120! Unstoppable! 🔥',
  '130! The snake is THICC 😳',
  '140! Arena legend! ⭐',
  '150+! Nobody can stop you! 👑',
];
/** @param {number} applesEaten */
function funkyFor(applesEaten) {
  const idx = Math.floor(applesEaten / 10) - 1;
  return idx >= 0 && idx < FUNKY.length ? FUNKY[idx] : FUNKY[FUNKY.length - 1];
}

/** @param {string} text */
function announce(text) {
  srLive.textContent = text;
}

// --- Screen navigation ------------------------------------------------------
/** @param {'menu'|'game'|'options'|'results'} screen @param {HTMLElement} el */
function showScreen(screen, el) {
  [menuScreen, gameScreen, optionsScreen, resultsScreen].forEach((s) =>
    s.classList.add('hidden'),
  );
  el.classList.remove('hidden');
  if (screen === 'menu') refreshMenu();
  else if (screen === 'options') refreshOptions();
  else if (screen === 'results') refreshResults();
}

function goMenu() {
  showScreen('menu', menuScreen);
  hideOverlay();
}

function goOptions() {
  showScreen('options', optionsScreen);
  hideOverlay();
}

function refreshResults() {
  const isNewBest = lastRank === 1 && state.score > 0;
  resultsTitle.textContent = isNewBest ? 'New Record!' : 'Game Over';
  resultsNewBest.classList.toggle('hidden', !isNewBest);
  resScore.textContent = String(state.score);
  resBest.textContent = String(highScore);
  resLongest.textContent = String(state.snake.length);
  if (lastRank > 0 && lastRank <= 10) {
    resRank.textContent =
      lastRank === 1 ? 'Top score! 🏆' : `#${lastRank} on the high-score board`;
  } else {
    resRank.textContent = '';
  }
  resRank.classList.toggle('hidden', !(lastRank > 0 && lastRank <= 10));
  // Lifetime stats — persisted across runs, so the results screen shows the
  // long-term picture alongside this run's score.
  resStats.textContent =
    `Lifetime: ${stats.gamesPlayed} games · ${stats.totalApples} apples · ` +
    `longest snake ${stats.bestSnake}`;
  // Show the top-10 leaderboard with dates after the run.
  if (leaderboard && leaderboard.length > 0) {
    resultsHighscores.classList.remove('hidden');
    buildLeaderboardList(resultsHighscoreList, leaderboard);
  } else {
    resultsHighscores.classList.add('hidden');
    resultsHighscoreList.innerHTML = '';
  }
}

function goResults() {
  showScreen('results', resultsScreen);
  hideOverlay();
  announce(`Game over. You scored ${state.score} points.`);
}

// --- Settings bindings ------------------------------------------------------
function refreshMenu() {
  menuBest.textContent = String(highScore);
  menuBestDate.textContent = highScore > 0 && leaderboard.length > 0
    ? leaderboard[0].date || ''
    : '';
  // The high-score list stays hidden until the player clicks "High scores".
  highscoresEl.classList.add('hidden');
  renderLeaderboard();
}

/** Build a top-10 high-score list into a given <ol>.
 * @param {HTMLElement} listEl
 * @param {import('./settings.js').ScoreEntry[]} entries
 */
function buildLeaderboardList(listEl, entries) {
  const frag = document.createDocumentFragment();
  for (const entry of entries) {
    const li = document.createElement('li');
    const score = document.createElement('span');
    score.className = 'hs-score';
    score.textContent = String(entry.score);
    const date = document.createElement('span');
    date.className = 'hs-date';
    date.textContent = entry.date || '';
    li.appendChild(score);
    li.appendChild(date);
    frag.appendChild(li);
  }
  listEl.innerHTML = '';
  listEl.appendChild(frag);
}

/** Build the top-10 high-score list on the menu. Show/hide based on entries. */
function renderLeaderboard() {
  if (!leaderboard || leaderboard.length === 0) {
    highscoresEl.classList.add('hidden');
    highscoreList.innerHTML = '';
    return;
  }
  buildLeaderboardList(highscoreList, leaderboard);
}

/** Toggle the high-score list on the menu when "High scores" is clicked. */
function toggleMenuHighscores() {
  if (!leaderboard || leaderboard.length === 0) {
    announce('No high scores yet.');
    return;
  }
  const willShow = highscoresEl.classList.contains('hidden');
  highscoresEl.classList.toggle('hidden', !willShow);
  announce(willShow ? 'Showing high scores.' : 'Hidden high scores.');
}

function refreshOptions() {
  // Difficulty buttons.
  difficultyChoices.innerHTML = '';
  for (const key of DIFFICULTY_KEYS) {
    const d = DIFFICULTIES[key];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'opt-choice';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(settings.difficulty === key));
    btn.textContent = d.label;
    btn.addEventListener('click', () => {
      settings.difficulty = key;
      saveSettings(storage, settings);
      refreshOptions();
      announce(`${d.label} difficulty selected. ${d.description}`);
    });
    difficultyChoices.appendChild(btn);
  }
  difficultyDesc.textContent = DIFFICULTIES[settings.difficulty].description;

  // Theme buttons.
  themeChoices.innerHTML = '';
  for (const t of THEMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'opt-choice';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(settings.theme === t.key));
    btn.textContent = t.label;
    btn.addEventListener('click', () => {
      settings.theme = t.key;
      saveSettings(storage, settings);
      renderer.setTheme(t.key);
      refreshOptions();
      announce(`${t.label} snake color selected.`);
    });
    themeChoices.appendChild(btn);
  }

  volumeInput.value = String(Math.round(settings.volume * 100));
  volumeLabel.textContent = `${Math.round(settings.volume * 100)}%`;
  countdownInput.checked = settings.countdown;
  reducedMotionInput.checked = reducedMotion;
}

function bindSettingsInputs() {
  volumeInput.addEventListener('input', () => {
    const v = Number(volumeInput.value) / 100;
    settings.volume = v;
    audio.setVolume(v);
    saveSettings(storage, settings);
    volumeLabel.textContent = `${volumeInput.value}%`;
  });
  countdownInput.addEventListener('change', () => {
    settings.countdown = countdownInput.checked;
    saveSettings(storage, settings);
  });
  reducedMotionInput.addEventListener('change', () => {
    reducedMotion = reducedMotionInput.checked;
    document.body.classList.toggle('reduced-motion', reducedMotion);
    saveReducedMotion();
  });
  $('options-done').addEventListener('click', goMenu);
  $('options-reset').addEventListener('click', () => {
    resetStats(storage);
    stats = loadStats(storage);
    leaderboard = loadLeaderboard(storage);
    highScore = 0;
    refreshMenu();
    announce('Stats and high scores reset.');
  });
}

function saveReducedMotion() {
  try {
    storage.setItem('snake.reducedMotion', reducedMotion ? '1' : '0');
  } catch {
    /* non-fatal */
  }
}

// --- Rendering --------------------------------------------------------------
function render() {
  const prevText = scoreEl.textContent;
  renderer.draw(state);
  const scoreText = String(state.score);
  if (scoreText !== prevText && state.status === 'running') {
    scoreEl.classList.remove('pop');
    void scoreEl.offsetWidth; // restart the pop animation
    scoreEl.classList.add('pop');
  }
  scoreEl.textContent = scoreText;
  highScoreEl.textContent = String(Math.max(highScore, state.score));
  // On your final life the hearts drop to 0 — no more grace, last chance.
  const config = state.difficulty ?? DEFAULT_DIFFICULTY;
  const shownLives = state.lives === 1 ? 0 : state.lives;
  livesEl.textContent =
    '♥'.repeat(shownLives) + '♡'.repeat(config.lives - shownLives);
  // Show the upcoming fruit and how many apples until it appears.
  const nextIdx = (fruitIndexFor(state.applesEaten) + 1) % FRUITS.length;
  const left = FRUIT_EVERY - (state.applesEaten % FRUIT_EVERY);
  nextFruitEl.textContent = `${FRUITS[nextIdx].emoji} · ${left}`;
}

function hideOverlay() {
  pauseOverlay.classList.add('hidden');
}

function showPause() {
  if (state.status !== 'running') return;
  cancelAnimationFrame(rafId);
  state = { ...state, status: 'paused' };
  pauseBtn.textContent = 'Resume';
  pauseOverlay.classList.remove('hidden');
  announce('Game paused.');
}

function resume() {
  if (state.status !== 'paused') return;
  state = { ...state, status: 'running' };
  hideOverlay();
  pauseBtn.textContent = 'Pause';
  pauseBtn.blur();
  lockMovement();
  lastTime = performance.now();
  rafId = requestAnimationFrame(loop);
  announce('Game resumed.');
}

// --- Game lifecycle ---------------------------------------------------------
function gameOver() {
  // Death animation: the loop keeps drawing briefly so the head pops off
  // and the screen shake settles, then it stops on its own.
  renderer.shake(14);
  renderer.faceDead();
  if (state.snake.length > 0) {
    renderer.headPop(state.snake[0].x, state.snake[0].y, state.direction);
    renderer.floatText('Game Over!', state.snake[0].x, state.snake[0].y, '#f87171', 1.4);
  }
  audio.play('gameover');
  // Top-10 leaderboard: add today's run with a date, then refresh the best.
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  lastRank = addScoreToLeaderboard(storage, state.score, today);
  leaderboard = loadLeaderboard(storage);
  highScore = leaderboard.length > 0 ? leaderboard[0].score : 0;
  // Lifetime stats: apples eaten + longest snake this run.
  stats.totalApples += state.applesEaten;
  stats.gamesPlayed += 1;
  stats.bestSnake = Math.max(stats.bestSnake, state.snake.length);
  saveStats(storage, stats);

  state = { ...state, status: 'over' };
  gameOverAt = performance.now();
  render();

  // Show the results screen after a beat (so the death animation reads). If
  // the player already pressed a key to start again, skip the stale overlay.
  setTimeout(() => {
    if (state.status === 'over') goResults();
  }, 900);
}

function startCountdown() {
  if (state.status !== 'idle' && state.status !== 'over') return;
  cancelAnimationFrame(rafId);
  rafId = 0;
  renderer.reset();
  state = { ...createInitialState(settings.difficulty), status: 'idle' };
  yumCounter = 0;
  recordCelebrated = false;
  render();

  if (!settings.countdown) {
    beginMoving();
    return;
  }

  showScreen('game', gameScreen);
  pauseBtn.textContent = 'Pause';
  countdownEl.classList.remove('hidden');
  let n = 3;
  const tickDown = () => {
    countdownNum.textContent = String(n);
    if (n === 0) {
      countdownEl.classList.add('hidden');
      beginMoving();
      return;
    }
    audio.play('eat');
    n -= 1;
    setTimeout(tickDown, 700);
  };
  tickDown();
}

function beginMoving() {
  if (state.status !== 'idle') return;
  state = { ...state, status: 'running' };
  lockMovement();
  lastTime = performance.now();
  accumulator = 0;
  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(loop);
}

function restart() {
  state = createInitialState(settings.difficulty);
  renderer.reset();
  render();
  hideOverlay();
  pauseBtn.textContent = 'Pause';
  startCountdown();
}

function quitToMenu() {
  cancelAnimationFrame(rafId);
  rafId = 0;
  renderer.reset();
  state = createInitialState(settings.difficulty);
  hideOverlay();
  pauseBtn.textContent = 'Pause';
  goMenu();
}

// --- Game loop --------------------------------------------------------------
/** @param {DOMHighResTimeStamp} now */
function loop(now) {
  const delta = now - lastTime;
  lastTime = now;
  accumulator += Math.min(delta, 250); // clamp tab-switch gaps

  if (state.status === 'running') {
    while (accumulator >= state.speed) {
      accumulator -= state.speed;
      const prevLives = state.lives;
      const prevScore = state.score;
      const eatenAt = state.food;
      state = tick(state);
      if (state.status === 'over') {
        gameOver();
        break; // stop ticking, keep drawing the death animation
      }
      if (state.lives < prevLives) {
        // Lost a life: the head pops off, the snake stays put and is briefly
        // invulnerable while the player steers away.
        audio.play('crash');
        renderer.shake(10);
        renderer.faceDead();
        if (state.snake.length > 0) {
          renderer.headPop(state.snake[0].x, state.snake[0].y, state.direction);
          renderer.floatText('Ouch!', state.snake[0].x, state.snake[0].y, '#f87171', 1);
        }
      }
      if (state.score > prevScore) {
        audio.play('eat');
        renderer.faceHappy();
        if (eatenAt !== null) {
          renderer.burst(eatenAt.x, eatenAt.y);
          // Comic words are occasional (every ~3rd apple) and never during a
          // milestone celebration, so they stay fun instead of noisy.
          yumCounter += 1;
          if (state.milestoneTier === 0 && yumCounter % 3 === 0) {
            renderer.floatText(yummy(), eatenAt.x, eatenAt.y, '#fbbf24', 0.8);
          }
          // Random reminder of how many apples until the next fruit type.
          if (
            state.milestoneTier === 0 &&
            state.applesEaten % FRUIT_EVERY !== 0 &&
            Math.random() < 0.3
          ) {
            const left = FRUIT_EVERY - (state.applesEaten % FRUIT_EVERY);
            const nextIdx = (fruitIndexFor(state.applesEaten) + 1) % FRUITS.length;
            renderer.floatText(
              `${left} more for ${FRUITS[nextIdx].emoji}!`,
              eatenAt.x, eatenAt.y, '#f472b6', 0.75, 0.6,
            );
          }
        }
        // Beating your personal best: one big celebration per run.
        if (!recordCelebrated && highScore > 0 && state.score > highScore) {
          recordCelebrated = true;
          audio.play('highscore');
          renderer.celebrate(2);
          if (state.snake.length > 0) {
            renderer.floatText('NEW BEST!', state.snake[0].x, state.snake[0].y, '#fbbf24', 2);
            renderer.floatText('You’re a record breaker! 🏆', state.snake[0].x, state.snake[0].y, '#f472b6', 1.1, 1.1);
          }
        }
        if (state.milestoneTier >= 1) {
          const head = state.snake[0];
          const funny = funkyFor(state.applesEaten);
          if (state.milestoneTier === 2) {
            // Big celebration at 25 / 50 / 75 …
            audio.play('celebrateBig');
            renderer.celebrate(2);
            renderer.floatText(`${state.applesEaten}!`, head.x, head.y, '#fbbf24', 2);
            renderer.floatText(funny, head.x, head.y, '#f472b6', 1.2, 1.1);
          } else {
            // Regular celebration every 10 apples + a funky funny message.
            audio.play('celebrate');
            renderer.celebrate(1);
            renderer.floatText(`${state.applesEaten}!`, head.x, head.y, '#fbbf24', 1.2);
            renderer.floatText(funny, head.x, head.y, '#38bdf8', 1, 0.9);
          }
        }
      }
    }
  }

  render();
  if (state.status === 'over' && now - gameOverAt >= 1500) {
    cancelAnimationFrame(rafId);
    rafId = 0;
    return;
  }
  rafId = requestAnimationFrame(loop);
}

// Reduced-motion: suppress the heavy screen effects (no confetti bursts, no
// screen shake) while keeping the core board readable.
if (reducedMotion) {
  document.body.classList.add('reduced-motion');
  renderer.celebrate = () => {};
  renderer.burst = () => {};
  renderer.shake = () => {};
  renderer.floatText = () => {};
}

/** @param {import('./game.js').Direction} dir */
function onDirection(dir) {
  if (state.status === 'over') {
    // A key press after game over starts a fresh run.
    startCountdown();
    return;
  }
  if (state.status === 'idle') {
    startCountdown();
    return;
  }
  if (state.status === 'paused') {
    resume();
    return;
  }
  state = queueDirection(state, dir);
}

function onPause() {
  if (state.status === 'running') showPause();
  else if (state.status === 'paused') resume();
}

// --- Input wiring -----------------------------------------------------------
const kb = attachKeyboard({ onDirection, onPause });
const touch = attachTouch(canvas, { onDirection, onPause });
function lockMovement() {
  kb.lockMovement();
  touch.lockMovement();
}

document.querySelectorAll('[data-dir]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dir = btn.getAttribute('data-dir');
    if (dir !== null) {
      onDirection(/** @type {import('./game.js').Direction} */ (dir));
    }
  });
});

// --- Buttons ----------------------------------------------------------------
$('menu-play').addEventListener('click', startCountdown);
$('menu-howto').addEventListener('click', () => howtoModal.classList.remove('hidden'));
$('howto-close').addEventListener('click', () => howtoModal.classList.add('hidden'));
howtoModal.addEventListener('click', (e) => {
  if (e.target === howtoModal) howtoModal.classList.add('hidden');
});
$('menu-options').addEventListener('click', goOptions);
$('menu-highscores').addEventListener('click', toggleMenuHighscores);

$('pause').addEventListener('click', () => {
  if (state.status === 'running') showPause();
  else if (state.status === 'paused') resume();
});

$('pause-resume').addEventListener('click', resume);
$('pause-restart').addEventListener('click', () => {
  hideOverlay();
  restart();
});
$('pause-quit').addEventListener('click', quitToMenu);

$('results-again').addEventListener('click', startCountdown);
$('results-menu').addEventListener('click', goMenu);

muteBtn.addEventListener('click', () => {
  audio.setMuted(!audio.muted);
  settings.muted = audio.muted;
  saveSettings(storage, settings);
  muteBtn.textContent = audio.muted ? '🔇' : '🔊';
});

muteBtn.textContent = audio.muted ? '🔇' : '🔊';

// Keyboard navigation on menus (Enter / Esc).
window.addEventListener('keydown', (e) => {
  if (howtoModal.classList.contains('hidden') === false) {
    if (e.code === 'Enter' || e.code === 'Escape') {
      e.preventDefault();
      howtoModal.classList.add('hidden');
    }
    return;
  }
  if (!gameScreen.classList.contains('hidden')) return; // in-game keys handled above
  if (e.code === 'Enter' || e.code === 'Space') {
    if (!resultsScreen.classList.contains('hidden')) {
      e.preventDefault();
      startCountdown();
    } else if (!menuScreen.classList.contains('hidden')) {
      e.preventDefault();
      startCountdown();
    }
  } else if (e.code === 'Escape') {
    if (!resultsScreen.classList.contains('hidden')) {
      goMenu();
    } else if (!optionsScreen.classList.contains('hidden')) {
      goMenu();
    }
  }
});

bindSettingsInputs();
goMenu();
render();
