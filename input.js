/**
 * Input handling for Snake: keyboard and touch swipe.
 */
'use strict';

/** @typedef {import('./game.js').Direction} Direction */

/** @type {Record<string, Direction | undefined>} */
const KEY_DIR = Object.freeze({
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
});

/**
 * @param {(dir: Direction) => void} onDirection
 * @returns {{dispose: () => void}}
 */
export function attachKeyboard(onDirection) {
  /** @param {KeyboardEvent} event */
  const handler = (event) => {
    const dir = KEY_DIR[event.code];
    if (dir !== undefined) {
      event.preventDefault();
      onDirection(dir);
    }
  };
  window.addEventListener('keydown', handler);
  return { dispose: () => window.removeEventListener('keydown', handler) };
}

/**
 * Minimal swipe detection for touch devices.
 * @param {HTMLElement} element
 * @param {(dir: Direction) => void} onDirection
 * @returns {{dispose: () => void}}
 */
export function attachTouch(element, onDirection) {
  let startX = 0;
  let startY = 0;
  let active = false;

  /** @param {TouchEvent} event */
  const onStart = (event) => {
    const touch = event.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    active = true;
  };

  /** @param {TouchEvent} event */
  const onMove = (event) => {
    if (!active) return;
    const touch = event.touches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return; // not a swipe yet
    active = false;
    if (Math.abs(dx) > Math.abs(dy)) {
      onDirection(dx > 0 ? 'right' : 'left');
    } else {
      onDirection(dy > 0 ? 'down' : 'up');
    }
  };

  element.addEventListener('touchstart', onStart, { passive: true });
  element.addEventListener('touchmove', onMove, { passive: true });
  return {
    dispose: () => {
      element.removeEventListener('touchstart', onStart);
      element.removeEventListener('touchmove', onMove);
    },
  };
}
