// Home page: "Save for offline" buttons. Talks straight to Cache Storage; sw.js serves the saved files later.
// The list of files each game needs is offline.json (made by tools/make-offline-list.cjs).
(() => {
  const CACHE = 'kg-v1';                      // keep in sync with sw.js
  const HASH_KEY = 'kg.offline.hashes';
  const box = document.getElementById('offline');
  if (!box || !('caches' in window)) return;   // no Cache Storage here (or no panel): do nothing

  const MB = (n) => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576 < 10 ? (n / 1048576).toFixed(1) : Math.round(n / 1048576)) + ' MB');
  const key = (p) => new URL(p, location.origin).pathname;

  async function loadList() {
    try {
      const r = await fetch('/offline.json', { cache: 'no-cache' });
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { return null; }
  }

  // If a saved file has changed on the server since we saved it, drop the old copy so it's fetched fresh.
  async function dropChanged(list, cache) {
    let old = {};
    try { old = JSON.parse(localStorage.getItem(HASH_KEY) || '{}'); } catch (e) { /* start fresh */ }
    const now = {};
    for (const g of Object.values(list.games)) for (const [p, f] of Object.entries(g.files)) now[p] = f.hash;
    for (const p of Object.keys(old)) if (old[p] !== now[p]) await cache.delete(key(p));
    try { localStorage.setItem(HASH_KEY, JSON.stringify(now)); } catch (e) { /* private mode: fine */ }
  }

  async function savedSet(cache) {
    return new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  }
  const missing = (g, have) => Object.entries(g.files).filter(([p]) => !have.has(key(p)));

  // Safari won't show a saved page that came from a redirect, so keep a plain copy.
  async function plain(res) {
    return res.redirected ? new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
  }

  async function save(g, cache, onProgress) {
    const todo = missing(g, await savedSet(cache));
    const total = todo.reduce((a, [, f]) => a + f.size, 0);
    let done = 0, failed = 0, i = 0;
    async function worker() {
      while (i < todo.length) {
        const [p, f] = todo[i++];
        try {
          const res = await fetch(p, { cache: 'reload' });
          if (!res.ok) throw new Error(res.status);
          await cache.put(key(p), await plain(res));
        } catch (e) { failed++; }
        done += f.size;
        onProgress(Math.min(1, done / (total || 1)));
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    return failed;
  }

  function row(id, g) {
    const el = document.createElement('div');
    el.className = 'off-row';
    el.innerHTML = '<span class="off-name"></span><button type="button" class="off-btn"></button>';
    el.querySelector('.off-name').textContent = (g.emoji || '🎮') + ' ' + g.title;
    return el;
  }

  (async () => {
    const list = await loadList();
    if (!list || !list.games) { box.hidden = true; return; }
    const cache = await caches.open(CACHE);
    await dropChanged(list, cache);
    box.hidden = false;
    const rows = box.querySelector('.off-rows');
    rows.textContent = '';

    for (const [id, g] of Object.entries(list.games)) {
      const el = row(id, g), btn = el.querySelector('.off-btn');
      rows.appendChild(el);
      let busy = false;
      const refresh = async () => {
        if (busy) return;
        const left = missing(g, await savedSet(cache));
        if (!left.length) { btn.textContent = '✅ Ready offline'; btn.className = 'off-btn ready'; btn.disabled = true; return; }
        const bytes = left.reduce((a, [, f]) => a + f.size, 0);
        btn.className = 'off-btn';
        btn.disabled = false;
        btn.textContent = (bytes > g.bytes * 0.5 ? '⬇️ Save for offline · ' : '⬇️ Finish saving · ') + MB(bytes);
      };
      btn.addEventListener('click', async () => {
        if (busy) return;
        busy = true; btn.disabled = true;
        try { await navigator.storage?.persist?.(); } catch (e) { /* optional */ }
        btn.textContent = 'Saving… 0%';
        const failed = await save(g, cache, (f) => { btn.textContent = 'Saving… ' + Math.round(f * 100) + '%'; });
        busy = false;
        await refresh();
        if (failed) { btn.textContent = '⚠️ Try again (is the internet on?)'; btn.disabled = false; }
      });
      refresh();
    }
  })();
})();
