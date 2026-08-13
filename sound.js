/**
 * Synthesized retro sound effects via the WebAudio API — no audio files,
 * no dependencies. All sounds are generated with oscillators + gain envelopes.
 */
'use strict';

/**
 * @param {boolean} initiallyMuted
 */
export function createAudio(initiallyMuted = false) {
  /** @type {AudioContext | null} */
  let ctx = null;
  /** @type {GainNode | null} */
  let master = null;
  let muted = initiallyMuted;
  let volume = 1;

  /**
   * Apply the effective output level (0 when muted, else the volume).
   */
  function applyGain() {
    if (!master) return;
    master.gain.value = muted ? 0 : volume;
  }

  /**
   * Lazily create / resume the AudioContext on the first user gesture
   * (required by browser autoplay policies).
   */
  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return;
    }
    const AC =
      window.AudioContext ?? (/** @type {any} */ (window)).webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      master = ctx.createGain();
      applyGain();
      master.connect(ctx.destination);
    } catch {
      ctx = null;
      master = null;
    }
  }

  /**
   * Schedule one oscillator tone with an attack/decay envelope.
   * @param {number} freq start frequency (Hz)
   * @param {number} start delay in seconds from now
   * @param {number} dur duration in seconds
   * @param {OscillatorType} type waveform
   * @param {number} vol peak volume 0..1
   * @param {number} [slideTo] optional downward/upward frequency slide
   */
  function tone(freq, start, dur, type, vol, slideTo) {
    if (!ctx || !master) return;
    try {
      const t0 = ctx.currentTime + start;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      }
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain).connect(master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch {
      /* audio failure must never break gameplay */
    }
  }

  /**
   * @param {'eat'|'crash'|'gameover'|'start'|'celebrate'|'celebrateBig'|'highscore'} name
   * @param {{combo?: number}} [opts]
   */
  function play(name, opts = {}) {
    ensure();
    if (!ctx || muted) return;
    switch (name) {
      case 'eat': {
        // Rising two-note blip; pitch climbs with the combo.
        const base = 440 * Math.pow(1.06, Math.min((opts.combo ?? 0) % 12, 12));
        tone(base, 0, 0.09, 'square', 0.07);
        tone(base * 1.5, 0.07, 0.09, 'square', 0.05);
        break;
      }
      case 'crash':
        // Cartoon "boing" — a descending wobble with a little thump.
        tone(400, 0, 0.2, 'sawtooth', 0.12, 90);
        tone(220, 0.02, 0.12, 'square', 0.08, 120);
        break;
      case 'gameover':
        // Sad descending notes with a comedic droop at the end.
        tone(330, 0, 0.18, 'triangle', 0.11);
        tone(247, 0.16, 0.18, 'triangle', 0.11);
        tone(165, 0.32, 0.4, 'triangle', 0.11);
        tone(165, 0.32, 0.55, 'sine', 0.05, 60);
        break;
      case 'start':
        tone(392, 0, 0.1, 'square', 0.06);
        tone(523, 0.08, 0.12, 'square', 0.06);
        break;
      case 'celebrate': {
        // C-E-G-C fanfare for every 10 apples, with a little sparkle.
        [523, 659, 784, 1047].forEach((f, i) =>
          tone(f, i * 0.09, 0.16, 'square', 0.08),
        );
        tone(2093, 0.36, 0.3, 'sine', 0.05);
        break;
      }
      case 'celebrateBig': {
        // Bigger fanfare + bass + shimmering sparkle for 25 / 40 / 50.
        [523, 659, 784, 1047, 1319].forEach((f, i) =>
          tone(f, i * 0.09, 0.2, 'square', 0.09),
        );
        tone(262, 0, 0.5, 'triangle', 0.1); // bass
        [1568, 2093, 2637].forEach((f, i) =>
          tone(f, 0.45 + i * 0.06, 0.25, 'sine', 0.06),
        );
        break;
      }
      case 'highscore': {
        // Triumphant new-record fanfare: rising notes + a sparkle shimmer.
        [392, 523, 659, 784, 1047, 1319].forEach((f, i) =>
          tone(f, i * 0.08, 0.22, 'triangle', 0.1),
        );
        tone(262, 0, 0.7, 'triangle', 0.08); // bass
        [1568, 2093, 2637, 3136].forEach((f, i) =>
          tone(f, 0.5 + i * 0.07, 0.3, 'sine', 0.05),
        );
        break;
      }
    }
  }

  /**
   * @param {boolean} value
   */
  function setMuted(value) {
    muted = value;
    applyGain();
  }

  /**
   * Set the master volume (0..1). Clamped defensively.
   * @param {number} value
   */
  function setVolume(value) {
    volume = Math.max(0, Math.min(1, value));
    applyGain();
  }

  return { play, setMuted, setVolume, get muted() { return muted; } };
}
