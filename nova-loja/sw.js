// Mantém em cache apenas os arquivos estáticos necessários ao acompanhamento.
// A autenticação, o painel e o Firebase sempre usam a rede.
const PREFIXO_CACHE = "leme-nova-loja-";
const VERSAO = PREFIXO_CACHE + "v22";
const BASE = [
  "acompanhar.html", "css/style.css", "css/splash.css",
  "js/db.js", "js/acompanhar.js", "js/pwa.js", "js/splash.js",
  "firebase-config.js", "../assets/leme-favicon.png",
  "../contact.js", "../floating-whatsapp.css", "../assets/whatsapp.svg",
  "css/experience.css", "js/preferences.js", "css/leme.css",
];
const ARQUIVOS = new Set(BASE.map((arquivo) => new URL(arquivo, self.registration.scope).pathname));

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks
      .filter((k) => k.startsWith(PREFIXO_CACHE) && k !== VERSAO)
      .map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || !ARQUIVOS.has(url.pathname)) return;
  const urlCache = new URL(url.pathname, url.origin).href;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copia = res.clone();
          e.waitUntil(caches.open(VERSAO).then((cache) => cache.put(urlCache, copia)));
        }
        return res;
      })
      .catch(async () => (await caches.open(VERSAO)).match(urlCache).then((res) => res || Response.error()))
  );
});
