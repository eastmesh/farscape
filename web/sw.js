/* Farscape's service worker: what lets Farscape be installed as an app (from a page served over HTTPS), and opens it
   when the Farscape service can't be reached. Pages, scripts and pictures always come from Farscape when it answers,
   so an update shows at once; each answer is kept, and the copy kept is used only when Farscape doesn't answer. The
   page then says Farscape isn't answering and keeps trying. Messages, settings and reader pages
   are never kept here. */
'use strict';
const CACHE='farscape-shell-v2';
// The page and what it loads, kept at install so the app opens even if it has only been opened once.
const SHELL=['/','/compat.js','/color-picker.js','/channel-audio.js','/mixer-router.js','/mixer-clock.js','/mixer-store.js','/strudel-song.js','/song-view.js','/mixer-state.js','/mixer-view.js','/mixer-controller.js','/mixer-view.css','/mix-engine.js','/backing-track.js','/day-mix.js','/mixer.js','/strudel.js','/vendor/strudel/web-1.4.0.js','/vendor/strudel/soundfonts-1.4.0.js','/message-music.js','/notifications.js','/app.js','/repeater-admin.js','/button-shortcuts.js',
  '/global-search.js','/address-book.js','/custom-themes.css','/manifest.webmanifest','/assets/farscape-app-192.png','/assets/farscape-app-512.png',
  '/assets/farscape-icon-black.png','/assets/farscape-icon-white.png','/assets/farscape-wordmark.png'];

// Reader pages contain messages and depend on the query string. Only cache static files.
const STATIC_PATHS=new Set([...SHELL,'/walzer-buffer.js','/walzer/index.js','/walzer/tail.worker.js','/walzer/engine/worklet.js','/walzer/engine/music-engine.wasm','/fonts/Lora-Variable.ttf','/fonts/Ubuntu-Light.ttf']);

self.addEventListener('install',event=>{
  // One file failing to load leaves the rest kept.
  event.waitUntil(caches.open(CACHE).then(cache=>Promise.all(SHELL.map(url=>cache.add(new Request(url,{cache:'no-cache'})).catch(()=>{})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('farscape-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

// Whether a request is one whose answer may be kept: a page or file of Farscape's own, fetched with GET.
function keepable(request,url){
  return request.method==='GET' && url.origin===self.location.origin && STATIC_PATHS.has(url.pathname);
}
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(!keepable(request,url))return;
  event.respondWith(fetch(request).then(response=>{
    if(response.ok && response.type==='basic'){
      const copy=response.clone();
      // Kept under its path alone: app.js?v=… and the page with ?view=… are the same files.
      event.waitUntil(caches.open(CACHE).then(cache=>cache.put(url.pathname,copy)).catch(()=>{}));
    }
    return response;
  }).catch(()=>caches.match(url.pathname).then(kept=>kept||(request.mode==='navigate'?caches.match('/'):undefined)).then(kept=>kept||Response.error())));
});
