/**
 * Controller for the Snake game: wires pure logic, renderer, and input
 * together, runs the requestAnimationFrame loop with delta-time, and handles
 * start / pause / restart / high-score flow.
 */
'use strict';

import {
  createInitialState,
  tick,
  queueDirection,
  loadHighScore,
  saveHighScore,
  START_LIVES,
} from './game.js';
import { createRenderer, FRUITS, FRUIT_EVERY, fruitIndexFor } from './renderer.js';
import { attachKeyboard, attachTouch } from './input.js';
import { createAudio } from './sound.js';

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('board'));
const scoreEl = /** @type {HTMLSpanElement} */ (document.getElementById('score'));
const highScoreEl = /** @type {HTMLSpanElement} */ (document.getElementById('high-score'));
const overlay = /** @type {HTMLDivElement} */ (document.getElementById('overlay'));
const overlayTitle = /** @type {HTMLHeadingElement} */ (document.getElementById('overlay-title'));
const overlayMessage = /** @type {HTMLParagraphElement} */ (document.getElementById('overlay-message'));
const overlayButton = /** @type {HTMLButtonElement} */ (document.getElementById('overlay-button'));
const pauseBtn = /** @type {HTMLButtonElement} */ (document.getElementById('pause'));
const livesEl = /** @type {HTMLSpanElement} */ (document.getElementById('lives'));
const nextFruitEl = /** @type {HTMLSpanElement} */ (document.getElementById('next-fruit'));
const muteBtn = /** @type {HTMLButtonElement} */ (document.getElementById('mute'));

const renderer = createRenderer(canvas);
let muted = false;
try {
  muted = window.localStorage.getItem('snake.muted') === '1';
} catch {
  muted = false;
}
const audio = createAudio(muted);

let state = createInitialState();
let highScore = loadHighScore(window.localStorage);
let rafId = 0;
let lastTime = 0;
let accumulator = 0;
let gameOverAt = 0;
let yumCounter = 0; // show comic words only every few apples
let recordCelebrated = false; // celebrate beating the best score once per run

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
  const shownLives = state.lives === 1 ? 0 : state.lives;
  livesEl.textContent =
    '♥'.repeat(shownLives) + '♡'.repeat(START_LIVES - shownLives);
  // Show the upcoming fruit and how many apples until it appears.
  const nextIdx = (fruitIndexFor(state.applesEaten) + 1) % FRUITS.length;
  const left = FRUIT_EVERY - (state.applesEaten % FRUIT_EVERY);
  nextFruitEl.textContent = `${FRUITS[nextIdx].emoji} · ${left}`;
}

/**
 * @param {string} title
 * @param {string} message
 * @param {boolean} showButton
 */
function setOverlay(title, message, showButton) {
  overlayTitle.textContent = title;
  overlayMessage.textContent = message;
  overlayButton.hidden = !showButton;
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay.classList.add('hidden');
}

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
  if (state.score > highScore) {
    highScore = state.score;
    saveHighScore(window.localStorage, highScore);
  }
  state = { ...state, status: 'over' };
  gameOverAt = performance.now();
  render();
  setOverlay('Game Over', `You scored ${state.score} points!`, true);
}

function start() {
  if (state.status !== 'idle' && state.status !== 'over') return;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  state = { ...state, status: 'running' };
  renderer.reset();
  yumCounter = 0;
  recordCelebrated = false;
  audio.play('start');
  hideOverlay();
  lastTime = performance.now();
  accumulator = 0;
  rafId = requestAnimationFrame(loop);
}

function pause() {
  if (state.status !== 'running') return;
  cancelAnimationFrame(rafId);
  state = { ...state, status: 'paused' };
  pauseBtn.textContent = 'Resume';
  setOverlay('Paused', 'Press an arrow key or Resume to continue.', false);
}

function resume() {
  if (state.status !== 'paused') return;
  state = { ...state, status: 'running' };
  hideOverlay();
  pauseBtn.textContent = 'Pause';
  lastTime = performance.now();
  rafId = requestAnimationFrame(loop);
}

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
  if (state.status === 'over' && now - gameOverAt >= 900) {
    cancelAnimationFrame(rafId);
    rafId = 0;
    return;
  }
  rafId = requestAnimationFrame(loop);
}

/** @param {import('./game.js').Direction} dir */
function onDirection(dir) {
  if (state.status === 'idle') start();
  else if (state.status === 'paused') resume();
  state = queueDirection(state, dir);
}

attachKeyboard(onDirection);
attachTouch(canvas, onDirection);

document.querySelectorAll('[data-dir]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dir = btn.getAttribute('data-dir');
    if (dir !== null) {
      onDirection(/** @type {import('./game.js').Direction} */ (dir));
    }
  });
});

overlayButton.addEventListener('click', () => {
  state = createInitialState();
  renderer.reset();
  render();
  start();
});

pauseBtn.addEventListener('click', () => {
  if (state.status === 'running') pause();
  else if (state.status === 'paused') resume();
});

muteBtn.addEventListener('click', () => {
  audio.setMuted(!audio.muted);
  try {
    window.localStorage.setItem('snake.muted', audio.muted ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  muteBtn.textContent = audio.muted ? '🔇' : '🔊';
});

muteBtn.textContent = audio.muted ? '🔇' : '🔊';

render();
setOverlay('Snake', 'Press any arrow key or tap to start', false);
