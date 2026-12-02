# Kids Games

Browser games my sons build with Claude on their iPads. Hosted free on Vercel; every push to `main` goes live at the site's main URL.
The boys give the ideas in their own words. Keep explanations short, simple and fun, and treat them as the game designers.

## How the site works
- Plain static site, no build step. Vercel serves the repo as-is.
- Home page: `index.html` reads `games.json`. To add a game, add one entry there (`title`, `folder`, `emoji`, `color`, `blurb`).
- Each game lives in its own folder with its own `index.html` (e.g. `leaf-blower/index.html`).
- Load libraries from a CDN with a pinned version (jsdelivr or unpkg), using an import map for ES modules. No npm or bundler unless I ask.

## Game rules
- 2D games: Phaser. 3D games: Three.js with Rapier physics.
- Must run smoothly in Safari on iPad: touch controls (on-screen joystick/buttons, swipe), landscape, full screen, aim for 60fps. Keep draw calls and particle counts sensible for a tablet.
- Each game page includes the home-screen web-app tags (see `index.html` head) and a small "Home" button back to `/`.
- Free assets only (Kenney, Quaternius, Poly Pizza, Mixamo, OpenGameArt). Put files in the game's `assets/` folder and credit them in that game's `CREDITS.md`. If an asset needs downloading from a site you can't reach, tell me exactly what to download and where to put it, and use simple placeholder shapes until then.
- Build in small steps: a playable version first, then features, then polish.
- After each change, tell me in one or two sentences what to test on the iPad.

## Git
- Commit and push finished changes straight to `main` so they go live. No pull requests or side branches unless I ask.

## Tokens
- At the start, give a one-line model plan (Opus for a new game's first build, Sonnet for tweaks). Tell me when a new chat or cheaper model would save tokens, with a copy-paste prompt for the next chat.
