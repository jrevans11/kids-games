# Kids Games

Browser games my sons build with Claude on their iPads. Hosted free on Vercel; every push to `main` goes live at the site's main URL.
The boys give the ideas in their own words. Keep explanations short, simple and fun, and treat them as the game designers.

## How the site works
- Plain static site, no build step. Vercel serves the repo as-is.
- Home page: `index.html` reads `games.json`. To add a game, add one entry there (`title`, `folder`, `emoji`, `color`, `blurb`).
- Each game lives in its own folder with its own `index.html` (e.g. `leaf-blower/index.html`).
- Player Maker (`/players/`): the boys make their own players, saved on the iPad (localStorage). Games use them through `/players/players.js` (`currentPlayer()`, `listPlayers()`, `buildPlayer()`); Hoops lists them first, Leaf Blower uses the current one. Bones come out with Mixamo names.
- Libraries are saved in `vendor/` (pinned versions) and loaded with an import map pointing at `/vendor/...`, so games work offline. Fonts are in `/fonts` (`<link rel="stylesheet" href="/fonts/fonts.css">`). Don't load anything from a CDN or Google Fonts. No npm or bundler unless I ask. See `vendor/README.md`.

## Offline (iPad with no internet)
- `sw.js` (service worker) is registered by every page; `offline.js` + `offline.json` power the "Save for offline" buttons on the home page.
- Every game page needs the one-line service-worker registration from `index.html` (copy it into new games), and the font link above.
- **After adding or changing any file a game loads (assets, scripts, libraries) or adding a game, run `node tools/make-offline-list.cjs` and commit the new `offline.json`.** That's how iPads learn what to save and when a saved file changed. For a new game, add a "play it a bit" step for it in `PLAYS` inside that script.
- Keep a game's total download reasonable (Hoops ~14 MB, Leaf Blower ~42 MB) since each one is saved on the iPad.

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
