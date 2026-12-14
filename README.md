# My World — 3D Interactive Portfolio

YAML-configurable 3D portfolio: an infinite corridor of digital project screens (Vite + Three.js + GSAP).

## Requirements
Node.js 20.19+ or 22.12+, and npm.

## Install & run
```bash
npm install
npm run dev          # open the URL Vite prints
```

## Build
```bash
npm run build
npm run preview      # serves the production build on http://localhost:4173
```

## Edit content — `public/config/projects.yml`
Add, remove or edit entries under `projects` (any number, at least one). Each project: `id`, `title`, `category`,
`description`, `technologies` (list), optional `image` (see Images), optional `status` (omitted from the panel when empty).

```yaml
gallery:
  auto_movement: true        # Auto is on after Start (off for prefers-reduced-motion users)
  movement_speed: 1.15
  manual_speed: 0.012
  looping: true
  scroll_direction: true     # true: wheel down = forward, wheel up = backward. false: reversed.
  screen_spacing: 12         # a MINIMUM: raised automatically when there are few projects
  corridor_width: 12
  corridor_height: 7
```
* `scroll_direction` applies to the **mouse wheel / trackpad scroll**. Touch swipes (swipe up = forward) and the
  ArrowDown/ArrowUp keys are not affected. Missing → `true`. Anything other than `true`/`false` logs a warning and uses `true`.
* Numeric values are clamped, so a typo cannot break the geometry.

## Images (logo and project posters)
Put image files in `public/` (Vite serves that folder from the site root) and point to them from `projects.yml`:
```yaml
website:
  logo_image: "/assets/logo.png"          # file: public/assets/logo.png   (optional; shown top-left instead of logo_text)
projects:
  - id: "hand-tracking"
    image: "/assets/projects/hand-tracking.png"   # file: public/assets/projects/hand-tracking.png
```
* Create the folders yourself (`public/assets/` and `public/assets/projects/`); the paths are case-sensitive on most servers.
* Any png/jpg/webp works. A poster is about 1.4:1: the image is scaled to **cover** it and centred, so the edges of other
  ratios are cropped (a 1400x1000 image fits exactly). Use a square or transparent PNG for the logo (it is shown in a 44 px circle).
* `https://...` URLs also work, but the other server must send CORS headers or the browser refuses to use the image in WebGL.
* If a file is missing or fails to load, the generated placeholder (or the text logo) stays and a warning
  (`[gallery] Could not load image ...`) appears in the browser console (F12).
* After editing the YAML or adding files, reload the page (hard refresh, Ctrl+F5, if the browser cached an old 404).
* Images are loaded once per project (not per poster), so many repeats cost no extra memory.

## Controls
| Input | Action |
|---|---|
| Wheel (see `scroll_direction`) · ArrowDown/ArrowUp · swipe up/down | move forward / backward |
| Click / tap a screen | 1st: fly to it and face it front-on, centred. 2nd (same screen): open details (poster left, panel right) |
| Same screen again, tap anywhere else, or `Esc` | close details |
| `Auto` toggle (top right, after Start) | auto-movement preference on/off |

Swipes never select a screen (10 px dead zone; a tap must stay within 10 px and under 600 ms).

### Auto / Manual movement
* After *Start*, Auto is **on**. The label at the top right shows `AUTO`, `MANUAL` or `PAUSED`.
* Any wheel / swipe / arrow input switches to **Manual**. **2 seconds after the last input** the corridor returns to Auto;
  every new input restarts the countdown.
* Focusing a poster or opening details **pauses** Auto (`PAUSED`). Nothing resumes by itself while a poster is being focused or
  details are open; closing returns to browsing and Auto continues if it was on.
* If the toggle is **off** (or the user prefers reduced motion), manual input never switches Auto back on by itself.
* `prefers-reduced-motion: reduce`: Auto defaults to **off**, the welcome backdrop does not drift, transitions are shortened
  (not removed). The toggle still works if the user switches Auto on.

## Tests
```bash
npm test                  # unit tests (Vitest, a few seconds)
npm run e2e:install       # once: downloads Chromium for Playwright
npm run test:e2e          # browser tests (builds, serves, drives real Chromium; many minutes)
npm run test:all          # both
```
Run a subset: `npx playwright test tests/e2e/revision.spec.js -g "poster composition"`.
E2E uses software WebGL (SwiftShader): slow (tens of seconds per test) but deterministic and GPU-free. Screenshots from
some tests land in `test-results/` (wiped on every run). Assertions about movement wait for the movement instead of
assuming a frame rate, because software rendering can run at ~2 fps.

* `tests/*.test.js` – loop maths, corridor recycling (frustum + fog completeness up to facing a wall), design/palette/draw-call
  budget, framing (cross-checked against a real `THREE.PerspectiveCamera`), gestures and wheel direction, state machine incl.
  the Auto/Manual timer (fake clock), camera rig, config, radial fog, duplicate-free visibility.
* `tests/e2e/seamless.spec.js` – pixel periodicity and an *oracle* comparing the recycled corridor with an oversized ideal one
  (0 differing pixels across rebind boundaries, neutral view and facing a wall).
* `tests/e2e/interaction.spec.js` – select/detail/close flows, layouts, swipe vs tap, wheel/keys, reduced motion, dynamic YAML.
* `tests/e2e/revision.spec.js` – welcome overlay, corridor design, front-on composition with Auto active, `scroll_direction`,
  Auto↔Manual with the real clock, touch, reduced motion.

