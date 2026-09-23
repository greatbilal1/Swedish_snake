# 🐍 Snake

A polished, dependency-free Snake game in vanilla JavaScript + HTML5 Canvas.
Runs entirely in the browser, works offline, and ships with a full unit-test
suite and strict type checking.

![Tests](https://img.shields.io/badge/tests-68%20passing-brightgreen)
![Typecheck](https://img.shields.io/badge/typecheck-clean-blue)
![Dependencies](https://img.shields.io/badge/runtime%20deps-0-success)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

---

## Screenshots

| Main menu | Gameplay |
|:---------:|:--------:|
<img width="512" height="552" alt="image" src="https://github.com/user-attachments/assets/7e9863c4-35ca-4270-899f-b27ff4216562" />

<img width="648" height="472" alt="image" src="https://github.com/user-attachments/assets/20318edf-1eba-4c33-9e03-722924fafa85" />


<img width="483" height="670" alt="image" src="https://github.com/user-attachments/assets/353b0003-09aa-491f-bb4e-301e505bd893" />




---

## Getting started

No build step, no install required to play.

```sh
git clone <your-repo-url> snake-web
cd snake-web
python3 -m http.server 8000
# open http://localhost:8000
```

You can also just open `index.html` directly — but some browsers block ES
modules over `file://`, so serving the folder is the reliable path.

### Development

```sh
npm install        # only needed for the type checker
npm test           # node --test  → 68 tests
npm run typecheck  # tsc --noEmit with checkJs
```

---

## Controls

| Input | Action |
|-------|--------|
| **Arrows / WASD** | Steer |
| **Touch swipe** | Steer on mobile |
| **On-screen D-pad** | Touch / trackpad steering |
| **P / Esc** | Pause / resume |
| **Enter / Space** | Start or play again |
| **Esc** | Back to menu |
| **🔊 / 🔇** | Mute toggle (persisted) |

---

## Menus & options

- **Main menu lobby** — Play, How to play, Options, plus your best score with
  its date. A **High scores** button reveals the top-10 leaderboard.
- **Difficulty** — Casual (3 lives, forgiving walls), Classic (3 lives, instant
  wall death), or Hardcore (one life, no mercy, faster, bigger board). Affects
  lives, board size, grace windows, and the speed curve.
- **Snake color** — pick from 5 palettes live.
- **Volume slider** (not just mute), **countdown on/off**, **reduce motion**.
- Every setting and your lifetime stats are validated and persisted in
  `localStorage`.
- **Results screen** after each run: score, best, longest snake, a
  "New Record 🏆" badge, your lifetime stats, and the top-10 high-score list
  with dates.

---

## Features

- **3 lives** — crash into a wall or yourself and you lose a life, not the game
  (on your final life the hearts drop to 0 — last chance!)
- **Crash in place + 2s invulnerability** — after losing a life the snake stays
  put and blinks for a full 2 seconds while you steer away
- **Forgiving edges** — hitting a wall doesn't kill you instantly: there's a
  silent 0.2s window to turn away before losing a life
- **Self-collision grace** — touching your own body also parks you for a silent
  0.2s window to wriggle free
- **Growth from the back** — new segments extend from the tail, not the front
- **Milestone celebrations** — every 10 apples: fanfare + confetti + the snake
  boogies + a funky message; at **25, 50, 75, 100…** an even bigger party
- **Floating comic text** — "Yum!", "Nom!", milestone numbers, "Ouch!",
  "Game Over!" pop out now and then
- **Fruit rotation** — 20+ fruit types; the fruit changes every 25 apples with
  its own colored glow, and the HUD shows the upcoming fruit with a countdown
- **New-record fanfare** — the moment you beat your personal best a special
  celebration fires (once per run)
- **Cartoon death** — when you crash, the head pops off and flies away
- **Polished visuals** — smooth interpolated movement, emoji fruits that pop in,
  an arcade-style glowing frame drawn *outside* the playfield, a distinct snake
  head (eyes + flicking tongue), rounded gradient body, eat particles, crash
  screen shake, tail-growth pulse
- **Juicy UI** — the score bounces when it changes; the layout wraps on phones
- **Lifetime stats** — games played, apples eaten, and longest snake, shown on
  the results screen
- Delta-time game loop (consistent speed on 60Hz vs 144Hz)
- Gentle progressive speed-up, capped per difficulty
- Input buffering that blocks 180° reversals
- Retro synthesized sound effects (WebAudio, no audio files)

---

## Design notes (researched from the genre)

Canonical Snake (Nokia, BBC Micro 1982): continuous head movement, growth on
eating, wall/self avoidance, and speed increasing as the snake grows — all
present here. Modern takes (Snake Rewind, slither.io, Snake.io, Google/Chrome
Snake) add lives, smoother movement, particles, and celebration feedback; this
game adopts those where they fit a small vanilla-JS codebase:

- Lives + respawn grace (Snake Rewind style)
- Forgiving wall edge (gentler than the classic instant death)
- Milestone confetti + fanfare (Snake.io / Google Snake celebration vibes)
- Particle bursts + screen shake (slither.io polish)

---

## Project layout

| File | Responsibility |
|------|----------------|
| `game.js` | Pure game logic + state + difficulty config (no DOM — unit-testable) |
| `renderer.js` | Canvas drawing (interpolation, effects, themes), DPR-aware |
| `input.js` | Keyboard (steer + pause keys) + touch swipe handling |
| `sound.js` | Synthesized WebAudio sound effects + volume |
| `settings.js` | Validated persistence for options, stats, and leaderboard |
| `main.js` | Controller: game loop, menus, options, results, HUD, effects wiring |
| `game.test.js` | Unit tests for game logic |
| `settings.test.js` | Unit tests for persistence + leaderboard ranking |
| `docs/screenshots/` | README screenshots |

---

## Architecture

The codebase separates pure logic from side effects so the interesting parts
are testable without a browser:

```mermaid
flowchart LR
  input[input.js] --> main[main.js]
  main --> game[game.js<br/>pure logic]
  main --> renderer[renderer.js]
  main --> sound[sound.js]
  main --> settings[settings.js]
  settings --> ls[(localStorage)]
  game -.->|tested by| gt[game.test.js]
  settings -.->|tested by| st[settings.test.js]
```

`game.js` exposes immutable state transitions (`tick`, `crash`, …) that take a
state object and return a new one — no DOM, no globals, no timers. `main.js`
owns the loop and wires the rest together.

---

## Checks

```sh
npm test           # node --test → 68 tests
npm run typecheck  # tsc --noEmit with checkJs
```

Both run clean on Node 20+.

---

## License

[MIT](LICENSE)
