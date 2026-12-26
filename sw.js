const CACHE_VERSION="languagedeck-5.3.0";
const APP_SHELL=[
  "./",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./icon-maskable.svg",
  "./icon.svg",
  "./index.html",
  "./manifest.webmanifest",
  "./css/base.css",
  "./css/layout.css",
  "./css/practice.css",
  "./css/recognition.css",
  "./decks/index.json",
  "./decks/languages.json",
  "./js/app.js",
  "./js/engine/learning.js",
  "./js/ui/progress.js",
  "./js/config.js",
  "./vendor/QRCode-LICENSE.txt",
  "./vendor/jsQR-LICENSE.txt",
  "./vendor/jsQR-NOTICE.txt",
  "./vendor/jsqr.js",
  "./vendor/qrcode.js",
  "./decks/de/aliases.csv",
  "./decks/de/language.json",
  "./decks/de/lexicon.csv",
  "./decks/de/manifest.json",
  "./decks/it/aliases.csv",
  "./decks/it/language.json",
  "./decks/it/lexicon.csv",
  "./decks/it/manifest.json",
  "./js/core/backup.js",
  "./js/core/catalog.js",
  "./js/core/constants.js",
  "./js/core/database.js",
  "./js/core/diagnostics.js",
  "./js/core/import.js",
  "./js/core/knowledge.js",
  "./js/core/lexicon.js",
  "./js/core/progress.js",
  "./js/core/state.js",
  "./js/core/sync.js",
  "./js/engine/queue.js",
  "./js/engine/recall.js",
  "./js/engine/recognition.js",
  "./js/engine/schedule.js",
  "./js/practice/choices.js",
  "./js/practice/combined.js",
  "./js/practice/match.js",
  "./js/practice/sentences.js",
  "./js/practice/session.js",
  "./js/practice/typing.js",
  "./js/ui/controls.js",
  "./js/ui/decks.js",
  "./js/ui/device.js",
  "./js/ui/elements.js",
  "./js/ui/events.js",
  "./js/ui/help.js",
  "./js/ui/keyboard.js",
  "./js/ui/shell.js",
  "./decks/de/sentences/core-3000-sentences.csv",
  "./decks/de/sentences/hooks-sentences.csv",
  "./decks/de/sentences/sentence-builder.csv",
  "./decks/de/words/combined-flashcards.csv",
  "./decks/de/words/core-3000.csv",
  "./decks/de/words/hooks.csv",
  "./decks/it/words/core-3000.csv"
];
const OPTIONAL_SHELL=[];
self.addEventListener("message",e=>{if(e.data&&e.data.type==="SKIP_WAITING")self.skipWaiting()});
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE_VERSION).then(async c=>{await c.addAll(APP_SHELL);for(const path of OPTIONAL_SHELL)try{await c.add(path)}catch(_){}}));self.skipWaiting()});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("languagedeck-")&&k!==CACHE_VERSION).map(k=>caches.delete(k)))));self.clients.claim()});
async function cachedShellResponse(request){
  const cache=await caches.open(CACHE_VERSION);
  const exact=await cache.match(request);
  if(exact)return exact;
  // Build/cache-busting parameters do not change a static asset's content.
  const canonical=new URL(request.url);
  canonical.searchParams.delete("v");
  canonical.searchParams.delete("ld");
  const asset=await cache.match(canonical.href);
  if(asset)return asset;
  if(request.mode==="navigate"){
    const shell=await cache.match(new URL("./index.html",self.registration.scope).href);
    if(shell)return shell;
  }
  return new Response("This resource is not cached for offline use.",{status:503});
}
self.addEventListener("fetch",e=>{
  const request=e.request;
  if(request.method!=="GET"||new URL(request.url).origin!==self.location.origin)return;
  let saving=Promise.resolve();
  const response=fetch(request,{cache:"no-cache"}).then(result=>{
    if(result.ok){
      // Clone before the client can consume the body, and finish the cache write.
      const copy=result.clone();
      saving=caches.open(CACHE_VERSION).then(cache=>cache.put(request,copy)).catch(()=>{});
    }
    return result;
  }).catch(()=>cachedShellResponse(request));
  e.respondWith(response);
  e.waitUntil(response.then(()=>saving));
});
