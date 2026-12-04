// Makes offline.json: the exact files each game loads, with sizes and fingerprints.
// The home page's "Save for offline" buttons download these, and a changed fingerprint
// tells the iPad to replace its old saved copy.
//
// Run from the repo root (needs Playwright, which is already in the Claude sandbox):
//   node tools/make-offline-list.cjs
// Re-run it whenever a game's files change (new/changed assets, scripts, libraries).
// If you add a game, add a "play it a bit" step for it in PLAYS below so every file it uses gets loaded.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.webmanifest': 'application/json', '.hdr': 'application/octet-stream', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.jpg': 'image/jpeg' };
const SKIP = new Set(['/sw.js', '/offline.js', '/offline.json']);

// Every hairstyle/body of the Player Maker, so a player made later still works offline in any game.
const ALL_PLAYER_PARTS = (page) => page.evaluate(() => import('/players/players.js').then((m) => m.preloadAll()));

// What to do in each game so that everything it can load actually gets loaded.
const PLAYS = {
  'players': async (page) => {
    await page.waitForFunction(() => window.__maker && window.__maker.built, null, { timeout: 120000 });
    await ALL_PLAYER_PARTS(page);
    await page.waitForTimeout(1500);
  },
  'hoops-contest': async (page) => {
    await page.waitForFunction(() => window.__hoops && window.__hoops.game.mode === 'menu', null, { timeout: 120000 });
    await page.click('#play3');
    const ready = () => page.waitForFunction(() => document.getElementById('pLoad').hidden, null, { timeout: 120000 });
    await ready();
    const first = await page.textContent('#pName');
    for (let i = 0; i < 20; i++) {                 // visit every player so each model gets loaded
      await page.click('#nextP'); await page.waitForTimeout(300); await ready();
      if ((await page.textContent('#pName')) === first) break;
    }
    await page.click('#pickP');
    await page.click('#spots .spot[data-i="2"]');
    await page.click('#moneyGo');
    await page.waitForFunction(() => window.__hoops.game.mode === 'play', null, { timeout: 120000 });
    await page.waitForTimeout(3000);
    // Dunk Contest too (loads the dunk mocap file)
    await page.evaluate(() => window.__hoops.quitToMenu());
    await page.click('#playDunk');
    await ready();
    await page.click('#pickP');
    await page.waitForFunction(() => window.__hoops.dunk.phase() === 'pick', null, { timeout: 120000 });
    await page.click('#dunkList .dk');
    await page.waitForTimeout(2000);
    await ALL_PLAYER_PARTS(page);
  },
  'leaf-blower': async (page) => {
    await page.waitForFunction(() => window.__leaf, null, { timeout: 180000 });
    await page.waitForTimeout(2000);
    await ALL_PLAYER_PARTS(page);
  },
};

(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;

  const games = JSON.parse(fs.readFileSync(path.join(ROOT, 'games.json'), 'utf8'));
  const browser = await chromium.launch();
  const out = { games: {} };
  for (const g of games) {
    const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const urls = new Set();
    page.on('response', (r) => {
      const u = new URL(r.url());
      if (u.protocol === 'http:' && u.origin === origin && r.status() === 200 && !SKIP.has(u.pathname)) urls.add(u.pathname);
    });
    await page.goto(`${origin}/${g.folder}/`);
    await (PLAYS[g.folder] || ((pg) => pg.waitForTimeout(20000)))(page);
    await ctx.close();

    const files = {};
    let bytes = 0;
    for (const u of [...urls].sort((a, b) => (b.endsWith('/') - a.endsWith('/')) || a.localeCompare(b))) {
      const f = path.join(ROOT, u.endsWith('/') ? u + 'index.html' : u);
      const buf = fs.readFileSync(f);
      files[u] = { size: buf.length, hash: crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12) };
      bytes += buf.length;
    }
    out.games[g.folder] = { title: g.title, emoji: g.emoji, bytes, files };
    console.log(`${g.folder}: ${Object.keys(files).length} files, ${(bytes / 1048576).toFixed(1)} MB`);
  }
  await browser.close();
  server.close();
  fs.writeFileSync(path.join(ROOT, 'offline.json'), JSON.stringify(out, null, 1) + '\n');
})().catch((e) => { console.error(e); process.exit(1); });
