/* Offline support and speed on slow connections.
   - The website's own files: network first (so edits show up), but after 3 s without an answer the saved copy is used.
   - Map tiles (tile.openstreetmap.org) and hazard map layers (/layers/*.json from the API): saved after the first
     load and shown from the device next time (tiles are refreshed in the background, about 1,500 kept).
   - API answers are not handled here: core.js keeps its own saved copies. */
const CACHE = "lilikas-v52";
const SHELL = ["index.html", "overview.html", "map.html", "alerts.html", "preparedness.html", "location.html", "share.html",
  "alert-preferences.html", "route.html", "methodology.html", "login.html", "signup.html", "info.html",
  "assets/css/theme.css", "assets/css/app.css", "assets/css/pages.css", "assets/css/public.css",
  "assets/js/config.js", "assets/js/core.js", "assets/js/shell.js", "assets/js/public.js", "assets/js/assist.js", "assets/js/hotlines.js", "assets/js/mapkit.js",
  "assets/js/pages/overview.js", "assets/js/pages/map.js", "assets/js/pages/alerts.js", "assets/js/pages/preparedness.js", "assets/js/pages/auth.js",
  "assets/img/favicon.svg", "assets/vendor/leaflet/leaflet.js", "assets/vendor/leaflet/leaflet.css", "manifest.webmanifest"];

self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SHELL.map(u => c.add(u)))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && !k.startsWith("lilikas-tiles") && !k.startsWith("lilikas-layers") && !k.startsWith("lilikas-voice")).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const TILES = "lilikas-tiles-v1", LAYERS = "lilikas-layers-v1", MAX_TILES = 1500;
function trim(name, max) {
  caches.open(name).then(c => c.keys().then(k => { if (k.length > max) return Promise.all(k.slice(0, k.length - max).map(r => c.delete(r))); })).catch(() => {});
}
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  // map tiles: saved copy at once, refreshed in the background
  if (url.hostname === "tile.openstreetmap.org") {
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok) { c.put(e.request, r.clone()); trim(TILES, MAX_TILES); } return r; });
      if (hit) { net.catch(() => {}); return hit; }
      return net;
    }));
    return;
  }
  // hazard layers from the API: they only change when the hazard maps are rebuilt
  if (/\/layers\/[a-z]+\.json$/.test(url.pathname)) {
    e.respondWith(caches.open(LAYERS).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r;
    }));
    return;
  }
  if (url.origin !== location.origin) return;                                   // API calls go straight to the network
  // the website's own files: network first, saved copy after 3 s or when offline
  e.respondWith(caches.open(CACHE).then(c => {
    const net = fetch(e.request, { cache: "no-cache" }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    const late = new Promise(res => setTimeout(() => c.match(e.request, { ignoreSearch: true }).then(res), 3000));
    return Promise.race([net.catch(() => c.match(e.request, { ignoreSearch: true })), late.then(h => h || net)]);
  }));
});
