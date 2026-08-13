/**
 * Input handling for Snake: keyboard (steer + pause keys) and touch swipe.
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
 * @typedef {{
 *   onDirection: (dir: Direction) => void,
 *   onPause: () => void,
 * }} ControlHandlers
 */

/**
 * Keyboard handling for both steering and pause. Also guards against the
 * "resume key re-steers" trap: for a short window after a pause/resume the
 * pause key that surfaced won't immediately queue a move.
 * @param {ControlHandlers} handlers
 * @returns {{dispose: () => void, lockMovement: () => void}}
 */
export function attachKeyboard(handlers) {
  let movementLockedUntil = 0;

  /**
   * Prevent the very next steering input from firing (used around pause/
   * resume so the "P" key that resumes doesn't also turn the snake).
   */
  function lockMovement() {
    movementLockedUntil = performance.now() + 160;
  }

  /** @param {KeyboardEvent} event */
  const handler = (event) => {
    if (event.code === 'Escape' || event.code === 'KeyP' || event.code === 'Space') {
      event.preventDefault();
      handlers.onPause();
      return;
    }
    const dir = KEY_DIR[event.code];
    if (dir !== undefined) {
      event.preventDefault();
      if (performance.now() < movementLockedUntil) return;
      handlers.onDirection(dir);
    }
  };

  window.addEventListener('keydown', handler);
  return {
    dispose: () => window.removeEventListener('keydown', handler),
    lockMovement,
  };
}

/**
 * Minimal swipe detection for touch devices, with a short lockout after
 * pause/resume so a lingering touch doesn't fire a direction immediately.
 * @param {HTMLElement} element
 * @param {ControlHandlers} handlers
 * @returns {{dispose: () => void, lockMovement: () => void}}
 */
export function attachTouch(element, handlers) {
  let startX = 0;
  let startY = 0;
  let active = false;
  let lockedUntil = 0;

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
    if (performance.now() < lockedUntil) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      handlers.onDirection(dx > 0 ? 'right' : 'left');
    } else {
      handlers.onDirection(dy > 0 ? 'down' : 'up');
    }
  };

  const onCancel = () => {
    active = false;
  };

  function lockMovement() {
    lockedUntil = performance.now() + 160;
  }

  element.addEventListener('touchstart', onStart, { passive: true });
  element.addEventListener('touchmove', onMove, { passive: true });
  element.addEventListener('touchcancel', onCancel, { passive: true });
  return {
    dispose: () => {
      element.removeEventListener('touchstart', onStart);
      element.removeEventListener('touchmove', onMove);
      element.removeEventListener('touchcancel', onCancel);
    },
    lockMovement,
  };
}