## Debugging
* Add `?debug` to the URL (always on under `npm run dev`) to get `window.__myWorld`:
  `{ rig, corridor, controller, camera, scene, renderer, ring, plan, config, frames }`.
```js
__myWorld.controller.snapshot            // { phase, auto, mode: 'auto'|'manual'|'paused', paused, selection }
__myWorld.rig.travel                     // distance travelled (unbounded, either direction)
__myWorld.rig.jumpTo(5000)               // jump (debug only; normal movement is always continuous)
__myWorld.plan                           // effective spacing / fog / screen range
__myWorld.corridor.pool.map(s => [s.slot, +s.alpha.toFixed(2)])   // bound slots and their opacity
__myWorld.renderer.info.render.calls     // draw calls
```
* Phases: `welcome → browse ⇄ focus → detail`. Everything is driven by `GalleryController`, which has no DOM/WebGL dependency.

## Architecture
```
src/core/          math, config (YAML validation), loop (infinite-loop maths), framing (front-on camera framing),
                   visibility (duplicate-free plan), fog (radial fog patch), viewport
src/gallery/       Corridor (shell + recycled pool), CameraRig (only writer of camera/travel), GalleryController, DetailPanel
src/interactions/  gestures (pure tap/swipe classifier + wheel mapping), InputController (wheel / pointer / keyboard)
```
**Infinite corridor.** The camera never leaves the origin. `travel` is an unbounded number; slot *i* sits at
`z = -(i·spacing - travel)`. A fixed pool of segments is reused with `pool = slot mod count`, so a slot leaving one end is exactly
the entry that enters at the other: no wrap branch, no teleport. Floor, walls, ceiling and continuous trim are uniform along z and
stay put. Recycling happens only where nothing can be seen: the fully fogged far end, or beyond what a camera facing a wall can see
behind itself.

**Radial fog (`src/core/fog.js`).** three.js fog uses view depth, which would make the visible corridor length depend on where the
camera points. A small patch of the shared fog shader chunks makes fog depend on distance instead, so the recycling window is
independent of camera yaw. The patch throws if three.js changes those chunks (so an upgrade cannot silently break recycling).

**Poster layout (`projectIndexForSlot` in `src/core/loop.js`).** Every position has a poster on BOTH walls (no empty
position). Per cycle of N positions each project appears exactly once on each wall, and the left and right posters at one
position differ (N > 1). Right wall = project `(k·p) mod N`, left wall = `(k·p + c) mod N`: odd N uses `k=2, c=1` (5 projects:
right 1,3,5,2,4 / left 2,4,1,3,5), even N uses `k=1, c=N/2`, and N=1 shows the one project on both walls. It repeats infinitely;
a project's two copies are as far apart as possible (`floor(N/2)` positions). Non-looping galleries use the same pattern.

**Duplicate-free visibility (`planVisibility`).** With *N* projects the same one repeats on a wall every `N·spacing`, so no project is ever visible twice **on the same wall**. A project necessarily also appears once on the opposite wall per cycle (that is what the layout above requires); for small N those two copies are close (e.g. 3 projects: adjacent positions). Spacing is raised for
few projects (never lowered), screens are shown only within a stretch shorter than that period (fading out smoothly at both ends),
and fog is pulled in to match. With many projects (≥ ~6 at spacing 12) nothing changes. `looping: false` gives a finite gallery.

**Framing.** The camera stays on the corridor axis. To face a poster it flies until it is level with it and turns 90° toward the
wall, so the view direction is perpendicular to the poster (no oblique angle); while flying in it tracks the poster so it stays
centred. The poster is ~5.8 units away and that cannot change without leaving the axis, so apparent size is tuned with
`camera.zoom` (1.0 on first select, 1.15 for details, smaller on portrait phones so the whole poster fits), and an off-axis view
shift places it: centred, or left of the right-hand panel, or in the upper half above a bottom panel (stacked layout: < 768 px
wide **or** portrait). Targets are solved numerically per viewport and verified in tests.

**Corridor design (`Corridor.js`).** White/silver surfaces with soft vertex shading, wall fins, back-lit niches on both walls
(symmetrical), silver trim, and pale cyan light lines. Decor is merged per material and shared by all segments: 7 draw calls per
segment (a poster frame + screen on each wall; the e2e test asserts <= 70 draw calls with 3 projects).

## Known limitations / not verified
* **Mobile GPU performance is not measured.** By design only: few draw calls, shared geometry, no per-frame allocation, radial fog
  computed per fragment (one `length()`).
* Tested in Chromium only (headless, software WebGL). Safari/Firefox and real touch devices are untested.
* On very slow devices movement slows down (frame delta is clamped to 50 ms so tab switches cannot cause a lurch).
* With a few projects, spacing is raised and the visible corridor is shorter (that is the duplicate-free trade-off).
* In a portrait phone viewport the first screen at the start position is outside the canvas (narrow view); screens come into
  view as the corridor moves.
* A landscape phone (< 400 px tall) may not have room for the whole detail panel.
* Project images are not shown in the detail panel (only on the corridor posters); YAML validation is limited to
  defaults/clamping; no formal accessibility audit.
