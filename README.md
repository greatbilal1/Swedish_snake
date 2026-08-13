# Snake

Classic Snake game in vanilla JavaScript + HTML5 Canvas. No dependencies, works offline.

## Run

Open `index.html` in a browser. If your browser blocks ES modules over `file://`, serve the folder instead:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Controls

- **Arrows / WASD** — steer
- **Touch swipe** — steer on mobile
- **On-screen D-pad** — buttons for touch/trackpad use
- **P / Esc** — pause / resume
- **🔊 / 🔇** — mute toggle (persisted in `localStorage`)
- **Enter / Space** — start or play again; **Esc** — back to menu

## Menus & options

- **Main menu lobby** — Play, How to play, Options, plus your best score with its
  date. A **High scores** button reveals the top-10 leaderboard (score + date).
- **Difficulty** — Casual (3 lives, forgiving walls), Classic (3 lives, instant
  wall death), or Hardcore (one life, no mercy, faster, bigger board). Affects
  lives, board size, grace windows, and the speed curve.
- **Snake color** — pick from 5 palettes live.
- **Volume slider** (not just mute), **countdown on/off**, **reduce motion**.
- Every setting and your lifetime stats are persisted validated in `localStorage`.
- **Results screen** after each run: score, best, longest snake, a "New Record 🏆"
  badge, and the top-10 high-score list with dates.

## Features

- **3 lives** — crash into a wall or yourself and you lose a life, not the game (on your final life the hearts drop to 0 — last chance!)
- **Crash in place + 2s invulnerability** — after losing a life the snake stays put and blinks for a full 2 seconds while you steer away (no more instant re-hits)
- **Forgiving edges** — hitting a wall doesn't kill you instantly: there's a silent 0.2s window (no warning UI — you won't feel a thing) to turn away before losing a life
- **Self-collision grace** — touching your own body also parks you for a silent 0.2s window to wriggle free
- **Growth from the back** — new segments extend from the tail, not the front
- **Milestone celebrations** — every 10 apples: fanfare + confetti + the snake boogies + a funky funny message (“TEN! Ssssmooth moves 🐍”, “A HUNDRED! Snake whisperer! 🐍💬”…); at **25, 50, 75, 100…** an even bigger party (extra fanfare, a bigger confetti storm 🎉⭐✨)
- **Floating comic text** — “Yum!”, “Nom!”, milestone numbers, “Ouch!”, “Game Over!” pop out now and then (every few apples, and never during a celebration)
- **Fruit rotation** — 20+ fruit types ready (apple, banana, watermelon, pineapple, coconut…); the fruit changes every 25 apples with its own colored glow, the HUD shows the upcoming fruit with a countdown, and random “N more for 🍌!” hints pop up as you eat
- **New-record fanfare** — the moment you beat your personal best a special celebration sound + “NEW BEST!” party fires (once per run)
- **Cartoon death** — when you crash, the head pops off and flies away; the body is left behind
- **Polished visuals** — smooth interpolated movement, emoji fruits that pop in, an arcade-style glowing frame drawn OUTSIDE the playfield (so it never hides the snake or fruit), distinct snake head (eyes + flicking tongue), rounded gradient body, eat particles, crash screen shake, tail-growth pulse
- **Juicy UI** — the score bounces when it changes, and the layout wraps nicely on phones
- Score + persistent high score (validated `localStorage`)
- Delta-time game loop (consistent speed on 60Hz vs 144Hz)
- Gentle progressive speed-up every 5 points, capped at 70 (half as aggressive as the classic)
- Input buffering that blocks 180° reversals
- Retro synthesized sound effects (WebAudio, no audio files)

## Design notes (researched from the genre)

Canonical Snake (Nokia, BBC Micro 1982): continuous head movement, growth on eating, wall/self avoidance, and speed increasing as the snake grows — all present here. Modern takes (Snake Rewind, slither.io, Snake.io, Google/Chrome Snake) add lives, smoother movement, particles, and celebration feedback; this game adopts those where they fit a small vanilla-JS codebase:

- Lives + respawn grace (Snake Rewind style)
- Forgiving wall edge (gentler than the classic instant death — a small window to steer away)
- Milestone confetti + fanfare (Snake.io / Google Snake celebration vibes)
- Particle bursts + screen shake (slither.io polish)

## Project layout

| File | Responsibility |
|------|----------------|
| `game.js` | Pure game logic + state + difficulty config (no DOM — unit-testable) |
| `renderer.js` | Canvas drawing (interpolation, effects, themes), DPR-aware |
| `input.js` | Keyboard (steer + pause keys) + touch swipe handling |
| `sound.js` | Synthesized WebAudio sound effects + volume |
| `settings.js` | Validated persistence for options + lifetime stats |
| `main.js` | Controller: game loop, menus, options, results, HUD, effects wiring |
| `game.test.js` | Unit tests (Node built-in test runner) |

## Checks

```sh
npm test           # node --test
npm run typecheck  # tsc --noEmit --checkJs (run npm install once first)
```
